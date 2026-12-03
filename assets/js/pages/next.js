// New home layout (preview at /next/): one sentence that answers the question, the "what am I missing" check
// right in the hero, and a board with one column per way to get a badge (watch, sub, soon).
import "../lib/background.js?v=33";
import {
  $,
  el,
  img,
  badgeImg,
  badgeHref,
  objectiveText,
  timerSpan,
  refreshTimers,
  splitBadges,
  shortDate,
  formatDate,
  loadBadges,
  watchBadges,
  normalizeLogin,
  extractUuid,
  gql,
  URGENT_MS,
} from "../lib/utils.js";
import { fetchChannel, earnableOnStream, paintLiveIndicators, playerSrc } from "../lib/twitch.js";
import { renderSchedule } from "../lib/schedule.js?v=34";
import { plannedMonth, plannedLabel } from "../lib/planned.js?v=1";

const ROWS = 6; // rows per column before "Show more"

let badges = [];
let syncedAt = null;
let channel = null;
let user = null; // checked Twitch user, this page view only (never stored)
const owned = { sets: new Set(), uuids: new Set() };
const expanded = { watch: false, sub: false, soon: false };

/* ---------- reading a badge ---------- */

const isOwned = (b) => Boolean(user) && (owned.sets.has(b.setID) || owned.uuids.has(extractUuid(img(b))));

/** "watch" (watch time is enough) or "sub" (sub, gift, donate, anything else) */
function kindOf(b) {
  const o = (b.objective || "").trim();
  if (/^watch\b/i.test(o)) return "watch";
  if (!o && b.cost !== "paid") return "watch";
  return "sub";
}

/** "Watch 20m in Just Chatting, DJs (+18 categories)" -> "Just Chatting, DJs +18 more"; channel drops -> "on Clix" */
function where(b) {
  const ch = (b.channels || []).map((c) => c.displayName || c.login).filter(Boolean);
  if (ch.length) return `on ${ch.slice(0, 2).join(", ")}${ch.length > 2 ? ` +${ch.length - 2}` : ""}`;
  const m = (b.objective || "").match(/\bin\s+(.+)$/i);
  if (!m) return b.game || "";
  return m[1]
    .replace(/\s*\(\d+\s+eligible channels?\)/i, "")
    .replace(/\s*\(\+(\d+)\s+categor(?:y|ies)\)/i, " +$1 more")
    .trim();
}

/** One short line: what to do, where */
function howLine(b) {
  const o = (b.objective || "").trim();
  let m;
  if ((m = o.match(/^watch\s+(\d+\s*[hm]\w*)/i))) return `Watch ${m[1].replace(/\s+/g, "").replace(/^(\d+[hm]).*/, "$1")} · ${where(b)}`;
  if (/^subscribe/i.test(o)) return `Sub or gift 1 sub · ${where(b)}`;
  if ((m = o.match(/^gift\s+(\d+)/i))) return `Gift ${m[1]} subs · ${where(b)}`;
  if (/donat/i.test(b.description || "")) return `Donate · ${b.game || "charity event"}`;
  if (o) return o;
  return b.game || "Details on the badge page";
}

/** Minutes of watching a watch badge needs, or 0 */
function watchMinutes(b) {
  const m = (b.objective || "").match(/^watch\s+(\d+)\s*([hm])/i);
  if (!m) return 0;
  return Number(m[1]) * (m[2].toLowerCase() === "h" ? 60 : 1);
}

