// Full-screen badge view for one game (default Two Point Museum) in a bright museum look (teal hall, gold frames, confetti).
// Shows the game's badges big (one badge → a large hero card), how to get them, how rare they are and a countdown.
import { startChatEcho, avatarOf } from "../lib/chat-echo.js?v=9";
import { startPixelAlien } from "../lib/pixel-alien.js?v=7";
import { startMeme } from "../lib/meme.js?v=3";
import { startHunters } from "../lib/hunters.js?v=1";
import { startFollowGoal } from "../lib/follow-goal.js?v=1";
import { startLiveTag } from "../lib/live-tag.js?v=5";
import { $, el, badgeImg, loadBadges, watchBadges, reloadOnUpdate } from "../lib/utils.js";

const params = new URLSearchParams(location.search);
const GAME = (params.get("game") || "Two Point Museum").trim();
const SHOW_PAID = params.get("paid") !== "0";
const MOTION = params.get("motion") !== "0";
if (MOTION) document.body.classList.add("tp-motion");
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
const CMD = (params.get("cmd") || (GAME.toLowerCase() === "two point museum" ? "TPM" : command(GAME))).replace(/^!/, "").toUpperCase();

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
  $("tpClockLabel").textContent = !shown.length ? "No badges" : upcoming ? (unknown ? "Starts" : "Starts in") : "Ends in";
  const clock = $("tpClock");
  const text = !shown.length ? "—" : unknown ? "Soon" : rel(target);
  if (clock.textContent !== text) {
    clock.textContent = text;
    if (MOTION) replay(clock, "is-tick");
  }
  $("tpDate").textContent = shown.length && !unknown ? dateText(target) : unknown && shown.length ? "Date not announced yet" : "";

  const key = shown.map((x) => `${x.b.setID}:${x.b.userCount}`).join(",") + upcoming;
  if (key === lastKey) return;
  lastKey = key;

  $("tpTitle").textContent = GAME;
  const free = shown.filter((x) => !isSub(x.b));
  const paid = shown.filter((x) => isSub(x.b));
  const order = [...free, ...paid];
  $("stage").querySelector(".tp-kicker").textContent = order.length === 1 ? "Twitch badge" : "Twitch badges";

  // hero: one badge big, several as a grid
  const hero = $("tpHero");
  hero.classList.toggle("is-grid", order.length > 1);
  if (!order.length) {
    hero.replaceChildren(el("div", "tp-empty", "No active badges right now"));
  } else if (order.length === 1) {
    const b = order[0].b;
    const sigil = el("div", "tp-sigil");
    sigil.append(el("span", "tp-sigil-ring"), badgeImg(b, "tp-hero-img", 4));
    const info = el("div", "tp-hero-info");
    const tag = el("div", "tp-tags");
    tag.append(el("span", isSub(b) ? "tp-tag is-sub" : "tp-tag is-free", isSub(b) ? "Sub badge" : "Free badge"), el("span", "tp-tag", upcoming ? "Coming soon" : "Limited"));
    const how = el("p", "tp-hero-how");
    how.append(isSub(b) ? "Subscribe " : "Watch ", el("b", "", isSub(b) ? "Tier 1" : pretty(watchTime(b)) || "any stream"), isSub(b) ? " or " : "", ...(isSub(b) ? [el("b", "", "gift one sub"), " right here — this stream counts."] : [` of ${GAME}.`]));
    info.append(tag, el("h2", "tp-hero-name", heroName(b)), how, el("div", "tp-hero-line", howTo(b)));
    hero.replaceChildren(sigil, info);
  } else {
    const grid = el("div", "tp-cards");
    grid.append(
      ...order.map((x) => {
        const c = el("div", "tp-card");
        c.append(badgeImg(x.b, "", 4), el("div", "tp-card-name", x.b.title), el("div", "tp-card-how", howTo(x.b)));
        return c;
      })
    );
    hero.replaceChildren(el("h2", "tp-h2", free.length && paid.length ? "Badges" : paid.length ? "Sub badges" : "Free badges"), grid);
  }

  // steps
  const subSteps = [
    ["You're in the right place: this stream is in ", el("b", "", GAME), "."],
    ["Subscribe ", el("b", "", "Tier 1"), " or ", el("b", "", "gift one sub"), " right here."],
    ["The badge unlocks right away — ", el("b", "", "Prime doesn't count"), "."],
  ];
  const t = [...new Set(free.map((x) => watchTime(x.b)).filter(Boolean))];
  const watchSteps = [
    ["Watch any ", el("b", "", GAME), " stream for ", el("b", "", t.length === 1 ? pretty(t[0]) : "the required time"), "."],
    ["Stay logged in to Twitch while you watch."],
    ["Track your progress at ", el("b", "", "twitch.tv/drops/inventory"), "."],
  ];
  const steps = free.length ? watchSteps : subSteps;
  $("tpSteps").replaceChildren(
    ...steps.map((parts) => {
      const li = el("li");
      const span = el("span");
      span.append(...parts);
      li.append(span);
      return li;
    })
  );

  // sub badge next to a watch badge: its own panel (Prime doesn't count, gift works)
  const subPanel = $("tpSubPanel");
  if (free.length && paid.length) {
    const name = paid.length === 1 ? paid[0].b.title : "the sub badges";
    const subInfo = [
      ["Sub ", el("b", "", "Tier 1"), " or ", el("b", "", "gift 1 sub"), " in any ", el("b", "", GAME), " stream for ", el("b", "", name), "."],
      [el("b", "", "Prime subs don't count"), " — only paid subs or gifts."],
      ["Unlocks right away, no watch time needed."],
    ];
    $("tpSubSteps").replaceChildren(
      ...subInfo.map((parts) => {
        const li = el("li");
        const span = el("span");
        span.append(...parts);
        li.append(span);
        return li;
      })
    );
    subPanel.hidden = false;
  } else subPanel.hidden = true;
  $("stage").classList.toggle("has-sub", !subPanel.hidden);
  $("tpStepsPanel").querySelector(".tp-h2").textContent = subPanel.hidden ? "How to get it" : "Free badge";

  // rarity: how many people have it so far
  const rare = $("tpRare");
  const counted = order.filter((x) => Number(x.b.userCount) > 0);
  if (counted.length) {
    const top = counted.reduce((a, x) => (Number(x.b.userCount) < Number(a.b.userCount) ? x : a));
    const n = Number(top.b.userCount);
    const num = el("div", "tp-rare-num", n.toLocaleString("en-US"));
    const label = el("div", "tp-rare-label", counted.length > 1 ? `have ${top.b.title} so far` : "viewers have it so far");
    const tier = n < 5000 ? "Very rare" : n < 50000 ? "Rare" : "Common";
    rare.replaceChildren(el("h2", "tp-h2", "Rarity"), el("div", "tp-rare-tier", tier), num, label);
    rare.hidden = false;
  } else rare.hidden = true;

  const foot = el("div");
  foot.append("Type ", el("b", "", `!${CMD}`), " in chat for details");
  $("tpCmd").replaceChildren(foot);
}

