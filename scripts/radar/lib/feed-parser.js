'use strict';

/**
 * Minimal RSS 2.0 / RSS 1.0 (RDF) / Atom parser. No dependencies.
 * Returns [{ title, link, summary, published }] where published is epoch ms or null.
 */

const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };

function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
    if (code[0] === '#') {
      const num = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      try {
        return String.fromCodePoint(num);
      } catch {
        return match;
      }
    }
    const named = NAMED_ENTITIES[code.toLowerCase()];
    return named === undefined ? match : named;
  });
}

function stripCdata(text) {
  return text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
}

/** Turn an XML/HTML fragment into plain text. */
function toPlainText(fragment) {
  if (!fragment) return '';
  let text = stripCdata(fragment);
  // Escaped HTML inside RSS descriptions: decode once, then strip tags.
  if (/&lt;[a-z/!]/i.test(text)) text = decodeEntities(text);
  text = text
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(text).replace(/\s+/g, ' ').trim();
}

function firstTag(block, names) {
  for (const name of names) {
    const escaped = name.replace(':', '\\:');
    const re = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)</${escaped}>`, 'i');
    const match = block.match(re);
    if (match) return match[1];
  }
  return '';
}

function atomLink(block) {
  const links = block.match(/<link\b[^>]*>/gi) || [];
  let fallback = '';
  for (const tag of links) {
    const href = (tag.match(/\shref\s*=\s*["']([^"']+)["']/i) || [])[1];
    if (!href) continue;
    const rel = (tag.match(/\srel\s*=\s*["']([^"']+)["']/i) || [])[1];
    if (!rel || rel === 'alternate') return href;
    if (!fallback) fallback = href;
  }
  return fallback;
}

function parseDate(value) {
  if (!value) return null;
  const time = Date.parse(toPlainText(value));
  return Number.isNaN(time) ? null : time;
}

function safeUrl(url) {
  const trimmed = decodeEntities(stripCdata(url || '')).trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : '';
}

function parseFeed(xml) {
  if (typeof xml !== 'string' || !xml) return [];
  const isAtom = /<feed[\s>]/i.test(xml) && /<entry[\s>]/i.test(xml);
  const blocks = xml.match(isAtom ? /<entry[\s>][\s\S]*?<\/entry>/gi : /<item[\s>][\s\S]*?<\/item>/gi) || [];

  return blocks.map(block => {
    const title = toPlainText(firstTag(block, ['title']));
    let link = isAtom ? atomLink(block) : firstTag(block, ['link']);
    if (!link && !isAtom) link = atomLink(block);
    if (!link) link = firstTag(block, ['guid']);
    const summary = toPlainText(firstTag(block, ['media:description', 'summary', 'description', 'content:encoded', 'content'])).slice(0, 500);
    const published = parseDate(firstTag(block, ['published', 'pubDate', 'dc:date', 'updated']));
    return { title, link: safeUrl(link), summary, published };
  }).filter(item => item.title && item.link);
}

module.exports = { parseFeed, toPlainText, decodeEntities, safeUrl };
