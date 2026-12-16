'use strict';

const fs = require('fs');
const path = require('path');
const { parseFeed } = require('./feed-parser');
const { AI_RE } = require('../../../assets/js/radar-search');

const UA_READER = 'ai-news-radar/0.1 (RSS reader; +https://sheoraninfosec.github.io/radar.html)';
const UA_BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const TIMEOUT_MS = 20000;
const MAX_BYTES = 8 * 1024 * 1024;

async function httpGet(url, { headers = {}, json = false } = {}) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA_READER, Accept: json ? 'application/json' : '*/*', ...headers },
    redirect: 'follow',
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new Error('Response too large');
  return json ? JSON.parse(text) : text;
}

// ---------- YouTube ----------

const ytCacheFile = path.join(__dirname, '..', '..', '..', 'data', 'radar-youtube-ids.json');
let ytCache = null;

function loadYtCache() {
  if (ytCache) return ytCache;
  try {
    ytCache = JSON.parse(fs.readFileSync(ytCacheFile, 'utf8'));
  } catch {
    ytCache = {};
  }
  return ytCache;
}

function saveYtCache() {
  try {
    fs.mkdirSync(path.dirname(ytCacheFile), { recursive: true });
    fs.writeFileSync(ytCacheFile, JSON.stringify(ytCache, null, 2));
  } catch (err) {
    console.error(`[ai-news-radar] could not save YouTube id cache: ${err.message}`);
  }
}

function extractChannelId(html) {
  const patterns = [
    /channel_id=(UC[\w-]{22})/,
    /<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/,
    /"externalId":"(UC[\w-]{22})"/,
    /"channelId":"(UC[\w-]{22})"/
  ];
  for (const re of patterns) {
    const match = html.match(re);
    if (match) return match[1];
  }
  return null;
}

async function resolveYoutubeId(handle) {
  const cache = loadYtCache();
  if (cache[handle]) return cache[handle];
  const html = await httpGet(`https://www.youtube.com/@${encodeURIComponent(handle)}`, {
    headers: { 'User-Agent': UA_BROWSER, Cookie: 'CONSENT=YES+1; SOCS=CAI', 'Accept-Language': 'en-US,en;q=0.9' }
  });
  const id = extractChannelId(html);
  if (!id) throw new Error('Could not find channel id on the channel page');
  cache[handle] = id;
  saveYtCache();
  return id;
}

// ---------- GitHub Advisories ----------

const AI_PACKAGES = [
  'langchain', 'llama-index', 'llama_index', 'llamaindex', 'vllm', 'ollama', 'transformers', 'torch', 'pytorch', 'gradio',
  'openai', 'anthropic', 'modelcontextprotocol', 'mcp', 'litellm', 'mlflow', 'huggingface', 'sentence-transformers', 'chromadb',
  'keras', 'tensorflow', 'onnx', 'lmdeploy', 'text-generation', 'llama-cpp', 'llama.cpp', 'open-webui', 'langflow', 'comfyui',
  'autogen', 'crewai', 'haystack', 'semantic-kernel', 'dify', 'flowise', 'anything-llm', 'localai', 'sglang', 'triton',
  'deepspeed', 'safetensors', 'tokenizers', 'diffusers', 'accelerate', 'pandasai', 'guidance', 'instructor', 'ai', '@ai-sdk', 'ragflow', 'n8n'
];

function isAiPackage(name) {
  const lower = String(name || '').toLowerCase();
  if (/(^|[^a-z])mcp([^a-z]|$)/.test(lower) || lower.includes('mcp-server')) return true;
  return AI_PACKAGES.some(pkg => lower === pkg || lower.startsWith(`${pkg}-`) || lower.startsWith(`${pkg}_`) || lower.startsWith(`@${pkg}/`) || lower.startsWith(`${pkg}/`) || lower.endsWith(`/${pkg}`) || (pkg.length > 5 && lower.includes(pkg)));
}

async function fetchGithubAdvisories() {
  const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const list = await httpGet('https://api.github.com/advisories?per_page=100&sort=published&direction=desc', { headers, json: true });
  return list
    .filter(adv => {
      const pkgs = (adv.vulnerabilities || []).map(v => v.package && v.package.name);
      return pkgs.some(isAiPackage) || AI_RE.test(adv.summary || '');
    })
    .map(adv => {
      const pkgs = [...new Set((adv.vulnerabilities || []).map(v => v.package && `${v.package.ecosystem}:${v.package.name}`).filter(Boolean))];
      const id = adv.cve_id || adv.ghsa_id;
      return {
        title: `[${(adv.severity || 'unknown').toUpperCase()}] ${id}: ${adv.summary}`,
        link: adv.html_url,
        summary: `Packages: ${pkgs.join(', ') || 'n/a'}. ${(adv.description || '').replace(/\s+/g, ' ').slice(0, 400)}`,
        published: Date.parse(adv.published_at) || null
      };
    });
}

// ---------- NVD ----------

const NVD_QUERIES = ['LLM', 'large language model', 'prompt injection', 'Model Context Protocol', 'AI agent'];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function fetchNvd() {
  const end = new Date();
  const start = new Date(end.getTime() - 30 * 24 * 3600 * 1000);
  const fmt = d => d.toISOString().replace('Z', '');
  const items = [];
  const errors = [];
  for (const [i, query] of NVD_QUERIES.entries()) {
    if (i > 0) await sleep(1500);
    const url = `https://services.nvd.nist.gov/rest/json/cves/2.0?keywordSearch=${encodeURIComponent(query)}&pubStartDate=${fmt(start)}&pubEndDate=${fmt(end)}&resultsPerPage=200`;
    try {
      const data = await httpGet(url, { json: true });
      for (const { cve } of data.vulnerabilities || []) {
        const desc = ((cve.descriptions || []).find(d => d.lang === 'en') || {}).value || '';
        const metric = cve.metrics && (cve.metrics.cvssMetricV31 || cve.metrics.cvssMetricV40 || cve.metrics.cvssMetricV30 || [])[0];
        const severity = metric ? (metric.cvssData.baseSeverity || metric.baseSeverity || '') : '';
        items.push({
          title: `${severity ? `[${severity}] ` : ''}${cve.id}: ${desc.slice(0, 140)}${desc.length > 140 ? '…' : ''}`,
          link: `https://nvd.nist.gov/vuln/detail/${cve.id}`,
          summary: desc.slice(0, 500),
          published: Date.parse(`${cve.published}Z`) || Date.parse(cve.published) || null
        });
      }
    } catch (err) {
      errors.push(`${query}: ${err.message}`);
    }
  }
  if (!items.length && errors.length) throw new Error(errors.join('; '));
  return items;
}

// ---------- Dispatcher ----------

async function fetchSource(source) {
  switch (source.type) {
    case 'rss': {
      const headers = source.id === 'localllama' ? { 'User-Agent': UA_BROWSER } : {};
      return parseFeed(await httpGet(source.url, { headers }));
    }
    case 'youtube': {
      const id = await resolveYoutubeId(source.handle);
      return parseFeed(await httpGet(`https://www.youtube.com/feeds/videos.xml?channel_id=${id}`));
    }
    case 'github-advisories':
      return fetchGithubAdvisories();
    case 'nvd':
      return fetchNvd();
    default:
      throw new Error(`Unknown source type ${source.type}`);
  }
}

module.exports = { fetchSource, isAiPackage, extractChannelId };
