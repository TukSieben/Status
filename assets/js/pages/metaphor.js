// Full-screen badge view for one game (default Metaphor: ReFantazio) in a royal fantasy look: ink, gold, parchment.
// Shows the game's badges big (one badge → a large hero card), how to get them, how rare they are and a countdown.
import { startChatEcho, avatarOf } from "../lib/chat-echo.js?v=9";
import { startPixelAlien } from "../lib/pixel-alien.js?v=7";
import { startMeme } from "../lib/meme.js?v=3";
import { startHunters } from "../lib/hunters.js?v=1";
import { startFollowGoal } from "../lib/follow-goal.js?v=1";
import { startLiveTag } from "../lib/live-tag.js?v=5";
import { $, el, badgeImg, loadBadges, watchBadges, reloadOnUpdate } from "../lib/utils.js";

const params = new URLSearchParams(location.search);
const GAME = (params.get("game") || "Metaphor: ReFantazio").trim();
const SHOW_PAID = params.get("paid") !== "0";
const MOTION = params.get("motion") !== "0";
if (MOTION) document.body.classList.add("mp-motion");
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
const CMD = (params.get("cmd") || (GAME.toLowerCase() === "metaphor: refantazio" ? "GALLICA" : command(GAME))).replace(/^!/, "").toUpperCase();

function gameBadges(now = Date.now()) {
  const g = GAME.toLowerCase();
  const bySet = new Map();
  for (const b of badges) {
    if (base(b.game) !== g && base(b.eventName) !== g) continue;
    const prev = bySet.get(b.setID);
    if (!prev || Number(b.version) > Number(prev.version)) bySet.set(b.setID, b);
  }
  return [...bySet.values()]
    .map((b) => ({ b, start: Date.parse(b.startAt || ""), end: Date.parse(b.endAt || "") }))
    .filter((x) => !Number.isNaN(x.end) && x.end > now);
}

/** "Subscribe (Tier 1) or Gift 1 Tier 1 Sub in DOOM: …" → short how-to line */
function howTo(b) {
  if (isSub(b)) return "Sub or gift 1 sub here";
  const t = watchTime(b);
  return t ? `Watch ${pretty(t)} here` : "Watch here to earn";
}

/** The badge's own name — or, when it is just the game's name, what it celebrates ("…launch of Slaughter Mode" → Slaughter Mode) */
function heroName(b) {
  if (base(b.title) !== GAME.toLowerCase()) return b.title;
  const event = String(b.description || "").match(/launch of ([^.!,]{3,40})/i)?.[1]?.trim();
  return event || "Limited badge";
}

