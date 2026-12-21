// Navigation v2: floating glass bar with a gliding highlight, a live "Badges" mega menu (what's live, what drops next),
// a ⌘K command palette that finds any page, badge or emote, a live pill with viewers, and a mobile sheet.
// The static <nav> in every page stays as the no-JS / search engine fallback; this replaces it on load.
import { el, badgeHref, statusOf } from "./utils.js";
import { initSoftNav, softGo } from "./softnav.js?v=4";

/* ---------- design: the "pro" skin is the site's design (html.pro + pro.css). The old preview switch is gone;
   remove what it left in browsers. ---------- */
try { localStorage.removeItem("bs-design"); localStorage.removeItem("bs-look"); } catch {}
const PRO = true;
document.documentElement.classList.add("pro");
export const isNewDesign = () => PRO;

/* ---------- page switches: links inside the site only swap the page content (lib/softnav.js), so the sidebar and
   the bar stay put and the site feels like one page. Full page loads still fade (@view-transition in every page). ---------- */

/** pro skin: every page once more in the footer, quiet and in one line */
function proFooter() {
  const inner = document.querySelector("footer.footer .footer-inner");
  if (!inner || inner.querySelector(".pro-foot-links")) return;
  const nav = el("nav", "pro-foot-links");
  nav.setAttribute("aria-label", "All pages");
  for (const p of PAGES.filter((x) => x.href !== "/")) {
    const a = el("a", "", p.label);
    a.href = p.href;
    nav.append(a);
  }
  inner.prepend(nav);
}


// nav.css comes in through base.css (@import), so the new bar is styled before it is drawn
if (!document.querySelector('link[href*="nav.css"]') && ![...document.styleSheets].some((s) => { try { return [...s.cssRules].some((r) => r.href?.includes("nav.css")); } catch { return false; } })) {
  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = "/assets/css/components/nav.css?v=1";
  document.head.append(css);
}

const PATH = location.pathname.replace(/index\.html$/, "");
const DISCORD = "https://discord.com/invite/YWjK79aR9g";
const X = "https://x.com/badgestatus_";
const TWITCH = "https://www.twitch.tv/badgestatus";

const ICON = {
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z",
  badge: "M12 2l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 15.3 6.8 18.1l1-5.8L3.5 8.2l5.9-.9z",
  archive: "M3 4h18v4H3zM5 10h14v10H5zM9 13h6",
  updates: "M12 8v5l3 2M21 12a9 9 0 1 1-3-6.7M21 4v5h-5",
  compare: "M8 3v18M16 3v18M3 8h5M16 16h5",
  showcase: "M4 5h16v12H4zM8 21h8M12 17v4",
  rarity: "M6.5 4h11l3.5 5-9 11L3 9zM3 9h18M10 4l-1 5 3 11 3-11-1-5",
  emote: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.5 14.5s1.3 2 3.5 2 3.5-2 3.5-2M9 9.5h.01M15 9.5h.01",
  schedule: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  quiz: "M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3",
  faq: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.5a2.5 2.5 0 1 1 3.8 2.1c-.8.5-1.3 1-1.3 1.9M12 17h.01",
  widget: "M3 4h18v7H3zM3 15h8v5H3zM15 15h6v5h-6z",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20a8 8 0 0 1 16 0",
  search: "M10 3a7 7 0 1 0 4.4 12.4L20 21l1-1-5.6-5.6A7 7 0 0 0 10 3z",
  menu: "M4 7h16M4 12h16M4 17h16",
  close: "M6 6l12 12M18 6 6 18",
  arrow: "M5 12h14M13 6l6 6-6 6",
};
function icon(name, size = 16) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("width", size);
  s.setAttribute("height", size);
  s.setAttribute("aria-hidden", "true");
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  p.setAttribute("d", ICON[name]);
  s.append(p);
  return s;
}

