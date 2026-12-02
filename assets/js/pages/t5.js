// Compact table design (preview): every live and upcoming badge as one sortable table.
import { badgeHref, statusOf, formatDate, normalizeLogin, compactNumber } from "../lib/utils.js";

const $ = (id) => document.getElementById(id);
const DAY = 86_400_000;
const state = { rows: [], type: "all", q: "", sort: "time", asc: true };

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function left(ms) {
  const d = Math.max(0, ms);
  const days = Math.floor(d / DAY), h = Math.floor((d / 3_600_000) % 24), m = Math.floor((d / 60_000) % 60);
  return days ? `${days}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}

function how(b) {
  const o = b.objective || "";
  const multi = /(\d+)x Tier 1/i.exec(o);
  if (multi) return `${multi[1]} subs or gifts`;
  if (/subscribe|gift/i.test(o)) return /watch\s+(\d+[mh])/i.test(o) ? `Sub + watch ${/watch\s+(\d+[mh])/i.exec(o)[1]}` : "Sub or gift";
  const w = /watch\s+(\d+[mh])/i.exec(o);
  if (w) return `Watch ${w[1]}`;
  if (/watch stream/i.test(o)) return "Watch";
  return b.cost === "paid" ? "Sub or gift" : "—";
}

function unique(list) {
  const seen = new Set();
  return list.filter((b) => !seen.has(b.setID) && seen.add(b.setID));
}

function build(badges) {
  const now = Date.now();
  return unique(badges)
    .map((b) => ({ b, st: statusOf(b, now) }))
    .filter((x) => x.st === "active" || x.st === "upcoming")
    .map(({ b, st }) => ({
      b, st,
      title: b.title || "", game: b.game || "", cost: b.cost === "free" ? "free" : "paid", how: how(b),
      time: st === "upcoming" ? Date.parse(b.startAt) : Date.parse(b.endAt),
      owners: Number(b.userCount) || 0,
    }));
}

function sorter(a, b) {
  const k = state.sort;
  const v = k === "title" || k === "game" || k === "cost" || k === "how" ? a[k].localeCompare(b[k]) : a[k] - b[k];
  return state.asc ? v : -v;
}

function row(r) {
  const tr = el("tr", "t5-row");
  tr.addEventListener("click", (e) => { if (e.metaKey || e.ctrlKey) window.open(badgeHref(r.b)); else location.href = badgeHref(r.b); });
  const c1 = el("td", "c-badge");
  const a = el("a", "t5-b");
  a.href = badgeHref(r.b);
  const im = el("img"); im.src = r.b.image2x || r.b.image4x || ""; im.alt = ""; im.width = 28; im.height = 28; im.loading = "lazy";
  a.append(im, el("span", "", r.title));
  c1.append(a);
  const c2 = el("td", "c-game", r.game || "—");
  const c3 = el("td", "c-type");
  const t = el("span", `t5-type is-${r.cost}`); t.append(el("i"), r.cost === "free" ? "Free" : "Paid"); c3.append(t);
  const c4 = el("td", "c-how", r.how);
  const ms = r.time - Date.now();
  const c5 = el("td", `c-time${r.st === "active" && ms < 2 * DAY ? " is-soon" : ""}`);
  c5.append(r.st === "upcoming" ? `in ${left(ms)}` : left(ms), el("small", "", r.st === "upcoming" ? "starts" : "left"));
  c5.title = formatDate(new Date(r.time).toISOString());
  const c6 = el("td", "c-own", r.owners ? compactNumber(r.owners) : "—");
  tr.append(c1, c2, c3, c4, c5, c6);
  return tr;
}

function render() {
  const q = state.q.trim().toLowerCase();
  const list = state.rows.filter((r) => (state.type === "all" || r.cost === state.type) && (!q || r.title.toLowerCase().includes(q) || r.game.toLowerCase().includes(q)));
  const body = $("t5Body");
  body.replaceChildren();
  const sec = (title, rows) => {
    if (!rows.length) return;
    const tr = el("tr", "t5-sec");
    const td = el("td", "", title);
    td.colSpan = 6;
    td.append(el("span", "", String(rows.length)));
    tr.append(td);
    body.append(tr, ...rows.sort(sorter).map(row));
  };
  sec("Coming soon", list.filter((r) => r.st === "upcoming"));
  sec("Live now", list.filter((r) => r.st === "active"));
  $("t5Empty").hidden = list.length > 0;
}

function summary(rows, syncedAt) {
  const live = rows.filter((r) => r.st === "active");
  const soon = rows.filter((r) => r.st === "upcoming");
  const free = live.filter((r) => r.cost === "free").length;
  const p = $("t5Summary");
  p.replaceChildren(el("b", "", String(live.length)), ` live right now (${free} free), `, el("b", "", String(soon.length)), " coming soon.");
  if (syncedAt) $("t5Synced").textContent = `Updated ${formatDate(syncedAt)}`;
}

async function liveDot() {
  try {
    const r = await fetch("https://gql.twitch.tv/gql", { method: "POST", headers: { "Client-ID": "kimne78kx3ncx6brgo4mv6wki5h1ko" },
      body: JSON.stringify({ query: '{ user(login:"badgestatus"){ stream{ id viewersCount } } }' }) }).then((x) => x.json());
    const s = r?.data?.user?.stream;
    if (s?.id) { $("t5Live").classList.add("is-live"); $("t5Live").querySelector("span").textContent = `Live · ${compactNumber(s.viewersCount)}`; }
  } catch {}
}

/* events */
$("t5Tabs").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-v]");
  if (!b) return;
  for (const x of $("t5Tabs").children) x.classList.toggle("is-on", x === b);
  state.type = b.dataset.v;
  render();
});
$("t5Search").addEventListener("input", (e) => { state.q = e.target.value; render(); });
for (const th of document.querySelectorAll("th[data-sort]")) {
  th.addEventListener("click", () => {
    const k = th.dataset.sort;
    state.asc = state.sort === k ? !state.asc : k === "time" || k === "title" || k === "game";
    state.sort = k;
    for (const x of document.querySelectorAll("th[data-sort]")) x.classList.remove("is-sorted", "is-asc");
    th.classList.add("is-sorted");
    if (state.asc) th.classList.add("is-asc");
    render();
  });
}
document.querySelector("th.is-sorted")?.classList.add("is-asc");
$("t5Form").addEventListener("submit", (e) => {
  e.preventDefault();
  const login = normalizeLogin($("t5Name").value);
  location.href = login ? `/badges/?user=${encodeURIComponent(login)}` : "/badges/";
});

async function init() {
  const d = await fetch("/data/badges.json").then((r) => r.json()).catch(() => ({}));
  state.rows = build(d.badges || []);
  summary(state.rows, d.syncedAt);
  render();
  setInterval(render, 30_000);
  liveDot();
}
init();
