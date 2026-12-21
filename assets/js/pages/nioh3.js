// Full-screen badge view for the Nioh 3 sub badge (Chijiko, Nioh 10th anniversary) in a yokai-night look: ink and
// mist, the badge very big inside a brushed ensō ring with a vermilion seal, one short line on how to get it, the
// badge window, and the owner count of the last Nioh 3 badge until this one's is in. Same data + meme logic as
// worldoftanks.js.
import { startChatEcho, avatarOf } from "../lib/chat-echo.js?v=9";
import { startPixelAlien } from "../lib/pixel-alien.js?v=7";
import { startMeme } from "../lib/meme.js?v=3";
import { startHunters } from "../lib/hunters.js?v=1";
import { startFollowGoal } from "../lib/follow-goal.js?v=1";
import { startLiveTag } from "../lib/live-tag.js?v=5";
import { $, el, badgeImg, loadBadges, watchBadges, reloadOnUpdate } from "../lib/utils.js";

const params = new URLSearchParams(location.search);
const GAME = (params.get("game") || "Nioh 3").trim();
const MOTION = params.get("motion") !== "0";
if (MOTION) document.body.classList.add("nh-motion");
// chat command + meme key, same as the bot's alias (KNOWN_ALIASES in the bot's commands.js)
const CMD = (params.get("cmd") || (/^nioh/i.test(GAME) ? "NIOH" : GAME.replace(/[^A-Z0-9]/gi, "").slice(0, 6))).replace(/^!/, "").toUpperCase();
const NS = "http://www.w3.org/2000/svg";
let badges = [];

function fit() {
  $("stage").style.transform = `scale(${Math.min(innerWidth / 1920, innerHeight / 1080)})`;
}
addEventListener("resize", fit);
fit();

/* What's known if the snapshot misses it (badges.json, Dec 16 2026). Real data replaces this field by field. */
const cdn = (id) => ({ image1x: `https://static-cdn.jtvnw.net/badges/v1/${id}/1`, image2x: `https://static-cdn.jtvnw.net/badges/v1/${id}/2`, image4x: `https://static-cdn.jtvnw.net/badges/v1/${id}/3` });
const KNOWN = /^nioh 3$/i.test(GAME)
  ? [{ setID: "chijiko", version: "1", title: "Chijiko", cost: "paid", game: "Nioh 3", eventName: "Nioh 3",
      objective: "Subscribe (Tier 1) or Gift 1 Tier 1 Sub in Nioh 3", startAt: "2026-12-17T05:00:00Z", endAt: "2026-12-31T07:58:00Z",
      ...cdn("ec4cdf6c-b33a-4add-b3a5-3300793ea43f") }]
  : [];

const base = (t) => String(t || "").replace(/\s*\((subscribe|watch|sub)\)\s*$/i, "").replace(/[.\s]+$/, "").trim().toLowerCase();
const isSub = (b) => /subscri|gift/i.test(b.objective || "") || (!b.objective && b.cost === "paid");
const watchTime = (b) => String(b.objective || "").match(/^watch\s+(.+?)\s+in\s/i)?.[1] || null;
const pretty = (t) => (t || "").replace(/^(\d+)h$/, (_, h) => `${h} hour${h === "1" ? "" : "s"}`).replace(/^(\d+)m$/, "$1 min");
/** "Gift 2 Tier 1 Subs" / "2x Tier 1 Subs" → 2 */
const subCount = (b) => Number(String(b.objective || "").match(/(\d+)\s*x\s/i)?.[1] || String(b.objective || "").match(/gift\s+(\d+)\s/i)?.[1] || 1);

function rel(ms) {
  const diff = Math.max(0, ms - Date.now());
  const d = Math.floor(diff / 86_400_000);
  const h = Math.floor((diff / 3_600_000) % 24);
  const m = Math.floor((diff / 60_000) % 60);
  return d > 0 ? `${d}d ${h}h ${String(m).padStart(2, "0")}m` : `${h}h ${String(m).padStart(2, "0")}m`;
}
const dateText = (ms) =>
  new Date(ms).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" }) + " UTC";
