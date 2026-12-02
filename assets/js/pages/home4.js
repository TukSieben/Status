// Home v4 (preview): badge orbit hero, next-drop countdown, bento grid, 30-day timeline.
import "../lib/background.js?v=31";
import { $, el, badgeHref, statusOf, formatDate, normalizeLogin, compactNumber } from "../lib/utils.js";
import { paintLiveIndicators, fetchChannel } from "../lib/twitch.js";

const DAY = 86_400_000;
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const img = (b) => b.image4x || b.image2x || b.image1x || "";
const isFree = (b) => b.cost === "free";

function dur(ms, withSec = false) {
  const d = Math.max(0, ms);
  const days = Math.floor(d / DAY), h = Math.floor((d / 3_600_000) % 24), m = Math.floor((d / 60_000) % 60), s = Math.floor((d / 1000) % 60);
  if (withSec) return { days, h, m, s };
  return days ? `${days}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}
const day = (t) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });

function unique(list) {
  const seen = new Set();
  return list.filter((b) => !seen.has(b.setID) && seen.add(b.setID));
}

/* ---------- counters that count up once ---------- */
function countUp(node, to) {
  if (calm) { node.textContent = to.toLocaleString("en-US"); return; }
  const t0 = performance.now(), from = 0, ms = 1100;
  const step = (t) => {
    const k = Math.min(1, (t - t0) / ms), e = 1 - (1 - k) ** 3;
    node.textContent = Math.round(from + (to - from) * e).toLocaleString("en-US");
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* ---------- hero orbit: live badges circling a core, with depth ---------- */
function orbit(badges) {
  const stage = $("h4Orbit");
  const rings = [{ r: 0.34, speed: 0.11 }, { r: 0.44, speed: -0.075 }, { r: 0.54, speed: 0.05 }];
  const items = badges.slice(0, 18).map((b, i) => {
    const ring = rings[i % 3];
    const a = el("a", "h4-orb");
    a.href = badgeHref(b);
    a.setAttribute("aria-label", b.title);
    const im = el("img"); im.src = img(b); im.alt = ""; im.width = 72; im.height = 72; im.decoding = "async";
    a.append(im);
    stage.append(a);
    const perRing = Math.ceil(Math.min(18, badges.length) / 3);
    return { a, b, ring, phase: (Math.floor(i / 3) / perRing) * Math.PI * 2 + (i % 3) * 0.6 };
  });
  const tip = $("h4Tip");
  let paused = false, t = 0, last = performance.now();
  for (const it of items) {
    it.a.addEventListener("pointerenter", () => {
      paused = true;
      tip.replaceChildren(el("b", "", it.b.title), el("small", "", `${isFree(it.b) ? "Free" : "Paid"} · ends in ${dur(Date.parse(it.b.endAt) - Date.now())}`));
      tip.classList.add("is-on");
    });
    it.a.addEventListener("pointerleave", () => { paused = false; tip.classList.remove("is-on"); });
  }
  const frame = (now) => {
    const dt = Math.min(64, now - last); last = now;
    if (!paused && !calm) t += dt / 1000;
    const W = stage.clientWidth, H = stage.clientHeight, cx = W / 2, cy = H / 2;
    for (const it of items) {
      const ang = it.phase + t * it.ring.speed * Math.PI;
      const R = it.ring.r * W;
      const x = Math.cos(ang) * R, y = Math.sin(ang) * R * 0.36;
      const depth = (Math.sin(ang) + 1) / 2; // 0 back … 1 front
      const s = 0.55 + depth * 0.55;
      it.a.style.transform = `translate(${cx + x - 36}px, ${cy + y - 36}px) scale(${s.toFixed(3)})`;
      it.a.style.zIndex = String(Math.round(depth * 100));
      it.a.style.opacity = (0.35 + depth * 0.65).toFixed(2);
      it.a.style.filter = depth < 0.35 ? `blur(${((0.35 - depth) * 4).toFixed(1)}px)` : "none";
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/* ---------- next drop: big ticking countdown ---------- */
function nextDrop(upcoming) {
  const box = $("h4Next");
  const n = upcoming[0];
  if (!n) { box.parentElement.remove(); return; }
  box.href = badgeHref(n);
  const pic = el("div", "h4-next-pic");
  const im = el("img"); im.src = img(n); im.alt = ""; im.width = 120; im.height = 120;
  pic.append(im);
  const copy = el("div", "h4-next-copy");
  copy.append(el("span", "h4-kicker", "Next drop"), el("h2", "", n.title), el("p", "", `${n.game || ""}${n.game ? " · " : ""}${day(Date.parse(n.startAt))}, ${new Date(Date.parse(n.startAt)).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}`));
  const clock = el("div", "h4-clock");
  const cells = ["Days", "Hours", "Min", "Sec"].map((label) => {
    const c = el("div", "h4-cell");
    const v = el("b", "", "00");
    c.append(v, el("small", "", label));
    clock.append(c);
    return v;
  });
  const more = el("span", "h4-next-more", upcoming.length > 1 ? `+${upcoming.length - 1} more coming` : "How to get it →");
  box.replaceChildren(pic, copy, clock, more);
  const tick = () => {
    const d = dur(Date.parse(n.startAt) - Date.now(), true);
    [d.days, d.h, d.m, d.s].forEach((v, i) => {
      const s = String(v).padStart(2, "0");
      if (cells[i].textContent !== s) { cells[i].textContent = s; if (!calm) { cells[i].classList.remove("is-flip"); void cells[i].offsetWidth; cells[i].classList.add("is-flip"); } }
    });
  };
  tick();
  setInterval(tick, 1000);
}

/* ---------- bento ---------- */
function liveList(active) {
  const now = Date.now();
  $("h4LiveList").replaceChildren(...active.slice(0, 7).map((b) => {
    const a = el("a", "h4-row");
    a.href = badgeHref(b);
    const im = el("img"); im.src = img(b); im.alt = ""; im.width = 44; im.height = 44; im.loading = "lazy";
    const mid = el("div", "h4-row-mid");
    const top = el("div", "h4-row-top");
    top.append(el("b", "", b.title), el("span", `h4-tag ${isFree(b) ? "is-free" : "is-paid"}`, isFree(b) ? "Free" : "Paid"));
    const start = Date.parse(b.startAt), end = Date.parse(b.endAt);
    const left = Math.max(0, Math.min(1, (end - now) / (end - start || 1)));
    const bar = el("div", "h4-bar");
    const fill = el("i"); fill.style.width = `${(left * 100).toFixed(1)}%`;
    if (left < 0.15) bar.classList.add("is-low");
    bar.append(fill);
    mid.append(top, bar);
    const right = el("div", "h4-row-right");
    right.append(el("b", "", dur(end - now)), el("small", "", "left"));
    a.append(im, mid, right);
    return a;
  }));
}

function ending(active) {
  const soon = [...active].sort((a, b) => Date.parse(a.endAt) - Date.parse(b.endAt)).slice(0, 3);
  $("h4Ending").replaceChildren(...soon.map((b) => {
    const a = el("a", "h4-mini");
    a.href = badgeHref(b);
    const im = el("img"); im.src = img(b); im.alt = ""; im.width = 36; im.height = 36; im.loading = "lazy";
    const tx = el("span", "h4-mini-tx");
    tx.append(el("b", "", b.title), el("small", "", b.game || ""));
    a.append(im, tx, el("span", "h4-mini-time", dur(Date.parse(b.endAt) - Date.now())));
    return a;
  }));
}

function rarest(active) {
  const c = active.filter((b) => Number(b.userCount) > 0).sort((a, b) => a.userCount - b.userCount)[0];
  const box = $("h4Rare");
  if (!c) { box.closest(".h4-card").remove(); return; }
  const a = el("a", "h4-rare-box");
  a.href = badgeHref(c);
  const im = el("img"); im.src = img(c); im.alt = ""; im.width = 64; im.height = 64;
  const num = el("b", "h4-rare-num", "0");
  a.append(im, num, el("span", "", `people own ${c.title}`));
  box.replaceChildren(a);
  countUp(num, Number(c.userCount));
}

async function stream() {
  const box = $("h4Stream");
  let s = null;
  try {
    const r = await fetch("https://gql.twitch.tv/gql", { method: "POST", headers: { "Client-ID": "kimne78kx3ncx6brgo4mv6wki5h1ko" },
      body: JSON.stringify({ query: '{ user(login:"badgestatus"){ stream{ id viewersCount game{ displayName } } } }' }) }).then((x) => x.json());
    s = r?.data?.user?.stream;
  } catch {}
  if (s?.id) {
    const f = el("iframe");
    f.src = `https://player.twitch.tv/?channel=badgestatus&parent=${location.hostname}&muted=true&autoplay=true`;
    f.allowFullscreen = true;
    f.title = "BadgeStatus live stream";
    box.replaceChildren(f);
    const meta = el("div", "h4-stream-meta");
    meta.append(el("span", "h4-onair", "Live"), el("span", "", `${compactNumber(s.viewersCount)} watching${s.game ? ` · ${s.game.displayName}` : ""}`));
    box.after(meta);
  } else {
    const off = el("a", "h4-offline");
    off.href = "https://www.twitch.tv/badgestatus"; off.target = "_blank"; off.rel = "noopener noreferrer";
    off.append(el("b", "", "Offline right now"), el("span", "", "Follow to know when the next badge stream starts."));
    box.replaceChildren(off);
  }
}