/** Badges from one drop (same dates, same task, many categories, e.g. a 9-badge collection) share one row */
function groupKey(b) {
  const o = (b.objective || "").toLowerCase();
  const task = (o.match(/^(watch\s+\d+\s*[hm]|subscribe|gift\s+\d+)/) || [""])[0];
  const multi = /\(\+\d+\s+categor/.test(o);
  const scope = multi ? "multi" : o ? where(b).toLowerCase() : (b.game || b.setID).toLowerCase();
  return `${b.startAt}|${b.endAt}|${task}|${scope}`;
}

function groups(list) {
  const map = new Map();
  for (const b of list) {
    const k = groupKey(b);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(b);
  }
  return [...map.values()].map((items) => {
    items.sort((a, b) => (b.userCount || 0) - (a.userCount || 0));
    return items;
  });
}

/* ---------- formatting ---------- */

function left(ms) {
  const d = Math.max(0, ms - Date.now());
  const days = Math.floor(d / 86_400_000);
  const h = Math.floor((d / 3_600_000) % 24);
  const m = Math.floor((d / 60_000) % 60);
  return days ? `${days}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}

function hours(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
}

function ago(iso) {
  const t = Date.parse(iso || "");
  if (Number.isNaN(t)) return "";
  const m = Math.max(0, Math.round((Date.now() - t) / 60_000));
  if (m < 1) return "updated just now";
  if (m < 60) return `updated ${m} min ago`;
  const h = Math.round(m / 60);
  return `updated ${h}h ago`;
}

/* ---------- rows ---------- */

function pics(items) {
  const box = el("span", `nx-pic${items.length > 1 ? " is-stack" : ""}`);
  for (const b of items.slice(0, items.length > 1 ? 3 : 1)) box.append(badgeImg(b, "", 2));
  if (items.length > 1) box.append(el("span", "nx-pic-n", `${items.length}`));
  return box;
}

/** An active badge (or a group of them): picture, name, what to do, time left with a bar */
function activeRow(items) {
  const b = items[0];
  const end = Date.parse(b.endAt);
  const start = Date.parse(b.startAt);
  const allOwned = items.every(isOwned);
  const row = el("a", "nx-row");
  row.href = badgeHref(b);
  row.title = items.length > 1 ? items.map((x) => x.title).join(", ") : objectiveText(b);
  if (allOwned) row.classList.add("is-owned");

  const sameGame = items.length > 1 && items.every((x) => x.game === b.game) && !/categor/i.test(b.game || "");
  const name = items.length === 1 ? b.title : sameGame ? b.game : `${b.title} + ${items.length - 1} more`;
  const text = el("span", "nx-text");
  const title = el("span", "nx-title", name);
  if (items.some((x) => earnableOnStream(x, channel))) title.append(el("span", "nx-onstream", "On our stream"));
  if (user && !allOwned && items.length > 1 && items.some(isOwned)) title.append(el("span", "nx-have", `${items.filter(isOwned).length}/${items.length}`));
  text.append(title, el("span", "nx-how", howLine(b)));

  const side = el("span", "nx-side");
  if (allOwned) {
    side.append(el("span", "nx-got", "Got it"));
  } else {
    const urgent = end - Date.now() < URGENT_MS;
    const t = el("span", `nx-left${urgent ? " is-urgent" : ""}`, left(end));
    t.dataset.left = String(end);
    const bar = el("span", "nx-bar");
    const fill = el("i");
    const total = end - start;
    fill.style.width = `${Math.max(4, Math.min(100, total > 0 ? ((end - Date.now()) / total) * 100 : 100))}%`;
    bar.append(fill);
    side.append(t, bar);
  }
  row.append(pics(items), text, side);
  return row;
}

/** An upcoming badge: countdown to the start and the local date */
function soonRow(b) {
  const row = el("a", "nx-row");
  row.href = badgeHref(b);
  row.title = objectiveText(b);
  const text = el("span", "nx-text");
  text.append(el("span", "nx-title", b.title), el("span", "nx-how", howLine(b)));
  const side = el("span", "nx-side is-soon");
  if (b.startAt) {
    side.append(timerSpan(Date.parse(b.startAt), "nx-count-down"), el("span", "nx-date", shortDate(b.startAt)));
  } else {
    side.append(el("span", "nx-left", plannedLabel(plannedMonth(b))), el("span", "nx-date", "Date not out yet"));
  }
  row.append(pics([b]), text, side);
  return row;
}

/** Announced for a coming month but no dates yet: one per set */
function announced(now = Date.now()) {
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

function fill(col, rows, emptyText) {
  const box = $(`r${col[0].toUpperCase()}${col.slice(1)}`);
  if (!rows.length) {
    box.replaceChildren(el("div", "nx-empty", emptyText));
    return;
  }
  const shown = expanded[col] ? rows : rows.slice(0, ROWS);
  box.replaceChildren(...shown);
  if (rows.length > ROWS) {
    const more = el("button", "nx-more", expanded[col] ? "Show less" : `Show ${rows.length - ROWS} more`);
    more.type = "button";
    more.addEventListener("click", () => {
      expanded[col] = !expanded[col];
      render();
    });
    box.append(more);
  }
}

function foot(id, leftText, link) {
  const f = $(id);
  f.replaceChildren(el("span", "", leftText));
  if (link) {
    const a = el("a", "", link.label);
    a.href = link.href;
    f.append(a);
  }
}

/* ---------- render ---------- */

function render() {
  const { active, upcoming } = splitBadges(badges);
  const byEnd = (a, b) => Date.parse(a[0].endAt) - Date.parse(b[0].endAt);
  const ownedLast = (a, b) => Number(a.every(isOwned)) - Number(b.every(isOwned));

  const watch = active.filter((b) => kindOf(b) === "watch");
  const sub = active.filter((b) => kindOf(b) === "sub");
  const soon = [...upcoming, ...announced()];

  $("nxLive").textContent = String(active.length);

  // counts: with a checked user, the big number is what they still need
  const count = (list, cId, lId, word) => {
    const missing = list.filter((b) => !isOwned(b)).length;
    $(cId).textContent = String(user ? missing : list.length);
    $(lId).textContent = user ? `of ${list.length} still missing` : word;
  };
  count(watch, "cWatch", "lWatch", "badges");
  count(sub, "cSub", "lSub", "badges");
  $("cSoon").textContent = String(soon.length);
  $("tWatch").textContent = String(user ? watch.filter((b) => !isOwned(b)).length : watch.length);
  $("tSub").textContent = String(user ? sub.filter((b) => !isOwned(b)).length : sub.length);
  $("tSoon").textContent = String(soon.length);

  fill("watch", groups(watch).sort(byEnd).sort(ownedLast).map(activeRow), "No watch badges right now.");
  fill("sub", groups(sub).sort(byEnd).sort(ownedLast).map(activeRow), "No sub badges right now.");
  fill("soon", soon.map(soonRow), "Nothing announced yet.");

  const todo = watch.filter((b) => !isOwned(b));
  const mins = todo.reduce((s, b) => s + watchMinutes(b), 0);
  foot(
    "fWatch",
    !todo.length ? (user ? "You have every watch badge." : "") : user ? `About ${hours(mins)} of watching for the ${todo.length} you're missing` : `About ${hours(mins)} of watching gets you all ${todo.length}`,
    null
  );
  const endingSoon = sub.filter((b) => !isOwned(b) && Date.parse(b.endAt) - Date.now() < 7 * 86_400_000).length;
  foot("fSub", endingSoon ? `${endingSoon} end${endingSoon === 1 ? "s" : ""} within 7 days` : "Nothing ends this week", { label: "All badges", href: user ? `/badges/?user=${encodeURIComponent(user.login)}` : "/badges/" });
  const next = upcoming[0];
  foot("fSoon", next ? `Next: ${next.title}, ${shortDate(next.startAt)}` : "No dates yet", { label: "Calendar", href: "#calendar" });

  renderMe(active);
  renderEarn(active);
}

