// Full-screen view for the Pokémon badges: the Winter Drops Fest evolution lines (Piplup free; Psyduck, Slowpoke and
// Munchlax from a sub's Great Ball) with how to catch and evolve them, plus the older lines that are still evolving.
// Same data + meme logic as the other game overlays (arcraiders.js / granturismo.js).
import { startChatEcho, avatarOf } from "../lib/chat-echo.js?v=8";
import { startPixelAlien } from "../lib/pixel-alien.js?v=7";
import { startMeme } from "../lib/meme.js?v=3";
import { startHunters } from "../lib/hunters.js?v=1";
import { startFollowGoal } from "../lib/follow-goal.js?v=1";
import { startLiveTag } from "../lib/live-tag.js?v=5";
import { $, el, badgeImg, loadBadges, watchBadges, reloadOnUpdate } from "../lib/utils.js";

const params = new URLSearchParams(location.search);
const SHOW_PAID = params.get("paid") !== "0";
const MOTION = params.get("motion") !== "0";
if (MOTION) document.body.classList.add("pk-motion");
// chat command + meme key: the bot groups every Pokémon badge under !PKMN
const CMD = (params.get("cmd") || "PKMN").replace(/^!/, "").toUpperCase();

const cdn = (id) => ({ image1x: `https://static-cdn.jtvnw.net/badges/v1/${id}/1`, image2x: `https://static-cdn.jtvnw.net/badges/v1/${id}/2`, image4x: `https://static-cdn.jtvnw.net/badges/v1/${id}/3` });
/* What's known if the snapshot misses one of them (titles + images). Real data replaces this field by field. */
const KNOWN = {
  piplup: ["Piplup", "6e915083-f23b-4cd3-ab99-516e47b7229a"], prinplup: ["Prinplup", "0624b98c-a99c-41fa-8335-0d91e73ad104"], empoleon: ["Empoleon", "fd111d6c-715a-4b52-8d83-28a438a7d3d1"],
  psyduck: ["Psyduck", "062343f5-b042-4347-b4e0-c488050eeecd"], golduck: ["Golduck", "31e58b42-5431-4244-bc64-a0b0669576d3"],
  slowpoke: ["Slowpoke", "5290dd39-b20b-466f-8bbf-3c5bf5f9e362"], slowbro: ["Slowbro", "8fbead8b-3535-47b3-a938-8e49eb738a12"],
  munchlax: ["Munchlax", "4163706b-00b8-44ac-8421-e398a5f66f2a"], snorlax: ["Snorlax", "482e3561-7121-4392-be67-c49d496ae670"],
};
const FREE_LINE = ["piplup", "prinplup", "empoleon"];
const SUB_LINES = [["psyduck", "golduck"], ["slowpoke", "slowbro"], ["munchlax", "snorlax"]];
const MINE = new Set([...FREE_LINE, ...SUB_LINES.flat()]);
// a sub or gift sub between Dec 10, 18:00 and Jan 1, 06:00 UTC gives the Great Ball (Twitch: campaign Dec 10 – 31)
const SUB_DEADLINE = Date.UTC(2027, 0, 1, 6, 0);
const CATEGORIES = "Pokémon, Just Chatting, Art, Music, DJs or Sports";
const POKEMON = /pok[eé]mon|^evolution for |night out/i;
// older lines in evolution order (anything new lands after them)
const ORDER = ["pikachu", "ivysaur", "venusaur", "charmeleon", "charizard", "wartortle", "blastoise", "haunter", "gengar"];

let badges = [];

function fit() {
  $("stage").style.transform = `scale(${Math.min(innerWidth / 1920, innerHeight / 1080)})`;
}
addEventListener("resize", fit);
fit();

function rel(ms) {
  const diff = Math.max(0, ms - Date.now());
  const d = Math.floor(diff / 86_400_000);
  const h = Math.floor((diff / 3_600_000) % 24);
  const m = Math.floor((diff / 60_000) % 60);
  return d > 0 ? `${d}d ${h}h ${String(m).padStart(2, "0")}m` : `${h}h ${String(m).padStart(2, "0")}m`;
}
const fmt = (ms, zone) => new Date(ms).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: zone });
const day = (ms) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const num = (n) => (Number(n) ? Number(n).toLocaleString("en-US") : "—");

