// Full-screen badge view for the World of Tanks "Support a Streamer" sub badge (Holiday Ops) in a winter-armor look:
// steel plates with rivets, a gun sight around the badge, orders (how to get it), the 7-day badge window and last
// year's numbers until this year's are in. Same data + meme logic as the other game overlays (acecombat.js).
import { startChatEcho, avatarOf } from "../lib/chat-echo.js?v=7";
import { startPixelAlien } from "../lib/pixel-alien.js?v=7";
import { startMeme } from "../lib/meme.js?v=2";
import { startHunters } from "../lib/hunters.js?v=1";
import { startFollowGoal } from "../lib/follow-goal.js?v=1";
import { startLiveTag } from "../lib/live-tag.js?v=5";
import { $, el, badgeImg, loadBadges, watchBadges, reloadOnUpdate } from "../lib/utils.js";

const params = new URLSearchParams(location.search);
const GAME = (params.get("game") || "World of Tanks").trim();
const MOTION = params.get("motion") !== "0";
if (MOTION) document.body.classList.add("wt-motion");
// chat command + meme key, same as the bot's alias (KNOWN_ALIASES in the bot's commands.js)
const CMD = (params.get("cmd") || (/^world of tanks/i.test(GAME) ? "WOT" : GAME.replace(/[^A-Z0-9]/gi, "").slice(0, 6))).replace(/^!/, "").toUpperCase();
const NS = "http://www.w3.org/2000/svg";
let badges = [];

function fit() {
  $("stage").style.transform = `scale(${Math.min(innerWidth / 1920, innerHeight / 1080)})`;
}
addEventListener("resize", fit);
fit();

/* What's known if the snapshot misses it (badges.json, Dec 13 2026). Real data replaces this field by field. */
const cdn = (id) => ({ image1x: `https://static-cdn.jtvnw.net/badges/v1/${id}/1`, image2x: `https://static-cdn.jtvnw.net/badges/v1/${id}/2`, image4x: `https://static-cdn.jtvnw.net/badges/v1/${id}/3` });
const KNOWN = /^world of tanks$/i.test(GAME)
  ? [{ setID: "support-a-streamer-2027", version: "1", title: "Support a Streamer 2027", cost: "paid", game: "World of Tanks", eventName: "World of Tanks",
      objective: "Subscribe (Tier 1) or Gift 1 Tier 1 Sub in World of Tanks", startAt: "2026-12-14T16:00:00Z", endAt: "2026-12-21T15:59:00Z",
      ...cdn("c36a1cee-b233-4e3a-8850-de5c5b87fd6b") }]
  : [];

const base = (t) => String(t || "").replace(/\s*\((subscribe|watch|sub)\)\s*$/i, "").replace(/[.\s]+$/, "").trim().toLowerCase();
const isSub = (b) => /subscri|gift/i.test(b.objective || "") || (!b.objective && b.cost === "paid");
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

/** last year's "Support a Streamer" badge with an owner count (e.g. Support a Streamer HO'26), for scale */
function lastYear(currentIds, now = Date.now()) {
  return badges
    .filter((b) => /support-a-streamer/i.test(b.setID) && !currentIds.has(b.setID) && Number(b.userCount) > 0 && Date.parse(b.endAt || "") < now)
    .sort((a, b) => Date.parse(b.endAt) - Date.parse(a.endAt))[0] || null;
}

function howTo(b) {
  if (isSub(b)) return "Sub (Tier 1) or gift 1 sub";
  const t = watchTime(b);
  return t ? `Watch ${pretty(t)}` : "Watch to earn";
}

