// AI News Radar page: loads data/radar.json (built every 3 hours by
// .github/workflows/radar.yml) and searches it in the browser.
(function () {
  "use strict";

  const $ = id => document.getElementById(id);
  const { search } = window.RadarSearch;

  const SUGGEST = ["AI bugs", "prompt injection", "jailbreak", "model releases", "MCP", "agents", "Claude", "OpenAI", "Gemini", "open-weight", "red team"];
  const CATS = [
    ["", "All"], ["security", "Security"], ["advisory", "CVEs"], ["release", "Releases"], ["news", "News"],
    ["research", "Research"], ["community", "HN & Reddit"], ["video", "YouTube"], ["status", "Status"]
  ];
  const CAT_LABEL = { news: "News", release: "Release", security: "Security", advisory: "Advisory", research: "Research", community: "Community", video: "Video", status: "Status" };
  const PAGE = 60;
  const HOUR = 3600 * 1000;

  const state = { items: [], q: "", category: "", hours: 720, shown: PAGE, data: null };

  const store = {
    get: k => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch {} }
  };
  const lastVisit = Number(store.get("radar:lastVisit")) || 0;

  function el(tag, attrs, text) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, v);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  const safeHref = url => (/^https?:\/\//i.test(url) ? url : "#");

  function ago(ms) {
    if (!ms) return "date unknown";
    const s = Math.max(0, (Date.now() - ms) / 1000);
    if (s < 60) return "just now";
    if (s < 3600) return Math.floor(s / 60) + "m ago";
    if (s < 86400) return Math.floor(s / 3600) + "h ago";
    return Math.floor(s / 86400) + "d ago";
  }

  const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "short" });

  function dayLabel(ms) {
    if (!ms) return "Date unknown";
    const d = new Date(ms);
    const today = new Date();
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
    if (ms >= start) return "Today";
    if (ms >= start - 24 * HOUR) return "Yesterday";
    return dayFmt.format(d);
  }

  // "[HIGH] CVE-2026-1234: ..." -> severity pill + cleaner title
  function splitSeverity(title) {
    const m = /^\[(CRITICAL|HIGH|MEDIUM|MODERATE|LOW|UNKNOWN)\]\s*/i.exec(title);
    if (!m) return { sev: "", title };
    const sev = m[1].toUpperCase() === "MODERATE" ? "MEDIUM" : m[1].toUpperCase();
    return { sev: sev === "UNKNOWN" ? "" : sev, title: title.slice(m[0].length) };
  }

  // ---------- URL state ----------
  function readUrl() {
    const p = new URLSearchParams(location.search);
    state.q = (p.get("q") || "").slice(0, 200);
    state.category = CATS.some(([id]) => id === p.get("type")) ? p.get("type") : "";
    const h = Number(p.get("range"));
    state.hours = [24, 72, 168, 720].includes(h) ? h : 720;
    $("radar-q").value = state.q;
  }

  function writeUrl() {
    const p = new URLSearchParams();
    if (state.q) p.set("q", state.q);
    if (state.category) p.set("type", state.category);
    if (state.hours !== 720) p.set("range", String(state.hours));
    const qs = p.toString();
    history.replaceState(null, "", location.pathname + (qs ? "?" + qs + "#search" : ""));
  }

  // ---------- rendering ----------
  function renderItem(item) {
    const li = el("li", { class: "r-item" });
    li.appendChild(el("span", { class: "r-time" }, item.published ? timeFmt.format(new Date(item.published)) : ""));
    const body = el("div", { class: "r-body" });
    const line = el("div", { class: "r-line" });
    line.appendChild(el("span", { class: "r-cat", "data-cat": item.category }, CAT_LABEL[item.category] || item.category));
    const { sev, title } = splitSeverity(item.title);
    if (sev) line.appendChild(el("span", { class: "r-sev", "data-sev": sev }, sev));
    line.appendChild(el("span", {}, item.source));
    const time = el("time", { datetime: item.published ? new Date(item.published).toISOString() : "" }, ago(item.published));
    if (item.published) time.title = new Date(item.published).toLocaleString();
    line.appendChild(time);
    if (lastVisit && item.published > lastVisit) line.appendChild(el("span", { class: "r-new" }, "NEW"));
    body.appendChild(line);
    body.appendChild(el("a", { class: "r-title", href: safeHref(item.link), target: "_blank", rel: "noopener noreferrer nofollow" }, title));
    if (item.summary && item.summary !== item.title) body.appendChild(el("p", { class: "r-sum" }, item.summary));
    li.appendChild(body);
    return li;
  }

  function renderResults(items) {
    const root = $("radar-results");
    root.replaceChildren();
    if (!items.length) {
      const empty = el("div", { class: "r-empty" });
      empty.appendChild(document.createTextNode("Nothing matches in this time range. "));
      const wider = el("button", { type: "button" }, state.hours < 720 ? "Search the last 30 days" : "Clear the search");
      wider.addEventListener("click", () => {
        if (state.hours < 720) state.hours = 720;
        else { state.q = ""; state.category = ""; $("radar-q").value = ""; }
        update();
      });
      empty.appendChild(wider);
      root.appendChild(empty);
      $("radar-more").hidden = true;
      return;
    }
    let group = null;
    let label = null;
    for (const item of items.slice(0, state.shown)) {
      const next = dayLabel(item.published);
      if (next !== label) {
        label = next;
        const section = el("div", { class: "r-day" });
        const head = el("div", { class: "r-day-head" });
        head.appendChild(el("h3", {}, label));
        section.appendChild(head);
        group = el("ol", { class: "r-day-list" });
        section.appendChild(group);
        root.appendChild(section);
      }
      group.appendChild(renderItem(item));
    }
    const left = items.length - state.shown;
    $("radar-more").hidden = left <= 0;
    $("radar-more").textContent = "Show " + Math.min(left, PAGE) + " more";
  }

  function renderCats(counts) {
    const root = $("radar-cats");
    root.replaceChildren();
    for (const [id, label] of CATS) {
      const n = id ? counts[id] || 0 : counts.all;
      const btn = el("button", { type: "button", "aria-pressed": String(state.category === id) });
      if (id) { btn.dataset.cat = id; btn.appendChild(el("span", { class: "sw" })); }
      btn.appendChild(document.createTextNode(label));
      btn.appendChild(el("span", { class: "n" }, String(n)));
      if (!n && state.category !== id) btn.disabled = true;
      btn.addEventListener("click", () => { state.category = id; update(); });
      root.appendChild(btn);
    }
  }

  function renderRange() {
    document.querySelectorAll("#radar-range button").forEach(b => b.setAttribute("aria-pressed", String(Number(b.dataset.hours) === state.hours)));
  }

  function renderSuggest() {
    document.querySelectorAll("#radar-suggest button").forEach(b => b.setAttribute("aria-pressed", String(b.textContent.toLowerCase() === state.q.toLowerCase())));
  }

  function update() {
    state.shown = PAGE;
    writeUrl();
    const active = Boolean(state.q || state.category);
    $("radar-search-results").hidden = !active;
    renderSuggest();
    if (!active) return;
    renderRange();
    renderSuggest();
    const sinceMs = Date.now() - state.hours * HOUR;
    const all = search(state.items, { q: state.q, sinceMs, limit: Infinity });
    const counts = { all: all.total };
    for (const item of all.items) counts[item.category] = (counts[item.category] || 0) + 1;
    renderCats(counts);
    const results = state.category ? all.items.filter(item => item.category === state.category) : all.items;
    state.results = results;

    const rangeLabel = { 24: "24 hours", 72: "3 days", 168: "7 days", 720: "30 days" }[state.hours];
    $("radar-count").textContent = results.length + " result" + (results.length === 1 ? "" : "s") + " · last " + rangeLabel;
    const understood = [];
    if (all.topics.length) understood.push("topics: " + all.topics.join(", "));
    if (all.terms.length) understood.push("words: " + all.terms.join(", "));
    $("radar-understood").textContent = understood.join(" · ");
    renderResults(results);
  }

  function renderUpdated(data) {
    const stamp = document.querySelector("[data-radar-updated]");
    if (stamp && data.generatedAt) {
      stamp.dateTime = new Date(data.generatedAt).toISOString();
      stamp.textContent = ago(data.generatedAt);
      stamp.title = new Date(data.generatedAt).toLocaleString();
    }
  }

  // ---------- briefing: top 5 of the week, then day by day ----------
  const DAY_SHOW = { 0: 5, 1: 4 }; // today 5, yesterday 4, older days 5
  const byScore = (a, b) => (b.score || 0) - (a.score || 0) || (b.published || 0) - (a.published || 0);
  // Day lists skip repeats, status pages and low-signal items (most arXiv cs.AI papers); search still finds them.
  const briefable = item => item.published && item.category !== "status" && !item.dup && (item.score === undefined || item.score >= 1) && window.RadarSearch.isAi(item);

  function metaLine(item, lead) {
    const line = el("div", { class: "r-line" });
    if (lead) line.appendChild(lead);
    line.appendChild(el("span", { class: "r-cat", "data-cat": item.category }, CAT_LABEL[item.category] || item.category));
    const { sev } = splitSeverity(item.title);
    if (sev) line.appendChild(el("span", { class: "r-sev", "data-sev": sev }, sev));
    line.appendChild(el("span", {}, item.source));
    if (item.coverage > 1) line.appendChild(el("span", { class: "r-cov", title: "Covered by " + item.coverage + " sources" }, item.coverage + " sources"));
    if (lastVisit && item.published > lastVisit) line.appendChild(el("span", { class: "r-new" }, "NEW"));
    return line;
  }

  function titleLink(item) {
    return el("a", { class: "r-title", href: safeHref(item.link), target: "_blank", rel: "noopener noreferrer nofollow" }, splitSeverity(item.title).title);
  }

  function renderTop() {
    const byLink = new Map(state.items.map(i => [i.link, i]));
    let top = (state.data.top || []).map(link => byLink.get(link)).filter(Boolean);
    if (!top.length) top = state.items.filter(i => briefable(i) && i.published > Date.now() - 7 * 24 * HOUR).sort(byScore).slice(0, 5);
    if (!top.length) return;
    const list = $("radar-top");
    list.replaceChildren();
    top.forEach((item, i) => {
      const li = el("li", { class: "top-item" + (i < 2 ? " big" : "") });
      li.appendChild(el("span", { class: "num" }, String(i + 1)));
      const card = el("div", { class: "top-card" });
      card.appendChild(metaLine(item, el("time", { datetime: new Date(item.published).toISOString() }, ago(item.published))));
      card.appendChild(titleLink(item));
      if (i < 2 && item.summary && item.summary !== item.title) card.appendChild(el("p", { class: "r-sum" }, item.summary));
      li.appendChild(card);
      list.appendChild(li);
    });
  }

  function dayItem(item, n) {
    const li = el("li", { class: "day-item" });
    li.appendChild(el("span", { class: "num" }, String(n)));
    const body = el("div", { class: "day-body" });
    const time = el("time", { datetime: new Date(item.published).toISOString(), title: new Date(item.published).toLocaleString() }, timeFmt.format(new Date(item.published)));
    body.appendChild(metaLine(item, time));
    body.appendChild(titleLink(item));
    li.appendChild(body);
    return li;
  }

  function dayList(items, show) {
    const frag = document.createDocumentFragment();
    const list = el("ol", { class: "day-list" });
    items.slice(0, show).forEach((item, i) => list.appendChild(dayItem(item, i + 1)));
    frag.appendChild(list);
    if (items.length > show) {
      const more = el("button", { type: "button", class: "btn day-more", "aria-expanded": "false" });
      const setLabel = open => {
        more.replaceChildren(el("span", { class: "chev", "aria-hidden": "true" }, "⌄"), document.createTextNode(open ? " Show top " + show + " only" : " Open " + (items.length - show) + " more"));
      };
      setLabel(false);
      more.addEventListener("click", () => {
        const open = more.getAttribute("aria-expanded") !== "true";
        more.setAttribute("aria-expanded", String(open));
        list.replaceChildren();
        (open ? items : items.slice(0, show)).forEach((item, i) => list.appendChild(dayItem(item, i + 1)));
        setLabel(open);
        if (!open) list.scrollIntoView({ block: "nearest" });
      });
      frag.appendChild(more);
    }
    return frag;
  }

  function renderDays() {
    const today = new Date();
    const start0 = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
    const dayStart = k => new Date(today.getFullYear(), today.getMonth(), today.getDate() - k).getTime();
    const days = [];
    for (let k = 0; k < 7; k++) {
      const from = dayStart(k);
      const to = k === 0 ? Infinity : dayStart(k - 1);
      const items = state.items.filter(i => briefable(i) && i.published >= from && i.published < to).sort(byScore);
      days.push({ k, from, items });
    }
    if (!days.some(d => d.items.length)) return;
    const root = $("radar-days");
    root.replaceChildren();

    for (const d of days.slice(0, 2)) {
      const row = el("div", { class: "brief-row" });
      const label = el("h2", { class: "brief-label" }, d.k === 0 ? "Today" : "Yesterday");
      const box = el("div", { class: "brief-box", id: "radar-day-" + d.k });
      const toggle = el("button", { type: "button", class: "toggle", "aria-expanded": "true", "aria-controls": box.id }, d.items.length + " items ⌃");
      toggle.addEventListener("click", () => {
        const open = toggle.getAttribute("aria-expanded") !== "true";
        toggle.setAttribute("aria-expanded", String(open));
        box.classList.toggle("closed", !open);
        toggle.textContent = d.items.length + " items " + (open ? "⌃" : "⌄");
      });
      label.appendChild(toggle);
      row.appendChild(label);
      if (d.items.length) box.appendChild(dayList(d.items, DAY_SHOW[d.k]));
      else box.appendChild(el("p", { class: "closed-note", style: "display:block;padding:10px 0" }, d.k === 0 ? "Nothing new yet today. Check yesterday below." : "Nothing on this day."));
      box.appendChild(el("p", { class: "closed-note" }, "Hidden. Tap \u201c" + d.items.length + " items\u201d to open."));
      row.appendChild(box);
      root.appendChild(row);
    }

    const older = days.slice(2).filter(d => d.items.length);
    if (older.length) {
      const row = el("div", { class: "brief-row" });
      row.appendChild(el("h2", { class: "brief-label" }, "Earlier this week"));
      const wrap = el("div", { class: "earlier" });
      for (const d of older) {
        const det = el("details");
        const sum = el("summary");
        sum.appendChild(el("span", {}, dayFmt.format(new Date(d.from))));
        sum.appendChild(el("span", { class: "mono" }, d.items.length + " items"));
        det.appendChild(sum);
        det.appendChild(dayList(d.items, 5));
        wrap.appendChild(det);
      }
      row.appendChild(wrap);
      root.appendChild(row);
    }
  }

  function renderSources(data) {
    const root = $("radar-sources");
    root.replaceChildren();
    const byCat = {};
    for (const s of data.sources) (byCat[s.category] = byCat[s.category] || []).push(s);
    for (const [id, label] of CATS.slice(1)) {
      if (!byCat[id]) continue;
      const head = el("h4", { "data-cat": id });
      head.appendChild(el("span", { class: "sw" }));
      head.appendChild(document.createTextNode(label));
      root.appendChild(head);
      const ul = el("ul");
      for (const s of byCat[id]) {
        const li = el("li", s.ok ? {} : { class: "down" }, s.name);
        li.title = s.ok ? s.count + " items" : "Down on the last run" + (s.count ? ", showing " + s.count + " earlier items" : "");
        ul.appendChild(li);
      }
      root.appendChild(ul);
    }
    if (data.skipped && data.skipped.length) {
      root.appendChild(el("h4", {}, "Not covered yet"));
      const ul = el("ul", { class: "skipped" });
      for (const s of data.skipped) { const li = el("li", {}, s.name); li.title = s.reason; ul.appendChild(li); }
      root.appendChild(ul);
    }
    $("radar-sources-label").textContent = "Sources · " + data.okSources + " of " + data.totalSources + " live on the last run";
  }

  // ---------- wiring ----------
  for (const label of SUGGEST) {
    const b = el("button", { type: "button" }, label);
    b.addEventListener("click", () => {
      state.q = state.q.toLowerCase() === label.toLowerCase() ? "" : label;
      $("radar-q").value = state.q;
      update();
    });
    $("radar-suggest").appendChild(b);
  }

  let typing = null;
  $("radar-q").addEventListener("input", () => {
    clearTimeout(typing);
    typing = setTimeout(() => { state.q = $("radar-q").value.trim().slice(0, 200); update(); }, 180);
  });
  $("radar-form").addEventListener("submit", e => {
    e.preventDefault();
    clearTimeout(typing);
    state.q = $("radar-q").value.trim().slice(0, 200);
    update();
    if (state.q) $("radar-search-results").scrollIntoView({ behavior: "smooth", block: "start" });
  });
  document.querySelectorAll("#radar-range button").forEach(b => b.addEventListener("click", () => { state.hours = Number(b.dataset.hours); update(); }));
  $("radar-more").addEventListener("click", () => { state.shown += PAGE; renderResults(state.results); });
  document.addEventListener("keydown", e => {
    if (e.key === "/" && !/^(input|textarea|select)$/i.test(document.activeElement.tagName)) { e.preventDefault(); $("radar-q").focus(); }
  });

  readUrl();
  renderRange();

  fetch("data/radar.json", { cache: "no-cache" })
    .then(res => { if (!res.ok) throw new Error("HTTP " + res.status); return res.json(); })
    .then(data => {
      state.data = data;
      state.items = data.items || [];
      renderUpdated(data);
      renderTop();
      renderDays();
      renderSources(data);
      update();
      store.set("radar:lastVisit", String(Date.now()));
    })
    .catch(() => {
      $("radar-count").textContent = "Latest AI headlines (live search could not load; showing the last snapshot)";
    });
})();