function renderMe(active) {
  $("nxMe").classList.toggle("hidden", !user);
  $("nxNote").classList.toggle("hidden", Boolean(user));
  if (!user) return;
  const have = active.filter(isOwned).length;
  $("nxMeImg").src = user.profileImageURL || "/assets/img/logo.png";
  $("nxMeText").replaceChildren(el("b", "", user.displayName || user.login), ` has ${have} of ${active.length} live badges`);
  $("nxMeAll").href = `/badges/?user=${encodeURIComponent(user.login)}`;
}

/* ---------- user check (kept in this page view and the URL only) ---------- */

async function check(raw) {
  const login = normalizeLogin(raw);
  if (!login) return;
  $("nxUser").value = login;
  $("nxBtn").disabled = true;
  $("nxBtn").textContent = "Checking…";
  try {
    const data = await gql(
      `query CheckUser($login: String!) {
        user(login: $login) { id login displayName profileImageURL(width: 70) }
        channelViewer(channelLogin: $login, userLogin: $login) {
          earnedBadges { setID version imageURL(size: QUADRUPLE) }
        }
      }`,
      { login }
    );
    if (!data?.user?.id) throw new Error(`Twitch user "${login}" was not found.`);
    user = data.user;
    owned.sets = new Set();
    owned.uuids = new Set();
    for (const b of data.channelViewer?.earnedBadges || []) {
      if (b.setID) owned.sets.add(b.setID);
      const uuid = extractUuid(b.imageURL);
      if (uuid) owned.uuids.add(uuid);
    }
    const url = new URL(location.href);
    url.searchParams.set("user", user.login);
    history.replaceState(null, "", url);
    render();
  } catch (err) {
    $("nxNote").textContent = err?.message || "Could not check this user.";
    $("nxNote").classList.add("is-error");
  } finally {
    $("nxBtn").disabled = false;
    $("nxBtn").textContent = "Show what I'm missing";
  }
}