const day = (ms) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

function gameBadges(now = Date.now()) {
  const g = base(GAME);
  const bySet = new Map(KNOWN.map((b) => [b.setID, b]));
  for (const b of badges) {
    if (base(b.game) !== g && base(b.eventName) !== g) continue;
    const prev = bySet.get(b.setID);
    if (!prev || prev === KNOWN.find((k) => k.setID === b.setID)) bySet.set(b.setID, { ...(prev || {}), ...Object.fromEntries(Object.entries(b).filter(([, v]) => v != null && v !== "")) });
    else if (Number(b.version) > Number(prev.version)) bySet.set(b.setID, b);
  }
  return [...bySet.values()]
    .map((b) => ({ b, start: Date.parse(b.startAt || ""), end: Date.parse(b.endAt || "") }))
    .filter((x) => (!Number.isNaN(x.end) && x.end > now) ||
      (Number.isNaN(x.end) && Number.isNaN(x.start) && now - Date.parse(x.b.firstSeen || "") < 21 * 86_400_000));
}

/** the last ended badge of this game with an owner count (Scampuss, the Nioh 3 launch badge), for scale */
function lastYear(currentIds, now = Date.now()) {
  const g = base(GAME);
  const ofGame = (b) => base(b.game) === g || base(b.eventName) === g || new RegExp(`\\b${g.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} category\\b`, "i").test(b.description || "");
  return badges
    .filter((b) => ofGame(b) && !currentIds.has(b.setID) && Number(b.userCount) > 0 && Date.parse(b.endAt || "") < now)
    .sort((a, b) => Date.parse(b.endAt) - Date.parse(a.endAt))[0] || null;
}

function howTo(b) {
  if (isSub(b)) return subCount(b) > 1 ? `${subCount(b)} subs or gift subs here` : "1 sub or 1 gift sub here";
  const t = watchTime(b);
  return t ? `Watch ${pretty(t)} here` : "Watch here to earn";
}

/* ---------- brushed ensō around the badge: one stroke, thick at the start, thinning out, a gap at the top ---------- */
function svg(tag, attrs = {}, parent) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  parent?.append(n);
  return n;
}
function arc(c, r, a0, a1) {
  const p = (a) => [c + Math.cos((a * Math.PI) / 180) * r, c + Math.sin((a * Math.PI) / 180) * r].map((v) => v.toFixed(2));
  const [x0, y0] = p(a0);
  const [x1, y1] = p(a1);
  return `M${x0} ${y0} A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1} ${y1}`;
}
function enso() {
  const s = svg("svg", { viewBox: "0 0 360 360", class: "nh-enso-svg" });
  const c = 180;
  svg("circle", { cx: c, cy: c, r: 146, class: "nh-ring-in" }, s);
  svg("circle", { cx: c, cy: c, r: 134, class: "nh-ring-spin" }, s);
  // the stroke: from 300° (thick) clockwise to ~590° (thin); overlapping round-capped pieces make the taper
  const g = svg("g", { class: "nh-brush", filter: "url(#nhBrush)" }, s);
  const START = 292;
  const SPAN = 312;
  const PIECES = 16;
  for (let i = 0; i < PIECES; i++) {
    const a0 = START + (SPAN / PIECES) * i;
    const w = 26 - (20 * i) / (PIECES - 1) + (i === 0 ? 4 : 0);
    const r = 164 - Math.sin((i / PIECES) * Math.PI) * 3; // a hand-drawn circle is never quite round
    svg("path", { d: arc(c, r, a0, a0 + SPAN / PIECES + 3), "stroke-width": w.toFixed(1) }, g);
  }
  // a few dry-brush hairs along the thin end
  for (const [dr, a, w] of [[9, 470, 1.6], [-8, 500, 1.4], [6, 540, 1.2]]) svg("path", { d: arc(c, 164 + dr, a, a + 48), "stroke-width": w, class: "nh-hair" }, g);
  return s;
}

