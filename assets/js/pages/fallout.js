// Full-screen badge view for one game (default Fallout 76) in a flat broadcast look (Vault navy + yellow).
// Shows the game's badges big (one badge → a large hero card), how to get them, how rare they are and a countdown.
import { startChatEcho, avatarOf } from "../lib/chat-echo.js?v=7";
import { startPixelAlien } from "../lib/pixel-alien.js?v=7";
import { startMeme } from "../lib/meme.js?v=1";
import { startHunters } from "../lib/hunters.js?v=1";
import { startFollowGoal } from "../lib/follow-goal.js?v=1";
import { startLiveTag } from "../lib/live-tag.js?v=5";
import { $, el, badgeImg, loadBadges, watchBadges, reloadOnUpdate } from "../lib/utils.js";

const params = new URLSearchParams(location.search);
const GAME = (params.get("game") || "Fallout 76").trim();
const SHOW_PAID = params.get("paid") !== "0";
const MOTION = params.get("motion") !== "0";
if (MOTION) document.body.classList.add("fo-motion");
let badges = [];

function fit() {
  $("stage").style.transform = `scale(${Math.min(innerWidth / 1920, innerHeight / 1080)})`;
}
addEventListener("resize", fit);
fit();

const base = (t) => String(t || "").replace(/\s*\((subscribe|watch|sub)\)\s*$/i, "").trim().toLowerCase();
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

/** Chat command like the bot names it: "DOOM: The Dark Ages" → DOOM, "Grand Theft Auto VI" → GTA6 */
function command(game) {
  const colon = /^([A-Za-z0-9]{3,}):/.exec(game)?.[1];
  if (colon) return colon.toUpperCase();
  const words = game.toUpperCase().match(/[A-Z0-9]+/g) || [];
  const roman = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10 };
  const last = words[words.length - 1];
  const num = roman[last] ? String(roman[last]) : /^\d+$/.test(last || "") ? last : "";
  const head = num ? words.slice(0, -1) : words;
  return head.length >= 2 ? head.map((w) => w[0]).join("") + num : (head[0] || "").slice(0, 3);
}
const CMD = (params.get("cmd") || (GAME.toLowerCase() === "fallout 76" ? "FO76" : command(GAME))).replace(/^!/, "").toUpperCase();

function gameBadges(now = Date.now()) {
  const g = GAME.toLowerCase();
  const bySet = new Map();
  for (const b of badges) {
    if (base(b.game) !== g && base(b.eventName) !== g && !base(b.title).startsWith(g)) continue;
    const prev = bySet.get(b.setID);
    if (!prev || Number(b.version) > Number(prev.version)) bySet.set(b.setID, b);
  }
  return [...bySet.values()]
    .map((b) => ({ b, start: Date.parse(b.startAt || ""), end: Date.parse(b.endAt || "") }))
    .filter((x) => (!Number.isNaN(x.end) && x.end > now) ||
      (Number.isNaN(x.end) && Number.isNaN(x.start) && now - Date.parse(x.b.firstSeen || "") < 21 * 86_400_000));
}

/** "Subscribe (Tier 1) or Gift 1 Tier 1 Sub in DOOM: …" → short how-to line */
function howTo(b) {
  if (isSub(b)) return "Sub or gift 1 sub here";
  const t = watchTime(b);
  return t ? `Watch ${pretty(t)} here` : "Watch here to earn";
}

/** The badge's own name — or, when it is just the game's name, what it celebrates ("…launch of Slaughter Mode" → Slaughter Mode) */
function heroName(b) {
  const prefixed = new RegExp(`^${GAME.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*[:\\-]\\s*`, "i");
  if (prefixed.test(b.title)) return b.title.replace(prefixed, ""); // "Fallout 76: World Pets" → World Pets
  if (base(b.title) !== GAME.toLowerCase()) return b.title;
  const event = String(b.description || "").match(/launch of ([^.!,]{3,40})/i)?.[1]?.trim();
  return event || "Limited badge";
}

let lastKey = "";
/** Cog ring around the badge (vault door feel), drawn once as SVG */
function gear() {
  const teeth = 28, R = 160, r = 146, w = 0.42;
  let d = "";
  for (let i = 0; i < teeth; i++) {
    const a0 = (i / teeth) * Math.PI * 2, a1 = ((i + w) / teeth) * Math.PI * 2, a2 = ((i + 0.5) / teeth) * Math.PI * 2, a3 = ((i + 0.5 + w) / teeth) * Math.PI * 2;
    const p = (a, rad) => `${(165 + Math.cos(a) * rad).toFixed(1)} ${(165 + Math.sin(a) * rad).toFixed(1)}`;
    d += `${i ? "L" : "M"}${p(a0, r)} L${p(a0 + 0.02, R)} L${p(a1 - 0.02, R)} L${p(a1, r)} L${p(a2, r)} `;
    void a3;
  }
  d += "Z";
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 330 330");
  svg.setAttribute("class", "fo-gear");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", d);
  const hole = document.createElementNS(ns, "circle");
  hole.setAttribute("cx", "165"); hole.setAttribute("cy", "165"); hole.setAttribute("r", "128");
  svg.append(path, hole);
  return svg;
}

