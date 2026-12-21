// Full-screen badge view for ACE COMBAT 8 in a calm tactical-HUD look: lock-on reticle around the badge,
// briefing steps, rarity, countdown. Same data + meme logic as the other game overlays (fallout.js).
import { startChatEcho, avatarOf } from "../lib/chat-echo.js?v=7";
import { startPixelAlien } from "../lib/pixel-alien.js?v=7";
import { startMeme } from "../lib/meme.js?v=3";
import { startHunters } from "../lib/hunters.js?v=1";
import { startFollowGoal } from "../lib/follow-goal.js?v=1";
import { startLiveTag } from "../lib/live-tag.js?v=5";
import { $, el, badgeImg, loadBadges, watchBadges, reloadOnUpdate } from "../lib/utils.js";

const params = new URLSearchParams(location.search);
const GAME = (params.get("game") || "ACE COMBAT 8: WINGS OF THEVE").trim();
const SHOW_PAID = params.get("paid") !== "0";
const MOTION = params.get("motion") !== "0";
if (MOTION) document.body.classList.add("ac-motion");
// short name (before the colon) and subtitle (after it): "ACE COMBAT 8" / "Wings of Theve"
const SHORT = GAME.split(":")[0].trim();
const SUB = GAME.includes(":") ? GAME.split(":").slice(1).join(":").trim().replace(/\.$/, "") : "";
// chat command + meme key, same as the bot's alias (KNOWN_ALIASES in the bot's commands.js)
const CMD = (params.get("cmd") || (/^ace combat 8/i.test(GAME) ? "AC8" : SHORT.replace(/[^A-Z0-9]/gi, "").slice(0, 6))).replace(/^!/, "").toUpperCase();
const NS = "http://www.w3.org/2000/svg";
let badges = [];

function fit() {
  $("stage").style.transform = `scale(${Math.min(innerWidth / 1920, innerHeight / 1080)})`;
}
addEventListener("resize", fit);
fit();

const base = (t) => String(t || "").replace(/\s*\((subscribe|watch|sub)\)\s*$/i, "").replace(/[.\s]+$/, "").trim().toLowerCase();
const isSub = (b) => /subscri|gift/i.test(b.objective || "") || /\((subscribe|sub)\)/i.test(`${b.game} ${b.eventName}`) || (!b.objective && b.cost === "paid");
const watchTime = (b) => String(b.objective || "").match(/^watch\s+(.+?)\s+in\s/i)?.[1] || null;
const pretty = (t) => (t || "").replace(/^(\d+)h$/, (_, h) => `${h} hour${h === "1" ? "" : "s"}`).replace(/^(\d+)m$/, "$1 min");

function rel(ms) {
  const diff = Math.max(0, ms - Date.now());
  const d = Math.floor(diff / 86_400_000);
  const h = Math.floor((diff / 3_600_000) % 24);
  const m = Math.floor((diff / 60_000) % 60);
  return d > 0 ? `${d}d ${h}h ${String(m).padStart(2, "0")}m` : `${h}h ${String(m).padStart(2, "0")}m`;
}
const dateText = (ms) =>
  new Date(ms).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" }) + " UTC";

function gameBadges(now = Date.now()) {
  const g = GAME.toLowerCase().replace(/\.$/, "");
  const s = SHORT.toLowerCase();
  const bySet = new Map();
  for (const b of badges) {
    if (base(b.game) !== g && base(b.eventName) !== g && !base(b.title).startsWith(s)) continue;
    const prev = bySet.get(b.setID);
    if (!prev || Number(b.version) > Number(prev.version)) bySet.set(b.setID, b);
  }
  return [...bySet.values()]
    .map((b) => ({ b, start: Date.parse(b.startAt || ""), end: Date.parse(b.endAt || "") }))
    .filter((x) => (!Number.isNaN(x.end) && x.end > now) ||
      (Number.isNaN(x.end) && Number.isNaN(x.start) && now - Date.parse(x.b.firstSeen || "") < 21 * 86_400_000));
}

