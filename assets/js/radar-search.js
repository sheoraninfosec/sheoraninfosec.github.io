/* AI News Radar search. Shared by the browser page (window.RadarSearch)
   and the Node build script (require). No dependencies. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RadarSearch = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  /**
   * Query matching for AI News Radar.
   *
   * A query is split into words. Filler words ("news", "latest") are dropped.
   * Some words stand for a topic and match a whole family of terms:
   *   "ai"   -> the item is about AI (AI-only source, or mentions an AI term)
   *   "bugs" -> vulnerabilities, CVEs, jailbreaks, prompt injection, exploits
   *   "release" / "features" -> launches, new versions, models
   * Every remaining word must appear in the title, summary or source name.
   * "Quoted phrases" are matched as a whole.
   */

  const AI_RE = /\b(ai|a\.i\.|artificial intelligence|llms?|gpt[-\w.]*|chatgpt|claude|gemini|anthropic|openai|deepmind|mistral|llama|grok|copilot|deepseek|qwen|machine learning|ml|neural|transformers?|diffusion|(?<!user[- ])agents?|agentic|mcp|model context protocol|prompt|rag|embeddings?|fine-?tun\w*|inference|hugging ?face|ollama|vllm|langchain|chatbot|genai|generative|foundation models?|reasoning models?|o\d|sora|codex)\b/i;

  const SECURITY_RE = /\b(vuln\w*|cve-\d{4}-\d+|cves?|exploit\w*|bugs?|security|secure|attack\w*|jailbreak\w*|prompt injection|injection|exfiltrat\w*|rce|xss|ssrf|malware|backdoor\w*|poison\w*|red team\w*|adversarial|leak\w*|breach\w*|patch\w*|advisor\w*|zero-?day|0-?day|bypass\w*|hijack\w*|phishing|ransomware|sandbox escape|privilege escalation)\b/i;

  const RELEASE_RE = /\b(launch\w*|releas\w*|introduc\w*|announc\w*|available|ships?|shipped|new model|preview|beta|v\d+(\.\d+)+|update\w*|features?|rolls? out|rolling out|now in|api)\b/i;

  const STOPWORDS = new Set(['news', 'latest', 'new', 'recent', 'today', 'all', 'the', 'a', 'an', 'and', 'or', 'of', 'in', 'on', 'for', 'about', 'related', 'stuff', 'everything', 'info', 'things']);

  const TOPICS = {
    ai: 'ai', 'a.i.': 'ai', 'a.i': 'ai', artificial: 'ai', intelligence: 'ai',
    bug: 'security', bugs: 'security', vuln: 'security', vulns: 'security', vulnerability: 'security', vulnerabilities: 'security',
    security: 'security', exploit: 'security', exploits: 'security', cve: 'security', cves: 'security', advisory: 'security', advisories: 'security', hacks: 'security', hack: 'security',
    release: 'release', releases: 'release', launch: 'release', launches: 'release', feature: 'release', features: 'release', update: 'release', updates: 'release', model: 'release', models: 'release'
  };

  function parseQuery(query) {
    const phrases = [];
    const rest = String(query || '').toLowerCase().replace(/"([^"]+)"/g, (_, phrase) => {
      phrases.push(phrase.trim());
      return ' ';
    });
    const topics = new Set();
    const terms = [...phrases];
    for (const word of rest.split(/[\s,]+/).map(w => w.replace(/^[^\w.]+|[^\w.]+$/g, '')).filter(Boolean)) {
      if (STOPWORDS.has(word)) continue;
      if (TOPICS[word]) {
        // "updates" alone is filler; it only narrows when nothing else is asked.
        topics.add(TOPICS[word]);
        continue;
      }
      terms.push(word);
    }
    // "AI updates" means "everything about AI", not "AI release notes".
    if (topics.has('release') && /\bupdates?\b/.test(rest) && !/\b(release|launch|feature|model)/.test(rest)) {
      topics.delete('release');
    }
    return { topics: [...topics], terms };
  }

  function itemText(item) {
    return `${item.title} ${item.summary} ${item.source}`;
  }

  function isAi(item) {
    return item.aiOnly || AI_RE.test(`${item.title} ${item.summary}`);
  }

  function matchesTopic(item, topic) {
    const text = itemText(item);
    if (topic === 'ai') return isAi(item);
    if (topic === 'security') return item.category === 'advisory' || item.category === 'security' || SECURITY_RE.test(text);
    if (topic === 'release') return item.category === 'release' || RELEASE_RE.test(item.title);
    return true;
  }

  function matchesTerm(item, term) {
    const text = itemText(item).toLowerCase();
    if (term.length <= 3 && /^\w+$/.test(term)) {
      return new RegExp(`\\b${term}\\b`, 'i').test(text);
    }
    return text.includes(term);
  }

  /**
   * @param {Array} items  normalized items {title, summary, link, source, category, aiOnly, published}
   * @param {object} opts  { q, category, sinceMs, limit }
   */
  function search(items, opts = {}) {
    const { q = '', category = '', sinceMs = 0, limit = 300 } = opts;
    const { topics, terms } = parseQuery(q);
    const results = items.filter(item => {
      if (category && item.category !== category) return false;
      if (sinceMs && (item.published || 0) < sinceMs) return false;
      if (!topics.every(topic => matchesTopic(item, topic))) return false;
      return terms.every(term => matchesTerm(item, term));
    });
    results.sort((a, b) => (b.published || 0) - (a.published || 0));
    return { topics, terms, total: results.length, items: results.slice(0, limit) };
  }

  return { search, parseQuery, isAi, matchesTopic, AI_RE, SECURITY_RE };
});
