// Full-screen view for the two Sea of Thieves "Festival of Giving" badges (Festive Gift: 2 subs, Festive Skull: 3 subs)
// side by side, each with how to get it. Same data + meme logic as arcraiders.js / granturismo.js.
import { startChatEcho, avatarOf } from "../lib/chat-echo.js?v=8";
import { startPixelAlien } from "../lib/pixel-alien.js?v=7";
import { startMeme } from "../lib/meme.js?v=3";
import { startHunters } from "../lib/hunters.js?v=1";
import { startFollowGoal } from "../lib/follow-goal.js?v=1";
import { startLiveTag } from "../lib/live-tag.js?v=5";
import { $, el, badgeImg, loadBadges, watchBadges, reloadOnUpdate } from "../lib/utils.js";

const params = new URLSearchParams(location.search);
const GAME = "Sea of Thieves";
const SHOW_PAID = params.get("paid") !== "0";
const MOTION = params.get("motion") !== "0";
if (MOTION) document.body.classList.add("st-motion");
// chat command + meme key, same as the bot's alias (KNOWN_ALIASES in the bot's commands.js)
const CMD = (params.get("cmd") || "SOT").replace(/^!/, "").toUpperCase();
const NS = "http://www.w3.org/2000/svg";

/* What's known if the snapshot misses them (badges.json, Dec 11 2026). Real data replaces this field by field. */
const cdn = (id) => ({ image1x: `https://static-cdn.jtvnw.net/badges/v1/${id}/1`, image2x: `https://static-cdn.jtvnw.net/badges/v1/${id}/2`, image4x: `https://static-cdn.jtvnw.net/badges/v1/${id}/3` });
const KNOWN = [
  { setID: "festive-gift", version: "1", title: "Festive Gift", cost: "paid", objective: "2x Tier 1 Subs or Gift 2 Tier 1 Subs in Sea of Thieves",
    startAt: "2026-12-11T10:00:00Z", endAt: "2026-12-30T09:59:00Z", ...cdn("5b63e522-4e0b-4051-bf00-fdeaa7681d0c") },
  { setID: "festive-skull", version: "1", title: "Festive Skull", cost: "paid", objective: "3x Tier 1 Subs or Gift 3 Tier 1 Subs in Sea of Thieves",
    startAt: "2026-12-11T10:00:00Z", endAt: "2026-12-30T09:59:00Z", ...cdn("65dd8be5-ce43-4edb-b51e-6b2e4894746b") },
];
const KNOWN_DAYS = {};
const SETS = new Set(KNOWN.map((b) => b.setID));
/** "3x Tier 1 Subs …" → 3 (how many subs or gifts unlock it) */
const subsNeeded = (b) => Number(String(b.objective || "").match(/(\d+)\s*x\s/i)?.[1] || String(b.objective || "").match(/gift\s+(\d+)/i)?.[1] || 1);

let badges = [];

function fit() {
  $("stage").style.transform = `scale(${Math.min(innerWidth / 1920, innerHeight / 1080)})`;
}
addEventListener("resize", fit);
fit();

const base = (t) => String(t || "").replace(/\s*\((subscribe|watch|sub)\)\s*$/i, "").replace(/[.\s]+$/, "").trim().toLowerCase();
const isSub = (b) => /subscri|gift/i.test(b.objective || "") || /\((subscribe|sub)\)/i.test(`${b.game} ${b.eventName}`) || (!b.objective && b.cost === "paid");
const watchTime = (b) => String(b.objective || "").match(/^watch\s+(.+?)\s+in\s/i)?.[1] || null;
const pretty = (t) => (t || "").replace(/^(\d+)h$/, (_, h) => `${h} hour${h === "1" ? "" : "s"}`).replace(/^(\d+)m$/, "$1 minutes");
const short = (t) => (t || "").replace(/^(\d+)h$/, "$1 h").replace(/^(\d+)m$/, "$1 min");

function rel(ms) {
  const diff = Math.max(0, ms - Date.now());
  const d = Math.floor(diff / 86_400_000);
  const h = Math.floor((diff / 3_600_000) % 24);
  const m = Math.floor((diff / 60_000) % 60);
  return d > 0 ? `${d}d ${h}h ${String(m).padStart(2, "0")}m` : `${h}h ${String(m).padStart(2, "0")}m`;
}
const fmt = (ms, zone) => new Date(ms).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: zone });
const day = (ms) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** The two known badges (real data where the snapshot has it) + any other live Sea of Thieves badge. Fewest subs first. */
function arcBadges(now = Date.now()) {
  const latest = new Map();
  for (const b of badges) {
    if (!SETS.has(b.setID) && base(b.game) !== "sea of thieves" && base(b.eventName) !== "sea of thieves") continue;
    const prev = latest.get(b.setID);
    if (!prev || Number(b.version) > Number(prev.version)) latest.set(b.setID, b);
  }
  const out = [];
  for (const k of KNOWN) {
    const real = latest.get(k.setID);
    const b = { ...k };
    if (real) for (const [key, v] of Object.entries(real)) if (v !== null && v !== undefined && v !== "") b[key] = v;
    out.push(b);
    latest.delete(k.setID);
  }
  for (const b of latest.values()) {
    const end = Date.parse(b.endAt || "");
    if (!Number.isNaN(end) && end > now) out.push(b);
  }
  return out
    .map((b) => {
      const start = Date.parse(b.startAt || ""), end = Date.parse(b.endAt || "");
      const live = !Number.isNaN(end) && end > now && (Number.isNaN(start) || start <= now);
      const ended = !Number.isNaN(end) && end <= now;
      return { b, start, end, live, ended, sub: isSub(b), days: KNOWN_DAYS[b.setID] };
    })
    .filter((x) => !x.ended && (SHOW_PAID || !x.sub))
    .sort((a, c) => subsNeeded(a.b) - subsNeeded(c.b));
}