/** latest version per set, with the known fallback filled in */
function pick(id) {
  let real = null;
  for (const b of badges) if (b.setID === id && (!real || Number(b.version) > Number(real.version))) real = b;
  const [title, img] = KNOWN[id] || [id, null];
  const b = { setID: id, version: "1", title, ...(img ? cdn(img) : {}) };
  if (real) for (const [k, v] of Object.entries(real)) if (v !== null && v !== undefined && v !== "") b[k] = v;
  const start = Date.parse(b.startAt || ""), end = Date.parse(b.endAt || "");
  return { b, start, end, ended: !Number.isNaN(end) && end <= Date.now() };
}

/** the older Pokémon lines still running (First Partners evolutions, Night Out …), in chain order */
function older(now = Date.now()) {
  const latest = new Map();
  for (const b of badges) {
    if (MINE.has(b.setID)) continue;
    if (!POKEMON.test(`${b.eventName || ""} ${b.title || ""} ${b.description || ""}`)) continue;
    const end = Date.parse(b.endAt || ""), start = Date.parse(b.startAt || "");
    if (Number.isNaN(end) || end <= now || (!Number.isNaN(start) && start > now)) continue;
    const prev = latest.get(b.setID);
    if (!prev || Number(b.version) > Number(prev.version)) latest.set(b.setID, b);
  }
  const rank = (b) => { const i = ORDER.indexOf(b.setID); return i < 0 ? ORDER.length : i; };
  return [...latest.values()].sort((a, c) => rank(a) - rank(c) || String(a.title).localeCompare(String(c.title)));
}

/* ---------- pieces ---------- */
const chip = (k, v) => { const c = el("div", "pk-chip"); c.append(el("small", "", k), el("b", "", v)); return c; };
const arrow = (label) => { const a = el("div", "pk-arrow"); a.append(el("i"), el("small", "", label)); return a; };

function node(x, req, big = true) {
  const n = el("div", `pk-node${big ? "" : " is-compact"}${x.ended ? " is-ended" : ""}`);
  const ring = el("div", "pk-ring");
  ring.append(badgeImg(x.b, "pk-badge", 4));
  const t = el("div", "pk-node-text");
  t.append(el("div", "pk-node-name", x.b.title), el("div", "pk-node-req", req));
  n.append(ring, t);
  return n;
}

function freeCard(now) {
  const [base, mid, top] = FREE_LINE.map(pick);
  const c = el("article", "pk-card pk-panel is-free");
  const head = el("div", "pk-card-top");
  head.append(el("span", "pk-tag", "Free"), el("span", "pk-card-k", "Watch only · no sub needed"));
  const title = el("h2", "pk-card-title");
  title.append(`${base.b.title} line`);
  const chain = el("div", "pk-chain");
  chain.append(node(base, "Watch 20 min on 3 days"), arrow("evolve"), node(mid, `Evolves from ${base.b.title}`), arrow("evolve"), node(top, `Evolves from ${mid.b.title}`));
  const ol = el("ol", "pk-steps");
  const steps = [
    ["Watch ", el("b", "", "right here"), " (any stream in ", el("b", "", CATEGORIES), " counts)."],
    [el("b", "", "20 minutes a day on 3 different days"), " and ", el("b", "", base.b.title), " is yours."],
    [el("b", "", `Equip ${base.b.title}`), " and keep watching. It evolves into ", el("b", "", mid.b.title), ", then ", el("b", "", top.b.title), "."],
  ];
  ol.append(...steps.map((parts, i) => { const li = el("li"); const s = el("span"); s.append(...parts); li.append(el("em", "", String(i + 1)), s); return li; }));
  const meta = el("div", "pk-meta");
  meta.append(chip(`${base.b.title} until`, Number.isNaN(base.end) ? "TBA" : day(base.end)), chip("Evolving until", Number.isNaN(top.end) ? "TBA" : day(top.end)), chip("Have it", num(base.b.userCount)));
  c.append(head, title, chain, ol, meta);
  return c;
}

