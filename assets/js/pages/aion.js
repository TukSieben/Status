// Full-screen badge view for AION 2 in a calm celestial look: the badge in a winged halo, steps, rarity or the
// drop window, countdown. Same data + meme logic as the other game overlays (acecombat.js / fallout.js).
import { startChatEcho, avatarOf } from "../lib/chat-echo.js?v=7";
import { startPixelAlien } from "../lib/pixel-alien.js?v=7";
import { startMeme } from "../lib/meme.js?v=3";
import { startHunters } from "../lib/hunters.js?v=1";
import { startFollowGoal } from "../lib/follow-goal.js?v=1";
import { startLiveTag } from "../lib/live-tag.js?v=5";
import { $, el, badgeImg, loadBadges, watchBadges, reloadOnUpdate } from "../lib/utils.js";

const params = new URLSearchParams(location.search);
const GAME = (params.get("game") || "AION 2").trim();
const SHOW_PAID = params.get("paid") !== "0";
const MOTION = params.get("motion") !== "0";
if (MOTION) document.body.classList.add("ai-motion");
// chat command + meme key, same as the bot's alias (KNOWN_ALIASES in the bot's commands.js)
const CMD = (params.get("cmd") || (/^aion 2$/i.test(GAME) ? "AION" : GAME.replace(/[^A-Z0-9]/gi, "").slice(0, 6))).replace(/^!/, "").toUpperCase();
const NS = "http://www.w3.org/2000/svg";
let badges = [];

function fit() {
  $("stage").style.transform = `scale(${Math.min(innerWidth / 1920, innerHeight / 1080)})`;
}
addEventListener("resize", fit);
fit();

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const base = (t) => String(t || "").replace(/\s*\((subscribe|watch|sub)\)\s*$/i, "").replace(/[.\s]+$/, "").trim().toLowerCase();
const isSub = (b) => /subscri|gift/i.test(b.objective || "") || /\((subscribe|sub)\)/i.test(`${b.game} ${b.eventName}`) || (!b.objective && b.cost === "paid");
const watchTime = (b) => String(b.objective || "").match(/^watch\s+(.+?)\s+in\s/i)?.[1] || null;
const pretty = (t) => (t || "").replace(/^(\d+)h$/, (_, h) => `${h} hour${h === "1" ? "" : "s"}`).replace(/^(\d+)m$/, "$1 min");
/** "Aion 2 Season 2 Launch" → "Season 2 Launch" */
const eventOf = (b) => String(b?.eventName || "").replace(new RegExp(`^${esc(GAME)}\\s*[:\\-]?\\s*`, "i"), "").replace(/[.\s]+$/, "").trim();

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