function howTo(b) {
  if (isSub(b)) return "Sub or gift 1 sub here";
  const t = watchTime(b);
  return t ? `Watch ${pretty(t)} here` : "Watch here to earn";
}

/** "ACE COMBAT 8 Tasha" → "Tasha" (the game's name in front is already the page title) */
function heroName(b) {
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const t = String(b.title || "").replace(new RegExp(`^(${esc(GAME)}|${esc(SHORT)})\\s*[:\\-]?\\s*`, "i"), "").trim();
  return t || b.title;
}

/* ---------- HUD graphics (drawn once) ---------- */
function svg(tag, attrs = {}, parent) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  parent?.append(n);
  return n;
}
/** lock-on reticle around the badge: ring with ticks, a slowly turning dashed ring, four corner brackets */
function reticle() {
  const s = svg("svg", { viewBox: "0 0 360 360", class: "ac-ret" });
  const c = 180;
  svg("circle", { cx: c, cy: c, r: 150, class: "ac-ret-ring" }, s);
  const ticks = svg("g", { class: "ac-ret-ticks" }, s);
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2, long = i % 6 === 0;
    const r1 = 150, r2 = long ? 138 : 144;
    svg("line", { x1: c + Math.cos(a) * r1, y1: c + Math.sin(a) * r1, x2: c + Math.cos(a) * r2, y2: c + Math.sin(a) * r2, class: long ? "is-long" : "" }, ticks);
  }
  svg("circle", { cx: c, cy: c, r: 122, class: "ac-ret-spin" }, s);
  // cardinal pips
  for (const [x, y, w, h] of [[c - 1.5, 14, 3, 20], [c - 1.5, 326, 3, 20], [14, c - 1.5, 20, 3], [326, c - 1.5, 20, 3]]) svg("rect", { x, y, width: w, height: h, class: "ac-ret-pip" }, s);
  // lock box corners
  const k = 40, o = 6, e = 354;
  const d = `M${o} ${o + k}V${o}H${o + k} M${e - k} ${o}H${e}V${o + k} M${e} ${e - k}V${e}H${e - k} M${o + k} ${e}H${o}V${e - k}`;
  svg("path", { d, class: "ac-ret-box" }, s);
  return s;
}
/** heading tape in the header (static, cheap for the stream) */
function drawHud() {
  const tape = $("acHeading");
  const marks = ["N", "03", "06", "E", "12", "15", "S", "21", "24", "W", "30", "33"];
  for (let i = 0; i < 48; i++) {
    const tick = el("i", i % 4 === 0 ? "is-major" : "");
    if (i % 4 === 0) tick.dataset.l = marks[(i / 4) % marks.length];
    tape.append(tick);
  }
}
drawHud();

