'use strict';

/**
 * Sources for AI News Radar, taken from the "Fastest AI news and AI security
 * sources" list. Each source has:
 *   id, name, type ('rss' | 'youtube' | 'github-advisories' | 'nvd'),
 *   category ('news' | 'security' | 'advisory' | 'release' | 'research' | 'community' | 'video' | 'status'),
 *   aiOnly: true when everything the source publishes is about AI.
 *   General sources (HN, Techmeme, security news) only count as AI when an
 *   item mentions an AI term.
 */

const rss = (id, name, url, category, aiOnly) => ({ id, name, type: 'rss', url, category, aiOnly });
const yt = (handle, name) => ({
  id: `yt-${handle.toLowerCase()}`,
  name,
  type: 'youtube',
  handle,
  category: 'video',
  aiOnly: !['_JohnHammond', 'LiveOverflow', 'lexfridman', '3blue1brown', 'IBMTechnology'].includes(handle)
});
const gh = (repo, name) => rss(`gh-${repo.replace('/', '-').toLowerCase()}`, `${name} releases`, `https://github.com/${repo}/releases.atom`, 'release', true);

const SOURCES = [
  // Official lab release channels
  rss('openai', 'OpenAI News', 'https://openai.com/news/rss.xml', 'release', true),
  rss('deepmind', 'Google DeepMind Blog', 'https://deepmind.google/blog/rss.xml', 'release', true),
  rss('google-ai', 'Google AI Blog', 'https://blog.google/innovation-and-ai/technology/ai/rss/', 'release', true),
  rss('google-research', 'Google Research Blog', 'https://research.google/blog/rss/', 'research', true),
  rss('mistral', 'Mistral AI News', 'https://mistral.ai/news/rss', 'release', true),
  rss('huggingface', 'Hugging Face Blog', 'https://huggingface.co/blog/feed.xml', 'release', true),
  rss('nvidia', 'NVIDIA Blog', 'https://blogs.nvidia.com/feed/', 'release', false),

  // News pages and blogs
  rss('techmeme', 'Techmeme', 'https://www.techmeme.com/feed.xml', 'news', false),
  rss('hn-front', 'Hacker News front page', 'https://hnrss.org/frontpage', 'community', false),
  rss('hn-llm', 'Hacker News: LLM / AI', 'https://hnrss.org/newest?q=LLM+OR+GPT+OR+Claude+OR+Gemini+OR+%22prompt+injection%22&points=20', 'community', true),
  rss('localllama', 'r/LocalLLaMA', 'https://www.reddit.com/r/LocalLLaMA/.rss', 'community', true),
  rss('simonw', "Simon Willison's Weblog", 'https://simonwillison.net/atom/everything/', 'news', true),
  rss('decoder', 'The Decoder', 'https://the-decoder.com/feed/', 'news', true),
  rss('importai', 'Import AI', 'https://importai.substack.com/feed', 'news', true),
  rss('smol-ainews', 'AINews by smol.ai', 'https://news.smol.ai/rss.xml', 'news', true),
  rss('latent-space', 'Latent Space', 'https://www.latent.space/feed', 'news', true),
  rss('ars-ai', 'Ars Technica AI', 'https://arstechnica.com/ai/feed/', 'news', true),
  rss('verge-ai', 'The Verge AI', 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml', 'news', true),

  // AI security
  rss('embracethered', 'Embrace The Red', 'https://embracethered.com/blog/index.xml', 'security', true),
  rss('simonw-pi', 'Simon Willison: prompt injection', 'https://simonwillison.net/tags/prompt-injection.atom', 'security', true),
  rss('schneier', 'Schneier on Security', 'https://www.schneier.com/feed/atom/', 'security', false),
  rss('thehackernews', 'The Hacker News', 'https://feeds.feedburner.com/TheHackersNews', 'security', false),
  rss('securityweek', 'SecurityWeek', 'https://www.securityweek.com/feed/', 'security', false),
  rss('arxiv-cr', 'arXiv cs.CR', 'https://rss.arxiv.org/rss/cs.CR', 'research', false),
  rss('arxiv-ai', 'arXiv cs.AI', 'https://rss.arxiv.org/rss/cs.AI', 'research', true),
  { id: 'ghsa', name: 'GitHub Advisories (AI packages)', type: 'github-advisories', category: 'advisory', aiOnly: true },
  { id: 'nvd', name: 'NVD CVEs (LLM, prompt injection, MCP)', type: 'nvd', category: 'advisory', aiOnly: true },

  // Status pages
  rss('status-openai', 'OpenAI status', 'https://status.openai.com/history.rss', 'status', true),
  rss('status-claude', 'Claude status', 'https://status.claude.com/history.rss', 'status', true),

  // Tool releases (security fixes often ship here first)
  gh('ollama/ollama', 'Ollama'),
  gh('vllm-project/vllm', 'vLLM'),
  gh('langchain-ai/langchain', 'LangChain'),
  gh('run-llama/llama_index', 'LlamaIndex'),
  gh('huggingface/transformers', 'Transformers'),
  gh('anthropics/claude-code', 'Claude Code'),
  gh('openai/codex', 'OpenAI Codex CLI'),
  gh('modelcontextprotocol/python-sdk', 'MCP Python SDK'),
  gh('modelcontextprotocol/typescript-sdk', 'MCP TypeScript SDK'),

  // YouTube (channel IDs are resolved from the @handle on first run)
  yt('aiexplained-official', 'AI Explained'),
  yt('matthew_berman', 'Matthew Berman'),
  yt('WesRoth', 'Wes Roth'),
  yt('mreflow', 'Matt Wolfe'),
  yt('Fireship', 'Fireship'),
  yt('bycloudAI', 'bycloud'),
  yt('samwitteveenai', 'Sam Witteveen'),
  yt('engineerprompt', 'Prompt Engineering'),
  yt('TwoMinutePapers', 'Two Minute Papers'),
  yt('YannicKilcher', 'Yannic Kilcher'),
  yt('AndrejKarpathy', 'Andrej Karpathy'),
  yt('DwarkeshPatel', 'Dwarkesh Patel'),
  yt('LatentSpacePod', 'Latent Space (YouTube)'),
  yt('aiDotEngineer', 'AI Engineer'),
  yt('MachineLearningStreetTalk', 'Machine Learning Street Talk'),
  yt('lexfridman', 'Lex Fridman'),
  yt('IBMTechnology', 'IBM Technology'),
  yt('3blue1brown', '3Blue1Brown'),
  yt('_JohnHammond', 'John Hammond'),
  yt('LiveOverflow', 'LiveOverflow')
];

/** Sources from the list that this version cannot read, shown on the page. */
const SKIPPED = [
  { name: 'X accounts (50 people and lab accounts)', reason: 'X has no free read API; needs a paid X API key' },
  { name: 'Anthropic news and research', reason: 'No official RSS feed' },
  { name: 'Meta AI, xAI, Microsoft AI blogs', reason: 'No RSS feed' },
  { name: 'DeepSeek, Qwen', reason: 'Announce on X only' },
  { name: 'TestingCatalog', reason: 'X only' },
  { name: 'TLDR AI, The Rundown, Unsupervised Learning', reason: 'Email newsletters only' },
  { name: 'Anthropic Red Team, huntr, OWASP GenAI, MITRE ATLAS, incident trackers', reason: 'Websites without feeds' }
];

module.exports = { SOURCES, SKIPPED };
