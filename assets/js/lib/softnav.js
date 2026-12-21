// Soft page switches: clicking a link inside the site swaps only the page content. The sidebar, the top bar and the
// footer stay where they are, so the whole site feels like one page (no white flash, no reload of the frame).
// The page's own script runs again for the new content; timers and window listeners of the old page are stopped.
// Anything unusual (other pages, errors, old browsers) falls back to a normal page load.

/* Pages that share the same frame (sidebar + bar + main + footer). Themed game pages and overlays load normally. */
const SOFT_PATH = /^\/(?:|badges\/|archive\/|rarity\/|compare\/|showcase\/|updates\/|emotes\/|quiz\/|faq\/|widget\/|badge\/(?:[^/]+\/)?|c\/[^/]+\/)$/;
const PAGE_RE = /\/assets\/js\/pages\/[^\s):@]+/;
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

const pagePath = (p) => p.replace(/index\.html$/, "");
const isSoft = (url) => url.origin === location.origin && SOFT_PATH.test(pagePath(url.pathname));
const scriptKey = (src) => { const u = new URL(src, location.href); return u.pathname + u.search; };

/* ---------- which page script owns a timer or listener (read from the call stack) ---------- */
let currentPage = null; // "/assets/js/pages/x.js?v=1[&soft=n]" of the page on screen
function owner() {
  const limit = Error.stackTraceLimit;
  try { Error.stackTraceLimit = 60; } catch {}
  const stack = new Error().stack || "";
  try { Error.stackTraceLimit = limit; } catch {}
  return stack.match(PAGE_RE)?.[0] || null;
}

const _setTimeout = window.setTimeout.bind(window);
const _setInterval = window.setInterval.bind(window);
const _clearInterval = window.clearInterval.bind(window);
const _raf = window.requestAnimationFrame.bind(window);
const listeners = []; // [target, type, fn, options, owner]

function patch() {
  window.setTimeout = function (fn, ms, ...args) {
    const who = typeof fn === "function" ? owner() : null;
    if (!who) return _setTimeout(fn, ms, ...args);
    return _setTimeout(() => { if (who === currentPage) fn(...args); }, ms);
  };
  window.setInterval = function (fn, ms, ...args) {
    const who = typeof fn === "function" ? owner() : null;
    if (!who) return _setInterval(fn, ms, ...args);
    const id = _setInterval(() => { if (who === currentPage) fn(...args); else _clearInterval(id); }, ms);
    return id;
  };
  window.requestAnimationFrame = function (fn) {
    const who = owner();
    if (!who) return _raf(fn);
    return _raf((t) => { if (who === currentPage) fn(t); });
  };
  for (const target of [window, document]) {
    const add = target.addEventListener.bind(target);
    target.addEventListener = function (type, fn, options) {
      const who = owner();
      if (who) {
        if (who !== currentPage) return; // a page that is already gone
        listeners.push([target, type, fn, options, who]);
      }
      return add(type, fn, options);
    };
  }
}

function stopOldPage() {
  for (let i = listeners.length - 1; i >= 0; i--) {
    const [target, type, fn, options, who] = listeners[i];
    if (who === currentPage) continue;
    target.removeEventListener(type, fn, options);
    listeners.splice(i, 1);
  }
}

/* ---------- fetching (with a small cache, filled while the pointer rests on a link) ---------- */
const pages = new Map(); // "/path?query" -> { t, p }
function fetchPage(url) {
  const key = url.pathname + url.search;
  const hit = pages.get(key);
  if (hit && Date.now() - hit.t < 60_000) return hit.p;
  const p = fetch(key, { credentials: "same-origin" }).then((r) => {
    if (!r.ok || !(r.headers.get("content-type") || "").includes("text/html")) throw new Error(String(r.status));
    return r.text();
  });
  pages.set(key, { t: Date.now(), p });
  p.catch(() => pages.delete(key));
  return p;
}

let softCount = 0;
const bust = (src, n) => src + (src.includes("?") ? "&" : "?") + `soft=${n}`;
const preloaded = new Set();
function warm(url) {
  if (!isSoft(url)) return;
  fetchPage(url).then((html) => {
    const src = html.match(/<script type="module" src="(\/assets\/js\/pages\/[^"]+)"/)?.[1];
    if (!src) return;
    const next = bust(src, softCount + 1);
    if (preloaded.has(next)) return;
    preloaded.add(next);
    const l = document.createElement("link");
    l.rel = "modulepreload";
    l.href = next;
    document.head.append(l);
  }).catch(() => {});
}

/* ---------- stylesheets: add the new page's sheets in the right order before showing it, drop the old ones after ---------- */
const sheetKey = (href) => new URL(href, location.href).pathname; // base.css?v=37 and ?v=41 are the same file
function syncStyles(doc) {
  const want = [...doc.head.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.getAttribute("href"));
  const wantKeys = new Set(want.map(sheetKey));
  const have = () => [...document.head.querySelectorAll('link[rel="stylesheet"]')];
  const loads = [];
  let prev = null;
  for (const href of want) {
    let node = have().find((l) => sheetKey(l.href) === sheetKey(href));
    if (!node) {
      node = document.createElement("link");
      node.rel = "stylesheet";
      node.href = href;
      loads.push(new Promise((res) => { node.onload = node.onerror = res; }));
      if (prev) prev.after(node);
      else (have()[0] ? have()[0].before(node) : document.head.append(node));
    }
    prev = node;
  }
  const drop = () => { for (const l of have()) if (!wantKeys.has(sheetKey(l.href))) l.remove(); };
  return Promise.race([Promise.all(loads), new Promise((r) => _setTimeout(r, 2500))]).then(() => drop);
}