let lastKey = "";
function render() {
  const now = Date.now();
  const list = gameBadges(now);
  const live = list.filter((x) => !Number.isNaN(x.end) && (Number.isNaN(x.start) || x.start <= now));
  const shown = (live.length ? live : list).filter((x) => SHOW_PAID || !isSub(x.b));
  const upcoming = !live.length && list.length > 0;

  // countdown
  const starts = shown.map((x) => x.start).filter((t) => !Number.isNaN(t));
  const target = upcoming ? (starts.length ? Math.min(...starts) : NaN) : Math.min(...shown.map((x) => x.end));
  const unknown = Number.isNaN(target);
  $("acClockLabel").textContent = !shown.length ? "No badges" : upcoming ? (unknown ? "Starts" : "Starts in") : "Ends in";
  const clock = $("acClock");
  const text = !shown.length ? "—" : unknown ? "Soon" : rel(target);
  if (clock.dataset.text !== text) {
    clock.dataset.text = text;
    const parts = text.match(/(\d+)([dhm])/g);
    if (parts) {
      const UNIT = { d: "Days", h: "Hrs", m: "Min" };
      clock.replaceChildren(...parts.map((p) => {
        const c = el("span", "ac-cell");
        c.append(el("b", "", p.slice(0, -1).padStart(2, "0")), el("small", "", UNIT[p.slice(-1)]));
        return c;
      }));
    } else clock.textContent = text;
  }
  $("acDate").textContent = shown.length && !unknown ? dateText(target) : unknown && shown.length ? "Date not announced yet" : "";

  const key = shown.map((x) => `${x.b.setID}:${x.b.userCount}`).join(",") + upcoming;
  if (key === lastKey) return;
  lastKey = key;

  $("acTitle").textContent = SHORT;
  $("acSortie").textContent = !shown.length ? "No badge" : upcoming ? "Standby" : "Mission active";
  $("stage").classList.toggle("is-standby", upcoming || !shown.length);
  $("acSub").textContent = SUB;
  $("acSub").hidden = !SUB;
  const free = shown.filter((x) => !isSub(x.b));
  const paid = shown.filter((x) => isSub(x.b));
  const order = [...free, ...paid];

  // hero: one badge big inside the reticle, several as a grid
  const hero = $("acHero");
  hero.classList.toggle("is-grid", order.length > 1);
  if (!order.length) {
    hero.replaceChildren(el("div", "ac-empty", "No active badges right now"));
  } else if (order.length === 1) {
    const b = order[0].b;
    const sight = el("div", "ac-sight");
    const lock = el("span", "ac-lock", upcoming ? "Standby" : "Lock");
    sight.append(reticle(), badgeImg(b, "ac-hero-img", 4), lock);
    const info = el("div", "ac-hero-info");
    const tags = el("div", "ac-tags");
    tags.append(el("span", "ac-tag is-main", isSub(b) ? "Sub badge" : "Free badge"), el("span", "ac-tag", upcoming ? "Coming soon" : "Limited"));
    const how = el("p", "ac-hero-how");
    if (isSub(b)) how.append("Subscribe ", el("b", "", "Tier 1"), " or ", el("b", "", "gift one sub"), " right here — this stream counts.");
    else how.append("Watch ", el("b", "", pretty(watchTime(b)) || "any stream"), ` of ${SHORT}.`);
    const meta = el("div", "ac-meta");
    const chip = (k, v) => { const c = el("span", "ac-meta-chip"); c.append(el("small", "", k), el("b", "", v)); return c; };
    const day = (iso) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    if (b.startAt) meta.append(chip(Date.parse(b.startAt) > Date.now() ? "Starts" : "Started", day(b.startAt)));
    if (b.endAt) meta.append(chip("Ends", day(b.endAt)));
    meta.append(chip("Chat", `!${CMD}`));
    info.append(tags, el("div", "ac-hero-k", "Badge"), el("h2", "ac-hero-name", heroName(b)), how, meta, el("div", "ac-hero-line", howTo(b)));
    hero.replaceChildren(sight, info);
  } else {
    const grid = el("div", "ac-cards");
    grid.append(...order.map((x) => {
      const c = el("div", "ac-card");
      c.append(badgeImg(x.b, "", 4), el("div", "ac-card-name", heroName(x.b)), el("div", "ac-card-how", howTo(x.b)));
      return c;
    }));
    const h = el("h2", "ac-h2");
    h.append(el("span", "", free.length && paid.length ? "Badges" : paid.length ? "Sub badges" : "Free badges"));
    hero.replaceChildren(h, grid);
  }

  // briefing
  const subSteps = [
    ["You're in the right place: this stream is in ", el("b", "", SHORT), "."],
    ["Subscribe ", el("b", "", "Tier 1"), " or ", el("b", "", "gift one sub"), " right here. ", el("b", "", "Prime subs don't count"), "."],
    ["The badge unlocks right away."],
  ];
  const t = [...new Set(free.map((x) => watchTime(x.b)).filter(Boolean))];
  const watchSteps = [
    ["Watch any ", el("b", "", SHORT), " stream for ", el("b", "", t.length === 1 ? pretty(t[0]) : "the required time"), "."],
    ["Stay logged in to Twitch while you watch."],
    ["Track your progress at ", el("b", "", "twitch.tv/drops/inventory"), "."],
  ];
  const steps = free.length ? watchSteps : subSteps;
  $("acSteps").replaceChildren(...steps.map((parts, i) => {
    const li = el("li");
    const span = el("span");
    span.append(...parts);
    li.append(el("em", "", `OBJ ${String(i + 1).padStart(2, "0")}`), span);
    return li;
  }));

  // rarity
  const rare = $("acRare");
  const counted = order.filter((x) => Number(x.b.userCount) > 0);
  if (counted.length) {
    const top = counted.reduce((a, x) => (Number(x.b.userCount) < Number(a.b.userCount) ? x : a));
    const n = Number(top.b.userCount);
    const tier = n < 5000 ? "Very rare" : n < 50000 ? "Rare" : "Common";
    const meter = el("div", "ac-meter");
    for (const name of ["Common", "Rare", "Very rare"]) {
      const seg = el("span", `ac-seg${name === tier ? " is-on" : ""}`);
      seg.append(el("i"), el("small", "", name));
      meter.append(seg);
    }
    const head = el("h2", "ac-h2");
    head.append(el("span", "", "Rarity"), el("small", "", tier));
    rare.replaceChildren(head, el("div", "ac-rare-num", n.toLocaleString("en-US")),
      el("div", "ac-rare-label", counted.length > 1 ? `have ${top.b.title} so far` : "viewers have it so far"), meter);
    rare.hidden = false;
  } else rare.hidden = true;

  const foot = el("div");
  foot.append("Type ", el("b", "", `!${CMD}`), " in chat for details");
  $("acCmd").replaceChildren(foot);
}

