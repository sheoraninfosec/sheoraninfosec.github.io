/* AI red teaming roadmap: click a topic to open the side panel. Done ticks live in this browser only. */
(function () {
  const panel = document.querySelector(".rm-panel");
  if (!panel) return;
  const backdrop = document.querySelector(".rm-backdrop");
  const body = panel.querySelector("[data-rm-body]");
  const stagePill = panel.querySelector("[data-rm-stage]");
  const toggle = panel.querySelector("[data-rm-toggle]");
  const toggleLabel = panel.querySelector("[data-rm-toggle-label]");
  const prevBtn = panel.querySelector("[data-rm-prev]");
  const nextBtn = panel.querySelector("[data-rm-next]");
  const nodes = Array.from(document.querySelectorAll(".rm-node"));
  const order = nodes.map(n => n.dataset.topic);
  const KEY = "rm-done";
  let current = null, lastFocus = null;

  let done = new Set();
  try { done = new Set(JSON.parse(localStorage.getItem(KEY) || "[]")); } catch (e) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify([...done])); } catch (e) {} };

  function paint() {
    nodes.forEach(n => n.classList.toggle("is-done", done.has(n.dataset.topic)));
    const count = order.filter(id => done.has(id)).length;
    document.querySelectorAll("[data-rm-done]").forEach(el => el.textContent = count);
    const reset = document.querySelector("[data-rm-reset]");
    if (reset) reset.hidden = count === 0;
    if (current) {
      const on = done.has(current);
      toggle.setAttribute("aria-pressed", on);
      toggle.classList.toggle("is-done", on);
      toggleLabel.textContent = on ? "Done" : "Mark done";
    }
  }

  function open(id, push) {
    const src = document.getElementById("topic-" + id);
    if (!src) return;
    if (!current) lastFocus = document.activeElement;
    current = id;
    body.innerHTML = src.innerHTML;
    stagePill.textContent = src.dataset.stage;
    const i = order.indexOf(id);
    prevBtn.disabled = i <= 0;
    nextBtn.disabled = i >= order.length - 1;
    nodes.forEach(n => n.classList.toggle("is-active", n.dataset.topic === id));
    panel.classList.add("open");
    panel.setAttribute("aria-hidden", "false");
    backdrop.hidden = false;
    requestAnimationFrame(() => backdrop.classList.add("open"));
    document.documentElement.classList.add("rm-lock");
    body.scrollTop = 0;
    paint();
    if (push !== false) history.replaceState(null, "", "#" + id);
    panel.focus({ preventScroll: true });
  }

  function close() {
    if (!current) return;
    current = null;
    panel.classList.remove("open");
    panel.setAttribute("aria-hidden", "true");
    backdrop.classList.remove("open");
    setTimeout(() => { if (!current) backdrop.hidden = true; }, 250);
    document.documentElement.classList.remove("rm-lock");
    nodes.forEach(n => n.classList.remove("is-active"));
    history.replaceState(null, "", location.pathname + location.search);
    if (lastFocus) lastFocus.focus({ preventScroll: true });
  }

  nodes.forEach(n => n.addEventListener("click", ev => { ev.preventDefault(); open(n.dataset.topic); }));
  document.querySelectorAll("[data-rm-close]").forEach(b => b.addEventListener("click", close));
  toggle.addEventListener("click", () => {
    if (!current) return;
    done.has(current) ? done.delete(current) : done.add(current);
    save(); paint();
  });
  prevBtn.addEventListener("click", () => { const i = order.indexOf(current); if (i > 0) open(order[i - 1]); });
  nextBtn.addEventListener("click", () => { const i = order.indexOf(current); if (i < order.length - 1) open(order[i + 1]); });
  const reset = document.querySelector("[data-rm-reset]");
  if (reset) reset.addEventListener("click", () => { done.clear(); save(); paint(); });
  document.addEventListener("keydown", ev => { if (ev.key === "Escape") close(); });

  paint();
  const hash = decodeURIComponent(location.hash.slice(1));
  if (hash && order.includes(hash)) open(hash, false);
})();
