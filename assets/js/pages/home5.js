// New home (preview of the calm "t5" design): badges, updates, stream, emotes and tools on one page.
import "../lib/background.js?v=32";
import { badgeHref, statusOf, formatDate, normalizeLogin, compactNumber } from "../lib/utils.js";
import { fetchChannel, playerSrc, CHANNEL_URL } from "../lib/twitch.js";

const $ = (id) => document.getElementById(id);
const DAY = 86_400_000;
const LIMIT = 8;
const state = { rows: [], type: "all", open: false };

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}
function pic(src, size) {
  const im = el("img");
  im.src = src || ""; im.alt = ""; im.width = size; im.height = size; im.loading = "lazy"; im.decoding = "async";
  im.onerror = () => { im.style.visibility = "hidden"; };
  return im;
}
function left(ms) {
  const d = Math.max(0, ms);
  const days = Math.floor(d / DAY), h = Math.floor((d / 3_600_000) % 24), m = Math.floor((d / 60_000) % 60);
  return days ? `${days}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}
function ago(t) {
  const d = Date.now() - t;
  if (d < 3_600_000) return `${Math.max(1, Math.floor(d / 60_000))}m`;
  if (d < DAY) return `${Math.floor(d / 3_600_000)}h`;
  if (d < 60 * DAY) return `${Math.floor(d / DAY)}d`;
  return new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
function how(b) {
  const o = b.objective || "";
  const multi = /(\d+)x Tier 1/i.exec(o);
  if (multi) return `${multi[1]} subs or gifts`;
  const w = /watch\s+(\d+\s?[mh])/i.exec(o);
  if (/subscribe|gift/i.test(o)) return w ? `Sub + watch ${w[1].replace(" ", "")}` : "Sub or gift";
  if (w) return `Watch ${w[1].replace(" ", "")}`;
  if (/watch stream/i.test(o)) return "Watch";
  return b.cost === "paid" ? "Sub or gift" : "—";
}
const costOf = (b) => (b.cost === "free" || b.cost === "paid" ? b.cost
  : /sub|gift|bits|cheer|paid|turbo|prime/i.test(`${b.category || ""} ${b.description || ""}`) ? "paid" : "free");

/* ---------- badges ---------- */
function build(badges) {
  const now = Date.now();
  const seen = new Set();
  return badges
    .filter((b) => !seen.has(b.setID) && seen.add(b.setID))
    .map((b) => ({ b, st: statusOf(b, now) }))
    .filter((x) => x.st === "active" || x.st === "upcoming")
    .map(({ b, st }) => ({ b, st, cost: b.cost === "free" ? "free" : "paid",
      time: st === "upcoming" ? Date.parse(b.startAt) : Date.parse(b.endAt), owners: Number(b.userCount) || 0 }));
}
function badgeRow(r) {
  const tr = el("tr", "h5-row");
  const go = badgeHref(r.b);
  tr.addEventListener("click", (e) => { if (e.target.closest("a")) return; if (e.metaKey || e.ctrlKey) window.open(go); else location.href = go; });
  const c1 = el("td");
  const a = el("a", "h5-b"); a.href = go;
  a.append(pic(r.b.image2x || r.b.image4x, 28), el("span", "", r.b.title || r.b.setID));
  c1.append(a);
  const c2 = el("td", "c-game", r.b.game || "—");
  const c3 = el("td");
  const t = el("span", `h5-type is-${r.cost}`); t.append(el("i"), r.cost === "free" ? "Free" : "Paid"); c3.append(t);
  const c4 = el("td", "c-how", how(r.b));
  const ms = r.time - Date.now();
  const c5 = el("td", `h5-time${r.st === "active" && ms < 2 * DAY ? " is-soon" : ""}`);
  c5.append(r.st === "upcoming" ? `in ${left(ms)}` : left(ms), el("small", "", r.st === "upcoming" ? "starts" : "left"));
  c5.title = formatDate(new Date(r.time).toISOString());
  const c6 = el("td", "c-own", r.owners ? compactNumber(r.owners) : "—");
  tr.append(c1, c2, c3, c4, c5, c6);
  return tr;
}
function renderBadges() {
  const list = state.rows.filter((r) => state.type === "all" || r.cost === state.type);
  const soon = list.filter((r) => r.st === "upcoming").sort((a, b) => a.time - b.time);
  const live = list.filter((r) => r.st === "active").sort((a, b) => a.time - b.time);
  const body = $("h5Body");
  body.replaceChildren();
  const cap = state.open ? Infinity : LIMIT;
  const group = (title, rows, max) => {
    if (!rows.length) return 0;
    const tr = el("tr", "h5-grp");
    const td = el("td", "", title); td.colSpan = 6; td.append(el("span", "", String(rows.length)));
    tr.append(td);
    body.append(tr, ...rows.slice(0, max).map(badgeRow));
    return Math.min(rows.length, max);
  };
  const shownSoon = group("Coming soon", soon, cap);
  const shownLive = group("Live now", live, Math.max(3, cap - shownSoon));
  if (!list.length) {
    const tr = el("tr"); const td = el("td", "h5-empty", "Nothing here right now."); td.colSpan = 6; tr.append(td); body.append(tr);
  }
  const hidden = list.length - shownSoon - shownLive;
  const more = $("h5More");
  more.hidden = !state.open && hidden <= 0;
  more.textContent = state.open ? "Show less" : `Show ${hidden} more`;
}

/* ---------- updates ---------- */
function renderUpdates(badges, changelog) {
  const byKey = new Map(badges.map((b) => [`${b.setID}:${b.version}`, b]));
  const ev = (changelog.events || [])
    .map((e) => ({ e, t: Date.parse(e.timestamp), b: byKey.get(`${e.setID}:${e.version}`) || byKey.get(`${e.setID}:1`) || {} }))
    .filter((x) => !Number.isNaN(x.t))
    .sort((a, b) => b.t - a.t)
    .slice(0, 7);
  const body = $("h5Updates");
  body.replaceChildren();
  for (const { e, t, b } of ev) {
    const tr = el("tr", "h5-row");
    const href = b.setID ? badgeHref(b) : "/updates/";
    tr.addEventListener("click", (x) => { if (!x.target.closest("a")) location.href = href; });
    const d = el("td", "c-date", ago(t)); d.title = formatDate(e.timestamp);
    const w = el("td", `c-what is-${e.type}`, e.type === "added" ? "Added" : e.type === "removed" ? "Removed" : "Changed");
    const n = el("td");
    const a = el("a", "h5-b"); a.href = href;
    a.append(pic(b.image2x || e.image2x, 22), el("span", "", e.title || b.title || e.setID));
    n.append(a);
    const c = el("td", "c-own");
    if (e.type === "added") { const s = el("span", `h5-type is-${costOf({ ...b, ...e })}`); s.append(el("i"), costOf({ ...b, ...e }) === "free" ? "Free" : "Paid"); c.append(s); }
    tr.append(d, w, n, c);
    body.append(tr);
  }
  if (!ev.length) body.append(Object.assign(el("tr"), { innerHTML: '<td class="h5-empty">No updates yet.</td>' }));
}

/* ---------- emotes ---------- */
function renderEmotes(data) {
  const at = (e) => Date.parse(e.addedAt || e.firstSeen || "") || 0;
  const list = [...(data.emotes || [])].sort((a, b) => at(b) - at(a) || (a.order ?? 0) - (b.order ?? 0)).slice(0, 48);
  const box = $("h5Emotes");
  box.replaceChildren();
  for (const e of list) {
    const a = el("a"); a.href = "/emotes/"; a.title = e.name;
    a.append(pic(`https://static-cdn.jtvnw.net/emoticons/v2/${e.id}/default/dark/2.0`, 32));
    box.append(a);
  }
  if (data.emotes) $("h5EmoteCount").textContent = String(data.emotes.length);
  return data.emotes?.length || 0;
}