function updates(events, byId) {
  const T = { added: "Added", updated: "Changed", removed: "Removed" };
  $("h4Updates").replaceChildren(...events.slice(0, 5).map((e) => {
    const b = byId.get(e.setID) || {};
    const a = el(b.setID ? "a" : "div", `h4-up is-${e.type}`);
    if (b.setID) a.href = badgeHref(b);
    const im = el("img"); im.src = b.image2x || e.image2x || ""; im.alt = ""; im.width = 28; im.height = 28; im.loading = "lazy";
    const tx = el("span", "h4-up-tx");
    tx.append(el("b", "", e.title || b.title || e.setID), el("small", "", `${T[e.type] || e.type} · ${day(Date.parse(e.timestamp))}`));
    a.append(im, tx);
    return a;
  }));
}

function emotes(doc) {
  const list = [...(doc.emotes || [])].sort((a, b) => (Date.parse(b.addedAt || 0) || 0) - (Date.parse(a.addedAt || 0) || 0) || a.order - b.order).slice(0, 12);
  $("h4Emotes").replaceChildren(...list.map((e) => {
    const s = el("a", "h4-emote");
    s.href = "/emotes/";
    s.title = e.name;
    const im = el("img"); im.src = `https://static-cdn.jtvnw.net/emoticons/v2/${e.id}/default/dark/2.0`; im.alt = e.name; im.loading = "lazy"; im.width = 40; im.height = 40;
    s.append(im);
    return s;
  }));
}