function clearUser() {
  user = null;
  owned.sets = new Set();
  owned.uuids = new Set();
  $("nxUser").value = "";
  $("nxNote").textContent = "No login. Your name is never saved.";
  $("nxNote").classList.remove("is-error");
  const url = new URL(location.href);
  url.searchParams.delete("user");
  history.replaceState(null, "", url);
  render();
}

/* ---------- stream ---------- */

function renderEarn(active) {
  const list = active.filter((b) => earnableOnStream(b, channel));
  $("nxEarn").classList.toggle("hidden", !list.length);
  $("nxEarnList").replaceChildren(
    ...list.slice(0, 6).map((b) => {
      const a = el("a", "nx-earn-item");
      a.href = badgeHref(b);
      a.append(badgeImg(b, "", 2), el("span", "", b.title));
      return a;
    })
  );
}

function renderStream() {
  const live = Boolean(channel?.live);
  $("nxStream").classList.toggle("is-live", live);
  $("nxStreamKick").lastChild.textContent = live ? `Live now${channel.game ? ` · ${channel.game}` : ""}` : "24/7 stream";
  if (channel?.offlineImage) $("nxOffline").style.backgroundImage = `url("${channel.offlineImage}")`;
  const frame = $("nxFrame");
  if (live && !frame.querySelector("iframe")) {
    const f = document.createElement("iframe");
    f.src = playerSrc();
    f.title = "BadgeStatus 24/7 stream";
    f.allowFullscreen = true;
    f.setAttribute("allow", "autoplay; fullscreen");
    frame.replaceChildren(f);
  } else if (!live && frame.firstChild) {
    frame.replaceChildren();
  }
}

async function refreshChannel() {
  const next = await fetchChannel();
  if (next) channel = next;
  paintLiveIndicators(channel);
  renderStream();
  render();
}

/* ---------- start ---------- */

function drawSchedule() {
  renderSchedule($("scheduleRoot"), badges, { href: (ev) => badgeHref(ev.badges[0]) });
}

function tick() {
  refreshTimers();
  for (const n of document.querySelectorAll("[data-left]")) n.textContent = left(Number(n.dataset.left));
  $("nxSync").textContent = ago(syncedAt);
  const { active, upcoming } = splitBadges(badges);
  if (active.length !== Number($("nxLive").textContent) || upcoming.length + announced().length !== Number($("cSoon").textContent)) render();
}

for (const tab of document.querySelectorAll(".nx-tab")) {
  tab.addEventListener("click", () => {
    for (const t of document.querySelectorAll(".nx-tab")) t.classList.toggle("is-active", t === tab);
    for (const c of document.querySelectorAll(".nx-col")) c.classList.toggle("is-shown", c.dataset.col === tab.dataset.tab);
  });
}

$("nxForm").addEventListener("submit", (e) => {
  e.preventDefault();
  check($("nxUser").value);
});
$("nxMeClear").addEventListener("click", clearUser);

async function init() {
  const data = await loadBadges();
  badges = data.badges;
  syncedAt = data.syncedAt;
  $("footerSync").textContent = syncedAt ? `Updated ${formatDate(syncedAt)}` : "";
  $("nxSync").textContent = ago(syncedAt);
  render();
  drawSchedule();
  setInterval(tick, 1000);
  refreshChannel();
  setInterval(refreshChannel, 60_000);
  const urlUser = new URLSearchParams(location.search).get("user");
  if (urlUser) check(urlUser);

  watchBadges(
    (next) => {
      badges = next.badges;
      syncedAt = next.syncedAt;
      $("footerSync").textContent = `Updated ${formatDate(syncedAt)}`;
      render();
      drawSchedule();
    },
    { syncedAt }
  );
}

init();
