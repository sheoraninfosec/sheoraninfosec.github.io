# AI News Radar build

`radar.html` is a static page. Its data comes from this folder:

- `build.js` fetches every source in `sources.js` and writes `data/radar.json`,
  the crawlable headline list inside `radar.html` and the `sitemap.xml` date.
- `.github/workflows/radar.yml` runs it every 3 hours and commits the result,
  which redeploys GitHub Pages. Run it by hand from the Actions tab
  ("AI News Radar" → "Run workflow").
- `lib/rank.js` scores every item (source weight, CVE severity, AI security
  topics, how many sources cover the story, age). The page uses the scores for
  "This week's top news" and to order each day.
- Search logic lives in `assets/js/radar-search.js` and is shared by the page
  and the build.

Run locally (Node 18+): `node scripts/radar/build.js`, then serve the repo
root, for example `python3 -m http.server`, and open `/radar.html`.

Tests: `node --test scripts/radar/build.test.js`

Source of the app: `apps/ai-news-radar` in the ECC repo (localhost version).