function subPanel(now) {
  const p = el("section", "pk-subs pk-panel is-sub");
  const head = el("div", "pk-card-top");
  head.append(el("span", "pk-tag", "Sub"), el("span", "pk-card-k", "1 sub or gift sub · random"));
  const title = el("h2", "pk-card-title", "Great Ball");
  const how = el("p", "pk-subs-how");
  how.append("Sub or gift 1 sub ", el("b", "", "right here"), " (any stream in these categories works), then ", el("b", "", "watch 20 min on 3 days"), " to open it. You get ", el("b", "", "one of these"), ":");
  const rows = el("div", "pk-lines");
  for (const [baseId, evoId] of SUB_LINES) {
    const base = pick(baseId), evo = pick(evoId);
    const r = el("div", "pk-line");
    r.append(node(base, "From the Great Ball", false), arrow("evolve"), node(evo, `Equip ${base.b.title}, keep watching`, false));
    const stat = el("div", "pk-line-stat");
    stat.append(el("small", "", "Have it"), el("b", "", num(base.b.userCount)));
    r.append(stat);
    rows.append(r);
  }
  const note = el("p", "pk-note");
  note.append(now < SUB_DEADLINE ? `Subs count until ${fmt(SUB_DEADLINE, "Europe/Berlin")} CET. ` : "The sub window has closed, evolving still works. ", "Prime subs and renewals don't count.");
  p.append(head, title, how, rows, note);
  return p;
}

function olderStrip(list) {
  const box = $("pkOlder");
  box.hidden = !list.length;
  if (!list.length) return box.replaceChildren();
  const label = el("div", "pk-older-label");
  const end = Math.min(...list.map((b) => Date.parse(b.endAt)));
  label.append(el("b", "", "Still evolving"), el("small", "", `until ${day(end)} · equip the one before, watch 20 min`));
  const row = el("div", "pk-older-row");
  row.append(...list.slice(0, 12).map((b) => { const i = el("div", "pk-older-item"); i.append(badgeImg(b, "pk-older-img", 4), el("span", "", b.title)); return i; }));
  box.replaceChildren(label, row);
}

function side(now) {
  const s = $("pkSide");
  const free = el("div", "pk-mini pk-panel is-free");
  const fc = el("div", "pk-mini-chain");
  FREE_LINE.map(pick).forEach((x, i) => { if (i) fc.append(el("i", "pk-mini-arrow")); fc.append(badgeImg(x.b, "pk-mini-img", 4)); });
  free.append(el("span", "pk-tag", "Free"), fc, el("div", "pk-mini-how", "Watch here · 20 min, 3 days"));
  const parts = [free];
  if (SHOW_PAID) {
    const sub = el("div", "pk-mini pk-panel is-sub");
    const rows = el("div", "pk-mini-rows");
    for (const [a, c] of SUB_LINES) {
      const r = el("div", "pk-mini-chain is-small");
      r.append(badgeImg(pick(a).b, "pk-mini-img", 4), el("i", "pk-mini-arrow"), badgeImg(pick(c).b, "pk-mini-img", 4));
      rows.append(r);
    }
    sub.append(el("span", "pk-tag", "Sub"), rows, el("div", "pk-mini-how", "1 sub here → Great Ball"));
    parts.push(sub);
  }
  s.replaceChildren(...parts);
}

