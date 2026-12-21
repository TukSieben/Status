// Full-screen view for the two ARC Raiders badges (free: ARC Logo, sub: ARC Duck) side by side, each with how to get it.
// Same data + meme logic as the other game overlays (granturismo.js / aion.js). Until the badge snapshot has the two
// badges (or their dates), the page shows what's already known about them, so it works from day one.
import { startChatEcho, avatarOf } from "../lib/chat-echo.js?v=8";
import { startPixelAlien } from "../lib/pixel-alien.js?v=7";
import { startMeme } from "../lib/meme.js?v=3";
import { startHunters } from "../lib/hunters.js?v=1";
import { startFollowGoal } from "../lib/follow-goal.js?v=1";
import { startLiveTag } from "../lib/live-tag.js?v=5";
import { $, el, badgeImg, loadBadges, watchBadges, reloadOnUpdate } from "../lib/utils.js";

const params = new URLSearchParams(location.search);
const GAME = "ARC Raiders";
const SHOW_PAID = params.get("paid") !== "0";
const MOTION = params.get("motion") !== "0";
if (MOTION) document.body.classList.add("ar-motion");
// chat command + meme key, same as the bot's alias (KNOWN_ALIASES in the bot's commands.js)
const CMD = (params.get("cmd") || "ARC").replace(/^!/, "").toUpperCase();
const NS = "http://www.w3.org/2000/svg";

/* What's known before the snapshot has them (StreamDatabase, Dec 7 2026). Real data replaces this field by field. */
const cdn = (id) => ({ image1x: `https://static-cdn.jtvnw.net/badges/v1/${id}/1`, image2x: `https://static-cdn.jtvnw.net/badges/v1/${id}/2`, image4x: `https://static-cdn.jtvnw.net/badges/v1/${id}/3` });
const KNOWN = [
  { setID: "arc-logo", version: "1", title: "ARC Logo", cost: "free", objective: "Watch 30m in ARC Raiders",
    description: "Earned by watching a streamer in the ARC Raiders category for 30 minutes.", ...cdn("27ebe6aa-19bd-4d53-bf1e-3e3f12d50f3e") },
  { setID: "arc-duck", version: "1", title: "ARC Duck", cost: "paid", objective: "Purchase a Tier 1 subscription or a Tier 1 gift subscription in ARC Raiders",
    description: "Earned by subscribing to, or gifting a sub to, a streamer in the ARC Raiders category.", ...cdn("b8bfa57c-71ca-42d8-bad9-67f43285fb93") },
];
// Twitch's Winter Drops Fest post names the days of the sub campaign (Dec 8 – Jan 5), no times: shown until real times exist
const KNOWN_DAYS = { "arc-duck": { start: "Dec 8", end: "Jan 5", startMs: Date.UTC(2026, 11, 8) } };
const SETS = new Set(KNOWN.map((b) => b.setID));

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

/** The two known badges (real data where the snapshot has it) + any other live ARC Raiders badge. Free first. */
function arcBadges(now = Date.now()) {
  const latest = new Map();
  for (const b of badges) {
    if (!SETS.has(b.setID) && base(b.game) !== "arc raiders" && base(b.eventName) !== "arc raiders") continue;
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
    .sort((a, c) => Number(a.sub) - Number(c.sub));
}

/* ---------- scanner ring around a badge ---------- */
function svg(tag, attrs = {}, parent) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  parent?.append(n);
  return n;
}
function ring() {
  const s = svg("svg", { viewBox: "0 0 300 300", class: "ar-ring", "aria-hidden": "true" });
  svg("circle", { cx: 150, cy: 150, r: 138, class: "ar-ring-outer" }, s);
  svg("circle", { cx: 150, cy: 150, r: 118, class: "ar-ring-inner" }, s);
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2, major = i % 6 === 0;
    const r0 = major ? 124 : 128, r1 = 134;
    svg("line", { x1: (150 + Math.cos(a) * r0).toFixed(1), y1: (150 + Math.sin(a) * r0).toFixed(1), x2: (150 + Math.cos(a) * r1).toFixed(1), y2: (150 + Math.sin(a) * r1).toFixed(1), class: major ? "ar-tick is-major" : "ar-tick" }, s);
  }
  svg("path", { d: "M150 4 A146 146 0 0 1 296 150", class: "ar-ring-arc" }, s);
  svg("path", { d: "M150 296 A146 146 0 0 1 4 150", class: "ar-ring-arc" }, s);
  return s;
}

