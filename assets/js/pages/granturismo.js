// Full-screen badge view for Gran Turismo 7 in a calm race-broadcast look: the badge inside a rev counter, the steps
// as a timing tower, rarity as sector colours, a race-clock countdown. Same data + meme logic as the other game
// overlays (aion.js / acecombat.js).
import { startChatEcho, avatarOf } from "../lib/chat-echo.js?v=8";
import { startPixelAlien } from "../lib/pixel-alien.js?v=7";
import { startMeme } from "../lib/meme.js?v=3";
import { startHunters } from "../lib/hunters.js?v=1";
import { startFollowGoal } from "../lib/follow-goal.js?v=1";
import { startLiveTag } from "../lib/live-tag.js?v=5";
import { $, el, badgeImg, loadBadges, watchBadges, reloadOnUpdate } from "../lib/utils.js";

const params = new URLSearchParams(location.search);
const GAME = (params.get("game") || "Gran Turismo 7").trim();
const SHOW_PAID = params.get("paid") !== "0";
const MOTION = params.get("motion") !== "0";
if (MOTION) document.body.classList.add("gt-motion");
// chat command + meme key, same as the bot's alias (KNOWN_ALIASES in the bot's commands.js)
const CMD = (params.get("cmd") || (/^gran turismo 7$/i.test(GAME) ? "GT7" : GAME.replace(/[^A-Z0-9]/gi, "").slice(0, 6))).replace(/^!/, "").toUpperCase();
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
const longName = (t) => String(t || "").replace(/\bGTWS\b/g, "World Series");
/** "2026 GTWS Finals - Skyline" → { event: "2026 World Series Finals", name: "Skyline" } */
function split(b) {
  const m = /^(.*\S)\s+[-–—]\s+(\S.*)$/.exec(String(b?.title || ""));
  return m ? { event: longName(m[1]), name: m[2] } : { event: "", name: String(b?.title || "") };
}

function rel(ms) {
  const diff = Math.max(0, ms - Date.now());
  const d = Math.floor(diff / 86_400_000);
  const h = Math.floor((diff / 3_600_000) % 24);
  const m = Math.floor((diff / 60_000) % 60);
  return d > 0 ? `${d}d ${h}h ${String(m).padStart(2, "0")}m` : `${h}h ${String(m).padStart(2, "0")}m`;
}
const fmt = (ms, zone) => new Date(ms).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: zone });
const dateText = (ms) => `${fmt(ms, "UTC")} UTC`;