/* ---------- 30-day timeline: grouped campaigns, free/paid at a glance ---------- */
function gantt(badges) {
  const now = Date.now();
  const from = now - 3 * DAY, to = now + 30 * DAY;
  const span = to - from;
  const pct = (t) => `${(((t - from) / span) * 100).toFixed(3)}%`;
  // badges of one campaign (same game, same dates, same cost) become one row
  const groups = new Map();
  for (const b of unique(badges)) {
    const s = Date.parse(b.startAt), e = Date.parse(b.endAt);
    if (Number.isNaN(s) || Number.isNaN(e) || e <= now || s >= to) continue;
    const key = `${b.game || b.title}|${s}|${e}|${isFree(b)}`;
    if (!groups.has(key)) groups.set(key, { s, e, free: isFree(b), game: b.game || "", list: [] });
    groups.get(key).list.push(b);
  }
  const all = [...groups.values()];
  const soon = all.filter((g) => g.s > now).sort((x, y) => x.s - y.s);
  const live = all.filter((g) => g.s <= now).sort((x, y) => x.e - y.e);

  const root = $("h4Gantt");
  const legend = el("div", "h4-g-legend");
  const key = (cls, text) => { const k = el("span", `h4-g-key ${cls}`); k.append(el("i"), text); return k; };
  legend.append(key("is-free", "Free — watch to earn"), key("is-paid", "Paid — sub or gift"), key("is-soon", "Not started yet"));

  const grid = el("div", "h4-g-grid");
  const scale = el("div", "h4-g-scale");
  for (let t = from - (from % DAY) + DAY; t < to; t += DAY) {
    const d = new Date(t);
    if (d.getUTCDay() === 1) {
      const m = el("span", "", d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }));
      m.style.left = pct(t);
      scale.append(m);
    }
  }
  const today = el("div", "h4-g-today");
  today.style.setProperty("--t", ((now - from) / span).toFixed(4));
  today.append(el("span", "", "Today"));
  grid.append(scale, today);

  const section = (title, rows, upcoming) => {
    if (!rows.length) return;
    grid.append(el("div", "h4-g-sec", `${title} · ${rows.reduce((n, g) => n + g.list.length, 0)}`));
    for (const g of rows) {
      const first = g.list[0];
      const row = el("a", `h4-g-row ${g.free ? "is-free" : "is-paid"}${upcoming ? " is-soon" : ""}`);
      row.href = badgeHref(first);
      const label = el("span", "h4-g-label");
      const pics = el("span", "h4-g-pics");
      for (const b of g.list.slice(0, 3)) { const im = el("img"); im.src = b.image2x || img(b); im.alt = ""; im.width = 30; im.height = 30; im.loading = "lazy"; pics.append(im); }
      const tx = el("span", "h4-g-tx");
      const name = g.list.length === 1 ? first.title : `${first.title} +${g.list.length - 1}`;
      const sub = el("small");
      sub.append(el("em", `h4-g-cost ${g.free ? "is-free" : "is-paid"}`, g.free ? "Free" : "Paid"), g.game && g.game !== first.title ? g.game : g.list.length > 1 ? `${g.list.length} badges` : "");
      tx.append(el("b", "", name), sub);
      label.append(pics, tx);
      const track = el("span", "h4-g-track");
      const s = Math.max(from, g.s), e = Math.min(to, g.e);
      const bar = el("span", "h4-g-bar");
      bar.style.left = pct(s);
      bar.style.width = `${Math.max(1.4, ((e - s) / span) * 100).toFixed(3)}%`;
      bar.title = `${g.list.map((b) => b.title).join(", ")}\n${day(g.s)} – ${day(g.e)} · ${g.free ? "Free" : "Paid"}`;
      bar.append(el("small", "", upcoming ? `Starts ${day(g.s)}` : `Ends ${day(g.e)}`));
      track.append(bar);
      row.append(label, track);
      grid.append(row);
    }
  };
  section("Coming soon", soon, true);
  section("Live now", live.slice(0, 14), false);
  root.replaceChildren(legend, grid);
  if (!all.length) root.append(el("p", "h4-muted", "Nothing scheduled yet."));
}