/* ---------- motion: short moves now and then, still in between (cheap for the server stream) ---------- */
function replay(node, cls) {
  node.classList.remove(cls);
  void node.offsetWidth;
  node.classList.add(cls);
}
// confetti: a handful of colored bits that drift up during a short burst now and then
const embers = $("tpEmbers");
for (let i = 0; i < 10; i++) {
  const e = el("i");
  e.style.left = `${6 + ((i * 89) % 88)}%`;
  e.style.setProperty("--d", `${(i % 6) * 0.35}s`);
  e.style.setProperty("--x", `${((i * 37) % 60) - 30}px`);
  e.style.setProperty("--s", `${7 + (i % 3) * 2}px`);
  e.style.setProperty("--c", ["#ffd166", "#ff7a59", "#5ee6c8", "#b993ff", "#ffffff"][i % 5]);
  embers.append(e);
}
if (MOTION) {
  // calm: every frame that changes costs server CPU, so moves are short and rare
  setInterval(() => replay(embers, "is-burst"), 40000);
  setInterval(() => replay($("tpTitle"), "is-shine"), 45000);
  setInterval(() => document.querySelector(".tp-sigil") && replay(document.querySelector(".tp-sigil"), "is-pulse"), 25000);
  setTimeout(() => replay(embers, "is-burst"), 1200);
  setTimeout(() => replay($("tpTitle"), "is-shine"), 2200);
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

/* chat bubbles, top hunters, follower goal, alien — in museum gold */
const stage = $("stage");
stage.style.setProperty("--echo-bg", "rgba(8, 40, 41, 0.95)");
stage.style.setProperty("--echo-border", "rgba(255, 209, 102, 0.45)");
stage.style.setProperty("--echo-accent", "#ffd166");
let goalBox = null;
const hunters = startHunters($("tpHunters"), { avatarOf });
const alien = startPixelAlien(stage, { left: 1090, top: 800, size: 96, accent: "#ffd166", bg: "rgba(8, 40, 41, .96)", text: "#fff8ea", bubble: "left" });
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
goalBox = startFollowGoal($("tpGoal"), { onMilestone: (m) => echo?.celebrate(`${m.toLocaleString("en-US")} followers`) });

startLiveTag(stage);

if (alien && params.get("aliendemo") === "1") {
  const demo = () => {
    alien.cheer(["Welcome!", "NewViewer"]);
    setTimeout(() => alienCommand("viewer", `!${CMD}`), 4200);
  };
  setTimeout(demo, 1500);
  setInterval(demo, 10_000);
}

/* Meme clip (MEME_TPM in the server's .env): ffmpeg draws it at stage x 40, y 116, 1536 × 864 (stream.js MEME_SLOT) */
startMeme($("tpMeme"), CMD, (on) => stage.classList.toggle("has-meme", on));