const PAGES = [
  { href: "/", label: "Home", icon: "home", hint: "Live badges, schedule, stream" },
  { href: "/badges/", label: "All badges", icon: "badge", hint: "Every global badge with filters" },
  { href: "/archive/", label: "Archive", icon: "archive", hint: "Badges that are gone" },
  { href: "/rarity/", label: "Rarity", icon: "rarity", hint: "Rarest badges by owner count" },
  { href: "/updates/", label: "Updates", icon: "updates", hint: "Timeline: added, changed, removed" },
  { href: "/compare/", label: "Compare", icon: "compare", hint: "Two accounts, side by side" },
  { href: "/emotes/", label: "Emotes", icon: "emote", hint: "Every global emote, click to copy" },
  { href: "/showcase/", label: "Showcase", icon: "showcase", hint: "A picture of your badges" },
  { href: "/quiz/", label: "Rarity Quiz", icon: "quiz", hint: "Higher / Lower: which badge is rarer?" },
  { href: "/faq/", label: "FAQ & Guide", icon: "faq", hint: "Prime subs, delays, drops & gifting help" },
  { href: "/widget/", label: "OBS Widget", icon: "widget", hint: "Embed live drops in OBS or websites" },
  { href: "/#schedule", label: "Schedule", icon: "schedule", hint: "What drops when" },
];
const isActive = (href) => (href === "/" ? PATH === "/" : PATH.startsWith(href.replace(/#.*/, "")) && href !== "/#schedule");

/* ---------- data (shared, loaded once) ---------- */
let badgesP = null;
let emotesP = null;
const getBadges = () => (badgesP ||= (window.__bsSnap || fetch("/data/badges.json").then((r) => r.json())).then((d) => d.badges || []).catch(() => []));
let emoteDocP = null;
let changesP = null;
const getEmoteDoc = () => (emoteDocP ||= fetch("/data/emotes.json").then((r) => r.json()).catch(() => ({})));
const getEmotes = () => (emotesP ||= getEmoteDoc().then((d) => [...(d.emotes || []), ...(d.removed || [])]));
const getChanges = () => (changesP ||= fetch("/data/changelog.json").then((r) => r.json()).then((d) => d.events || []).catch(() => []));
const emoteImg = (e) => `https://static-cdn.jtvnw.net/emoticons/v2/${e.id}/default/dark/2.0`;
const WEEK = 7 * 86_400_000;
/** one entry per set, in the snapshot's order */
const uniq = (list) => { const seen = new Set(); return list.filter((b) => !seen.has(b.setID) && seen.add(b.setID)); };

function left(ms) {
  const d = ms - Date.now();
  if (d <= 0) return "now";
  const days = Math.floor(d / 86_400_000);
  const h = Math.floor((d / 3_600_000) % 24);
  const m = Math.floor((d / 60_000) % 60);
  return days ? `${days}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}


/** pro skin: tabs in a sidebar on the left (sections like a dashboard). Desktop: always there, the ☰ button folds it
    away (remembered). Phones: the ☰ button slides it in over the page. */
const BRAND_ICON = {
  twitch: "M4.3 3 3 6.4v13.1h4.4V22h2.5l2.4-2.5h3.6l4.8-4.8V3H4.3zm14.9 10.9-2.8 2.8h-4.4l-2.4 2.4v-2.4H5.9V4.6h13.3v9.3zM16.4 7.1h-1.6v4.8h1.6V7.1zm-4.4 0h-1.6v4.8H12V7.1z",
  discord: "M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.6 1.3a18.3 18.3 0 0 0-5.5 0L8.7 3a19.7 19.7 0 0 0-4.9 1.5C.6 9.1-.3 13.6.1 18.1a19.9 19.9 0 0 0 6 3l1.3-2a13 13 0 0 1-1.9-.9l.4-.3a14.2 14.2 0 0 0 12.1 0l.4.3a12.3 12.3 0 0 1-1.9.9l1.2 2a19.8 19.8 0 0 0 6-3c.5-5.2-.8-9.7-3.4-13.7zM8 15.3c-1.2 0-2.2-1.1-2.2-2.4S6.8 10.5 8 10.5s2.2 1.1 2.2 2.4-1 2.4-2.2 2.4zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4z",
  x: "M18.2 2.3h3.3l-7.2 8.3 8.5 11.2h-6.7l-5.2-6.8-6 6.8H1.7l7.7-8.8L1.3 2.3h6.8l4.7 6.2zm-1.1 17.5h1.8L7.1 4.1h-2z",
};
/** The sidebar itself is drawn by side.js (a plain script right after <body>, so it is there before the first paint).
    Here: the ☰ button, counts, next drop, live dot. Pages without side.js load it now. */
function ensureSide() {
  if (document.querySelector(".pro-side")) return Promise.resolve();
  return new Promise((resolve) => {
    const s = document.createElement("script");
    s.src = "/assets/js/lib/side.js?v=3";
    s.onload = s.onerror = () => resolve();
    document.head.append(s);
  });
}

async function proSide(sideBtn) {
  const root = document.documentElement;
  await ensureSide();
  const side = document.querySelector(".pro-side");
  if (!side) return;
  const nav = side.querySelector(".pro-side-nav");
  const next = side.querySelector(".pro-side-next");
  const shade = document.querySelector(".pro-side-shade");
  sideData(nav, next);

  const phone = () => matchMedia("(max-width: 900px)").matches;
  const closePhone = () => root.classList.remove("side-open");
  sideBtn.addEventListener("click", () => {
    if (phone()) { root.classList.toggle("side-open"); return; }
    root.classList.add("side-anim"); // slide only when the button is used, never on page load
    const closed = root.classList.toggle("side-closed");
    try { closed ? localStorage.setItem("bs-side", "closed") : localStorage.removeItem("bs-side"); } catch {}
    clearTimeout(proSide.t);
    proSide.t = setTimeout(() => root.classList.remove("side-anim"), 260);
  });
  shade?.addEventListener("click", closePhone);
  side.addEventListener("click", (e) => { if (phone() && e.target.closest("a")) closePhone(); });
  addEventListener("keydown", (e) => e.key === "Escape" && closePhone());
  // live dot on "Our stream"
  const stream = side.querySelector("[data-live-indicator]");
  if (stream) liveState(stream, true);
}


/** sidebar: small counts on the tabs and the next drop with a live countdown */
async function sideData(nav, next) {
  const pill = (href, text, cls = "") => {
    const tab = nav.querySelector(`[data-count="${href}"]`);
    if (!tab || !text) return;
    tab.querySelector(".pro-side-count")?.remove();
    tab.append(el("span", `pro-side-count ${cls}`.trim(), text));
  };
  const [badges, doc, changes] = await Promise.all([getBadges(), getEmoteDoc(), getChanges()]);
  const now = Date.now();
  const sets = uniq(badges);
  const live = sets.filter((b) => statusOf(b, now) === "active");
  const ended = sets.filter((b) => statusOf(b, now) === "ended");
  const fresh = changes.filter((e) => now - Date.parse(e.timestamp) < WEEK).length;
  pill("/badges/", String(live.length), "is-live");
  pill("/archive/", String(ended.length));
  pill("/emotes/", String((doc.emotes || []).length));
  if (fresh) pill("/updates/", `${fresh} new`);

  const up = sets.filter((b) => statusOf(b, now) === "upcoming").sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt))[0];
  if (!up) return;
  next.href = badgeHref(up);
  const i = el("img"); i.src = up.image2x || up.image4x; i.alt = ""; i.width = 36; i.height = 36;
  const t = el("span", "pro-side-next-t", left(Date.parse(up.startAt)));
  const tx = el("span", "pro-side-next-tx");
  tx.append(el("small", "", "Next drop"), el("b", "", up.title), t);
  next.replaceChildren(i, tx);
  next.classList.remove("hidden");
  const target = Date.parse(up.startAt);
  const tick = () => {
    const d = target - Date.now();
    if (d <= 0) { t.textContent = "Live now"; return; }
    const h = Math.floor(d / 3_600_000), m = Math.floor((d / 60_000) % 60), sec = Math.floor((d / 1000) % 60);
    t.textContent = h >= 48 ? `in ${left(target)}` : `in ${h}h ${String(m).padStart(2, "0")}m ${String(sec).padStart(2, "0")}s`;
  };
  tick();
  setInterval(tick, 1000);
}

/** pro skin, home page: "Explore" cards with pictures (like a dashboard) and a "Get notified" row */
async function proHome() {
  const cols = document.querySelector(".home-cols");
  const sched = document.getElementById("schedule");
  if (!cols || !sched || document.querySelector(".pro-explore")) return;

  const explore = el("section", "section pro-explore");
  const head = el("div", "section-head");
  head.append(el("h2", "", "Explore"));
  const grid = el("div", "pro-explore-grid");
  explore.append(head, grid);
  cols.after(explore);

  const card = (href, title, sub, pics, round = false) => {
    const a = el("a", "pro-ex-card");
    a.href = href;
    const top = el("span", "pro-ex-top");
    top.append(el("b", "", title), el("small", "", sub));
    const row = el("span", `pro-ex-pics${round ? " is-emote" : ""}`);
    for (const src of pics.slice(0, 12)) {
      const p = el("span", "pro-ex-pic");
      const i = el("img"); i.src = src; i.alt = ""; i.loading = "lazy"; i.width = 40; i.height = 40;
      i.addEventListener("error", () => p.remove());
      p.append(i);
      row.append(p);
    }
    const go = el("span", "pro-ex-go"); go.append(icon("arrow", 18));
    a.append(top, row, go);
    return a;
  };

  const notify = el("section", "section pro-notify");
  const nhead = el("div", "section-head");
  nhead.append(el("h2", "", "Get notified"));
  const nrow = el("div", "pro-notify-row");
  const ncard = (href, cls, ic, title, sub) => {
    const a = el("a", `pro-nt ${cls}`);
    a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer";
    const box = el("span", "pro-nt-ic");
    box.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="${BRAND_ICON[ic]}"/></svg>`;
    const tx = el("span", "pro-nt-tx");
    tx.append(el("b", "", title), el("small", "", sub));
    a.append(box, tx, el("span", "pro-nt-cta", "Open"));
    return a;
  };
  const tw = ncard(TWITCH, "is-twitch", "twitch", "Twitch stream", "24/7 badge stream");
  nrow.append(
    ncard(DISCORD, "is-discord", "discord", "Discord server", "News and pings for new badges"),
    ncard(X, "is-x", "x", "X / Twitter", "New badges as they show up"),
    tw,
  );
  notify.append(nhead, nrow);
  sched.after(notify);

  const [badges, emotes, changes, doc] = await Promise.all([getBadges(), getEmoteDoc().then((d) => d.emotes || []), getChanges(), getEmoteDoc()]);
  const now = Date.now();
  const sets = uniq(badges);
  const live = sets.filter((b) => statusOf(b, now) === "active").sort((a, b) => (b.userCount || 0) - (a.userCount || 0));
  const ended = sets.filter((b) => statusOf(b, now) === "ended" && b.endAt).sort((a, b) => Date.parse(b.endAt) - Date.parse(a.endAt));
  const newest = emotes.slice().sort((a, b) => Date.parse(b.addedAt || b.firstSeen || 0) - Date.parse(a.addedAt || a.firstSeen || 0));
  const week = changes.filter((e) => now - Date.parse(e.timestamp) < WEEK);
  const pic = (b) => b.image2x || b.image4x || b.image1x;
  grid.append(
    card("/badges/", "All badges", `${sets.length} global badges · ${live.length} live right now`, live.map(pic)),
    card("/emotes/", "Global emotes", `${(doc.emotes || []).length} emotes anyone can use · click to copy`, newest.map(emoteImg), true),
    card("/archive/", "Archive", `${ended.length} badges you can't get anymore`, ended.map(pic)),
    card("/updates/", "Updates", week.length ? `${week.length} changes in the last 7 days` : "Every added, changed and removed badge", changes.map((e) => e.image2x).filter(Boolean)),
  );

  try {
    const r = await fetch("https://gql.twitch.tv/gql", {
      method: "POST",
      headers: { "Client-ID": "kimne78kx3ncx6brgo4mv6wki5h1ko" },
      body: JSON.stringify({ query: '{ user(login:"badgestatus"){ followers{ totalCount } } }' }),
    }).then((x) => x.json());
    const n = r?.data?.user?.followers?.totalCount;
    if (typeof n === "number") tw.querySelector("small").textContent = `24/7 badge stream · ${new Intl.NumberFormat("en-US").format(n)} followers`;
  } catch {}
}

/* ---------- bar ---------- */
/** the bar drawn by side.js before the first paint: only wire it up */
function wirePre(header) {
  header.dataset.v2 = "1";
  for (const h of document.querySelectorAll("header.nav:not([data-pre])")) h.remove(); // static fallback bar
  proFooter();
  if (PATH === "/") proHome();
  proSide(header.querySelector(".nv-side-btn"));
  const prog = header.querySelector(".nv-progress");
  const onScroll = () => {
    header.classList.toggle("is-scrolled", scrollY > 8);
    const max = document.documentElement.scrollHeight - innerHeight;
    if (prog) prog.style.transform = `scaleX(${max > 0 ? Math.min(1, scrollY / max) : 0})`;
  };
  addEventListener("scroll", onScroll, { passive: true });
  onScroll();
  header.querySelector(".nv-search")?.addEventListener("click", () => palette.open());
  header.querySelector(".nv-menu-btn")?.addEventListener("click", () => sheet(header));
  const live = header.querySelector(".nv-live");
  if (live) liveState(live);
}

function build() {
  const pre = document.querySelector("header.nav[data-pre]");
  if (PRO && pre) {
    if (!pre.dataset.v2) wirePre(pre);
    return;
  }
  const header = document.querySelector("header.nav");
  if (!header || header.dataset.v2) return;
  header.dataset.v2 = "1";
  header.classList.add("nv");

  const bar = el("div", "nv-bar wrap");
  const shell = el("div", "nv-shell");

  const brand = el("a", "nv-brand");
  brand.href = "/";
  const logo = el("img");
  logo.src = "/assets/img/logo.png"; logo.alt = ""; logo.width = 24; logo.height = 24;
  brand.append(logo, el("span", "", "BadgeStatus"));

  const links = el("nav", "nv-links");
  links.setAttribute("aria-label", "Primary navigation");
  const glide = el("span", "nv-glide");
  links.append(glide);
  const item = (label, href, extra = "") => {
    const a = el("a", `nv-link ${extra}`, label);
    a.href = href;
    if (isActive(href)) a.classList.add("is-active");
    return a;
  };
  const badgesBtn = el("button", "nv-link nv-has-menu");
  badgesBtn.type = "button";
  badgesBtn.append("Badges", el("span", "nv-caret"));
  badgesBtn.setAttribute("aria-expanded", "false");
  if (["/badges/", "/archive/", "/badge/", "/c/", "/compare/"].some((p) => PATH.startsWith(p))) badgesBtn.classList.add("is-active");
  if (PRO) {
    // simpler bar: four plain links (the logo is Home); Archive, Compare and Showcase move to the footer and search
    const b = item("Badges", "/badges/");
    if (["/badges/", "/archive/", "/badge/", "/c/", "/compare/"].some((p) => PATH.startsWith(p))) b.classList.add("is-active");
    links.append(b, item("Schedule", "/#schedule"), item("Emotes", "/emotes/"), item("Updates", "/updates/"));
    proFooter();
    if (PATH === "/") proHome();
  } else {
    links.append(item("Home", "/"), badgesBtn, item("Updates", "/updates/"), item("Emotes", "/emotes/"), item("Showcase", "/showcase/"), item("Schedule", "/#schedule"));
  }

  const right = el("div", "nv-right");
  const search = el("button", "nv-search");
  search.type = "button";
  search.append(icon("search", 14), el("span", "nv-search-text", "Search badges, emotes…"), el("kbd", "", navigator.platform.includes("Mac") ? "⌘K" : "Ctrl K"));
  const live = el("a", "nv-live");
  live.href = TWITCH; live.target = "_blank"; live.rel = "noopener noreferrer";
  live.setAttribute("data-live-indicator", "");
  live.append(el("span", "nv-live-dot"), el("span", "nv-live-label", "Stream"));
  const social = (href, label, d) => {
    const a = el("a", "nv-icon"); a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer"; a.setAttribute("aria-label", label); a.title = label;
    a.innerHTML = `<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path d="${d}"/></svg>`;
    return a;
  };
  const menuBtn = el("button", "nv-icon nv-menu-btn");
  menuBtn.type = "button"; menuBtn.setAttribute("aria-label", "Menu");
  menuBtn.append(icon("menu", 18));
  if (PRO) right.append(search, live, menuBtn);
  else right.append(
    search, live,
    social(DISCORD, "Discord", "M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.6 1.3a18.3 18.3 0 0 0-5.5 0L8.7 3a19.7 19.7 0 0 0-4.9 1.5C.6 9.1-.3 13.6.1 18.1a19.9 19.9 0 0 0 6 3l1.3-2a13 13 0 0 1-1.9-.9l.4-.3a14.2 14.2 0 0 0 12.1 0l.4.3a12.3 12.3 0 0 1-1.9.9l1.2 2a19.8 19.8 0 0 0 6-3c.5-5.2-.8-9.7-3.4-13.7zM8 15.3c-1.2 0-2.2-1.1-2.2-2.4S6.8 10.5 8 10.5s2.2 1.1 2.2 2.4-1 2.4-2.2 2.4zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4z"),
    social(X, "X", "M18.2 2.3h3.3l-7.2 8.3 8.5 11.2h-6.7l-5.2-6.8-6 6.8H1.7l7.7-8.8L1.3 2.3h6.8l4.7 6.2zm-1.1 17.5h1.8L7.1 4.1h-2z"),
    menuBtn,
  );
  if (PRO) {
    const sideBtn = el("button", "nv-icon nv-side-btn");
    sideBtn.type = "button"; sideBtn.setAttribute("aria-label", "Show or hide the menu");
    sideBtn.append(icon("menu", 18));
    shell.append(sideBtn, brand, right);
    proSide(sideBtn);
  } else shell.append(brand, links, right);
  bar.append(shell, el("span", "nv-progress"));
  header.replaceChildren(bar);

  /* gliding highlight: follows the hovered link, rests on the active one */
  const rest = () => links.querySelector(".nv-link.is-active");
  const moveTo = (node) => {
    if (!node) { glide.style.opacity = "0"; return; }
    const a = node.getBoundingClientRect(), b = links.getBoundingClientRect();
    glide.style.opacity = "1";
    glide.style.width = `${a.width}px`;
    glide.style.transform = `translateX(${a.left - b.left}px)`;
  };
  for (const n of links.querySelectorAll(".nv-link")) n.addEventListener("pointerenter", () => moveTo(n));
  links.addEventListener("pointerleave", () => moveTo(rest()));
  requestAnimationFrame(() => { glide.classList.add("no-anim"); moveTo(rest()); requestAnimationFrame(() => glide.classList.remove("no-anim")); });
  addEventListener("resize", () => moveTo(rest()));
  document.fonts?.ready.then(() => moveTo(rest()));
  addEventListener("load", () => moveTo(rest()));

  /* scroll: bar gets denser, hairline shows how far down the page you are */
  const prog = bar.querySelector(".nv-progress");
  const onScroll = () => {
    header.classList.toggle("is-scrolled", scrollY > 8);
    const max = document.documentElement.scrollHeight - innerHeight;
    prog.style.transform = `scaleX(${max > 0 ? Math.min(1, scrollY / max) : 0})`;
  };
  addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  if (!PRO) megaMenu(header, badgesBtn);
  search.addEventListener("click", () => palette.open());
  menuBtn.addEventListener("click", () => sheet(header));
  liveState(live);
}

/* ---------- live pill: viewers + game ---------- */
async function liveState(node, quiet = false) {
  try {
    const r = await fetch("https://gql.twitch.tv/gql", {
      method: "POST",
      headers: { "Client-ID": "kimne78kx3ncx6brgo4mv6wki5h1ko" },
      body: JSON.stringify({ query: '{ user(login:"badgestatus"){ stream{ id viewersCount game{ displayName } } } }' }),
    }).then((x) => x.json());
    const s = r?.data?.user?.stream;
    if (!s?.id) return;
    node.classList.add("is-live");
    if (quiet) return;
    (node.querySelector(".nv-live-label") || node.querySelector("span")).textContent = `Live · ${new Intl.NumberFormat("en-US", { notation: "compact" }).format(s.viewersCount)}`;
    node.title = `Live now${s.game?.displayName ? ` — ${s.game.displayName}` : ""}`;
  } catch {}
}

/* ---------- Badges mega menu with live data ---------- */
function megaMenu(header, btn) {
  const panel = el("div", "nv-mega");
  panel.setAttribute("role", "menu");
  const inner = el("div", "nv-mega-inner wrap");
  const col = el("div", "nv-mega-links");
  for (const p of PAGES.filter((x) => ["/badges/", "/archive/", "/updates/", "/compare/"].includes(x.href))) {
    const a = el("a", "nv-mega-link");
    a.href = p.href;
    const ic = el("span", "nv-mega-ic"); ic.append(icon(p.icon, 18));
    const tx = el("span", "nv-mega-tx");
    tx.append(el("b", "", p.label), el("small", "", p.hint));
    a.append(ic, tx);
    if (p.href === "/badges/") a.dataset.count = "";
    col.append(a);
  }
  const liveBox = el("div", "nv-mega-live");
  const liveHead = el("div", "nv-mega-head");
  liveHead.append(el("span", "nv-pulse"), el("b", "", "Live right now"), el("a", "nv-mega-all", "See all"));
  liveHead.lastChild.href = "/badges/";
  const grid = el("div", "nv-mega-grid");
  const next = el("a", "nv-mega-next");
  liveBox.append(liveHead, grid, next);
  inner.append(col, liveBox);
  panel.append(inner);
  header.append(panel);

  let filled = false;
  const fill = async () => {
    if (filled) return;
    filled = true;
    const badges = await getBadges();
    const now = Date.now();
    const seen = new Set();
    const active = badges.filter((b) => statusOf(b, now) === "active" && !seen.has(b.setID) && seen.add(b.setID))
      .sort((a, b) => Date.parse(a.endAt) - Date.parse(b.endAt));
    const upcoming = badges.filter((b) => statusOf(b, now) === "upcoming").sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt));
    col.querySelector("[data-count]")?.querySelector("small")?.replaceChildren(`${active.length} live now · ${badges.length} in total`);
    grid.replaceChildren(...active.slice(0, 6).map((b) => {
      const a = el("a", "nv-mini");
      a.href = badgeHref(b);
      const i = el("img"); i.src = b.image2x || b.image4x; i.alt = ""; i.width = 36; i.height = 36; i.loading = "lazy";
      const t = el("span", "nv-mini-tx");
      t.append(el("b", "", b.title), el("small", "", `ends in ${left(Date.parse(b.endAt))}`));
      a.append(i, t);
      return a;
    }));
    if (!active.length) grid.append(el("p", "nv-mega-empty", "Nothing live right now."));
    const n = upcoming[0];
    if (n) {
      next.href = badgeHref(n);
      const i = el("img"); i.src = n.image2x || n.image4x; i.alt = ""; i.width = 28; i.height = 28;
      next.replaceChildren(el("span", "nv-next-k", "Next drop"), i, el("b", "", n.title), el("span", "nv-next-t", `in ${left(Date.parse(n.startAt))}`), icon("arrow", 14));
    } else next.remove();
  };

  let timer;
  const open = () => { clearTimeout(timer); fill(); header.classList.add("mega-open"); btn.setAttribute("aria-expanded", "true"); };
  const close = (delay = 120) => { clearTimeout(timer); timer = setTimeout(() => { header.classList.remove("mega-open"); btn.setAttribute("aria-expanded", "false"); }, delay); };
  btn.addEventListener("pointerenter", (e) => e.pointerType === "mouse" && open());
  btn.addEventListener("pointerleave", () => close());
  panel.addEventListener("pointerenter", () => clearTimeout(timer));
  panel.addEventListener("pointerleave", () => close());
  btn.addEventListener("click", () => (header.classList.contains("mega-open") ? close(0) : open()));
  addEventListener("keydown", (e) => e.key === "Escape" && close(0));
  btn.addEventListener("focus", () => getBadges());
}

