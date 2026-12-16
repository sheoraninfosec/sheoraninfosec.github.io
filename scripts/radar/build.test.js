'use strict';
// node --test scripts/radar/build.test.js
const test = require('node:test');
const assert = require('node:assert');
const { withToolName, normalize, dedupe, renderSnapshot, renderTop, replaceBetween } = require('./build');
const { rankItems, topStories } = require('./lib/rank');
const { search } = require('../../assets/js/radar-search');
const { parseFeed } = require('./lib/feed-parser');

const now = Date.now();
const src = { id: 'gh-ollama-ollama', name: 'Ollama releases', category: 'release', aiOnly: true };

test('release titles get the tool name once', () => {
  assert.strictEqual(withToolName('v0.4.0', src), 'Ollama v0.4.0');
  assert.strictEqual(withToolName('Ollama v0.4.0', src), 'Ollama v0.4.0');
  assert.strictEqual(withToolName('v1', { ...src, id: 'openai' }), 'v1');
});

test('normalize drops old items and caps summaries', () => {
  const items = normalize([
    { title: 'new', link: 'https://a/1', summary: 'x'.repeat(900), published: now },
    { title: 'old', link: 'https://a/2', summary: '', published: now - 90 * 864e5 }
  ], src, now - 30 * 864e5);
  assert.strictEqual(items.length, 1);
  assert.strictEqual(items[0].summary.length, 280);
  assert.strictEqual(items[0].category, 'release');
});

test('dedupe ignores query strings and trailing slashes', () => {
  assert.strictEqual(dedupe([{ link: 'https://a/b/' }, { link: 'https://a/b?utm=1' }]).length, 1);
});

test('snapshot escapes HTML from feeds', () => {
  const item = { title: '<img src=x onerror=alert(1)> GPT', link: 'https://a/"x', source: 'S&P', category: 'news', aiOnly: true, published: now, score: 3, summary: '<b>x</b>' };
  const html = renderSnapshot([item], now) + renderTop([item]);
  assert.ok(!html.includes('<img') && !html.includes('<b>'));
  assert.ok(html.includes('&lt;img') && html.includes('&quot;x') && html.includes('S&amp;P'));
});

test('replaceBetween needs both markers', () => {
  assert.strictEqual(replaceBetween('a<!--s-->old<!--e-->b', '<!--s-->', '<!--e-->', 'new'), 'a<!--s-->\nnew\n        <!--e-->b');
  assert.throws(() => replaceBetween('nothing', '<!--s-->', '<!--e-->', 'x'));
});

test('parser rejects javascript: links', () => {
  const items = parseFeed('<rss><item><title>t</title><link>javascript:alert(1)</link></item></rss>');
  assert.strictEqual(items.length, 0);
});

test('"AI bugs" finds advisories, not plain releases', () => {
  const items = [
    { title: 'CVE-2026-1: RCE in langchain', summary: '', source: 'GHSA', category: 'advisory', aiOnly: true, published: now },
    { title: 'Ollama v1', summary: 'new models', source: 'Ollama', category: 'release', aiOnly: true, published: now }
  ];
  const r = search(items, { q: 'AI bugs' });
  assert.deepStrictEqual(r.items.map(i => i.category), ['advisory']);
});

const mk = (sourceId, category, title, hoursAgo, extra = {}) => ({ sourceId, source: sourceId, category, title, summary: '', link: `https://x/${sourceId}/${title.length}/${hoursAgo}`, aiOnly: true, published: now - hoursAgo * 36e5, ...extra });

test('ranking favours critical AI CVEs and widely covered stories over release churn', () => {
  const items = [
    mk('gh-ollama-ollama', 'release', 'Ollama v0.5.1-rc2', 1),
    mk('ghsa', 'advisory', '[CRITICAL] CVE-2026-1: RCE in langchain agent tool', 20),
    mk('deepmind', 'release', 'Gemini Titanium frontier cyber defense model launches', 5),
    mk('techmeme', 'news', 'Google unveils Gemini Titanium frontier cyber defense model', 4),
    mk('ars-ai', 'news', 'Gemini Titanium is a frontier cyber defense model from Google', 3)
  ];
  rankItems(items, now);
  const [rc, cve, lead] = items;
  assert.ok(cve.score > rc.score && lead.score > rc.score);
  assert.strictEqual(lead.coverage, 3);
  assert.strictEqual(items.filter(i => i.dup).length, 2, 'two retellings marked as repeats');
  const top = topStories(items, { now });
  assert.strictEqual(top.filter(i => /Titanium/.test(i.title)).length, 1, 'one story appears once in the top list');
  assert.ok(top.length <= 5);
});

test('top stories skip items older than a week and status pages', () => {
  const items = rankItems([mk('openai', 'release', 'Old model launch', 24 * 9), mk('status-openai', 'status', 'Elevated errors on ChatGPT', 1)], now);
  assert.strictEqual(topStories(items, { now }).length, 0);
});