/* ---------- winged halo around the badge (drawn once) ---------- */
function svg(tag, attrs = {}, parent) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  parent?.append(n);
  return n;
}
function halo() {
  const s = svg("svg", { viewBox: "0 0 560 360", class: "ai-halo" });
  const cx = 280, cy = 180;
  // wings: feathers fanning out to both sides
  for (const side of [-1, 1]) {
    const g = svg("g", { class: "ai-wing" }, s);
    for (let i = 0; i < 6; i++) {
      const len = 150 - i * 14, rise = 70 - i * 22, x0 = cx + side * 132, y0 = cy - 6 + i * 9;
      const x1 = x0 + side * len, y1 = y0 - rise;
      const d = `M${x0} ${y0} C ${x0 + side * len * 0.35} ${y0 - rise * 0.15}, ${x0 + side * len * 0.75} ${y1 + 10}, ${x1} ${y1}`;
      svg("path", { d, class: i === 0 ? "is-lead" : "" }, g);
    }
  }
  svg("circle", { cx, cy, r: 130, class: "ai-halo-ring" }, s);
  svg("circle", { cx, cy, r: 118, class: "ai-halo-inner" }, s);
  svg("circle", { cx, cy, r: 144, class: "ai-halo-runes" }, s);
  // diamond points on the ring
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 - Math.PI / 2, x = cx + Math.cos(a) * 130, y = cy + Math.sin(a) * 130, r = i % 2 ? 4 : 7;
    svg("path", { d: `M${x} ${y - r}L${x + r} ${y}L${x} ${y + r}L${x - r} ${y}Z`, class: i % 2 ? "ai-pt" : "ai-pt is-big" }, s);
  }
  return s;
}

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
  $("aiClockLabel").textContent = !shown.length ? "No badges" : upcoming ? (unknown ? "Starts" : "Starts in") : "Ends in";
  const clock = $("aiClock");
  const text = !shown.length ? "—" : unknown ? "Soon" : rel(target);
  if (clock.dataset.text !== text) {
    clock.dataset.text = text;
    const parts = text.match(/(\d+)([dhm])/g);
    if (parts) {
      const UNIT = { d: "Days", h: "Hours", m: "Min" };
      clock.replaceChildren(...parts.map((p) => {
        const c = el("span", "ai-cell");
        c.append(el("b", "", p.slice(0, -1).padStart(2, "0")), el("small", "", UNIT[p.slice(-1)]));
        return c;
      }));
    } else clock.textContent = text;
  }
  $("aiDate").textContent = shown.length && !unknown ? dateText(target) : unknown && shown.length ? "Date not announced yet" : "";
  $("stage").classList.toggle("is-soon", upcoming || !shown.length);

  const key = shown.map((x) => `${x.b.setID}:${x.b.userCount}`).join(",") + upcoming;
  if (key === lastKey) return;
  lastKey = key;

  const num = /^(.*\S)\s+(\d+)$/.exec(GAME);
  if (num) $("aiTitle").replaceChildren(num[1].toUpperCase() + " ", el("span", "ai-title-num", num[2]));
  else $("aiTitle").textContent = GAME.toUpperCase();
  const lead = shown[0]?.b;
  const ev = eventOf(lead);
  $("aiSub").textContent = ev;
  $("aiSub").hidden = !ev;
  $("aiState").textContent = !shown.length ? "No badge" : upcoming && !unknown ? `Drops ${fmt(target, "Europe/Berlin")} CET` : upcoming ? "Coming soon" : "Live now";

  const free = shown.filter((x) => !isSub(x.b));
  const paid = shown.filter((x) => isSub(x.b));
  const order = [...free, ...paid];

  // hero
  const hero = $("aiHero");
  hero.classList.toggle("is-grid", order.length > 1);
  if (!order.length) {
    hero.replaceChildren(el("div", "ai-empty", "No active badges right now"));
  } else if (order.length === 1) {
    const b = order[0].b;
    const sigil = el("div", "ai-sigil");
    sigil.append(halo(), badgeImg(b, "ai-hero-img", 4), el("span", "ai-seal", upcoming ? "Soon" : "Live"));
    const info = el("div", "ai-hero-info");
    const tags = el("div", "ai-tags");
    tags.append(el("span", "ai-tag is-main", isSub(b) ? "Sub badge" : "Free badge"), el("span", "ai-tag", upcoming ? "Coming soon" : "Limited"));
    const how = el("p", "ai-hero-how");
    if (isSub(b)) how.append("Subscribe ", el("b", "", "Tier 1"), " or ", el("b", "", "gift one sub"), " right here — this stream counts.");
    else how.append("Watch ", el("b", "", pretty(watchTime(b)) || "any stream"), ` of ${GAME}.`);
    const meta = el("div", "ai-meta");
    const chip = (k, v) => { const c = el("span", "ai-meta-chip"); c.append(el("small", "", k), el("b", "", v)); return c; };
    const day = (iso) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    if (b.startAt) meta.append(chip(Date.parse(b.startAt) > Date.now() ? "Starts" : "Started", day(b.startAt)));
    if (b.endAt) meta.append(chip("Ends", day(b.endAt)));
    meta.append(chip("Chat", `!${CMD}`));
    info.append(tags, el("div", "ai-hero-k", ev ? `${ev} badge` : "Badge"), el("h2", "ai-hero-name", b.title), how, meta, el("div", "ai-hero-line", howTo(b)));
    hero.replaceChildren(sigil, info);
  } else {
    const grid = el("div", "ai-cards");
    grid.append(...order.map((x) => {
      const c = el("div", "ai-card");
      c.append(badgeImg(x.b, "", 4), el("div", "ai-card-name", x.b.title), el("div", "ai-card-how", howTo(x.b)));
      return c;
    }));
    const h = el("h2", "ai-h2");
    h.append(el("span", "", free.length && paid.length ? "Badges" : paid.length ? "Sub badges" : "Free badges"));
    hero.replaceChildren(h, grid);
  }

  // steps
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
  const ROMAN = ["I", "II", "III"];
  $("aiSteps").replaceChildren(...steps.map((parts, i) => {
    const li = el("li");
    const span = el("span");
    span.append(...parts);
    li.append(el("em", "", ROMAN[i]), span);
    return li;
  }));

  // rarity — or, before anyone has it, the drop window
  const rare = $("aiRare");
  const counted = order.filter((x) => Number(x.b.userCount) > 0);
  const head = (a, b2) => { const h = el("h2", "ai-h2"); h.append(el("span", "", a)); if (b2) h.append(el("small", "", b2)); return h; };
  if (counted.length) {
    const top = counted.reduce((a, x) => (Number(x.b.userCount) < Number(a.b.userCount) ? x : a));
    const n = Number(top.b.userCount);
    const tier = n < 5000 ? "Very rare" : n < 50000 ? "Rare" : "Common";
    const meter = el("div", "ai-meter");
    for (const name of ["Common", "Rare", "Very rare"]) {
      const seg = el("span", `ai-seg${name === tier ? " is-on" : ""}`);
      seg.append(el("i"), el("small", "", name));
      meter.append(seg);
    }
    rare.replaceChildren(head("Rarity", tier), el("div", "ai-rare-num", n.toLocaleString("en-US")),
      el("div", "ai-rare-label", counted.length > 1 ? `have ${top.b.title} so far` : "viewers have it so far"), meter);
    rare.classList.remove("is-window");
    rare.hidden = false;
  } else if (lead && (lead.startAt || lead.endAt)) {
    const row = (k, ms) => {
      const r = el("div", "ai-win-row");
      r.append(el("small", "", k), el("b", "", `${fmt(ms, "Europe/Berlin")} CET`), el("span", "", `${fmt(ms, "UTC")} UTC`));
      return r;
    };
    const rows = [];
    if (lead.startAt) rows.push(row(upcoming ? "Drops" : "Dropped", Date.parse(lead.startAt)));
    if (lead.endAt) rows.push(row("Ends", Date.parse(lead.endAt)));
    const note = el("p", "ai-win-note", upcoming ? "The stream switches here by itself when it drops." : "Get it before it ends.");
    rare.replaceChildren(head("Drop window"), ...rows, note);
    rare.classList.add("is-window");
    rare.hidden = false;
  } else rare.hidden = true;

  const foot = el("div");
  foot.append("Type ", el("b", "", `!${CMD}`), " in chat for details");
  $("aiCmd").replaceChildren(foot);
}