let lastKey = "";
function render() {
  const now = Date.now();
  const list = gameBadges(now);
  const live = list.filter((x) => !Number.isNaN(x.end) && (Number.isNaN(x.start) || x.start <= now));
  const shown = live.length ? live : list;
  const upcoming = !live.length && list.length > 0;

  // countdown
  const starts = shown.map((x) => x.start).filter((t) => !Number.isNaN(t));
  const target = upcoming ? (starts.length ? Math.min(...starts) : NaN) : Math.min(...shown.map((x) => x.end));
  const unknown = Number.isNaN(target);
  $("nhClockLabel").textContent = !shown.length ? "No badge" : upcoming ? (unknown ? "Starts" : "Starts in") : "Ends in";
  const clock = $("nhClock");
  const text = !shown.length ? "—" : unknown ? "Soon" : rel(target);
  if (clock.dataset.text !== text) {
    clock.dataset.text = text;
    const parts = text.match(/(\d+)([dhm])/g);
    if (parts) {
      const UNIT = { d: "Days", h: "Hrs", m: "Min" };
      clock.replaceChildren(...parts.map((p) => {
        const c = el("span", "nh-cell");
        c.append(el("b", "", p.slice(0, -1).padStart(2, "0")), el("small", "", UNIT[p.slice(-1)]));
        return c;
      }));
    } else clock.textContent = text;
  }
  $("nhDate").textContent = shown.length && !unknown ? dateText(target) : unknown && shown.length ? "Date not announced yet" : "";

  const key = shown.map((x) => `${x.b.setID}:${x.b.userCount}`).join(",") + upcoming + badges.length;
  if (key === lastKey) return paintWindow(shown[0], upcoming, now);
  lastKey = key;

  $("nhTitle").textContent = GAME;
  $("nhState").textContent = !shown.length ? "No badge" : upcoming ? "Standby" : "Badge live";
  $("stage").classList.toggle("is-standby", upcoming || !shown.length);
  const order = [...shown.filter((x) => !isSub(x.b)), ...shown.filter((x) => isSub(x.b))];

  // hero: one badge very big inside the gun sight, several as a grid
  const hero = $("nhHero");
  hero.classList.toggle("is-grid", order.length > 1);
  if (!order.length) {
    hero.replaceChildren(el("div", "nh-empty", "No active badge right now"));
  } else if (order.length === 1) {
    const x = order[0];
    const b = x.b;
    const sightBox = el("div", "nh-sight");
    sightBox.append(enso(), badgeImg(b, "nh-hero-img", 4), el("span", "nh-seal", upcoming ? "Soon" : "Live"));

    const info = el("div", "nh-hero-info");
    const tags = el("div", "nh-tags");
    const span = Math.round((x.end - x.start) / 86_400_000);
    tags.append(el("span", "nh-tag is-main", isSub(b) ? "Sub badge" : "Free badge"), el("span", "nh-tag", upcoming ? "Coming soon" : span > 0 ? `${span} days only` : "Limited time"));

    // the one line that matters: what to do
    const big = el("div", "nh-how-big");
    const small = el("div", "nh-how-small");
    if (isSub(b)) {
      const n = subCount(b);
      big.append(el("b", "", n > 1 ? `${n} Subs` : "1 Sub"), el("span", "", "or"), el("b", "", n > 1 ? `${n} Gift Subs` : "1 Gift Sub"));
      small.append(el("b", "", "Right here"), ": this stream counts · Prime doesn't count");
    } else {
      big.append(el("b", "", `Watch ${pretty(watchTime(b)) || "a stream"}`));
      small.append(el("b", "", "Right here"), ": just keep watching, logged in");
    }

    const name = el("h2", "nh-hero-name", b.title);
    info.append(tags, name, big, small);

    if (!Number.isNaN(x.start) && !Number.isNaN(x.end)) {
      const days = Math.round((x.end - x.start) / 86_400_000);
      const win = el("div", "nh-window");
      const head = el("div", "nh-window-head");
      head.append(el("span", "", "Badge window"), el("small", "nh-window-left", ""));
      const track = el("div", "nh-track");
      track.style.setProperty("--days", days || 7);
      track.append(el("i", "nh-fill"));
      const ends = el("div", "nh-window-ends");
      ends.append(el("span", "", day(x.start)), el("span", "", day(x.end)));
      win.append(head, track, ends);
      info.append(win);
    }

    // one small number: this year's owners, or last year's for scale
    const prev = lastYear(new Set(order.map((o) => o.b.setID)), now);
    const n = Number(b.userCount);
    const stat = el("div", "nh-stat");
    if (n > 0) {
      const tier = n < 5000 ? "very rare" : n < 50000 ? "rare" : "common";
      stat.append(n < 5000 ? "Only " : "", el("b", "", n.toLocaleString("en-US")), ` have it so far · ${tier}`);
    } else if (prev) {
      stat.append(`Last ${GAME} badge: only `, el("b", "", Number(prev.userCount).toLocaleString("en-US")), " viewers got it");
    }
    if (stat.childNodes.length) info.append(stat);
    hero.replaceChildren(sightBox, info);
  } else {
    const grid = el("div", "nh-cards");
    grid.append(...order.map((o) => {
      const c = el("div", "nh-card");
      c.append(badgeImg(o.b, "", 4), el("div", "nh-card-name", o.b.title), el("div", "nh-card-how", howTo(o.b)));
      return c;
    }));
    hero.replaceChildren(grid);
  }

  const foot = el("div");
  foot.append("Type ", el("b", "", `!${CMD}`), " in chat for details");
  $("nhCmd").replaceChildren(foot);
  paintWindow(shown[0], upcoming, now);
}

