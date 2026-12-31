// Full-screen view for Twitch's Bonus Round 2026 gifter badges. Each channel gets a Gifting Counter: community gift
// subs push it up, and at Level 1, 6 and 9 everyone who gifted on that channel gets Epic / Ultra / Ultimate Gifter 2026.
// Gifting 1 sub also gives the levels the channel already reached (Twitch blog, Dec 14 2026). Any category.
// Same data + meme logic as the other overlays (worldoftanks.js).
// ?with=wot: on a World of Tanks stream one gift sub here counts twice — for the WoT sub badge and for the counter.
// The WoT badge gets its own card next to the counter until it ends; then the page is the plain gifter view again.
import { startChatEcho, avatarOf } from "../lib/chat-echo.js?v=9";
import { startPixelAlien } from "../lib/pixel-alien.js?v=7";
import { startMeme } from "../lib/meme.js?v=3";
import { startHunters } from "../lib/hunters.js?v=1";
import { startFollowGoal } from "../lib/follow-goal.js?v=1";
import { startLiveTag } from "../lib/live-tag.js?v=5";
import { $, el, badgeImg, loadBadges, watchBadges, reloadOnUpdate } from "../lib/utils.js";

const params = new URLSearchParams(location.search);
const MOTION = params.get("motion") !== "0";
if (MOTION) document.body.classList.add("gf-motion");
const CMD = (params.get("cmd") || "GIFTER").replace(/^!/, "").toUpperCase(); // = the bot's alias and the meme key
let badges = [];

/* Sub badges of a game whose gifts count here too (?with=wot). Real data replaces the known fields. */
const cdnOf = (id) => ({ image1x: `https://static-cdn.jtvnw.net/badges/v1/${id}/1`, image2x: `https://static-cdn.jtvnw.net/badges/v1/${id}/2`, image4x: `https://static-cdn.jtvnw.net/badges/v1/${id}/3` });
const PARTNERS = {
  wot: {
    game: "World of Tanks", short: "WoT", cmd: "WOT", tone: "#d23544", tone2: "#ff6b7a",
    badge: { setID: "support-a-streamer-2027", version: "1", title: "Support a Streamer 2027", startAt: "2026-12-14T16:00:00Z", endAt: "2026-12-21T15:59:00Z", ...cdnOf("c36a1cee-b233-4e3a-8850-de5c5b87fd6b") },
  },
  nioh: {
    game: "Nioh 3", short: "Nioh 3", cmd: "NIOH", tone: "#d6402b", tone2: "#f0634b", rounded: true,
    badge: { setID: "chijiko", version: "1", title: "Chijiko", startAt: "2026-12-17T05:00:00Z", endAt: "2026-12-31T07:58:00Z", ...cdnOf("ec4cdf6c-b33a-4add-b3a5-3300793ea43f") },
  },
  arc: {
    game: "ARC Raiders", short: "ARC Raiders", cmd: "ARC", tone: "#f59e0b", tone2: "#fbbf24", rounded: true,
    badge: { setID: "arc-duck", version: "1", title: "ARC Duck", startAt: "2026-12-08T11:00:00Z", endAt: "2027-01-05T10:59:00Z", ...cdnOf("b8bfa57c-71ca-42d8-bad9-67f43285fb93") },
  },
};
const PARTNER = PARTNERS[(params.get("with") || "").toLowerCase()] || null;
const MEME_KEY = PARTNER ? PARTNER.cmd : CMD; // the game's stream keeps its meme (MEME_WOT, MEME_NIOH)
if (PARTNER) {
  // the partner card + its sidebar row in the game's color; square badge art gets round corners
  const st = document.getElementById("stage");
  st.style.setProperty("--partner", PARTNER.tone);
  st.style.setProperty("--partner-2", PARTNER.tone2);
  st.classList.toggle("partner-rounded", Boolean(PARTNER.rounded));
}

function partnerBadge(now) {
  if (!PARTNER) return null;
  const real = badges.filter((b) => b.setID === PARTNER.badge.setID).sort((a, b) => Number(b.version) - Number(a.version))[0] || {};
  const b = { ...PARTNER.badge, ...Object.fromEntries(Object.entries(real).filter(([, v]) => v != null && v !== "")) };
  const end = Date.parse(b.endAt || "");
  return Number.isNaN(end) || end > now ? b : null; // ended → plain gifter view
}

function fit() {
  $("stage").style.transform = `scale(${Math.min(innerWidth / 1920, innerHeight / 1080)})`;
}
addEventListener("resize", fit);
fit();