const data = await loadBadges();
badges = data.badges;
render();
setInterval(render, 20_000);
watchBadges((next) => { badges = next.badges; lastKey = ""; render(); }, { syncedAt: data.syncedAt, intervalMs: 60_000 });
reloadOnUpdate();

/* chat bubbles, top hunters, follower goal, alien — in HUD colours */
const stage = $("stage");
stage.style.setProperty("--echo-bg", "rgba(8, 14, 22, 0.96)");
stage.style.setProperty("--echo-border", "rgba(140, 205, 245, 0.35)");
stage.style.setProperty("--echo-accent", "#8ccdf5");
let goalBox = null;
const hunters = startHunters($("acHunters"), { avatarOf });
const alien = startPixelAlien(stage, { left: 1090, top: 800, size: 96, accent: "#8ccdf5", bg: "rgba(8, 14, 22, .96)", text: "#e8f1f8", bubble: "left" });
function alienCommand(name, cmd) {
  if (!alien) return;
  const mine = cmd && cmd.slice(1).toUpperCase().startsWith(CMD);
  alien.hop(mine ? ["Sub or gift 1", "→ badge unlocks"] : ["Good luck!", name]);
}
const echo = startChatEcho(stage, {
  position: { right: 76, bottom: 112 },
  getBadges: () => badges,
  onFollow: (name) => { goalBox?.bump(); alien?.cheer(["Welcome!", name]); },
  onCommand: (name, login, cmd) => { hunters?.add(name, login); alienCommand(name, cmd); },
});
goalBox = startFollowGoal($("acGoal"), { onMilestone: (m) => echo?.celebrate(`${m.toLocaleString("en-US")} followers`) });

startLiveTag(stage);

/* Meme clip (MEME_AC8 in the server's .env): ffmpeg draws it at stage x 40, y 116, 1536 × 864 (stream.js MEME_SLOT) */
startMeme($("acMeme"), CMD, (on) => stage.classList.toggle("has-meme", on));