/** badge window bar: how much of the window has gone by (moves on every render) */
function paintWindow(lead, upcoming, now) {
  const bar = document.querySelector(".nh-fill");
  if (!bar || !lead || Number.isNaN(lead.start) || Number.isNaN(lead.end)) return;
  const f = Math.min(1, Math.max(0, (now - lead.start) / (lead.end - lead.start)));
  bar.style.width = `${(f * 100).toFixed(2)}%`;
  const total = Math.round((lead.end - lead.start) / 86_400_000);
  const left = Math.min(total, Math.max(0, Math.ceil((lead.end - now) / 86_400_000))); // 14 d 3 h window: never "15 of 14"
  const label = document.querySelector(".nh-window-left");
  if (label) label.textContent = upcoming ? `${total} days · opens ${dateText(lead.start)}` : `${left} of ${total} days left`;
}

const data = await loadBadges();
badges = data.badges;
render();
setInterval(render, 20_000);
watchBadges((next) => { badges = next.badges; lastKey = ""; render(); }, { syncedAt: data.syncedAt, intervalMs: 60_000 });
reloadOnUpdate();

/* chat bubbles, top hunters, follower goal, alien — in ink + vermilion */
const stage = $("stage");
stage.style.setProperty("--echo-bg", "rgba(20, 16, 18, 0.97)");
stage.style.setProperty("--echo-border", "rgba(216, 178, 90, 0.3)");
stage.style.setProperty("--echo-accent", "#e8553f");
let goalBox = null;
const hunters = startHunters($("nhHunters"), { avatarOf });
const alien = startPixelAlien(stage, { left: 1300, top: 54, size: 96, accent: "#e8553f", bg: "rgba(20, 16, 18, .97)", text: "#f2ead8", bubble: "left" });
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
goalBox = startFollowGoal($("nhGoal"), { onMilestone: (m) => echo?.celebrate(`${m.toLocaleString("en-US")} followers`) });

startLiveTag(stage);

/* Meme clip (MEME_NIOH in the server's .env): ffmpeg draws it at stage x 40, y 116, 1536 × 864 (stream.js MEME_SLOT) */
startMeme($("nhMeme"), CMD, (on) => stage.classList.toggle("has-meme", on));