/* ---------- brass compass ring around a badge ---------- */
function svg(tag, attrs = {}, parent) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  parent?.append(n);
  return n;
}
function ring() {
  const s = svg("svg", { viewBox: "0 0 300 300", class: "st-ring", "aria-hidden": "true" });
  svg("circle", { cx: 150, cy: 150, r: 138, class: "st-ring-outer" }, s);
  svg("circle", { cx: 150, cy: 150, r: 118, class: "st-ring-inner" }, s);
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2, major = i % 6 === 0;
    const r0 = major ? 124 : 128, r1 = 134;
    svg("line", { x1: (150 + Math.cos(a) * r0).toFixed(1), y1: (150 + Math.sin(a) * r0).toFixed(1), x2: (150 + Math.cos(a) * r1).toFixed(1), y2: (150 + Math.sin(a) * r1).toFixed(1), class: major ? "st-tick is-major" : "st-tick" }, s);
  }
  for (let i = 0; i < 4; i++) {   // N / E / S / W points
    const g = svg("g", { transform: `rotate(${i * 90} 150 150)` }, s);
    svg("path", { d: "M150 2 L158 20 L150 15 L142 20 Z", class: "st-ring-pt" }, g);
  }
  return s;
}

const chip = (k, v, cls = "") => { const c = el("div", `st-chip ${cls}`.trim()); c.append(el("small", "", k), el("b", "", v)); return c; };

function steps(x) {
  const n = subsNeeded(x.b);
  return [
    ["You're in the right place: this stream is in ", el("b", "", GAME), "."],
    ["Sub or gift ", el("b", "", `${n} Tier 1 subs`), " right here. ", el("b", "", "Prime doesn't count"), "."],
    [`Your subs add up: sub #${n} unlocks it. Then equip it in your chat badges.`],
  ];
}
const howBig = (x) => `${subsNeeded(x.b)} subs or gifts here`;
const howLine = () => "Tier 1 or gift subs · Prime doesn't count";

function when(x) {
  const startTxt = !Number.isNaN(x.start) ? day(x.start) : x.days?.start || "TBA";
  const endTxt = !Number.isNaN(x.end) ? day(x.end) : x.days?.end || "TBA";
  return { startTxt, endTxt, started: !Number.isNaN(x.start) && x.start <= Date.now() };
}

function card(x, i) {
  const c = el("article", `st-card st-panel ${x.sub ? "is-sub" : "is-free"}`);
  const top = el("div", "st-card-top");
  top.append(el("span", "st-tag", `${subsNeeded(x.b)} subs`), el("span", "st-card-no", `0${i + 1}`),
    el("span", `st-card-state${x.live ? " is-live" : ""}`, x.live ? "Live now" : "Coming soon"));
  const hero = el("div", "st-card-hero");
  const frame = el("div", "st-frame");
  frame.append(ring(), badgeImg(x.b, "st-badge", 4));
  const info = el("div", "st-card-info");
  info.append(el("div", "st-card-k", i ? "Then this one" : "Start here"), el("h2", "st-card-name", x.b.title), el("div", "st-card-how", howBig(x)), el("div", "st-card-line", howLine(x)));
  hero.append(frame, info);
  const ol = el("ol", "st-steps");
  ol.append(...steps(x).map((parts, n) => { const li = el("li"); const s = el("span"); s.append(...parts); li.append(el("em", "", String(n + 1)), s); return li; }));
  const { startTxt, endTxt, started } = when(x);
  const n = Number(x.b.userCount) || 0;
  const meta = el("div", "st-meta");
  meta.append(chip(started ? "Started" : "Starts", startTxt), chip("Ends", endTxt), chip("Have it", n ? n.toLocaleString("en-US") : "—"));
  c.append(top, hero, ol, meta);
  return c;
}

function sideCard(x) {
  const c = el("div", `st-mini st-panel ${x.sub ? "is-sub" : "is-free"}`);
  const t = el("div", "st-mini-text");
  t.append(el("span", "st-tag", `${subsNeeded(x.b)} subs`), el("div", "st-mini-name", x.b.title), el("div", "st-mini-how", howBig(x)));
  c.append(badgeImg(x.b, "st-mini-img", 4), t);
  return c;
}