/* ---------- boot ---------- */
$("h4Form").addEventListener("submit", (e) => {
  e.preventDefault();
  const login = normalizeLogin($("h4Input").value);
  location.href = login ? `/badges/?user=${encodeURIComponent(login)}` : "/badges/";
});

async function init() {
  const [bd, cl, em] = await Promise.all([
    fetch("/data/badges.json").then((r) => r.json()).catch(() => ({})),
    fetch("/data/changelog.json").then((r) => r.json()).catch(() => ({})),
    fetch("/data/emotes.json").then((r) => r.json()).catch(() => ({})),
  ]);
  const badges = bd.badges || [];
  const now = Date.now();
  const active = unique(badges.filter((b) => statusOf(b, now) === "active")).sort((a, b) => Date.parse(a.endAt) - Date.parse(b.endAt));
  const upcoming = unique(badges.filter((b) => statusOf(b, now) === "upcoming")).sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt));
  const week = upcoming.filter((b) => Date.parse(b.startAt) - now < 7 * DAY).length;

  countUp($("h4LiveCount"), active.length);
  countUp($("h4CoreNum"), active.length);
  const stats = $("h4Stats");
  const stat = (n, label) => { const s = el("div", "h4-stat"); const b = el("b", "", "0"); s.append(b, el("span", "", label)); stats.append(s); countUp(b, n); };
  stat(active.length, "live now");
  stat(week, "dropping this week");
  stat(badges.length, "global badges");
  stat((em.emotes || []).length, "global emotes");

  orbit([...active, ...upcoming]);
  nextDrop(upcoming);
  liveList(active);
  ending(active);
  rarest(active);
  updates(cl.events || [], new Map(badges.map((b) => [b.setID, b])));
  emotes(em);
  gantt(badges);
  stream();
  if (bd.syncedAt) $("footerSync").textContent = `Updated ${formatDate(bd.syncedAt)}`;
  fetchChannel().then(paintLiveIndicators).catch(() => {});
}
init();