function render() {
  const now = Date.now();
  const list = gameBadges(now);
  const live = list.filter((x) => !Number.isNaN(x.end) && (Number.isNaN(x.start) || x.start <= now));
  const shown = (live.length ? live : list).filter((x) => SHOW_PAID || !isSub(x.b));
  const upcoming = !live.length && list.length > 0;

  // countdown (badges found without dates yet: "coming soon")
  const starts = shown.map((x) => x.start).filter((t) => !Number.isNaN(t));
  const target = upcoming ? (starts.length ? Math.min(...starts) : NaN) : Math.min(...shown.map((x) => x.end));
  const unknown = Number.isNaN(target);
  $("foClockLabel").textContent = !shown.length ? "No badges" : upcoming ? (unknown ? "Starts" : "Starts in") : "Ends in";
  const clock = $("foClock");
  const text = !shown.length ? "—" : unknown ? "Soon" : rel(target);
  if (clock.dataset.text !== text) {
    clock.dataset.text = text;
    const parts = text.match(/(\d+)([dhm])/g);
    if (parts) {
      const UNIT = { d: "Days", h: "Hrs", m: "Min" };
      clock.replaceChildren(...parts.map((p) => {
        const c = el("span", "fo-cell");
        c.append(el("b", "", p.slice(0, -1).padStart(2, "0")), el("small", "", UNIT[p.slice(-1)]));
        return c;
      }));
    } else clock.textContent = text;
    if (MOTION) replay(clock, "is-tick");
  }
  $("foDate").textContent = shown.length && !unknown ? dateText(target) : unknown && shown.length ? "Date not announced yet" : "";

  const key = shown.map((x) => `${x.b.setID}:${x.b.userCount}`).join(",") + upcoming;
  if (key === lastKey) return;
  lastKey = key;

  const num = /^(.*\S)\s+(\d+)$/.exec(GAME);
  if (num) $("foTitle").replaceChildren(num[1] + " ", el("span", "fo-title-num", num[2]));
  else $("foTitle").textContent = GAME;
  const free = shown.filter((x) => !isSub(x.b));
  const paid = shown.filter((x) => isSub(x.b));
  const order = [...free, ...paid];
  $("stage").querySelector(".fo-kicker").textContent = order.length === 1 ? "Twitch badge" : "Twitch badges";

  // hero: one badge big, several as a grid
  const hero = $("foHero");
  hero.classList.toggle("is-grid", order.length > 1);
  hero.dataset.mark = num ? num[2] : "";
  if (!order.length) {
    hero.replaceChildren(el("div", "fo-empty", "No active badges right now"));
  } else if (order.length === 1) {
    const b = order[0].b;
    const sigil = el("div", "fo-sigil");
    sigil.append(gear(), el("span", "fo-sigil-ring"), badgeImg(b, "fo-hero-img", 4));
    const info = el("div", "fo-hero-info");
    const tag = el("div", "fo-tags");
    tag.append(el("span", isSub(b) ? "fo-tag is-sub" : "fo-tag is-free", isSub(b) ? "Sub badge" : "Free badge"), el("span", "fo-tag", upcoming ? "Coming soon" : "Limited"));
    const how = el("p", "fo-hero-how");
    how.append(isSub(b) ? "Subscribe " : "Watch ", el("b", "", isSub(b) ? "Tier 1" : pretty(watchTime(b)) || "any stream"), isSub(b) ? " or " : "", ...(isSub(b) ? [el("b", "", "gift one sub"), " right here — this stream counts."] : [` of ${GAME}.`]));
    const meta = el("div", "fo-meta");
    const chip = (k, v) => { const c = el("span", "fo-meta-chip"); c.append(el("small", "", k), el("b", "", v)); return c; };
    const day = (iso) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    if (b.startAt) meta.append(chip(Date.parse(b.startAt) > Date.now() ? "Starts" : "Started", day(b.startAt)));
    if (b.endAt) meta.append(chip("Ends", day(b.endAt)));
    meta.append(chip("Chat", `!${CMD}`));
    info.append(tag, el("h2", "fo-hero-name", heroName(b)), how, meta, el("div", "fo-hero-line", howTo(b)));
    hero.replaceChildren(sigil, info);
  } else {
    const grid = el("div", "fo-cards");
    grid.append(
      ...order.map((x) => {
        const c = el("div", "fo-card");
        c.append(badgeImg(x.b, "", 4), el("div", "fo-card-name", x.b.title), el("div", "fo-card-how", howTo(x.b)));
        return c;
      })
    );
    hero.replaceChildren(el("h2", "fo-h2", free.length && paid.length ? "Badges" : paid.length ? "Sub badges" : "Free badges"), grid);
  }

  // steps
  const subSteps = [
    ["You're in the right place: this stream is in ", el("b", "", GAME), "."],
    ["Subscribe ", el("b", "", "Tier 1"), " or ", el("b", "", "gift one sub"), " right here — ", el("b", "", "Prime subs don't count"), "."],
    ["The badge unlocks right away."],
  ];
  const t = [...new Set(free.map((x) => watchTime(x.b)).filter(Boolean))];
  const watchSteps = [
    ["Watch any ", el("b", "", GAME), " stream for ", el("b", "", t.length === 1 ? pretty(t[0]) : "the required time"), "."],
    ["Stay logged in to Twitch while you watch."],
    ["Track your progress at ", el("b", "", "twitch.tv/drops/inventory"), "."],
  ];
  const steps = free.length ? watchSteps : subSteps;
  $("foSteps").replaceChildren(
    ...steps.map((parts) => {
      const li = el("li");
      const span = el("span");
      span.append(...parts);
      li.append(span);
      return li;
    })
  );

  // rarity: how many people have it so far
  const rare = $("foRare");
  const counted = order.filter((x) => Number(x.b.userCount) > 0);
  if (counted.length) {
    const top = counted.reduce((a, x) => (Number(x.b.userCount) < Number(a.b.userCount) ? x : a));
    const n = Number(top.b.userCount);
    const numEl = el("div", "fo-rare-num", n.toLocaleString("en-US"));
    const label = el("div", "fo-rare-label", counted.length > 1 ? `have ${top.b.title} so far` : "viewers have it so far");
    const tier = n < 5000 ? "Very rare" : n < 50000 ? "Rare" : "Common";
    const meter = el("div", "fo-meter");
    for (const t of ["Common", "Rare", "Very rare"]) {
      const seg = el("span", `fo-seg${t === tier ? " is-on" : ""}`);
      seg.append(el("i"), el("small", "", t));
      meter.append(seg);
    }
    rare.replaceChildren(el("h2", "fo-h2", "Rarity"), el("div", "fo-rare-tier", tier), numEl, label, meter);
    rare.hidden = false;
  } else rare.hidden = true;

  const foot = el("div");
  foot.append("Type ", el("b", "", `!${CMD}`), " in chat for details");
  $("foCmd").replaceChildren(foot);
}