/* The promo window from Twitch's blog: Dec 18, 10:00 AM PT to Dec 31, 11:59 PM PT */
const PROMO_START = Date.parse("2026-12-18T18:00:00Z");
const PROMO_END = Date.parse("2027-01-01T07:59:00Z");
// Twitch's badge data ends the badges a bit earlier (Dec 31, 23:59 UTC): the earlier time is shown, so nobody is late
const endOf = (list) => Math.min(PROMO_END, ...list.map((t) => Date.parse(t.endAt || "")).filter((t) => !Number.isNaN(t)));
const MAX_LEVEL = 9;

/* What's known if the snapshot misses them. Real data replaces this field by field (the level comes from the
   description: "…reaching Level 6 on a streamer's Gifting Counter…"). */
const cdn = (id) => ({ image1x: `https://static-cdn.jtvnw.net/badges/v1/${id}/1`, image2x: `https://static-cdn.jtvnw.net/badges/v1/${id}/2`, image4x: `https://static-cdn.jtvnw.net/badges/v1/${id}/3` });
const KNOWN = [
  { setID: "epic-gifter-2026", version: "1", title: "Epic Gifter 2026", level: 1, ...cdn("de5627e4-3d89-4b46-99c0-3109374027be") },
  { setID: "ultra-gifter-2026", version: "1", title: "Ultra Gifter 2026", level: 6, ...cdn("dab312e2-783a-4683-831b-59eb15cfe491") },
  { setID: "ultimate-gifter-2026", version: "1", title: "Ultimate Gifter 2026", level: 9, ...cdn("d56e765a-9c0c-47ef-a8aa-fc375fbc1da0") },
];
const TONES = ["is-epic", "is-ultra", "is-ultimate"];

function tiers() {
  return KNOWN.map((k) => {
    const real = badges.filter((b) => b.setID === k.setID).sort((a, b) => Number(b.version) - Number(a.version))[0] || {};
    const merged = { ...k, ...Object.fromEntries(Object.entries(real).filter(([, v]) => v != null && v !== "")) };
    const lv = Number(String(merged.description || "").match(/Level\s+(\d+)/i)?.[1]);
    return { ...merged, level: lv || k.level, name: merged.title.replace(/\s*20\d\d$/, "") };
  }).sort((a, b) => a.level - b.level);
}

function rel(ms) {
  const diff = Math.max(0, ms - Date.now());
  const d = Math.floor(diff / 86_400_000);
  const h = Math.floor((diff / 3_600_000) % 24);
  const m = Math.floor((diff / 60_000) % 60);
  return d > 0 ? `${d}d ${h}h ${String(m).padStart(2, "0")}m` : `${h}h ${String(m).padStart(2, "0")}m`;
}
const cet = (ms) => new Date(ms).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }) + " CET";
const day = (ms) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