/* ---------- gun sight around the badge (drawn once per render of the hero) ---------- */
function svg(tag, attrs = {}, parent) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  parent?.append(n);
  return n;
}
function sight() {
  const s = svg("svg", { viewBox: "0 0 360 360", class: "wt-sight-svg" });
  const c = 180;
  svg("circle", { cx: c, cy: c, r: 150, class: "wt-ring" }, s);
  svg("circle", { cx: c, cy: c, r: 131, class: "wt-ring-spin" }, s);
  // stadia lines left and right of the ring, with range ticks
  const st = svg("g", { class: "wt-stadia" }, s);
  for (const [x1, x2] of [[-48, 22], [338, 408]]) {
    svg("line", { x1, y1: c, x2, y2: c }, st);
    for (let x = x1 + 8; x < x2; x += 11) {
      const big = Math.round((x - x1) / 11) % 3 === 0;
      svg("line", { x1: x, y1: c - (big ? 9 : 5), x2: x, y2: c + (big ? 9 : 5), class: big ? "is-big" : "" }, st);
    }
  }
  // bolts on the ring
  for (const a of [45, 135, 225, 315]) {
    const r = (a * Math.PI) / 180;
    svg("circle", { cx: c + Math.cos(r) * 150, cy: c + Math.sin(r) * 150, r: 7, class: "wt-bolt" }, s);
  }
  // aim mark on top, chevron under the badge
  svg("path", { d: `M${c - 11} 6 L${c + 11} 6 L${c} 24 Z`, class: "wt-aim" }, s);
  svg("path", { d: `M${c - 26} 312 L${c} 292 L${c + 26} 312`, class: "wt-chevron" }, s);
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
  $("wtClockLabel").textContent = !shown.length ? "No badge" : upcoming ? (unknown ? "Starts" : "Starts in") : "Ends in";
  const clock = $("wtClock");
  const text = !shown.length ? "—" : unknown ? "Soon" : rel(target);
  if (clock.dataset.text !== text) {
    clock.dataset.text = text;
    const parts = text.match(/(\d+)([dhm])/g);
    if (parts) {
      const UNIT = { d: "Days", h: "Hrs", m: "Min" };
      clock.replaceChildren(...parts.map((p) => {
        const c = el("span", "wt-cell");
        c.append(el("b", "", p.slice(0, -1).padStart(2, "0")), el("small", "", UNIT[p.slice(-1)]));
        return c;
      }));
    } else clock.textContent = text;
  }
  $("wtDate").textContent = shown.length && !unknown ? dateText(target) : unknown && shown.length ? "Date not announced yet" : "";

  const key = shown.map((x) => `${x.b.setID}:${x.b.userCount}`).join(",") + upcoming + badges.length;
  if (key === lastKey) return paintWindow(shown[0], upcoming, now);
  lastKey = key;

  $("wtTitle").textContent = GAME;
  $("wtState").textContent = !shown.length ? "No badge" : upcoming ? "Standby" : "Badge live";
  $("stage").classList.toggle("is-standby", upcoming || !shown.length);
  const order = [...shown.filter((x) => !isSub(x.b)), ...shown.filter((x) => isSub(x.b))];

  // hero: one badge big inside the gun sight, several as a grid
  const hero = $("wtHero");
  hero.classList.toggle("is-grid", order.length > 1);
  if (!order.length) {
    hero.replaceChildren(el("div", "wt-empty", "No active badge right now"));
  } else if (order.length === 1) {
    const x = order[0];
    const b = x.b;
    const sightBox = el("div", "wt-sight");
    sightBox.append(sight(), badgeImg(b, "wt-hero-img", 4), el("span", "wt-lock", upcoming ? "Standby" : "Live"));
    const info = el("div", "wt-hero-info");
    const tags = el("div", "wt-tags");
    tags.append(el("span", "wt-tag is-main", isSub(b) ? "Sub badge" : "Free badge"), el("span", "wt-tag", upcoming ? "Coming soon" : "7 days only"));
    const how = el("p", "wt-hero-how");
    if (isSub(b)) how.append("Subscribe ", el("b", "", "Tier 1"), " or ", el("b", "", "gift one sub"), ` to any ${GAME} streamer.`);
    else how.append("Watch ", el("b", "", pretty(watchTime(b)) || "any stream"), ` of ${GAME}.`);
    const meta = el("div", "wt-meta");
    const chip = (k, v) => { const c = el("span", "wt-meta-chip"); c.append(el("small", "", k), el("b", "", v)); return c; };
    if (!Number.isNaN(x.start)) meta.append(chip(x.start > now ? "Starts" : "Started", day(x.start)));
    if (!Number.isNaN(x.end)) meta.append(chip("Ends", day(x.end)));
    meta.append(chip("Chat", `!${CMD}`));
    const name = el("h2", "wt-hero-name", b.title);
    name.classList.toggle("is-long", String(b.title).length > 16);
    info.append(tags, el("div", "wt-hero-k", "Badge"), name, how, meta);
    if (!Number.isNaN(x.start) && !Number.isNaN(x.end)) {
      const days = Math.round((x.end - x.start) / 86_400_000);
      const win = el("div", "wt-window");
      const head = el("div", "wt-window-head");
      head.append(el("span", "", "Badge window"), el("small", "wt-window-left", ""));
      const track = el("div", "wt-track");
      track.style.setProperty("--days", days || 7);
      track.append(el("i", "wt-fill"));
      const ends = el("div", "wt-window-ends");
      ends.append(el("span", "", day(x.start)), el("span", "", day(x.end)));
      win.append(head, track, ends);
      info.append(win);
    }
    info.append(el("div", "wt-hero-line", howTo(b)));
    hero.replaceChildren(sightBox, info);
  } else {
    const grid = el("div", "wt-cards");
    grid.append(...order.map((x) => {
      const c = el("div", "wt-card");
      c.append(badgeImg(x.b, "", 4), el("div", "wt-card-name", x.b.title), el("div", "wt-card-how", howTo(x.b)));
      return c;
    }));
    const h = el("h2", "wt-h2");
    h.append(el("span", "", "Badges"));
    hero.replaceChildren(h, grid);
  }

  // orders
  const lead2 = order[0];
  const opens = upcoming && lead2 && !Number.isNaN(lead2.start) ? dateText(lead2.start) : "";
  const steps = !order.length || order.some((x) => isSub(x.b))
    ? [
        opens ? ["From ", el("b", "", opens), ", open any ", el("b", "", GAME), " stream on Twitch."] : ["Open any ", el("b", "", GAME), " stream on Twitch."],
        ["Subscribe ", el("b", "", "Tier 1"), " or ", el("b", "", "gift one sub"), " there. ", el("b", "", "Prime subs don't count"), "."],
        ["The badge unlocks right away. Equip it in your chat badges."],
      ]
    : [
        ["Watch any ", el("b", "", GAME), " stream for ", el("b", "", pretty(watchTime(order[0].b)) || "the required time"), "."],
        ["Stay logged in to Twitch while you watch."],
        ["Track your progress at ", el("b", "", "twitch.tv/drops/inventory"), "."],
      ];
  $("wtSteps").replaceChildren(...steps.map((parts, i) => {
    const li = el("li");
    const span = el("span");
    span.append(...parts);
    li.append(el("em", "", String(i + 1).padStart(2, "0")), span);
    return li;
  }));

  // rarity (this year's count) or last year's badge for scale
  const rare = $("wtRare");
  const counted = order.filter((x) => Number(x.b.userCount) > 0);
  const prev = lastYear(new Set(order.map((x) => x.b.setID)), now);
  if (counted.length) {
    const top = counted.reduce((a, x) => (Number(x.b.userCount) < Number(a.b.userCount) ? x : a));
    const n = Number(top.b.userCount);
    const tier = n < 5000 ? "Very rare" : n < 50000 ? "Rare" : "Common";
    const meter = el("div", "wt-meter");
    for (const nm of ["Common", "Rare", "Very rare"]) {
      const seg = el("span", `wt-seg${nm === tier ? " is-on" : ""}`);
      seg.append(el("i"), el("small", "", nm));
      meter.append(seg);
    }
    const head = el("h2", "wt-h2");
    head.append(el("span", "", "Rarity"), el("small", "", tier));
    const extra = prev ? el("div", "wt-rare-prev", `Last year: ${Number(prev.userCount).toLocaleString("en-US")}`) : "";
    rare.replaceChildren(head, el("div", "wt-rare-num", n.toLocaleString("en-US")), el("div", "wt-rare-label", "viewers have it so far"), meter, extra);
    rare.classList.remove("is-prev");
    rare.hidden = false;
  } else if (prev) {
    const head = el("h2", "wt-h2");
    head.append(el("span", "", "Last year"), el("small", "", prev.title.replace(/^support a streamer\s*/i, "") || "Holiday Ops"));
    const row = el("div", "wt-prev");
    const txt = el("div", "wt-prev-txt");
    txt.append(el("div", "wt-rare-num", Number(prev.userCount).toLocaleString("en-US")), el("div", "wt-rare-label", "viewers got last year's badge"));
    row.append(badgeImg(prev, "wt-prev-img", 4), txt);
    rare.replaceChildren(head, row, el("div", "wt-rare-note", "This year's count shows up here once the badge is out."));
    rare.classList.add("is-prev");
    rare.hidden = false;
  } else rare.hidden = true;

  const foot = el("div");
  foot.append("Type ", el("b", "", `!${CMD}`), " in chat for details");
  $("wtCmd").replaceChildren(foot);
  paintWindow(shown[0], upcoming, now);
}