/* ---------- motion: short moves now and then, still in between (cheap for the server stream) ---------- */
function replay(node, cls) {
  node.classList.remove(cls);
  void node.offsetWidth;
  node.classList.add(cls);
}
// fallout dust: a handful of glowing specks that drift up during a short burst now and then
const embers = $("foEmbers");
for (let i = 0; i < 10; i++) {
  const e = el("i");
  e.style.left = `${6 + ((i * 89) % 88)}%`;
  e.style.setProperty("--d", `${(i % 6) * 0.35}s`);
  e.style.setProperty("--x", `${((i * 37) % 60) - 30}px`);
  e.style.setProperty("--s", `${3 + (i % 3)}px`);
  embers.append(e);
}
if (MOTION) {
  // calm: every frame that changes costs server CPU, so moves are short and rare
  setInterval(() => replay(embers, "is-burst"), 40000);
  setInterval(() => replay($("foTitle"), "is-shine"), 45000);
  setInterval(() => document.querySelector(".fo-sigil") && replay(document.querySelector(".fo-sigil"), "is-pulse"), 25000);
  setTimeout(() => replay(embers, "is-burst"), 1200);
  setTimeout(() => replay($("foTitle"), "is-shine"), 2200);
}

const data = await loadBadges();
badges = data.badges;
render();
setInterval(render, 20_000);
watchBadges(
  (next) => {
    badges = next.badges;
    lastKey = "";
    render();
  },
  { syncedAt: data.syncedAt, intervalMs: 60_000 }
);
reloadOnUpdate();

/* chat bubbles, top hunters, follower goal, alien — in terminal green */
const stage = $("stage");
stage.style.setProperty("--echo-bg", "rgba(3, 16, 8, 0.94)");
stage.style.setProperty("--echo-border", "rgba(61, 255, 143, 0.4)");
stage.style.setProperty("--echo-accent", "#3dff8f");
let goalBox = null;
const hunters = startHunters($("foHunters"), { avatarOf });
const alien = startPixelAlien(stage, { left: 1090, top: 800, size: 96, accent: "#3dff8f", bg: "rgba(3, 16, 8, .95)", text: "#e6ffef", bubble: "left" });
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
goalBox = startFollowGoal($("foGoal"), { onMilestone: (m) => echo?.celebrate(`${m.toLocaleString("en-US")} followers`) });

startLiveTag(stage);

if (alien && params.get("aliendemo") === "1") {
  const demo = () => {
    alien.cheer(["Welcome!", "NewViewer"]);
    setTimeout(() => alienCommand("viewer", `!${CMD}`), 4200);
  };
  setTimeout(demo, 1500);
  setInterval(demo, 10_000);
}

/* Meme clip (MEME_FO76 in the server's .env): ffmpeg draws it at stage x 40, y 116, 1536 × 864 (stream.js MEME_SLOT) */
startMeme($("foMeme"), CMD, (on) => stage.classList.toggle("has-meme", on));