let lastKey = "";
function render() {
  const now = Date.now();
  const list = tiers();
  const end = endOf(list);
  const before = now < PROMO_START;
  const over = now > end;
  const partner = partnerBadge(now);
  const partnerEnd = partner ? Date.parse(partner.endAt || "") : NaN;
  // combo: the clock shows what comes first — Bonus Round start, then the end of the WoT badge
  const partnerFirst = partner && !before && !Number.isNaN(partnerEnd) && partnerEnd < end;
  const target = before ? PROMO_START : partnerFirst ? partnerEnd : end;

  $("gfClockLabel").textContent = over ? "Over" : before ? (partner ? "Bonus Round in" : "Starts in") : partnerFirst ? `${PARTNER.short} badge ends in` : partner ? "Bonus Round ends in" : "Ends in";
  const clock = $("gfClock");
  const text = over ? "—" : rel(target);
  if (clock.dataset.text !== text) {
    clock.dataset.text = text;
    const parts = text.match(/(\d+)([dhm])/g);
    if (parts) {
      const UNIT = { d: "Days", h: "Hrs", m: "Min" };
      clock.replaceChildren(...parts.map((p) => {
        const c = el("span", "gf-cell");
        c.append(el("b", "", p.slice(0, -1).padStart(2, "0")), el("small", "", UNIT[p.slice(-1)]));
        return c;
      }));
    } else clock.textContent = text;
  }
  $("gfDate").textContent = over ? "Bonus Round is over" : partner && !partnerFirst && !Number.isNaN(partnerEnd) ? `${cet(target)} · ${PARTNER.cmd}: ${day(partnerEnd)}` : cet(target);
  $("gfState").textContent = over ? "Over" : before ? "Coming soon" : "Live now";
  $("stage").classList.toggle("is-standby", before || over);
  $("stage").classList.toggle("is-combo", Boolean(partner));

  const key = list.map((t) => `${t.setID}:${t.level}:${t.userCount}`).join(",") + before + over + (partner ? `${partner.userCount}` : "-");
  if (key === lastKey) return;
  lastKey = key;

  // header: plain gifter view, or "1 gift → up to 4 badges" on the WoT stream
  $("gfKicker").textContent = partner ? `${PARTNER.game} + Bonus Round` : "Bonus Round 2026";
  $("gfPill").textContent = partner ? `${PARTNER.short} stream` : "Any category";
  const all = list.length + (partner ? 1 : 0);
  $("gfTitle").textContent = `1 Gift · up to ${all} badges`;
  const sub = $("gfSub");
  if (partner) sub.replaceChildren("Gift 1 sub ", el("b", "", "right here"), ": ", el("b", "", `${PARTNER.short} badge`), " right away + you're in for ", el("b", "", `all ${list.length} Gifter badges`));
  else sub.replaceChildren("Gift 1 sub ", el("b", "", "right here"), " and you're in for ", el("b", "", `all ${list.length} Gifter badges`), " · ", el("span", "gf-off", "35% off"), " gift subs");

  const card = $("gfPartner");
  card.hidden = !partner;
  if (partner) {
    const n = Number(partner.userCount);
    const art = el("div", "gf-partner-art");
    art.append(el("i", "gf-partner-ring"), badgeImg(partner, "gf-partner-img", 4));
    const how = el("div", "gf-partner-how");
    how.append(el("b", "", "1 sub or gift"), el("span", "", " right here"));
    card.replaceChildren(
      el("span", "gf-partner-tag", PARTNER.game),
      art,
      el("div", "gf-partner-name", partner.title),
      how,
      el("div", "gf-partner-note", "Prime doesn't count"),
      el("div", "gf-partner-stat", [`Ends ${day(partnerEnd)}`, n > 0 ? (n < 5000 ? `only ${n.toLocaleString("en-US")} have it` : `${n.toLocaleString("en-US")} have it`) : ""].filter(Boolean).join(" · ")),
      el("span", "gf-plus", "+"),
    );
  }

  // the level track: 0 … 9, rewards at their levels
  const box = $("gfCounter");
  const head = el("div", "gf-counter-head");
  head.append(el("span", "gf-counter-k", "This channel's Gifting Counter"), el("span", "gf-counter-note", "All gifts in chat fill it together"));

  const rewards = el("div", "gf-rewards");
  const track = el("div", "gf-track");
  track.append(el("i", "gf-rail"));
  for (let lv = 0; lv <= MAX_LEVEL; lv++) {
    const t = list.find((x) => x.level === lv);
    const node = el("span", `gf-node${t ? ` is-reward ${TONES[list.indexOf(t)]}` : ""}`);
    node.style.setProperty("--x", `${(lv / MAX_LEVEL) * 100}%`);
    node.append(el("b", "", String(lv)));
    track.append(node);
  }
  list.forEach((t, i) => {
    const r = el("div", `gf-reward ${TONES[i]}`);
    r.style.setProperty("--x", `${(t.level / MAX_LEVEL) * 100}%`);
    const img = badgeImg(t, "gf-reward-img", 4);
    const n = Number(t.userCount);
    r.append(el("span", "gf-reward-lv", `Level ${t.level}`), img, el("span", "gf-reward-name", t.name), el("span", "gf-reward-have", n > 0 ? `${n.toLocaleString("en-US")} have it` : ""));
    rewards.append(r);
  });

  const steps = el("ol", "gf-steps");
  const step = (n, ...parts) => { const li = el("li"); const s = el("span"); s.append(...parts); li.append(el("em", "", String(n)), s); return li; };
  steps.append(
    partner
      ? step(1, el("b", "", "Gift 1 sub here"), ` → ${PARTNER.short} badge, and you're on this channel's gifter list.`)
      : step(1, el("b", "", "Gift 1 sub here"), " → you're on this channel's gifter list."),
    step(2, el("b", "", "All gifts in chat fill the counter."), ` At Level ${list.map((t) => t.level).join(", ").replace(/, (\d+)$/, " and $1")} everyone on the list gets that badge.`),
    step(3, el("b", "", "Late?"), " 1 gift still gets you every badge already unlocked. No 2nd gift needed."),
  );

  const chips = el("div", "gf-chips");
  const chip = (k, v, cls = "") => { const c = el("span", `gf-chip ${cls}`.trim()); c.append(el("small", "", k), el("b", "", v)); return c; };
  chips.append(
    chip("Bonus Round", "35% off gift subs", "is-gold"),
    ...(partner ? [] : [chip("Category", "Any")]),
    chip("Window", `${day(PROMO_START)} – ${day(end)}`),
    chip("Chat", partner ? `!${PARTNER.cmd} !${CMD}` : `!${CMD}`),
  );

  // meme sidebar (the clip covers the rest): step by step how to get all of them, so everyone gets it at a glance
  const mini = el("div", "gf-mini");
  const stepHead = (n, text) => { const h = el("div", "gf-mini-step-h"); h.append(el("em", "", String(n)), el("span", "", text)); return h; };
  const note = (text) => el("div", "gf-mini-note", text);
  mini.append(el("div", "gf-mini-head", `1 gift · up to ${all} badges`));
  if (partner) {
    const row = el("div", "gf-mini-row is-partner");
    row.append(badgeImg(partner, "", 4), el("span", "", PARTNER.short), el("b", "", "Badge"));
    mini.append(stepHead(1, "Gift 1 sub here"), row, note("You get it right away — and you're on the gifter list now"));
  } else {
    mini.append(stepHead(1, "Gift 1 sub here"), note("Now you're on this channel's gifter list"));
  }
  mini.append(stepHead(2, "Chat fills the counter"));
  list.forEach((t, i) => {
    const row = el("div", `gf-mini-row ${TONES[i]}`);
    row.append(badgeImg(t, "", 4), el("span", "", `Lv ${t.level}`), el("b", "", t.name.replace(/ Gifter$/, "")));
    mini.append(row);
  });
  mini.append(note("Counter hits a level → everyone on the list gets that badge. No 2nd gift needed"));
  mini.append(stepHead(3, "Late?"), note("1 gift still gets every badge already unlocked"));
  mini.append(el("div", "gf-mini-off", partner ? "Prime doesn't count · 35% off gifts" : "35% off every gift sub"));

  box.replaceChildren(head, rewards, track, steps, chips, mini);

  const foot = el("div");
  if (partner) foot.append("Type ", el("b", "", `!${PARTNER.cmd}`), " or ", el("b", "", `!${CMD}`), " in chat for details");
  else foot.append("Type ", el("b", "", `!${CMD}`), " in chat for details");
  $("gfCmd").replaceChildren(foot);
}