/** badge window bar: how much of the 7 days has gone by (moves on every render) */
function paintWindow(lead, upcoming, now) {
  const bar = document.querySelector(".wt-fill");
  if (!bar || !lead || Number.isNaN(lead.start) || Number.isNaN(lead.end)) return;
  const f = Math.min(1, Math.max(0, (now - lead.start) / (lead.end - lead.start)));
  bar.style.width = `${(f * 100).toFixed(2)}%`;
  const total = Math.round((lead.end - lead.start) / 86_400_000);
  const left = Math.max(0, Math.ceil((lead.end - now) / 86_400_000));
  const label = document.querySelector(".wt-window-left");
  if (label) label.textContent = upcoming ? `${total} days · opens ${dateText(lead.start)}` : `${left} of ${total} days left`;
}

const data = await loadBadges();
badges = data.badges;
render();
setInterval(render, 20_000);
watchBadges((next) => { badges = next.badges; lastKey = ""; render(); }, { syncedAt: data.syncedAt, intervalMs: 60_000 });
reloadOnUpdate();

/* chat bubbles, top hunters, follower goal, alien — in steel + crimson */
const stage = $("stage");
stage.style.setProperty("--echo-bg", "rgba(22, 25, 20, 0.97)");
stage.style.setProperty("--echo-border", "rgba(206, 211, 196, 0.28)");
stage.style.setProperty("--echo-accent", "#e04555");
let goalBox = null;
const hunters = startHunters($("wtHunters"), { avatarOf });
const alien = startPixelAlien(stage, { left: 1300, top: 54, size: 96, accent: "#e04555", bg: "rgba(22, 25, 20, .97)", text: "#eef0e8", bubble: "left" });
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
goalBox = startFollowGoal($("wtGoal"), { onMilestone: (m) => echo?.celebrate(`${m.toLocaleString("en-US")} followers`) });

startLiveTag(stage);

/* Meme clip (MEME_WOT in the server's .env): ffmpeg draws it at stage x 40, y 116, 1536 × 864 (stream.js MEME_SLOT) */
startMeme($("wtMeme"), CMD, (on) => stage.classList.toggle("has-meme", on));
