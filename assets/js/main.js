// Live India time in the nav
(function clock() {
  const els = document.querySelectorAll("[data-clock]");
  if (!els.length) return;
  const fmt = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
  const tick = () => els.forEach(el => (el.textContent = "DEL " + fmt.format(new Date())));
  tick();
  setInterval(tick, 15000);
})();

// Theme: follows the visitor's system light/dark setting.
// The nav switch overrides it; switching back to match the system clears the override.
(function theme() {
  const root = document.documentElement;
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const system = () => (media.matches ? "dark" : "light");
  const store = {
    get: () => { try { return localStorage.getItem("theme"); } catch { return null; } },
    set: v => { try { localStorage.setItem("theme", v); } catch {} },
    clear: () => { try { localStorage.removeItem("theme"); } catch {} }
  };
  const apply = () => { root.dataset.theme = store.get() || system(); };
  apply();
  // Live update if the system setting changes while the page is open
  media.addEventListener("change", apply);
  document.querySelectorAll("[data-theme-toggle]").forEach(btn =>
    btn.addEventListener("click", () => {
      const next = root.dataset.theme === "dark" ? "light" : "dark";
      next === system() ? store.clear() : store.set(next);
      apply();
    })
  );
})();

// Fade sections in as they scroll into view
(function reveal() {
  const items = document.querySelectorAll(".reveal");
  if (!("IntersectionObserver" in window)) return items.forEach(i => i.classList.add("in"));
  const io = new IntersectionObserver(entries => {
    entries.forEach(e => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } });
  }, { threshold: 0.12 });
  items.forEach(i => io.observe(i));
})();

// Footer year
document.querySelectorAll("[data-year]").forEach(el => (el.textContent = new Date().getFullYear()));