/* ---------- stream ---------- */
function renderStream(ch) {
  const box = $("h5Stream");
  box.replaceChildren();
  if (ch?.live) {
    const f = el("div", "h5-stream-frame");
    const ifr = el("iframe");
    ifr.src = playerSrc(); ifr.title = "BadgeStatus on Twitch"; ifr.allowFullscreen = true; ifr.loading = "lazy";
    f.append(ifr);
    const meta = el("div", "h5-stream-meta");
    const l = el("span"); l.append(el("b", "", ch.game || "Live"), ` · ${ch.title}`);
    meta.append(l, el("span", "", `${compactNumber(ch.viewers)} watching`));
    box.append(f, meta);
  } else {
    const off = el("div", "h5-off");
    off.append(el("b", "", "Offline right now"), "When a badge drops, the stream switches to that game so you can earn it while watching. ");
    const a = el("a", "", "Follow on Twitch"); a.href = CHANNEL_URL; a.target = "_blank"; a.rel = "noopener noreferrer";
    off.append(a, " to get notified.");
    box.append(off);
  }
}

/* ---------- top numbers ---------- */
function renderNums(rows, total, emotes, ch) {
  const live = rows.filter((r) => r.st === "active");
  const free = live.filter((r) => r.cost === "free").length;
  const soon = rows.filter((r) => r.st === "upcoming").length;
  const p = $("h5Nums");
  const part = (n, txt) => { const s = el("span"); s.append(el("b", "", String(n)), ` ${txt}`); return s; };
  p.replaceChildren(part(live.length, `live (${free} free)`), part(soon, "coming soon"), part(total, "badges tracked"));
  if (emotes) p.append(part(emotes, "global emotes"));
  if (ch?.live) { const s = el("span", "h5-onair"); s.append(el("i"), "Stream is live"); p.append(s); }
}

/* ---------- events ---------- */
$("h5Tabs").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-v]");
  if (!b) return;
  for (const x of $("h5Tabs").children) x.classList.toggle("is-on", x === b);
  state.type = b.dataset.v;
  renderBadges();
});
$("h5More").addEventListener("click", () => { state.open = !state.open; renderBadges(); });
$("h5Form").addEventListener("submit", (e) => {
  e.preventDefault();
  const login = normalizeLogin($("h5Name").value);
  location.href = login ? `/badges/?user=${encodeURIComponent(login)}` : "/badges/";
});

async function init() {
  const get = (u) => fetch(u, { cache: "no-cache" }).then((r) => r.json()).catch(() => ({}));
  const [d, cl, em, ch] = await Promise.all([get("/data/badges.json"), get("/data/changelog.json"), get("/data/emotes.json"), fetchChannel()]);
  const badges = d.badges || [];
  state.rows = build(badges);
  $("h5BadgeCount").textContent = String(state.rows.length);
  renderBadges();
  renderUpdates(badges, cl);
  const emotes = renderEmotes(em);
  renderStream(ch);
  renderNums(state.rows, new Set(badges.map((b) => b.setID)).size, emotes, ch);
  if (d.syncedAt) { const s = $("footerSync"); if (s) s.textContent = `Updated ${formatDate(d.syncedAt)}`; }
  setInterval(renderBadges, 60_000);
}
init();