const data = await loadBadges();
badges = data.badges;
render();
setInterval(render, 20_000);
watchBadges((next) => { badges = next.badges; lastKey = ""; render(); }, { syncedAt: data.syncedAt, intervalMs: 60_000 });
reloadOnUpdate();

/* chat bubbles, top hunters, follower goal, alien — in the page's colours */
const stage = $("stage");
stage.style.setProperty("--echo-bg", "rgba(12, 15, 30, 0.96)");
stage.style.setProperty("--echo-border", "rgba(212, 184, 122, 0.4)");
stage.style.setProperty("--echo-accent", "#d9bf86");
let goalBox = null;
const hunters = startHunters($("aiHunters"), { avatarOf });
const alien = startPixelAlien(stage, { left: 1090, top: 800, size: 96, accent: "#d9bf86", bg: "rgba(12, 15, 30, .96)", text: "#eef0f7", bubble: "left" });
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
goalBox = startFollowGoal($("aiGoal"), { onMilestone: (m) => echo?.celebrate(`${m.toLocaleString("en-US")} followers`) });

startLiveTag(stage);

/* Meme clip (MEME_AION in the server's .env): ffmpeg draws it at stage x 40, y 116, 1536 × 864 (stream.js MEME_SLOT) */
startMeme($("aiMeme"), CMD, (on) => stage.classList.toggle("has-meme", on));