const chip = (k, v, cls = "") => { const c = el("div", `ar-chip ${cls}`.trim()); c.append(el("small", "", k), el("b", "", v)); return c; };

function steps(x) {
  if (x.sub) return [
    ["You're in the right place: this stream is in ", el("b", "", GAME), "."],
    ["Subscribe ", el("b", "", "Tier 1"), " or ", el("b", "", "gift 1 sub"), " right here. ", el("b", "", "Prime & renewals don't count"), "."],
    ["It unlocks right away. Equip it in your chat badges."],
  ];
  const t = pretty(watchTime(x.b)) || "30 minutes";
  return [
    ["You're in the right place: this stream is in ", el("b", "", GAME), "."],
    ["Watch for ", el("b", "", t), " while logged in."],
    ["Claim it at ", el("b", "", "twitch.tv/drops/inventory"), ", then equip it."],
  ];
}
const howBig = (x) => (x.sub ? "Sub or gift 1 sub here" : `Watch ${short(watchTime(x.b)) || "30 min"} here`);
const howLine = (x) => (x.sub ? "Tier 1 or gift · Prime doesn't count" : "Free · this stream counts");

function when(x) {
  const startTxt = !Number.isNaN(x.start) ? day(x.start) : x.days?.start || "TBA";
  const endTxt = !Number.isNaN(x.end) ? day(x.end) : x.days?.end || "TBA";
  return { startTxt, endTxt, started: !Number.isNaN(x.start) && x.start <= Date.now() };
}

function card(x, i) {
  const c = el("article", `ar-card ar-panel ${x.sub ? "is-sub" : "is-free"}`);
  const top = el("div", "ar-card-top");
  top.append(el("span", "ar-tag", x.sub ? "Sub badge" : "Free badge"), el("span", "ar-card-no", `0${i + 1}`),
    el("span", `ar-card-state${x.live ? " is-live" : ""}`, x.live ? "Live now" : "Coming soon"));
  const hero = el("div", "ar-card-hero");
  const frame = el("div", "ar-frame");
  frame.append(ring(), badgeImg(x.b, "ar-badge", 4));
  const info = el("div", "ar-card-info");
  info.append(el("div", "ar-card-k", x.sub ? "Paid · subscribe" : "Free · watch"), el("h2", "ar-card-name", x.b.title), el("div", "ar-card-how", howBig(x)), el("div", "ar-card-line", howLine(x)));
  hero.append(frame, info);
  const ol = el("ol", "ar-steps");
  ol.append(...steps(x).map((parts, n) => { const li = el("li"); const s = el("span"); s.append(...parts); li.append(el("em", "", String(n + 1)), s); return li; }));
  const { startTxt, endTxt, started } = when(x);
  const n = Number(x.b.userCount) || 0;
  const meta = el("div", "ar-meta");
  meta.append(chip(started ? "Started" : "Starts", startTxt), chip("Ends", endTxt), chip("Have it", n ? n.toLocaleString("en-US") : "—"));
  c.append(top, hero, ol, meta);
  return c;
}

