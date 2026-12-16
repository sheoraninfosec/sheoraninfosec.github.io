#!/usr/bin/env node
'use strict';

/**
 * AI News Radar build: fetches every source once and writes the static data
 * that radar.html searches in the browser. Run by .github/workflows/radar.yml
 * on a schedule; also runs locally with Node 18+:
 *
 *   node scripts/radar/build.js
 *
 * Writes:
 *   data/radar.json      items from the last DAYS days, plus source status
 *   radar.html           the crawlable "latest headlines" list between the
 *                        radar:latest markers, and dateModified
 *   sitemap.xml          lastmod for radar.html
 *
 * A source that fails keeps the items it had in the previous data/radar.json,
 * so one broken feed never empties the page.
 *
 * Env: GITHUB_TOKEN (optional, raises the GitHub Advisories rate limit).
 */

const fs = require('fs');
const path = require('path');
const { SOURCES, SKIPPED } = require('./sources');
const { fetchSource } = require('./lib/fetchers');
const { isAi } = require('../../assets/js/radar-search');
const { rankItems, topStories } = require('./lib/rank');

const ROOT = path.join(__dirname, '..', '..');
const DATA_FILE = path.join(ROOT, 'data', 'radar.json');
const PAGE_FILE = path.join(ROOT, 'radar.html');
const SITEMAP_FILE = path.join(ROOT, 'sitemap.xml');

const DAYS = 30;
const MAX_PER_SOURCE = 80; // arXiv alone posts hundreds a day
const SUMMARY_CHARS = 280;
const SNAPSHOT_ITEMS = 15;
const CONCURRENCY = 8;

function readPrevious() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch {
    return { items: [], sources: [] };
  }
}

// GitHub release titles are often just "v0.40.2"; name the tool so the
// headline reads on its own and the tool name is searchable.
function withToolName(title, source) {
  if (!source.id.startsWith('gh-')) return title;
  const tool = source.name.replace(/ releases$/, '');
  return title.toLowerCase().includes(tool.toLowerCase()) ? title : `${tool} ${title}`;
}

function normalize(raw, source, cutoff) {
  return raw
    .filter(item => !item.published || item.published >= cutoff)
    .sort((a, b) => (b.published || 0) - (a.published || 0))
    .slice(0, MAX_PER_SOURCE)
    .map(item => ({
      title: withToolName(item.title, source).slice(0, 300),
      link: item.link,
      summary: (item.summary || '').slice(0, SUMMARY_CHARS),
      published: item.published || null,
      source: source.name,
      sourceId: source.id,
      category: source.category,
      aiOnly: Boolean(source.aiOnly)
    }));
}