/* ---------- ⌘K command palette ---------- */
const palette = (() => {
  let root, input, list, items = [], sel = 0, index = null;

  async function buildIndex() {
    const [badges, emotes] = await Promise.all([getBadges(), getEmotes()]);
    const seen = new Set();
    const now = Date.now();
    const b = badges.filter((x) => !seen.has(x.setID) && seen.add(x.setID)).map((x) => ({
      kind: "Badge", label: x.title, sub: statusOf(x, now) === "active" ? "Live now" : statusOf(x, now) === "upcoming" ? "Coming soon" : x.game || "",
      game: (x.game || "").toLowerCase(), setID: (x.setID || "").toLowerCase(),
      img: x.image2x || x.image4x, href: badgeHref(x), live: statusOf(x, now) === "active",
    }));
    const e = emotes.map((x) => ({
      kind: "Emote", label: x.name, sub: x.removedAt ? "Removed · Enter copies the name" : "Enter copies the name",
      img: `https://static-cdn.jtvnw.net/emoticons/v2/${x.id}/default/dark/2.0`, copy: x.name,
    }));
    const p = PAGES.map((x) => ({ kind: "Page", label: x.label, sub: x.hint, icon: x.icon, href: x.href }));
    return [...p, ...b, ...e];
  }

  function score(it, q) {
    const l = it.label.toLowerCase();
    if (!q) return it.kind === "Page" ? 3 : it.live ? 2 : 0;
    if (l === q) return 100;
    if (l.startsWith(q)) return 60 - l.length / 100;
    const i = l.indexOf(q);
    if (i >= 0) return 40 - i;
    // initials: "tpm" → Two Point Museum, "fo" → Fallout …
    const initials = l.split(/[^a-z0-9]+/).filter(Boolean).map((w) => w[0]).join("");
    if (q.length >= 2 && initials.startsWith(q)) return 20;
    if (it.game && it.game.includes(q)) return 25;
    if (it.setID && it.setID.includes(q)) return 18;
    return -1;
  }

  function render() {
    const raw = input.value.trim();
    const q = raw.toLowerCase();
    const userQuery = raw.startsWith("@") ? raw.slice(1).toLowerCase() : q;
    const isTwitchUser = /^[a-z0-9_]{2,25}$/.test(userQuery);
    const userRows = isTwitchUser
      ? [
          { kind: "User", label: `Check @${userQuery}`, sub: "Missing & owned badges + watch planner", icon: "user", href: `/badges/?user=${encodeURIComponent(userQuery)}` },
          { kind: "User", label: `Showcase @${userQuery}`, sub: "Shareable badge collection card", icon: "showcase", href: `/showcase/?user=${encodeURIComponent(userQuery)}` },
        ]
      : [];
    const ranked = (index || []).map((it) => [score(it, q), it]).filter(([s]) => s > 0 || (!q && s >= 0))
      .sort((a, b) => b[0] - a[0]).slice(0, q ? 40 : 14).map(([, it]) => it);
    const groups = raw.startsWith("@") ? ["User", "Page", "Badge", "Emote"] : ["Page", "Badge", "Emote", "User"];
    const combined = raw.startsWith("@") ? [...userRows, ...ranked] : [...ranked, ...userRows];
    items = [];
    sel = 0;
    list.replaceChildren();
    let n = 0;
    for (const g of groups) {
      const rows = combined.filter((x) => x.kind === g);
      if (!rows.length) continue;
      list.append(el("div", "nv-pal-group", g === "Page" ? "Pages" : g === "Badge" ? "Badges" : g === "User" ? "Twitch user" : "Emotes"));
      for (const it of rows) {
        const idx = items.length;
        items.push(it);
        const r = el("button", "nv-pal-row");
        r.type = "button";
        r.dataset.i = String(idx);
        const pic = el("span", "nv-pal-pic");
        if (it.img) { const i = el("img"); i.src = it.img; i.alt = ""; i.loading = "lazy"; pic.append(i); }
        else pic.append(icon(it.icon || "arrow", 16));
        const tx = el("span", "nv-pal-tx");
        tx.append(el("b", "", it.label), el("small", "", it.sub || ""));
        r.append(pic, tx, el("span", "nv-pal-kind", it.live ? "LIVE" : it.copy ? "Copy" : "Open"));
        if (it.live) r.classList.add("is-live");
        r.addEventListener("pointermove", () => highlight(Number(r.dataset.i)));
        r.addEventListener("click", () => choose(it));
        list.append(r);
        n++;
      }
    }
    if (!n) list.append(el("p", "nv-pal-empty", index ? "Nothing found." : "Loading…"));
    highlight(0);
  }

  function highlight(i) {
    sel = Math.max(0, Math.min(items.length - 1, i));
    for (const r of list.querySelectorAll(".nv-pal-row")) r.classList.toggle("is-sel", Number(r.dataset.i) === sel);
    list.querySelector(".nv-pal-row.is-sel")?.scrollIntoView({ block: "nearest" });
  }

  async function choose(it) {
    if (!it) return;
    if (it.copy) {
      try { await navigator.clipboard.writeText(it.copy); } catch {}
      input.value = "";
      input.placeholder = `Copied ${it.copy} ✓`;
      render();
      return;
    }
    close();
    softGo(it.href);
  }

  function make() {
    root = el("div", "nv-pal");
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-label", "Search");
    const box = el("div", "nv-pal-box");
    const head = el("label", "nv-pal-head");
    input = el("input");
    input.type = "text"; input.placeholder = "Search badges, games, emotes, @user…"; input.spellcheck = false; input.autocomplete = "off";
    head.append(icon("search", 18), input, el("kbd", "", "Esc"));
    list = el("div", "nv-pal-list");
    const foot = el("div", "nv-pal-foot");
    foot.innerHTML = "<span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open / copy</span><span><kbd>Esc</kbd> close</span>";
    box.append(head, list, foot);
    root.append(box);
    root.addEventListener("pointerdown", (e) => e.target === root && close());
    input.addEventListener("input", render);
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); highlight(sel + 1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); highlight(sel - 1); }
      else if (e.key === "Enter") { e.preventDefault(); choose(items[sel]); }
      else if (e.key === "Escape") close();
    });
    document.body.append(root);
  }

  function open() {
    if (!root) make();
    root.classList.add("is-open");
    document.documentElement.classList.add("nv-lock");
    input.value = "";
    input.placeholder = "Search badges, games, emotes, @user…";
    render();
    setTimeout(() => input.focus(), 10);
    if (!index) buildIndex().then((x) => { index = x; render(); });
  }
  function close() {
    root?.classList.remove("is-open");
    document.documentElement.classList.remove("nv-lock");
  }
  addEventListener("keydown", (e) => {
    const typing = /input|textarea|select/i.test(document.activeElement?.tagName || "") || document.activeElement?.isContentEditable;
    if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
      e.preventDefault();
      root?.classList.contains("is-open") ? close() : open();
    }
  });
  return { open, close };
})();