let lastKey = "";
function render() {
  const now = Date.now();
  const list = arcBadges(now);
  const live = list.filter((x) => x.live);
  const timed = list.filter((x) => !Number.isNaN(x.start) || !Number.isNaN(x.end));
  const upcoming = !live.length;

  // clock: ends (live) · starts (dated) · the announced day (no time yet) · soon
  const starts = list.map((x) => x.start).filter((t) => !Number.isNaN(t) && t > now);
  const target = live.length ? Math.min(...live.map((x) => x.end)) : starts.length ? Math.min(...starts) : NaN;
  const dayOnly = Number.isNaN(target) ? list.find((x) => x.days && now < x.days.startMs + 86_400_000) : null;
  $("stClockLabel").textContent = !list.length ? "No badges" : live.length ? "Ends in" : Number.isNaN(target) ? "Starts" : "Starts in";
  const clock = $("stClock");
  const text = !list.length ? "—" : !Number.isNaN(target) ? rel(target) : dayOnly ? dayOnly.days.start : "Soon";
  if (clock.dataset.text !== text) {
    clock.dataset.text = text;
    const parts = /^\d+[dhm]/.test(text) ? text.match(/(\d+)([dhm])/g) : null;
    if (parts) {
      const UNIT = { d: "Days", h: "Hrs", m: "Min" };
      clock.replaceChildren(...parts.map((p) => {
        const c = el("span", "st-cell");
        c.append(el("b", "", p.slice(0, -1).padStart(2, "0")), el("small", "", UNIT[p.slice(-1)]));
        return c;
      }));
      clock.classList.remove("is-word");
    } else {
      clock.replaceChildren(el("span", "st-word", text));
      clock.classList.add("is-word");
    }
  }
  $("stDate").textContent = !Number.isNaN(target) ? `${fmt(target, "Europe/Berlin")} CET · ${fmt(target, "UTC")} UTC` : list.length ? "Exact time not announced yet" : "";
  $("stage").classList.toggle("is-soon", upcoming);

  const key = list.map((x) => `${x.b.setID}:${x.b.userCount}:${x.live}:${x.start}:${x.end}`).join(",") + timed.length;
  if (key === lastKey) return;
  lastKey = key;

    $("stSub").textContent = list.length === 2 ? "Two festive chat badges · 2 subs and 3 subs" : list.length ? "Festive chat badge for subs" : "Festival of Giving";
  $("stState").textContent = live.length ? "Live now" : !Number.isNaN(target) ? `Drops ${fmt(target, "Europe/Berlin")} CET` : "Coming soon";

  const cards = $("stCards");
  cards.classList.toggle("is-single", list.length === 1);
  cards.replaceChildren(...(list.length ? list.slice(0, 2).map(card) : [el("div", "st-empty st-panel", "No Sea of Thieves badges right now")]));

  const side = $("stSide");
  const cmd = el("div", "st-mini-cmd st-panel");
  cmd.append("Type ", el("b", "", `!${CMD}`), " for details");
  side.replaceChildren(...list.slice(0, 2).map(sideCard), cmd);

  const foot = el("div");
  foot.append("Type ", el("b", "", `!${CMD}`), " in chat for details");
  $("stCmd").replaceChildren(foot);
}

const data = await loadBadges();
badges = data.badges;
render();
setInterval(render, 20_000);
watchBadges((next) => { badges = next.badges; lastKey = ""; render(); }, { syncedAt: data.syncedAt, intervalMs: 60_000 });
reloadOnUpdate();

/* chat bubbles, top hunters, follower goal, alien — in the page's colours */
const stage = $("stage");
stage.style.setProperty("--echo-bg", "rgba(6, 30, 38, 0.97)");
stage.style.setProperty("--echo-border", "rgba(226, 182, 90, 0.32)");
stage.style.setProperty("--echo-accent", "#e2b65a");
let goalBox = null;
const hunters = startHunters($("stHunters"), { avatarOf });
const alien = startPixelAlien(stage, { left: 1236, top: 58, size: 96, accent: "#e2b65a", bg: "rgba(6, 30, 38, .97)", text: "#f3ead6", bubble: "left" });
function alienCommand(name, cmd) {
  if (!alien) return;
  const mine = cmd && cmd.slice(1).toUpperCase().startsWith(CMD);
  alien.hop(mine ? ["2 subs = Gift", "3 subs = Skull"] : ["Ahoy!", name]);
}
const echo = startChatEcho(stage, {
  position: { right: 76, bottom: 150 },
  getBadges: () => badges,
  onFollow: (name) => { goalBox?.bump(); alien?.cheer(["Welcome!", name]); },
  onCommand: (name, login, cmd) => { hunters?.add(name, login); alienCommand(name, cmd); },
});
goalBox = startFollowGoal($("stGoal"), { onMilestone: (m) => echo?.celebrate(`${m.toLocaleString("en-US")} followers`) });

startLiveTag(stage);

/* Meme clip (MEME_SOT in the server's .env): ffmpeg draws it at stage x 40, y 116, 1536 × 864 (stream.js MEME_SLOT) */
startMeme($("stMeme"), CMD, (on) => stage.classList.toggle("has-meme", on));
