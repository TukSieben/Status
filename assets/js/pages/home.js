import "../lib/background.js?v=34";
import {
  $,
  el,
  badgeImg,
  badgeHref,
  objectiveText,
  timerSpan,
  refreshTimers,
  splitBadges,
  formatDate,
  shortDate,
  loadBadges,
  watchBadges,
  normalizeLogin,
  URGENT_MS,
} from "../lib/utils.js";
import { fetchChannel, earnableOnStream, paintLiveIndicators, playerSrc, CHANNEL, CHANNEL_URL } from "../lib/twitch.js";
import { renderSchedule } from "../lib/schedule.js?v=34";
import { plannedMonth, plannedLabel } from "../lib/planned.js?v=1";

let badges = [];
let channel = null;

function miniRow(b, mode) {
  const target = Date.parse(mode === "ending" ? b.endAt : b.startAt);
  const urgent = mode === "ending" && target - Date.now() < URGENT_MS;

  const row = el("a", "mini-row");
  row.href = badgeHref(b);
  row.title = objectiveText(b);

  const title = el("span", "mini-title", b.title);
  title.appendChild(el("span", "mini-sub", shortDate(mode === "ending" ? b.endAt : b.startAt)));
  const side = el("span", "mini-side");
  if (mode === "ending" && earnableOnStream(b, channel)) side.appendChild(el("span", "tag is-live", "On stream"));
  side.append(
    el("span", `tag ${b.cost === "paid" ? "is-paid" : "is-free"}`, b.cost === "paid" ? "Paid" : "Free"),
    timerSpan(target, urgent ? "is-urgent" : "")
  );

  row.append(badgeImg(b, "mini-img", 2), title, side);
  return row;
}

/** Announced for a coming month but no dates yet ("… during December 2026") — one per set */
function announcedBadges(now = Date.now()) {
  const seen = new Set();
  return badges
    .filter((b) => {
      if (seen.has(b.setID) || b.startAt || b.endAt) return false;
      const ok = plannedMonth(b) > now;
      if (ok) seen.add(b.setID);
      return ok;
    })
    .sort((a, b) => plannedMonth(a) - plannedMonth(b) || a.title.localeCompare(b.title));
}

function announcedRow(b) {
  const row = el("a", "mini-row");
  row.href = badgeHref(b);
  row.title = objectiveText(b);
  const title = el("span", "mini-title", b.title);
  title.appendChild(el("span", "mini-sub", "Announced"));
  const side = el("span", "mini-side");
  side.append(
    el("span", `tag ${b.cost === "paid" ? "is-paid" : "is-free"}`, b.cost === "paid" ? "Paid" : "Free"),
    el("span", "timer", plannedLabel(plannedMonth(b)))
  );
  row.append(badgeImg(b, "mini-img", 2), title, side);
  return row;
}

function emptyNote(text) {
  return el("div", "mini-empty", text);
}

function render() {
  const { active, upcoming } = splitBadges(badges);

  $("heroActive").textContent = String(active.length);
  const announced = announcedBadges();
  $("heroUpcoming").textContent = String(upcoming.length + announced.length);
  const next = upcoming[0];
  $("heroNextWrap").classList.toggle("hidden", !next);
  if (next) $("heroNext").replaceChildren(timerSpan(Date.parse(next.startAt)));

  const ending = active
    .slice()
    .sort((a, b) => Date.parse(a.endAt) - Date.parse(b.endAt))
    .slice(0, 6);
  $("endingList").replaceChildren(
    ...(ending.length
      ? ending.map((b) => miniRow(b, "ending"))
      : [emptyNote("No active badge drops right now.")])
  );

  const starting = upcoming
    .slice()
    .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt))
    .slice(0, 6);
  const rows = [...starting.map((b) => miniRow(b, "starting")), ...announced.slice(0, Math.max(0, 6 - starting.length)).map(announcedRow)];
  $("startingList").replaceChildren(...(rows.length ? rows : [emptyNote("No upcoming badges announced yet.")]));
}

function drawSchedule() {
  renderSchedule($("scheduleRoot"), badges, {
    href: (ev) => badgeHref(ev.badges[0]),
  });
}