/* ---------- the switch ---------- */
const KEEP = (n) => n.matches?.(".pro-side, .pro-side-shade, header.nav, .nv-pal, .nv-sheet, script");
let navId = 0;
let running = null;
let hooks = { afterSwap: () => {} };

async function go(url, { push = true, y = null } = {}) {
  const id = ++navId;
  const root = document.documentElement;
  const slow = _setTimeout(() => id === navId && root.classList.add("soft-loading"), 120);
  const done = () => { clearTimeout(slow); if (id === navId) root.classList.remove("soft-loading"); };
  let doc, src;
  try {
    const html = await fetchPage(url);
    if (id !== navId) return;
    doc = new DOMParser().parseFromString(html, "text/html");
    src = doc.querySelector('body script[type="module"][src*="/assets/js/pages/"]')?.getAttribute("src");
    if (!doc.querySelector("main") || !src || !doc.querySelector('script[src*="/assets/js/lib/side.js"]')) throw new Error("not a soft page");
  } catch {
    done();
    location.href = url.href;
    return;
  }
  const dropOld = await syncStyles(doc);
  if (id !== navId) return;

  if (push) {
    try { history.replaceState({ ...(history.state || {}), soft: 1, y: scrollY }, ""); } catch {}
    history.pushState({ soft: 1, y: 0 }, "", url.href);
  }
  const next = bust(src, ++softCount);

  const swap = async () => {
    currentPage = scriptKey(next); // from here on, the old page's timers and listeners are dead
    stopOldPage();
    document.title = doc.title;
    if (doc.body.dataset.game) document.body.dataset.game = doc.body.dataset.game;
    else delete document.body.dataset.game;
    for (const sel of ['meta[name="description"]', 'link[rel="canonical"]']) {
      const a = document.head.querySelector(sel), b = doc.head.querySelector(sel);
      if (a && b) a.replaceWith(b.cloneNode(true));
    }
    const header = document.querySelector("header.nav");
    for (const n of [...document.body.children]) if (!KEEP(n)) n.remove();
    let at = header;
    for (const n of [...doc.body.children]) {
      if (n.matches("script, header.nav")) continue;
      const node = document.importNode(n, true);
      if (at) { at.after(node); at = node; } else document.body.prepend(node);
    }
    if (root.classList.contains("is-winter")) {
      for (const im of document.querySelectorAll("main img[data-alien]")) im.src = `/assets/img/aliens/${im.dataset.alien}-winter.png`;
    }
    hooks.afterSwap(pagePath(url.pathname));
    window.scrollTo(0, 0);
    // run the page's script; wait a moment so the first render is part of the fade
    const ran = import(next).catch(() => { location.href = url.href; });
    await Promise.race([ran.then(() => new Promise((r) => _setTimeout(r, 60))), new Promise((r) => _setTimeout(r, 450))]);
    if (y != null) window.scrollTo(0, y);
  };

  try {
    running?.skipTransition?.();
    if (document.startViewTransition && !calm && !document.hidden) {
      running = document.startViewTransition(swap);
      await running.updateCallbackDone.catch(() => {});
      running.finished.finally(() => { running = null; });
    } else {
      await swap();
    }
  } finally {
    dropOld();
    done();
  }
  if (url.hash) {
    const target = document.getElementById(decodeURIComponent(url.hash.slice(1)));
    target?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
  } else if (y != null) window.scrollTo(0, y);
}

/** navigate inside the site: soft when possible, else a normal page load */
export function softGo(href) {
  const url = new URL(href, location.href);
  if (currentPage && isSoft(url)) go(url);
  else location.href = url.href;
}

export function initSoftNav(opts = {}) {
  hooks = { ...hooks, ...opts };
  const first = document.querySelector('script[type="module"][src*="/assets/js/pages/"]');
  if (!first || !isSoft(new URL(location.href)) || !document.querySelector("main") || !window.DOMParser || !("pushState" in history)) return false;
  currentPage = scriptKey(first.src);
  try { history.scrollRestoration = "manual"; } catch {}
  try { history.replaceState({ ...(history.state || {}), soft: 1 }, ""); } catch {}
  let rendered = location.pathname + location.search;

  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest?.("a[href]");
    if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download") || a.dataset.hard != null) return;
    const url = new URL(a.href, location.href);
    if (!isSoft(url)) return;
    if (url.pathname === location.pathname && url.search === location.search) {
      if (url.hash) return; // jump on the same page: the browser does that
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: calm ? "auto" : "smooth" });
      return;
    }
    e.preventDefault();
    go(url).then(() => { rendered = location.pathname + location.search; });
  });

  addEventListener("popstate", () => {
    const now = location.pathname + location.search;
    if (now === rendered) return; // only the #hash changed
    rendered = now;
    go(new URL(location.href), { push: false, y: history.state?.y ?? 0 });
  });

  // get the next page ready while the pointer rests on a link (or a finger touches it)
  let hover = 0;
  const near = (e) => {
    const a = e.target.closest?.("a[href]");
    if (!a || (a.target && a.target !== "_self")) return;
    clearTimeout(hover);
    hover = _setTimeout(() => warm(new URL(a.href, location.href)), e.type === "touchstart" ? 0 : 70);
  };
  document.addEventListener("pointerover", near, { passive: true });
  document.addEventListener("touchstart", near, { passive: true });
  document.addEventListener("focusin", near);

  patch();
  return true;
}
