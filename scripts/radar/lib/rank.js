'use strict';

/**
 * Importance ranking for AI News Radar.
 *
 * score = source weight (+ severity for CVEs)
 *       + topic boosts (AI security, prompt injection, jailbreaks)
 *       + coverage boost (the same story from several sources)
 *       x recency (fades over a week)
 *       x 0.2 when a general feed's item is not about AI
 *
 * The weights are opinions: they favour AI security work and first-party
 * lab announcements over release-note churn and paper floods.
 */

const { isAi, SECURITY_RE } = require('../../../assets/js/radar-search');

const SOURCE_WEIGHT = {
  openai: 5, deepmind: 5, mistral: 4, 'google-ai': 3, 'google-research': 2.5, huggingface: 2.5, nvidia: 1.5,
  embracethered: 6, 'simonw-pi': 6, simonw: 4, schneier: 2, thehackernews: 2, securityweek: 2,
  techmeme: 3, importai: 3, 'ars-ai': 3, decoder: 2.5, 'smol-ainews': 2.5, 'latent-space': 2.5, 'verge-ai': 2.5,
  'hn-llm': 2.5, 'hn-front': 2, localllama: 1.5,
  'arxiv-cr': 1, 'arxiv-ai': 0.5,
  'status-openai': 0.5, 'status-claude': 0.5
};
const CATEGORY_WEIGHT = { release: 1, video: 1.5, news: 2, security: 2, research: 1, community: 1.5, advisory: 1.5, status: 0.5 };
const SEVERITY_WEIGHT = { CRITICAL: 6, HIGH: 4, MEDIUM: 2, MODERATE: 2, LOW: 1 };
const PRERELEASE_RE = /\b(rc\d*|alpha|beta|nightly|dev\d*|pre)\b|-rc|\.dev/i;
const CUSTOMER_STORY_RE = /^how\s+\S+.*\b(is|are|uses?|using|turns?|built|builds?)\b/i;
const FOCUS_RE = /\b(prompt injection|jailbreak\w*|exfiltrat\w*|red team\w*|model context protocol|mcp)\b/i;

const STOP = new Set('this that with from have will your about into their what when which more than after over just they them been were also says said into only some most make makes made using used uses year week today news update updates release releases released introducing introduces announces new latest first'.split(' '));
const DAY = 24 * 3600 * 1000;

function tokens(title) {
  return new Set(
    String(title).toLowerCase().replace(/\(.*?\)$/, '').split(/[^a-z0-9.-]+/)
      .map(w => w.replace(/^[.-]+|[.-]+$/g, ''))
      .filter(w => (w.length >= 4 || /\d/.test(w)) && !STOP.has(w))
  );
}

function similar(a, b) {
  if (!a.size || !b.size) return false;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared >= 3 && shared / Math.min(a.size, b.size) >= 0.5;
}

function baseScore(item) {
  let score = SOURCE_WEIGHT[item.sourceId] ?? CATEGORY_WEIGHT[item.category] ?? 1;
  if (item.category === 'advisory') {
    const sev = (/^\[([A-Z]+)\]/.exec(item.title) || [])[1];
    score = SEVERITY_WEIGHT[sev] || 1.5;
  }
  if (item.sourceId && item.sourceId.startsWith('gh-') && PRERELEASE_RE.test(item.title)) score = 0.3;
  if (CUSTOMER_STORY_RE.test(item.title) && score > 2) score = 2; // lab blogs' customer case studies
  const text = `${item.title} ${item.summary}`;
  if (item.category !== 'advisory' && SECURITY_RE.test(item.title)) score += 2;
  if (FOCUS_RE.test(text)) score += 1.5;
  return score;
}

/**
 * Adds `score` and `coverage` (distinct sources telling the same story) to
 * every item, in place. Items must already carry sourceId and category.
 */
function rankItems(items, now = Date.now()) {
  const recent = items.filter(item => item.published && item.published > now - 8 * DAY);
  const toks = new Map(recent.map(item => [item, tokens(item.title)]));
  for (const item of items) {
    let coverage = 1;
    const mine = toks.get(item);
    if (mine && item.category !== 'advisory' && item.category !== 'status') {
      const sources = new Set([item.sourceId]);
      for (const other of recent) {
        if (sources.has(other.sourceId)) continue;
        if (Math.abs(other.published - item.published) > 4 * DAY) continue;
        if (similar(mine, toks.get(other))) sources.add(other.sourceId);
      }
      coverage = sources.size;
    }
    const ageDays = item.published ? Math.max(0, (now - item.published) / DAY) : 7;
    let score = baseScore(item) + Math.min(6, 1.5 * (coverage - 1));
    score *= Math.max(0.3, 1 - 0.07 * ageDays);
    if (!isAi(item)) score *= 0.2;
    item.score = Math.round(score * 100) / 100;
    item.coverage = coverage;
  }
  // Mark repeats of a story that a higher-scored item already tells.
  const byScore = recent.filter(item => item.category !== 'advisory' && item.category !== 'status').sort((a, b) => b.score - a.score);
  const kept = [];
  for (const item of byScore) {
    const mine = toks.get(item);
    const lead = kept.find(k => Math.abs(k.published - item.published) <= 4 * DAY && similar(mine, toks.get(k)));
    if (lead) item.dup = true;
    else kept.push(item);
  }
  return items;
}

/** The week's top N: at most two per source (one per CVE feed), one per story, no status pages. */
function topStories(items, { now = Date.now(), days = 7, limit = 5 } = {}) {
  const picked = [];
  const perSource = new Map();
  const candidates = items
    .filter(item => item.published && item.published > now - days * DAY && item.category !== 'status' && !item.dup && isAi(item))
    .sort((a, b) => b.score - a.score);
  for (const item of candidates) {
    if ((perSource.get(item.sourceId) || 0) >= (item.category === 'advisory' ? 1 : 2)) continue;
    const t = tokens(item.title);
    if (picked.some(p => similar(t, tokens(p.title)))) continue;
    picked.push(item);
    perSource.set(item.sourceId, (perSource.get(item.sourceId) || 0) + 1);
    if (picked.length === limit) break;
  }
  return picked;
}

module.exports = { rankItems, topStories, tokens, similar, baseScore };