/* ---------- 24/7 stream: clean player (no Twitch overlay), only the name on top and pause + sound ---------- */
const ICONS = {
  pause: { fill: "M7 5h3.6v14H7zM13.4 5H17v14h-3.6z" },
  play: { fill: "M8 5.2v13.6L18.8 12z" },
  muted: { fill: "M3.5 9.2h3.6L12 5v14l-4.9-4.2H3.5z", stroke: "M16 9.5l5 5M21 9.5l-5 5" },
  sound: { fill: "M3.5 9.2h3.6L12 5v14l-4.9-4.2H3.5z", stroke: "M15.6 9.2a4 4 0 0 1 0 5.6M18.2 6.6a7.6 7.6 0 0 1 0 10.8" },
};
const svg = (ic) =>
  `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="${ic.fill}" fill="currentColor"/>${
    ic.stroke ? `<path d="${ic.stroke}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>` : ""
  }</svg>`;
let player = null; // Twitch.Player
let playerState = { paused: false, muted: true };

function loadEmbedApi() {
  if (window.Twitch?.Player) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://player.twitch.tv/js/embed/v1.js";
    s.onload = () => (window.Twitch?.Player ? resolve() : reject());
    s.onerror = reject;
    document.head.append(s);
  });
}

function streamUi() {
  const box = $("heroStream");
  let ui = box.querySelector(".hs-ui");
  if (ui) return ui;
  ui = el("div", "hs-ui");
  const name = el("a", "hs-name");
  name.href = CHANNEL_URL; name.target = "_blank"; name.rel = "noopener noreferrer";
  name.append(el("span", "hs-dot"), el("span", "", CHANNEL));
  const bar = el("div", "hs-bar");
  const pp = el("button", "hs-btn hs-pp");
  pp.type = "button";
  const snd = el("button", "hs-btn hs-snd");
  snd.type = "button";
  bar.append(pp, snd);
  ui.append(name, bar);
  box.append(ui);

  const paint = () => {
    pp.innerHTML = svg(playerState.paused ? ICONS.play : ICONS.pause);
    pp.setAttribute("aria-label", playerState.paused ? "Play" : "Pause");
    snd.innerHTML = svg(playerState.muted ? ICONS.muted : ICONS.sound);
    snd.setAttribute("aria-label", playerState.muted ? "Sound on" : "Mute");
    box.classList.toggle("is-paused", playerState.paused);
  };
  const togglePlay = () => {
    if (!player) return;
    const pause = !playerState.paused;
    playerState.paused = pause;
    playerState.byUs = Date.now();
    pause ? player.pause() : player.play();
    paint();
  };
  pp.addEventListener("click", togglePlay);
  snd.addEventListener("click", () => {
    if (!player) return;
    playerState.muted = !playerState.muted;
    player.setMuted(playerState.muted);
    if (!playerState.muted) {
      if (player.getVolume?.() === 0) player.setVolume(0.5);
      if (playerState.paused) togglePlay();
    }
    paint();
  });
  ui.paint = paint;
  paint();
  return ui;
}

async function startPlayer(frame) {
  const holder = el("div", "hs-player");
  holder.id = "heroPlayer";
  frame.replaceChildren(holder);
  const parents = [...new Set([location.hostname || "badgestatus.net", "badgestatus.net", "www.badgestatus.net"])];
  try {
    await loadEmbedApi();
    player = new window.Twitch.Player("heroPlayer", {
      width: "100%", height: "100%", channel: CHANNEL, parent: parents,
      autoplay: true, muted: true, controls: false,
    });
    const ui = streamUi();
    // our name tag and buttons show once the video really plays (not over Twitch's "Start watching" notice)
    // a pause we did not ask for = Twitch put its notice over the video: hide ours until it plays again
    const box = $("heroStream");
    player.addEventListener(window.Twitch.Player.PLAYING, () => { box.classList.add("has-video"); playerState.paused = false; ui.paint(); });
    player.addEventListener(window.Twitch.Player.PLAY, () => { playerState.paused = false; ui.paint(); });
    player.addEventListener(window.Twitch.Player.PAUSE, () => {
      if (Date.now() - (playerState.byUs || 0) > 2000) box.classList.remove("has-video");
      playerState.paused = true;
      ui.paint();
    });
  } catch {
    // embed script blocked: plain player without Twitch's controls and info
    const iframe = document.createElement("iframe");
    iframe.src = `${playerSrc()}&controls=false`;
    iframe.title = "BadgeStatus 24/7 stream";
    iframe.setAttribute("allow", "autoplay; fullscreen");
    frame.replaceChildren(iframe);
  }
}

/** Player while live (embedded once, never reloaded), offline card otherwise. */
function renderStream() {
  const live = Boolean(channel?.live);
  const frame = $("heroStreamFrame");
  $("heroStream").classList.toggle("is-live", live);
  if (channel?.offlineImage) $("heroStreamOffline").style.backgroundImage = `url("${channel.offlineImage}")`;
  if (channel?.avatar) $("heroStreamAvatar").src = channel.avatar;
  if (live && !frame.firstChild) {
    startPlayer(frame);
  } else if (!live && frame.firstChild) {
    frame.replaceChildren();
    $("heroStream").classList.remove("has-video");
    player = null;
    playerState = { paused: false, muted: true };
    $("heroStream").querySelector(".hs-ui")?.remove();
  }
}

async function refreshChannel() {
  const next = await fetchChannel();
  if (next) channel = next;
  paintLiveIndicators(channel);
  renderStream();
  render();
}

function tick() {
  refreshTimers();
  const { active, upcoming } = splitBadges(badges);
  if (
    active.length !== Number($("heroActive").textContent) ||
    upcoming.length + announcedBadges().length !== Number($("heroUpcoming").textContent)
  ) {
    render();
  }
}

$("homeForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const login = normalizeLogin($("homeInput").value);
  location.href = login
    ? `/badges/?user=${encodeURIComponent(login)}`
    : "/badges/";
});

async function init() {
  const data = await loadBadges();
  badges = data.badges;
  $("footerSync").textContent = data.syncedAt
    ? `Updated ${formatDate(data.syncedAt)}`
    : "";
  render();
  drawSchedule();
  setInterval(tick, 1000);
  refreshChannel();
  setInterval(refreshChannel, 60_000);

  watchBadges(
    (next) => {
      badges = next.badges;
      $("footerSync").textContent = `Updated ${formatDate(next.syncedAt)}`;
      render();
      drawSchedule();
    },
    { syncedAt: data.syncedAt }
  );
}

init();