async function fetchAll(previous, cutoff) {
  const previousBySource = new Map();
  for (const item of previous.items || []) {
    if (!previousBySource.has(item.sourceId)) previousBySource.set(item.sourceId, []);
    previousBySource.get(item.sourceId).push(item);
  }

  const results = new Map();
  const queue = [...SOURCES];
  const worker = async () => {
    while (queue.length) {
      const source = queue.shift();
      const started = Date.now();
      try {
        const items = normalize(await fetchSource(source), source, cutoff);
        results.set(source.id, { items, status: { ok: true, count: items.length, error: '', ms: Date.now() - started } });
      } catch (err) {
        const kept = (previousBySource.get(source.id) || []).filter(item => !item.published || item.published >= cutoff);
        results.set(source.id, { items: kept, status: { ok: false, count: kept.length, error: String(err.message || err).slice(0, 160) } });
        console.error(`[radar] ${source.name}: ${err.message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return results;
}

function dedupe(items) {
  const seen = new Set();
  return items.filter(item => {
    const key = item.link.replace(/[#?].*$/, '').replace(/\/$/, '');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

const CAT_LABEL = { news: 'News', release: 'Release', security: 'Security', advisory: 'Advisory', research: 'Research', community: 'Community', video: 'Video', status: 'Status' };

function splitSeverity(title) {
  const m = /^\[(CRITICAL|HIGH|MEDIUM|MODERATE|LOW|UNKNOWN)\]\s*/i.exec(title);
  if (!m) return { sev: '', title };
  const sev = m[1].toUpperCase() === 'MODERATE' ? 'MEDIUM' : m[1].toUpperCase();
  return { sev: sev === 'UNKNOWN' ? '' : sev, title: title.slice(m[0].length) };
}

function metaLine(item, lead) {
  const { sev } = splitSeverity(item.title);
  const parts = [lead || ''];
  parts.push(`<span class="r-cat" data-cat="${item.category}">${CAT_LABEL[item.category] || item.category}</span>`);
  if (sev) parts.push(`<span class="r-sev" data-sev="${sev}">${sev}</span>`);
  parts.push(`<span>${escapeHtml(item.source)}</span>`);
  if (item.coverage > 1) parts.push(`<span class="r-cov">${item.coverage} sources</span>`);
  return `<div class="r-line">${parts.join('')}</div>`;
}

/** Static "This week's top news" cards, so crawlers see the ranking. */
function renderTop(top) {
  return top.map((item, i) => {
    const iso = new Date(item.published).toISOString();
    const big = i < 2;
    const title = splitSeverity(item.title).title;
    return `        <li class="top-item${big ? ' big' : ''}"><span class="num">${i + 1}</span><div class="top-card">${metaLine(item, `<time datetime="${iso}">${iso.slice(0, 10)}</time>`)}<a class="r-title" href="${escapeHtml(item.link)}" rel="noopener nofollow" target="_blank">${escapeHtml(title)}</a>${big && item.summary && item.summary !== item.title ? `<p class="r-sum">${escapeHtml(item.summary)}</p>` : ''}</div></li>`;
  }).join('\n');
}

/** Static list of the most important AI items of the last 24 hours. */
function renderSnapshot(items, now = Date.now()) {
  const day = items
    .filter(item => item.published > now - 24 * 3600 * 1000 && item.category !== 'status' && !item.dup && item.score >= 1 && isAi(item))
    .sort((a, b) => (b.score || 0) - (a.score || 0))
    .slice(0, SNAPSHOT_ITEMS);
  return day.map((item, i) => {
    const iso = new Date(item.published).toISOString();
    return `        <li class="day-item"><span class="num">${i + 1}</span><div class="day-body">${metaLine(item, `<time datetime="${iso}">${iso.slice(11, 16)} UTC</time>`)}<a class="r-title" href="${escapeHtml(item.link)}" rel="noopener nofollow" target="_blank">${escapeHtml(splitSeverity(item.title).title)}</a></div></li>`;
  }).join('\n');
}

function replaceBetween(text, start, end, replacement) {
  const a = text.indexOf(start);
  const b = text.indexOf(end);
  if (a === -1 || b === -1 || b < a) throw new Error(`markers ${start} / ${end} not found`);
  return text.slice(0, a + start.length) + '\n' + replacement + '\n        ' + text.slice(b);
}

function updatePage(items, top, generatedAt) {
  let html = fs.readFileSync(PAGE_FILE, 'utf8');
  html = replaceBetween(html, '<!-- radar:top:start -->', '<!-- radar:top:end -->', renderTop(top));
  html = replaceBetween(html, '<!-- radar:latest:start -->', '<!-- radar:latest:end -->', renderSnapshot(items, generatedAt));
  const iso = new Date(generatedAt).toISOString();
  html = html.replace(/("dateModified":\s*")[^"]*(")/g, `$1${iso}$2`);
  html = html.replace(/(<time data-radar-updated datetime=")[^"]*(">)[^<]*(<\/time>)/, `$1${iso}$2${iso.slice(0, 16).replace('T', ' ')} UTC$3`);
  fs.writeFileSync(PAGE_FILE, html);
}

function updateSitemap(generatedAt) {
  try {
    const xml = fs.readFileSync(SITEMAP_FILE, 'utf8');
    const day = new Date(generatedAt).toISOString().slice(0, 10);
    fs.writeFileSync(SITEMAP_FILE, xml.replace(/(<loc>[^<]*\/radar\.html<\/loc>\s*<lastmod>)[^<]*(<\/lastmod>)/, `$1${day}$2`));
  } catch (err) {
    console.error(`[radar] sitemap not updated: ${err.message}`);
  }
}

async function main() {
  const generatedAt = Date.now();
  const cutoff = generatedAt - DAYS * 24 * 3600 * 1000;
  const previous = readPrevious();
  const results = await fetchAll(previous, cutoff);

  const items = dedupe(SOURCES.flatMap(source => results.get(source.id).items))
    .sort((a, b) => (b.published || 0) - (a.published || 0));
  const sources = SOURCES.map(source => ({ id: source.id, name: source.name, category: source.category, ...results.get(source.id).status }));
  const ok = sources.filter(source => source.ok).length;

  if (!ok) {
    console.error('[radar] every source failed; keeping the previous data');
    process.exitCode = 1;
    return;
  }

  rankItems(items, generatedAt);
  const top = topStories(items, { now: generatedAt });
  const data = { generatedAt, top: top.map(item => item.link), days: DAYS, totalSources: SOURCES.length, okSources: ok, sources, skipped: SKIPPED, items };
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(data));
  updatePage(items, top, generatedAt);
  updateSitemap(generatedAt);
  console.log(`[radar] ${ok}/${SOURCES.length} sources ok, ${items.length} items, ${(fs.statSync(DATA_FILE).size / 1024).toFixed(0)} KB`);
}

if (require.main === module) {
  main().catch(err => {
    console.error(`[radar] build failed: ${err.stack || err}`);
    process.exitCode = 1;
  });
}

module.exports = { withToolName, normalize, dedupe, renderTop, renderSnapshot, splitSeverity, replaceBetween, escapeHtml };
