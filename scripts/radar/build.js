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

const ROOT = path.join(__dirname, '..', '..');
const DATA_FILE = path.join(ROOT, 'data', 'radar.json');
const PAGE_FILE = path.join(ROOT, 'radar.html');
const SITEMAP_FILE = path.join(ROOT, 'sitemap.xml');

const DAYS = 30;
const MAX_PER_SOURCE = 80; // arXiv alone posts hundreds a day
const SUMMARY_CHARS = 280;
const SNAPSHOT_ITEMS = 30;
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

function renderSnapshot(items) {
  const top = items.filter(item => item.published && item.category !== 'status' && isAi(item)).slice(0, SNAPSHOT_ITEMS);
  const rows = top.map(item => {
    const iso = new Date(item.published).toISOString();
    return `        <li class="r-item"><div class="r-line"><span class="r-cat" data-cat="${item.category}">${CAT_LABEL[item.category] || item.category}</span><span>${escapeHtml(item.source)}</span><time datetime="${iso}">${iso.slice(0, 10)}</time></div><a class="r-title" href="${escapeHtml(item.link)}" rel="noopener nofollow" target="_blank">${escapeHtml(item.title)}</a></li>`;
  });
  return rows.join('\n');
}

function replaceBetween(text, start, end, replacement) {
  const a = text.indexOf(start);
  const b = text.indexOf(end);
  if (a === -1 || b === -1 || b < a) throw new Error(`markers ${start} / ${end} not found`);
  return text.slice(0, a + start.length) + '\n' + replacement + '\n        ' + text.slice(b);
}

function updatePage(items, generatedAt) {
  let html = fs.readFileSync(PAGE_FILE, 'utf8');
  html = replaceBetween(html, '<!-- radar:latest:start -->', '<!-- radar:latest:end -->', renderSnapshot(items));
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

  const data = { generatedAt, days: DAYS, totalSources: SOURCES.length, okSources: ok, sources, skipped: SKIPPED, items };
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(data));
  updatePage(items, generatedAt);
  updateSitemap(generatedAt);
  console.log(`[radar] ${ok}/${SOURCES.length} sources ok, ${items.length} items, ${(fs.statSync(DATA_FILE).size / 1024).toFixed(0)} KB`);
}

if (require.main === module) {
  main().catch(err => {
    console.error(`[radar] build failed: ${err.stack || err}`);
    process.exitCode = 1;
  });
}

module.exports = { withToolName, normalize, dedupe, renderSnapshot, replaceBetween, escapeHtml };