function gameBadges(now = Date.now()) {
  const g = base(GAME);
  const bySet = new Map();
  for (const b of badges) {
    if (base(b.game) !== g && base(b.eventName) !== g && !base(b.eventName).startsWith(g) && !base(b.title).startsWith(g)) continue;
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

/* ---------- rev counter around the badge (drawn once) ---------- */
function svg(tag, attrs = {}, parent) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  parent?.append(n);
  return n;
}
const CX = 200, CY = 200, A0 = 135, SWEEP = 270, MAX = 9; // 0 … 9 (×1000 r/min), from bottom left round to bottom right
const angle = (v) => ((A0 + (v / MAX) * SWEEP) * Math.PI) / 180;
const pt = (v, r) => [CX + Math.cos(angle(v)) * r, CY + Math.sin(angle(v)) * r];
function arc(v0, v1, r) {
  const [x0, y0] = pt(v0, r), [x1, y1] = pt(v1, r);
  const large = ((v1 - v0) / MAX) * SWEEP > 180 ? 1 : 0;
  return `M${x0.toFixed(1)} ${y0.toFixed(1)} A${r} ${r} 0 ${large} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
}
function gauge(level) {
  const s = svg("svg", { viewBox: "0 0 400 400", class: "gt-gauge" });
  svg("circle", { cx: CX, cy: CY, r: 182, class: "gt-gauge-bezel" }, s);
  svg("path", { d: arc(0, MAX, 160), class: "gt-gauge-track" }, s);
  svg("path", { d: arc(7.2, MAX, 160), class: "gt-gauge-red" }, s);
  const fill = svg("path", { d: arc(0, level, 160), class: "gt-gauge-fill", pathLength: 100 }, s);
  fill.style.setProperty("--len", "100");
  for (let i = 0; i <= MAX * 2; i++) {
    const v = i / 2, major = i % 2 === 0;
    const [x0, y0] = pt(v, major ? 140 : 146), [x1, y1] = pt(v, 153);
    svg("line", { x1: x0.toFixed(1), y1: y0.toFixed(1), x2: x1.toFixed(1), y2: y1.toFixed(1), class: `gt-tick${major ? " is-major" : ""}${v >= 7.2 ? " is-red" : ""}` }, s);
    if (major) {
      const [tx, ty] = pt(v, 121);
      const t = svg("text", { x: tx.toFixed(1), y: (ty + 7).toFixed(1), class: `gt-num${v >= 7.2 ? " is-red" : ""}` }, s);
      t.textContent = String(v);
    }
  }
  // needle: a short blade outside the badge, pointing at the level
  const g = svg("g", { class: "gt-needle" }, s);
  const [nx0, ny0] = pt(level, 60), [nx1, ny1] = pt(level, 158);
  const at = { x1: nx0.toFixed(1), y1: ny0.toFixed(1), x2: nx1.toFixed(1), y2: ny1.toFixed(1) };
  svg("line", { ...at, class: "is-shadow" }, g);
  svg("line", at, g);
  const unit = svg("text", { x: CX, y: CY + 150, class: "gt-unit" }, s);
  unit.textContent = "×1000 r/min";
  return s;
}

let lastKey = "";
function render() {
  const now = Date.now();
  const list = gameBadges(now);
  const live = list.filter((x) => !Number.isNaN(x.end) && (Number.isNaN(x.start) || x.start <= now));
  const shown = (live.length ? live : list).filter((x) => SHOW_PAID || !isSub(x.b));
  const upcoming = !live.length && list.length > 0;

  // countdown (race clock)
  const starts = shown.map((x) => x.start).filter((t) => !Number.isNaN(t));
  const target = upcoming ? (starts.length ? Math.min(...starts) : NaN) : Math.min(...shown.map((x) => x.end));
  const unknown = Number.isNaN(target);
  $("gtClockLabel").textContent = !shown.length ? "No badges" : upcoming ? (unknown ? "Starts" : "Starts in") : "Ends in";
  const clock = $("gtClock");
  const text = !shown.length ? "—" : unknown ? "Soon" : rel(target);
  if (clock.dataset.text !== text) {
    clock.dataset.text = text;
    const parts = text.match(/(\d+)([dhm])/g);
    if (parts) {
      const UNIT = { d: "Days", h: "Hrs", m: "Min" };
      clock.replaceChildren(...parts.map((p) => {
        const c = el("span", "gt-cell");
        c.append(el("b", "", p.slice(0, -1).padStart(2, "0")), el("small", "", UNIT[p.slice(-1)]));
        return c;
      }));
    } else clock.textContent = text;
  }
  $("gtDate").textContent = shown.length && !unknown ? dateText(target) : unknown && shown.length ? "Date not announced yet" : "";
  $("stage").classList.toggle("is-soon", upcoming || !shown.length);

  const key = shown.map((x) => `${x.b.setID}:${x.b.userCount}`).join(",") + upcoming;
  if (key === lastKey) return;
  lastKey = key;

  const num = /^(.*\S)\s+(\d+)$/.exec(GAME);
  if (num) $("gtTitle").replaceChildren(num[1].toUpperCase() + " ", el("span", "gt-title-num", num[2]));
  else $("gtTitle").textContent = GAME.toUpperCase();
  const lead = shown[0]?.b;
  const { event: ev } = split(lead);
  $("gtSub").textContent = ev || longName(lead?.eventName || "");
  $("gtSub").hidden = !$("gtSub").textContent;
  $("gtState").textContent = !shown.length ? "No badge" : upcoming && !unknown ? `Drops ${fmt(target, "Europe/Berlin")} CET` : upcoming ? "Coming soon" : "Live now";

  const free = shown.filter((x) => !isSub(x.b));
  const paid = shown.filter((x) => isSub(x.b));
  const order = [...free, ...paid];

  // hero
  const hero = $("gtHero");
  hero.classList.toggle("is-grid", order.length > 1);
  if (!order.length) {
    hero.replaceChildren(el("div", "gt-empty", "No active badges right now"));
  } else if (order.length === 1) {
    const b = order[0].b;
    const n = Number(b.userCount) || 0;
    // the rarer, the higher the revs (a little visual joke, not a scale)
    const level = n > 0 ? Math.max(3.2, Math.min(8.5, 9 - Math.log10(n) * 0.75)) : 6.4;
    const dial = el("div", "gt-dial");
    dial.append(gauge(level), badgeImg(b, "gt-hero-img", 4), el("span", "gt-seal", upcoming ? "Soon" : "Live"));
    const info = el("div", "gt-hero-info");
    const tags = el("div", "gt-tags");
    tags.append(el("span", "gt-tag is-main", isSub(b) ? "Sub badge" : "Free badge"), el("span", "gt-tag", upcoming ? "Coming soon" : "Limited"));
    const how = el("p", "gt-hero-how");
    if (isSub(b)) how.append("Subscribe ", el("b", "", "Tier 1"), " or ", el("b", "", "gift one sub"), " right here — this stream counts.");
    else how.append("Watch ", el("b", "", pretty(watchTime(b)) || "any stream"), ` of ${GAME}.`);
    const meta = el("div", "gt-meta");
    const chip = (k, v) => { const c = el("span", "gt-meta-chip"); c.append(el("small", "", k), el("b", "", v)); return c; };
    const day = (iso) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    if (b.startAt) meta.append(chip(Date.parse(b.startAt) > Date.now() ? "Starts" : "Started", day(b.startAt)));
    if (b.endAt) meta.append(chip("Ends", day(b.endAt)));
    meta.append(chip("Chat", `!${CMD}`));
    const { event, name } = split(b);
    info.append(tags, el("div", "gt-hero-k", event ? `${event} badge` : "Badge"), el("h2", "gt-hero-name", name), how, meta, el("div", "gt-hero-line", howTo(b)));
    hero.replaceChildren(dial, info);
  } else {
    const grid = el("div", "gt-cards");
    grid.append(...order.map((x) => {
      const c = el("div", "gt-card");
      c.append(badgeImg(x.b, "", 4), el("div", "gt-card-name", split(x.b).name), el("div", "gt-card-how", howTo(x.b)));
      return c;
    }));
    const h = el("h2", "gt-h2");
    h.append(el("span", "", free.length && paid.length ? "Badges" : paid.length ? "Sub badges" : "Free badges"));
    hero.replaceChildren(h, grid);
  }

  // steps as a timing tower
  const subSteps = [
    ["You're in the right place: this stream is in ", el("b", "", GAME), "."],
    ["Subscribe ", el("b", "", "Tier 1"), " or ", el("b", "", "gift one sub"), " right here. ", el("b", "", "Prime subs don't count"), "."],
    [upcoming ? "Works from the moment it drops. It unlocks right away." : "The badge unlocks right away."],
  ];
  const t = [...new Set(free.map((x) => watchTime(x.b)).filter(Boolean))];
  const watchSteps = [
    ["Watch any ", el("b", "", GAME), " stream for ", el("b", "", t.length === 1 ? pretty(t[0]) : "the required time"), "."],
    ["Stay logged in to Twitch while you watch."],
    ["Track your progress at ", el("b", "", "twitch.tv/drops/inventory"), "."],
  ];
  const steps = free.length ? watchSteps : subSteps;
  $("gtSteps").replaceChildren(...steps.map((parts, i) => {
    const li = el("li");
    const span = el("span");
    span.append(...parts);
    li.append(el("em", "", `P${i + 1}`), span);
    return li;
  }));

  // rarity as sector colours — or, before anyone has it, the drop window
  const rare = $("gtRare");
  const counted = order.filter((x) => Number(x.b.userCount) > 0);
  const head = (a, b2) => { const h = el("h2", "gt-h2"); h.append(el("span", "", a)); if (b2) h.append(el("small", "", b2)); return h; };
  if (counted.length) {
    const top = counted.reduce((a, x) => (Number(x.b.userCount) < Number(a.b.userCount) ? x : a));
    const n = Number(top.b.userCount);
    const tier = n < 5000 ? "Very rare" : n < 50000 ? "Rare" : "Common";
    const meter = el("div", "gt-meter");
    for (const [name, cls] of [["Common", "is-y"], ["Rare", "is-g"], ["Very rare", "is-p"]]) {
      const seg = el("span", `gt-seg ${cls}${name === tier ? " is-on" : ""}`);
      seg.append(el("i"), el("small", "", name));
      meter.append(seg);
    }
    rare.replaceChildren(head("Rarity", tier), el("div", "gt-rare-num", n.toLocaleString("en-US")),
      el("div", "gt-rare-label", counted.length > 1 ? `have ${split(top.b).name} so far` : "viewers have it so far"), meter);
    rare.classList.remove("is-window");
    rare.hidden = false;
  } else if (lead && (lead.startAt || lead.endAt)) {
    const row = (k, ms) => {
      const r = el("div", "gt-win-row");
      r.append(el("small", "", k), el("b", "", `${fmt(ms, "Europe/Berlin")} CET`), el("span", "", `${fmt(ms, "UTC")} UTC`));
      return r;
    };
    const rows = [];
    if (lead.startAt) rows.push(row(upcoming ? "Drops" : "Dropped", Date.parse(lead.startAt)));
    if (lead.endAt) rows.push(row("Ends", Date.parse(lead.endAt)));
    const note = el("p", "gt-win-note", upcoming ? "The stream switches here by itself when it drops." : "Get it before it ends.");
    rare.replaceChildren(head("Drop window"), ...rows, note);
    rare.classList.add("is-window");
    rare.hidden = false;
  } else rare.hidden = true;

  const foot = el("div");
  foot.append("Type ", el("b", "", `!${CMD}`), " in chat for details");
  $("gtCmd").replaceChildren(foot);
}

const data = await loadBadges();
badges = data.badges;
render();
setInterval(render, 20_000);
watchBadges((next) => { badges = next.badges; lastKey = ""; render(); }, { syncedAt: data.syncedAt, intervalMs: 60_000 });
reloadOnUpdate();

/* chat bubbles, top hunters, follower goal, alien — in the page's colours */
const stage = $("stage");
stage.style.setProperty("--echo-bg", "rgba(10, 13, 20, 0.96)");
stage.style.setProperty("--echo-border", "rgba(255, 255, 255, 0.16)");
stage.style.setProperty("--echo-accent", "#5b8cff");
let goalBox = null;
const hunters = startHunters($("gtHunters"), { avatarOf });
const alien = startPixelAlien(stage, { left: 1090, top: 800, size: 96, accent: "#5b8cff", bg: "rgba(10, 13, 20, .96)", text: "#f2f4f8", bubble: "left" });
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
goalBox = startFollowGoal($("gtGoal"), { onMilestone: (m) => echo?.celebrate(`${m.toLocaleString("en-US")} followers`) });

startLiveTag(stage);

/* Meme clip (MEME_GT7 in the server's .env): ffmpeg draws it at stage x 40, y 116, 1536 × 864 (stream.js MEME_SLOT) */
startMeme($("gtMeme"), CMD, (on) => stage.classList.toggle("has-meme", on));