/* ---------- render ---------- */
let lastKey = "";
function render() {
  const now = Date.now();
  const bases = [FREE_LINE[0], ...SUB_LINES.map((l) => l[0])].map(pick);
  const live = bases.some((x) => !Number.isNaN(x.start) && x.start <= now && !x.ended);
  const firstStart = Math.min(...bases.map((x) => x.start).filter((t) => !Number.isNaN(t)));

  // clock: sub window first (that's the one people miss), then the free line's end
  const freeEnd = pick(FREE_LINE[0]).end;
  let label, target;
  if (!live && Number.isFinite(firstStart) && firstStart > now) { label = "Starts in"; target = firstStart; }
  else if (SHOW_PAID && now < SUB_DEADLINE) { label = "Sub window ends in"; target = SUB_DEADLINE; }
  else { label = "Free badge ends in"; target = freeEnd; }
  $("pkClockLabel").textContent = label;
  const clock = $("pkClock");
  const text = Number.isNaN(target) ? "Soon" : rel(target);
  if (clock.dataset.text !== text) {
    clock.dataset.text = text;
    const UNIT = { d: "Days", h: "Hrs", m: "Min" };
    const parts = text.match(/(\d+)([dhm])/g);
    clock.replaceChildren(...(parts ? parts.map((p) => { const c = el("span", "pk-cell"); c.append(el("b", "", p.slice(0, -1).padStart(2, "0")), el("small", "", UNIT[p.slice(-1)])); return c; }) : [el("span", "pk-word", text)]));
  }
  $("pkDate").textContent = Number.isNaN(target) ? "" : `${fmt(target, "Europe/Berlin")} CET · ${fmt(target, "UTC")} UTC`;
  $("pkState").textContent = live ? "Live now" : "Coming soon";
  $("stage").classList.toggle("is-soon", !live);

  const old = older(now);
  const key = [...MINE].map((id) => { const x = pick(id); return `${id}:${x.b.userCount}:${x.start}:${x.end}`; }).join(",") + `|${old.map((b) => b.setID).join(",")}|${now < SUB_DEADLINE}`;
  if (key === lastKey) return;
  lastKey = key;

  const grid = $("pkGrid");
  grid.classList.toggle("is-single", !SHOW_PAID);
  grid.replaceChildren(freeCard(now), ...(SHOW_PAID ? [subPanel(now)] : []));
  olderStrip(old);
  side(now);
  const foot = el("div");
  foot.append("Type ", el("b", "", `!${CMD}`), " in chat for every Pokémon badge");
  $("pkCmd").replaceChildren(foot);
}

const data = await loadBadges();
badges = data.badges;
render();
setInterval(render, 20_000);
watchBadges((next) => { badges = next.badges; lastKey = ""; render(); }, { syncedAt: data.syncedAt, intervalMs: 60_000 });
reloadOnUpdate();

/* chat bubbles, top hunters, follower goal, alien — in the page's colours */
const stage = $("stage");
stage.style.setProperty("--echo-bg", "rgba(16, 22, 50, 0.97)");
stage.style.setProperty("--echo-border", "rgba(150, 190, 255, 0.24)");
stage.style.setProperty("--echo-accent", "#ffd34d");
let goalBox = null;
const hunters = startHunters($("pkHunters"), { avatarOf });
const alien = startPixelAlien(stage, { left: 1222, top: 56, size: 96, accent: "#ffd34d", bg: "rgba(16, 22, 50, .97)", text: "#f2f6ff", bubble: "left" });
function alienCommand(name, cmd) {
  if (!alien) return;
  const mine = cmd && cmd.slice(1).toUpperCase().startsWith(CMD);
  alien.hop(mine ? ["Piplup: 20 min × 3 days", "Sub = Great Ball"] : ["Good luck!", name]);
}
const echo = startChatEcho(stage, {
  position: { right: 76, bottom: 150 },
  getBadges: () => badges,
  onFollow: (name) => { goalBox?.bump(); alien?.cheer(["Welcome!", name]); },
  onCommand: (name, login, cmd) => { hunters?.add(name, login); alienCommand(name, cmd); },
});
goalBox = startFollowGoal($("pkGoal"), { onMilestone: (m) => echo?.celebrate(`${m.toLocaleString("en-US")} followers`) });

startLiveTag(stage);

/* Meme clip (MEME_PKMN in the server's .env): ffmpeg draws it at stage x 40, y 116, 1536 × 864 (stream.js MEME_SLOT) */
startMeme($("pkMeme"), CMD, (on) => stage.classList.toggle("has-meme", on));