function sideCard(x) {
  const c = el("div", `ar-mini ar-panel ${x.sub ? "is-sub" : "is-free"}`);
  const t = el("div", "ar-mini-text");
  t.append(el("span", "ar-tag", x.sub ? "Sub" : "Free"), el("div", "ar-mini-name", x.b.title), el("div", "ar-mini-how", howBig(x)));
  c.append(badgeImg(x.b, "ar-mini-img", 4), t);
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
  $("arClockLabel").textContent = !list.length ? "No badges" : live.length ? "Ends in" : Number.isNaN(target) ? "Starts" : "Starts in";
  const clock = $("arClock");
  const text = !list.length ? "—" : !Number.isNaN(target) ? rel(target) : dayOnly ? dayOnly.days.start : "Soon";
  if (clock.dataset.text !== text) {
    clock.dataset.text = text;
    const parts = /^\d+[dhm]/.test(text) ? text.match(/(\d+)([dhm])/g) : null;
    if (parts) {
      const UNIT = { d: "Days", h: "Hrs", m: "Min" };
      clock.replaceChildren(...parts.map((p) => {
        const c = el("span", "ar-cell");
        c.append(el("b", "", p.slice(0, -1).padStart(2, "0")), el("small", "", UNIT[p.slice(-1)]));
        return c;
      }));
      clock.classList.remove("is-word");
    } else {
      clock.replaceChildren(el("span", "ar-word", text));
      clock.classList.add("is-word");
    }
  }
  $("arDate").textContent = !Number.isNaN(target) ? `${fmt(target, "Europe/Berlin")} CET · ${fmt(target, "UTC")} UTC` : list.length ? "Exact time not announced yet" : "";
  $("stage").classList.toggle("is-soon", upcoming);

  const key = list.map((x) => `${x.b.setID}:${x.b.userCount}:${x.live}:${x.start}:${x.end}`).join(",") + timed.length;
  if (key === lastKey) return;
  lastKey = key;

  const free = list.filter((x) => !x.sub).length, paid = list.filter((x) => x.sub).length;
  $("arSub").textContent = free && paid ? `${list.length === 2 ? "Two" : list.length} new chat badges · ${free} free, ${paid} sub` : free ? "New free chat badge" : "New sub chat badge";
  $("arState").textContent = live.length ? "Live now" : !Number.isNaN(target) ? `Drops ${fmt(target, "Europe/Berlin")} CET` : "Coming soon";

  const cards = $("arCards");
  cards.classList.toggle("is-single", list.length === 1);
  cards.replaceChildren(...(list.length ? list.slice(0, 2).map(card) : [el("div", "ar-empty ar-panel", "No ARC Raiders badges right now")]));

  const side = $("arSide");
  const cmd = el("div", "ar-mini-cmd ar-panel");
  cmd.append("Type ", el("b", "", `!${CMD}`), " for details");
  side.replaceChildren(...list.slice(0, 2).map(sideCard), cmd);

  const foot = el("div");
  foot.append("Type ", el("b", "", `!${CMD}`), " in chat for details");
  $("arCmd").replaceChildren(foot);
}

const data = await loadBadges();
badges = data.badges;
render();
setInterval(render, 20_000);
watchBadges((next) => { badges = next.badges; lastKey = ""; render(); }, { syncedAt: data.syncedAt, intervalMs: 60_000 });
reloadOnUpdate();

/* chat bubbles, top hunters, follower goal, alien — in the page's colours */
const stage = $("stage");
stage.style.setProperty("--echo-bg", "rgba(20, 22, 26, 0.97)");
stage.style.setProperty("--echo-border", "rgba(239, 233, 220, 0.18)");
stage.style.setProperty("--echo-accent", "#f5c518");
let goalBox = null;
const hunters = startHunters($("arHunters"), { avatarOf });
const alien = startPixelAlien(stage, { left: 1236, top: 58, size: 96, accent: "#f5c518", bg: "rgba(20, 22, 26, .97)", text: "#efe9dc", bubble: "left" });
function alienCommand(name, cmd) {
  if (!alien) return;
  const mine = cmd && cmd.slice(1).toUpperCase().startsWith(CMD);
  alien.hop(mine ? ["Watch 30 min = Logo", "Sub = Duck"] : ["Good luck!", name]);
}
const echo = startChatEcho(stage, {
  position: { right: 76, bottom: 150 },
  getBadges: () => badges,
  onFollow: (name) => { goalBox?.bump(); alien?.cheer(["Welcome!", name]); },
  onCommand: (name, login, cmd) => { hunters?.add(name, login); alienCommand(name, cmd); },
});
goalBox = startFollowGoal($("arGoal"), { onMilestone: (m) => echo?.celebrate(`${m.toLocaleString("en-US")} followers`) });

startLiveTag(stage);

/* Meme clip (MEME_ARC in the server's .env): ffmpeg draws it at stage x 40, y 116, 1536 × 864 (stream.js MEME_SLOT) */
startMeme($("arMeme"), CMD, (on) => stage.classList.toggle("has-meme", on));