export const openSearch = () => palette.open();

/* ---------- mobile sheet ---------- */
function sheet() {
  let s = document.querySelector(".nv-sheet");
  if (!s) {
    s = el("div", "nv-sheet");
    const box = el("div", "nv-sheet-box");
    const top = el("div", "nv-sheet-top");
    const x = el("button", "nv-icon"); x.type = "button"; x.setAttribute("aria-label", "Close"); x.append(icon("close", 18));
    top.append(el("b", "", "Menu"), x);
    const grid = el("div", "nv-sheet-grid");
    for (const p of PAGES) {
      const a = el("a", "nv-tile");
      a.href = p.href;
      if (isActive(p.href)) a.classList.add("is-active");
      const ic = el("span", "nv-tile-ic"); ic.append(icon(p.icon, 20));
      a.append(ic, el("b", "", p.label), el("small", "", p.hint));
      grid.append(a);
    }
    const srch = el("button", "nv-sheet-search"); srch.type = "button";
    srch.append(icon("search", 16), el("span", "", "Search badges, games, @user…"));
    srch.addEventListener("click", () => { s.classList.remove("is-open"); palette.open(); });
    box.append(top, srch, grid);
    s.append(box);
    s.addEventListener("pointerdown", (e) => e.target === s && s.classList.remove("is-open"));
    x.addEventListener("click", () => s.classList.remove("is-open"));
    document.body.append(s);
  }
  requestAnimationFrame(() => s.classList.add("is-open"));
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build);
else build();

/** after a soft page switch: mark the new page in the sidebar / menu, footer links, home extras */
function markActive(path) {
  const on = (href) => href === "/" ? path === "/" : href === "/badges/" ? /^\/(badges|badge|c)\//.test(path) : href !== "/#schedule" && path.startsWith(href);
  for (const t of document.querySelectorAll(".pro-side-tab:not(.is-ext), .nv-tile")) {
    const yes = on(t.getAttribute("href") || "");
    t.classList.toggle("is-active", yes);
    if (t.classList.contains("pro-side-tab")) yes ? t.setAttribute("aria-current", "page") : t.removeAttribute("aria-current");
  }
}
initSoftNav({
  afterSwap(path) {
    markActive(path);
    proFooter();
    if (path === "/") proHome();
  },
});