let lastKey = "";
function render() {
  const now = Date.now();
  const list = gameBadges(now);
  const live = list.filter((x) => Number.isNaN(x.start) || x.start <= now);
  const shown = (live.length ? live : list).filter((x) => SHOW_PAID || !isSub(x.b));
  const upcoming = !live.length && list.length > 0;

  // countdown
  const target = upcoming ? Math.min(...shown.map((x) => x.start)) : Math.min(...shown.map((x) => x.end));
  $("mpClockLabel").textContent = !shown.length ? "No badges" : upcoming ? "Starts in" : "Ends in";
  const clock = $("mpClock");
  const text = shown.length ? rel(target) : "—";
  if (clock.textContent !== text) {
    clock.textContent = text;
    if (MOTION) replay(clock, "is-tick");
  }
  $("mpDate").textContent = shown.length ? dateText(target) : "";

  const key = shown.map((x) => `${x.b.setID}:${x.b.userCount}`).join(",") + upcoming;
  if (key === lastKey) return;
  lastKey = key;

  $("mpTitle").textContent = GAME;
  const free = shown.filter((x) => !isSub(x.b));
  const paid = shown.filter((x) => isSub(x.b));
  const order = [...free, ...paid];
  $("stage").querySelector(".mp-kicker").textContent = order.length === 1 ? "Twitch badge" : "Twitch badges";

  // hero: one badge big, several as a grid
  const hero = $("mpHero");
  hero.classList.toggle("is-grid", order.length > 1);
  if (!order.length) {
    hero.replaceChildren(el("div", "mp-empty", "No active badges right now"));
  } else if (order.length === 1) {
    const b = order[0].b;
    const sigil = el("div", "mp-sigil");
    sigil.append(el("span", "mp-sigil-ring"), badgeImg(b, "mp-hero-img", 4));
    const info = el("div", "mp-hero-info");
    const tag = el("div", "mp-tags");
    tag.append(el("span", isSub(b) ? "mp-tag is-sub" : "mp-tag is-free", isSub(b) ? "Sub badge" : "Free badge"), el("span", "mp-tag", "Limited"));
    const how = el("p", "mp-hero-how");
    how.append(isSub(b) ? "Subscribe " : "Watch ", el("b", "", isSub(b) ? "Tier 1" : pretty(watchTime(b)) || "any stream"), isSub(b) ? " or " : "", ...(isSub(b) ? [el("b", "", "gift one sub"), " right here — this stream counts."] : [` of ${GAME}.`]));
    info.append(tag, el("h2", "mp-hero-name", heroName(b)), how, el("div", "mp-hero-line", howTo(b)));
    hero.replaceChildren(sigil, info);
  } else {
    const grid = el("div", "mp-cards");
    grid.append(
      ...order.map((x) => {
        const c = el("div", "mp-card");
        c.append(badgeImg(x.b, "", 4), el("div", "mp-card-name", x.b.title), el("div", "mp-card-how", howTo(x.b)));
        return c;
      })
    );
    hero.replaceChildren(el("h2", "mp-h2", free.length && paid.length ? "Badges" : paid.length ? "Sub badges" : "Free badges"), grid);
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
  $("mpSteps").replaceChildren(
    ...steps.map((parts) => {
      const li = el("li");
      const span = el("span");
      span.append(...parts);
      li.append(span);
      return li;
    })
  );

  // rarity: how many people have it so far
  const rare = $("mpRare");
  const counted = order.filter((x) => Number(x.b.userCount) > 0);
  if (counted.length) {
    const top = counted.reduce((a, x) => (Number(x.b.userCount) < Number(a.b.userCount) ? x : a));
    const n = Number(top.b.userCount);
    const num = el("div", "mp-rare-num", n.toLocaleString("en-US"));
    const label = el("div", "mp-rare-label", counted.length > 1 ? `have ${top.b.title} so far` : "viewers have it so far");
    const tier = n < 5000 ? "Very rare" : n < 50000 ? "Rare" : "Common";
    rare.replaceChildren(el("h2", "mp-h2", "Rarity"), el("div", "mp-rare-tier", tier), num, label);
    rare.hidden = false;
  } else rare.hidden = true;

  const foot = el("div");
  foot.append("Type ", el("b", "", `!${CMD}`), " in chat for details");
  $("mpCmd").replaceChildren(foot);
}

/* ---------- motion: short moves now and then, still in between (cheap for the server stream) ---------- */
function replay(node, cls) {
  node.classList.remove(cls);
  void node.offsetWidth;
  node.classList.add(cls);
}
// golden motes: a handful of glowing specks that rise during a short burst now and then
const embers = $("mpEmbers");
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
  setInterval(() => replay($("mpTitle"), "is-shine"), 45000);
  setInterval(() => document.querySelector(".mp-sigil") && replay(document.querySelector(".mp-sigil"), "is-pulse"), 25000);
  setTimeout(() => replay(embers, "is-burst"), 1200);
  setTimeout(() => replay($("mpTitle"), "is-shine"), 2200);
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

/* chat bubbles, top hunters, follower goal, alien — in gold */
const stage = $("stage");
stage.style.setProperty("--echo-bg", "rgba(12, 9, 18, 0.94)");
stage.style.setProperty("--echo-border", "rgba(233, 180, 76, 0.45)");
stage.style.setProperty("--echo-accent", "#e9b44c");
let goalBox = null;
const hunters = startHunters($("mpHunters"), { avatarOf });
const alien = startPixelAlien(stage, { left: 1090, top: 800, size: 96, accent: "#e9b44c", bg: "rgba(12, 9, 18, .95)", text: "#f6ecd9", bubble: "left" });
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
goalBox = startFollowGoal($("mpGoal"), { onMilestone: (m) => echo?.celebrate(`${m.toLocaleString("en-US")} followers`) });

startLiveTag(stage);

if (alien && params.get("aliendemo") === "1") {
  const demo = () => {
    alien.cheer(["Welcome!", "NewViewer"]);
    setTimeout(() => alienCommand("viewer", `!${CMD}`), 4200);
  };
  setTimeout(demo, 1500);
  setInterval(demo, 10_000);
}

/* Meme clip (MEME_GALLICA in the server's .env): ffmpeg draws it at stage x 40, y 116, 1536 × 864 (stream.js MEME_SLOT) */
startMeme($("mpMeme"), CMD, (on) => stage.classList.toggle("has-meme", on));