const data = await loadBadges();
badges = data.badges;
render();
setInterval(render, 20_000);
watchBadges((next) => { badges = next.badges; lastKey = ""; render(); }, { syncedAt: data.syncedAt, intervalMs: 60_000 });
reloadOnUpdate();

/* chat bubbles, top hunters, follower goal, alien */
const stage = $("stage");
stage.style.setProperty("--echo-bg", "rgba(14, 18, 48, 0.97)");
stage.style.setProperty("--echo-border", "rgba(255, 194, 61, 0.32)");
stage.style.setProperty("--echo-accent", "#ffc23d");
let goalBox = null;
const hunters = startHunters($("gfHunters"), { avatarOf });
const alien = startPixelAlien(stage, { left: 1300, top: 54, size: 96, accent: "#ffc23d", bg: "rgba(14, 18, 48, .97)", text: "#f4f1ff", bubble: "left" });
function alienCommand(name, cmd) {
  if (!alien) return;
  const c = cmd ? cmd.slice(1).toUpperCase() : "";
  const mine = c.startsWith(CMD) || (PARTNER && c.startsWith(PARTNER.cmd));
  alien.hop(mine ? (PARTNER ? ["1 gift here", "counts twice"] : ["Gift here", "→ counter levels up"]) : ["Good luck!", name]);
}
const echo = startChatEcho(stage, {
  position: { right: 76, bottom: 112 },
  getBadges: () => badges,
  onFollow: (name) => { goalBox?.bump(); alien?.cheer(["Welcome!", name]); },
  onCommand: (name, login, cmd) => { hunters?.add(name, login); alienCommand(name, cmd); },
});
goalBox = startFollowGoal($("gfGoal"), { onMilestone: (m) => echo?.celebrate(`${m.toLocaleString("en-US")} followers`) });

startLiveTag(stage);

/* Meme clip (MEME_GIFTER, or MEME_WOT with ?with=wot, in the server's .env): ffmpeg draws it at stage x 40, y 116,
   1536 × 864 (stream.js MEME_SLOT) */
startMeme($("gfMeme"), MEME_KEY, (on) => stage.classList.toggle("has-meme", on));
