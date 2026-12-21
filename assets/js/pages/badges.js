import "../lib/background.js?v=34";
import {
  $,
  el,
  badgeImg,
  badgeHref,
  extractUuid,
  img,
  splitBadges,
  objectiveText,
  timerSpan,
  refreshTimers,
  formatDate,
  shortDate,
  loadBadges,
  watchBadges,
  gql,
  normalizeLogin,
  isFreeBadge,
  compactNumber,
  URGENT_MS,
} from "../lib/utils.js";
import { fetchChannel, earnableOnStream, paintLiveIndicators } from "../lib/twitch.js";
import { getPrices, summarize, money, usdRate, drawCard, toPng, globalEarned } from "../lib/collection.js?v=3";
import { getSaved, toggleSaved } from "../lib/saved.js?v=1";
import { calendarEvent, icsMultiText } from "../lib/calendar.js?v=2";

const state = {
  badges: [],
  filter: "all",
  user: null,
  ownedSetIDs: new Set(),
  ownedUuids: new Set(),
  earned: [], // the checked user's global badges (setID, version, image)
  channel: null,
  restrictedLive: new Map(), // login -> { displayName, avatar, viewers, live }
};

/* ---------- helpers ---------- */

/** "0.012 %" style share; tiny numbers stay readable */
export function shareText(b) {
  const p = typeof b.percentage === "number" ? b.percentage : null;
  if (p === null) return "";
  if (p < 0.01) return "<0.01% of Twitch";
  return `${p < 1 ? p.toFixed(2) : p.toFixed(1)}% of Twitch`;
}

/** The user's 3 rarest badges (exact version owned, owner count known) */
function rarestOwned(n = 3) {
  const seen = new Set();
  return state.badges
    .filter((b) => {
      if (typeof b.userCount !== "number" || b.userCount < 1) return false;
      const uuid = extractUuid(img(b));
      if (!uuid || !state.ownedUuids.has(uuid) || seen.has(uuid)) return false;
      seen.add(uuid);
      return true;
    })
    .sort((a, b) => a.userCount - b.userCount)
    .slice(0, n);
}

/* ---------- collection: totals, estimated cost, years (lib/collection.js) ---------- */
let shareData = null;

async function renderCollection(active) {
  if (!state.user) return;
  const user = state.user;
  const table = await getPrices();
  if (state.user !== user) return;
  const d = summarize({ earned: state.earned, badges: state.badges, table, active, isOwned });

  $("userLogin").textContent = `@${user.login} · checked just now`;
  $("cTotal").textContent = d.total.toLocaleString("en-US");
  $("cTotalSub").textContent = `${d.free} free · ${d.paid} paid${d.unknown ? ` · ${d.unknown} unknown` : ""}`;
  $("cLiveSub").textContent = d.left ? `${d.left} still to get` : "You have all of them";
  $("cTop").classList.toggle("hidden", !d.top);

  // years: stacked bar, newest first
  const bar = el("div", "coll-bar");
  const legend = el("div", "coll-legend");
  d.years.forEach(([k, n], i) => {
    const seg = el("i", `is-${Math.min(i, 3)}`);
    seg.style.flex = String(n);
    seg.title = `${k}: ${n}`;
    bar.append(seg);
    const item = el("span", `coll-key is-${Math.min(i, 3)}`);
    item.append(el("i"), el("b", "", String(n)), ` ${k === "Older" ? "older" : `from ${k}`}`);
    legend.append(item);
  });
  const head = el("div", "coll-years-head");
  head.append(el("small", "", "By year"), legend);
  $("cYears").replaceChildren(head, bar);

  // money last (may wait for the exchange rate)
  const { lang, currency } = money();
  const fmt = (v, cur) => new Intl.NumberFormat(lang, { style: "currency", currency: cur, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
  const show = (rate) => {
    const cur = rate ? currency : "USD";
    const k = rate || 1;
    $("cCost").textContent = d.priced.length ? fmt(d.usd * k, cur) : "—";
    $("cCostSub").textContent = d.priced.length
      ? `${d.priced.length} paid badge${d.priced.length === 1 ? "" : "s"}${d.unpriced ? ` · ${d.unpriced} without a price` : ""}${cur !== "USD" ? ` · ${fmt(d.usd, "USD")}` : ""}`
      : "No paid badges";
    if (d.top) {
      $("cTop").href = badgeHref(d.top[0]);
      $("cTopImg").src = img(d.top[0], 2);
      $("cTopName").textContent = d.top[0].title;
      $("cTopSub").textContent = fmt(d.top[1] * k, cur);
    }
  };
  show(currency === "USD" ? 1 : null);
  shareData = { ...d, login: user.login, name: user.displayName || user.login, avatar: user.profileImageURL, currency: "USD", rate: 1 };
  const rate = await usdRate(currency);
  if (rate && state.user === user) {
    show(rate);
    Object.assign(shareData, { rate, currency });
  }
}

$("cPng").addEventListener("click", async () => {
  if (!shareData) return;
  const btn = $("cPng");
  btn.disabled = true;
  btn.textContent = "Drawing…";
  try {
    const blob = await toPng(await drawCard(shareData));
    if (!blob) throw new Error("blocked");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${shareData.login}-twitch-badges.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    btn.textContent = "Downloaded";
  } catch {
    btn.textContent = "Not possible here";
  } finally {
    btn.disabled = false;
    setTimeout(() => (btn.textContent = "Download picture"), 2000);
  }
});

$("cCopy").addEventListener("click", async () => {
  if (!state.user) return;
  try {
    await navigator.clipboard.writeText(`${location.origin}/badges/?user=${encodeURIComponent(state.user.login)}`);
    $("cCopy").textContent = "Link copied";
  } catch {
    $("cCopy").textContent = "Copy failed";
  }
  setTimeout(() => ($("cCopy").textContent = "Copy link"), 1800);
});

function parseWatchMinutes(b) {
  const obj = b.objective || "";
  if (!/\bwatch\b/i.test(obj)) return null;
  let total = 0;
  let found = false;
  const h = obj.match(/(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?\b/i);
  if (h) {
    total += Math.round(Number(h[1]) * 60);
    found = true;
  }
  const m = obj.match(/(\d+)\s*m(?:in(?:utes?|s)?)?\b/i);
  if (m) {
    total += Number(m[1]);
    found = true;
  }
  return found && total > 0 ? total : null;
}

function formatDuration(mins) {
  if (!mins || mins <= 0) return "";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  return `${m}m`;
}

function twitchCategoryHref(b) {
  const obj = b.objective || "";
  const rawGame = String(b.game || "").trim();
  if (!rawGame || /^any$/i.test(rawGame) || /eligible\s+channels?/i.test(obj)) {
    return null;
  }
  const first = rawGame.replace(/\s*\(.*?\)\s*/g, "").split(",")[0].trim();
  if (!first) return null;
  const slug = first
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug ? `https://www.twitch.tv/directory/category/${slug}?filter=drops` : null;
}

function renderWatchPlan(missing) {
  const box = $("watchPlan");
  if (!box) return;
  if (!state.user) {
    box.classList.add("hidden");
    return;
  }
  const freeMissing = missing.filter(isFreeBadge);
  box.classList.remove("hidden");
  if (!freeMissing.length) {
    box.classList.add("is-done");
    box.replaceChildren(
      el("div", "wp-main", ""),
    );
    const main = box.firstChild;
    const text = el("div", "wp-text");
    text.append(
      el("div", "wp-title", "All free active badges collected"),
      el("div", "wp-sub", "Check upcoming drops below or subscribe to our calendar feed for the next free badge.")
    );
    main.append(el("span", "wp-dot is-done"), text);
    return;
  }
  box.classList.remove("is-done");

  const timed = freeMissing
    .map((b) => ({ b, mins: parseWatchMinutes(b), endMs: Date.parse(b.endAt || "") || Infinity }))
    .sort((a, b) => a.endMs - b.endMs || (a.mins ?? 9999) - (b.mins ?? 9999));

  const totalMins = timed.reduce((sum, x) => sum + (x.mins || 0), 0);
  const first = timed[0];
  const watchUrl = twitchCategoryHref(first.b);

  const main = el("div", "wp-main");
  const text = el("div", "wp-text");
  const headline = `${freeMissing.length} missing free badge${freeMissing.length === 1 ? "" : "s"}${totalMins > 0 ? ` · ~${formatDuration(totalMins)} watch time total` : ""}`;
  const sub = el("div", "wp-sub");
  sub.append(
    el("span", "", `Start with ${first.b.title}${first.mins ? ` (${formatDuration(first.mins)})` : ""}`),
  );
  if (Number.isFinite(first.endMs)) {
    sub.append(" · ends in ", timerSpan(first.endMs, first.endMs - Date.now() < URGENT_MS ? "is-urgent" : ""));
  }
  text.append(el("div", "wp-title", headline), sub);
  main.append(badgeImg(first.b, "wp-img", 2), text);

  const actions = el("div", "wp-actions");
  const details = el("a", "wp-btn", "Details");
  details.href = badgeHref(first.b);
  actions.append(details);
  if (watchUrl) {
    const go = el("a", "wp-btn is-main", "Watch on Twitch ↗");
    go.href = watchUrl;
    go.target = "_blank";
    go.rel = "noopener noreferrer";
    actions.append(go);
  } else {
    const go = el("a", "wp-btn is-main", "How to get it →");
    go.href = badgeHref(first.b);
    actions.append(go);
  }

  box.replaceChildren(main, actions);
}

function renderRarest() {
  const list = state.user ? rarestOwned() : [];
  $("rareBox").classList.toggle("hidden", !state.user);
  if (!state.user) return;
  $("compareLink").href = `/compare/?a=${encodeURIComponent(state.user.login)}`;
  $("rareList").replaceChildren(
    ...(list.length
      ? list.map((b, i) => {
          const a = el("a", "rare-item");
          a.href = badgeHref(b);
          const text = el("div", "rare-text");
          text.append(el("div", "rare-title", b.title), el("div", "rare-sub", `${b.userCount.toLocaleString("en-US")} ${b.userCount === 1 ? "person has" : "people have"} this${shareText(b) ? ` · ${shareText(b)}` : ""}`));
          a.append(el("span", "rare-rank", `#${i + 1}`), badgeImg(b, "rare-img", 2), text);
          return a;
        })
      : [el("div", "rare-none", "No owner counts known for your badges yet.")])
  );
}

function isOwned(badge) {
  if (!state.user) return false;
  if (state.ownedSetIDs.has(badge.setID)) return true;
  const uuid = extractUuid(img(badge));
  return Boolean(uuid && state.ownedUuids.has(uuid));
}

function costTag(badge) {
  const paid = badge.cost === "paid";
  return el("span", `tag ${paid ? "is-paid" : "is-free"}`, paid ? "Paid" : "Free");
}

/* ---------- rendering ---------- */

function saveStar(badge, savedSet) {
  const saved = savedSet.has(badge.setID);
  const btn = el("button", `save-star${saved ? " is-saved" : ""}`, saved ? "★" : "☆");
  btn.type = "button";
  btn.title = saved ? "Remove from saved watchlist" : "Save badge to watchlist";
  btn.setAttribute("aria-label", btn.title);
  btn.setAttribute("aria-pressed", String(saved));
  btn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    toggleSaved(badge.setID);
    render();
  });
  return btn;
}

function renderRestricted(active) {
  const box = $("restrictedBox");
  if (!box) return;
  const restricted = active.filter((b) => Array.isArray(b.channels) && b.channels.length > 0);
  box.classList.toggle("hidden", restricted.length === 0);
  if (!restricted.length) return;

  const head = el("div", "restr-head");
  head.append(el("h2", "", "Eligible-channel drops"), el("span", "restr-note", "Restricted to specific streamers"));
  const list = el("div", "restr-list");
  for (const b of restricted) {
    const row = el("div", "restr-row");
    const left = el("a", "restr-badge");
    left.href = badgeHref(b);
    left.append(badgeImg(b, "restr-img", 2), el("span", "restr-title", b.title));

    const channels = b.channels.filter((c) => c?.login);
    const liveOnes = channels
      .map((c) => ({ c, info: state.restrictedLive.get(c.login.toLowerCase()) }))
      .filter((x) => x.info?.live)
      .sort((a, b) => (b.info.viewers || 0) - (a.info.viewers || 0));

    const right = el("div", "restr-channels");
    if (liveOnes.length) {
      for (const { c, info } of liveOnes.slice(0, 6)) {
        const a = el("a", "restr-chip is-live");
        a.href = `https://www.twitch.tv/${encodeURIComponent(c.login)}`;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.append(
          el("span", "restr-live-dot", "LIVE"),
          el("span", "", info.displayName || c.displayName || c.login),
          ...(info.viewers ? [el("small", "", compactNumber(info.viewers))] : [])
        );
        right.append(a);
      }
      if (liveOnes.length > 6) right.append(el("span", "restr-empty", `+${liveOnes.length - 6} live`));
    } else {
      right.append(
        el("span", "restr-empty", `0 of ${channels.length} eligible channel${channels.length === 1 ? "" : "s"} live right now`)
      );
    }
    row.append(left, right);
    list.append(row);
  }
  box.replaceChildren(head, list);
}

async function refreshRestrictedChannels() {
  const { active } = splitBadges(state.badges);
  const logins = [
    ...new Set(
      active
        .filter((b) => Array.isArray(b.channels) && b.channels.length > 0)
        .flatMap((b) => b.channels.map((c) => (c?.login || "").toLowerCase()))
        .filter(Boolean)
    ),
  ].slice(0, 40);
  if (!logins.length) {
    state.restrictedLive = new Map();
    renderRestricted(active);
    return;
  }
  try {
    const data = await gql(
      `query($logins: [String!]) {
        users(logins: $logins) {
          login displayName profileImageURL(width: 50)
          stream { id viewersCount }
        }
      }`,
      { logins }
    );
    const next = new Map();
    for (const u of data?.users || []) {
      if (!u?.login) continue;
      next.set(u.login.toLowerCase(), {
        displayName: u.displayName,
        avatar: u.profileImageURL,
        viewers: u.stream?.viewersCount || 0,
        live: Boolean(u.stream?.id),
      });
    }
    state.restrictedLive = next;
    renderRestricted(active);
  } catch {
    renderRestricted(active);
  }
}

function renderCard(badge, savedSet = getSaved()) {
  const owned = isOwned(badge);
  const endMs = Date.parse(badge.endAt);
  const urgent = endMs - Date.now() < URGENT_MS;

  const card = el("a", "card");
  card.href = badgeHref(badge);
  card.title = objectiveText(badge);
  card.appendChild(saveStar(badge, savedSet));
  if (state.user) {
    card.classList.add(owned ? "is-owned" : "is-missing");
    card.appendChild(el("span", "card-flag", owned ? "Owned" : "Missing"));
  }

  const meta = el("div", "card-meta");
  meta.appendChild(costTag(badge));
  if (earnableOnStream(badge, state.channel)) meta.appendChild(el("span", "tag is-live", "Stream"));
  meta.appendChild(timerSpan(endMs, urgent ? "is-urgent" : ""));

  card.append(badgeImg(badge, "card-img"), el("div", "card-title", badge.title), meta);
  return card;
}

function renderRow(badge, savedSet = getSaved()) {
  const row = el("a", "mini-row");
  row.href = badgeHref(badge);
  row.title = objectiveText(badge);

  const title = el("span", "mini-title", badge.title);
  title.appendChild(el("span", "mini-sub", shortDate(badge.startAt)));

  const side = el("span", "mini-side");
  if (isOwned(badge)) side.appendChild(el("span", "tag is-owned", "Owned"));
  side.append(costTag(badge), timerSpan(Date.parse(badge.startAt)), saveStar(badge, savedSet));

  row.append(badgeImg(badge, "mini-img", 2), title, side);
  return row;
}

function render() {
  const { active, upcoming } = splitBadges(state.badges);
  const owned = active.filter(isOwned);
  const missing = active.filter((b) => !isOwned(b));
  const checked = Boolean(state.user);
  const savedSet = getSaved();
  const savedActive = active.filter((b) => savedSet.has(b.setID));
  const savedUpcoming = upcoming.filter((b) => savedSet.has(b.setID));
  const totalSaved = savedActive.length + savedUpcoming.length;

  // Meta line
  $("mAvailable").textContent = String(active.length);
  $("mUpcoming").textContent = String(upcoming.length);
  $("mMissing").textContent = String(missing.length);
  $("mOwned").textContent = String(owned.length);
  $("mMissingWrap").classList.toggle("hidden", !checked);
  $("mOwnedWrap").classList.toggle("hidden", !checked);

  // Saved chip & ICS export button
  const savedChip = $("savedChip");
  if (savedChip) {
    savedChip.textContent = `Saved (${totalSaved})`;
    savedChip.classList.toggle("hidden", totalSaved === 0 && state.filter !== "saved");
  }
  $("exportSavedBtn")?.classList.toggle("hidden", totalSaved === 0);

  // Filter chips (missing/owned only exist after a check)
  for (const chip of $("filterChips").querySelectorAll(".chip")) {
    const needsUser = chip.dataset.filter === "missing" || chip.dataset.filter === "owned";
    if (needsUser) chip.classList.toggle("hidden", !checked);
    chip.classList.toggle("is-active", chip.dataset.filter === state.filter);
  }

  // User summary
  $("userBar").classList.toggle("hidden", !checked);
  if (checked) {
    const pct = active.length ? Math.round((owned.length / active.length) * 100) : 0;
    $("userAvatar").src = state.user.profileImageURL || "/assets/img/logo.png";
    $("userName").textContent = state.user.displayName || state.user.login;
    $("userCount").textContent = `${owned.length}/${active.length}`;
    $("progressFill").style.width = `${pct}%`;
    renderCollection(active);
  }

  renderRarest();
  renderWatchPlan(missing);
  renderRestricted(active);

  // Grid
  let list = active;
  if (state.filter === "missing") list = missing;
  else if (state.filter === "owned") list = owned;
  else if (state.filter === "free") list = active.filter((b) => b.cost !== "paid");
  else if (state.filter === "paid") list = active.filter((b) => b.cost === "paid");
  else if (state.filter === "saved") list = savedActive;

  list = list.slice().sort((a, b) => {
    if (checked) {
      const oa = isOwned(a);
      const ob = isOwned(b);
      if (oa !== ob) return oa ? 1 : -1;
    }
    if ((a.cost === "paid") !== (b.cost === "paid")) return a.cost === "paid" ? 1 : -1;
    return Date.parse(a.endAt) - Date.parse(b.endAt);
  });

  $("activeGrid").replaceChildren(...list.map((b) => renderCard(b, savedSet)));
  $("activeEmpty").classList.toggle("hidden", list.length > 0);
  const allDone = checked && state.filter === "missing" && active.length > 0 && missing.length === 0;
  $("activeEmpty").textContent =
    active.length === 0
      ? "No active badge drops right now."
      : state.filter === "saved"
        ? "No saved active badges — click ☆ on any badge to bookmark it."
        : allDone
          ? "You have every active badge. Nice."
          : "No badges match this filter.";
  $("activeEmpty").dataset.mood = allDone ? "happy" : "bored";

  // Upcoming
  const shownUpcoming = state.filter === "saved" ? savedUpcoming : upcoming;
  $("upcomingList").replaceChildren(
    ...(shownUpcoming.length
      ? shownUpcoming.map((b) => renderRow(b, savedSet))
      : [el("div", "mini-empty", state.filter === "saved" ? "No saved upcoming badges." : "No upcoming badges announced yet.")])
  );
}

function tick() {
  refreshTimers();
  const { active, upcoming } = splitBadges(state.badges);
  if (active.length !== Number($("mAvailable").textContent) || upcoming.length !== Number($("mUpcoming").textContent)) {
    render();
  }
}

/* ---------- user check ---------- */

function setLoading(on) {
  $("checkBtn").disabled = on;
  $("checkLabel").classList.toggle("hidden", on);
  $("checkSpin").classList.toggle("hidden", !on);
}

async function checkUser(raw) {
  const login = normalizeLogin(raw);
  if (!login) return;

  $("userInput").value = login;
  $("errorBox").classList.add("hidden");
  setLoading(true);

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

    state.user = data.user;
    state.ownedSetIDs = new Set();
    state.ownedUuids = new Set();
    state.earned = globalEarned(data.channelViewer?.earnedBadges); // channel-only badges (sub months, leaderboards…) don't count
    for (const b of state.earned) {
      if (b.setID) state.ownedSetIDs.add(b.setID);
      const uuid = extractUuid(b.imageURL);
      if (uuid) state.ownedUuids.add(uuid);
    }

    // Shareable link for this session only — the username is never stored
    const url = new URL(location.href);
    url.searchParams.set("user", data.user.login);
    history.replaceState(null, "", url);

    $("clearUserBtn").classList.remove("hidden");
    render();
  } catch (err) {
    $("errorBox").textContent = err?.message || "Could not check this user.";
    $("errorBox").classList.remove("hidden");
  } finally {
    setLoading(false);
  }
}

function clearUser() {
  state.user = null;
  state.earned = [];
  state.ownedSetIDs = new Set();
  state.ownedUuids = new Set();
  if (state.filter === "missing" || state.filter === "owned") state.filter = "all";
  $("userInput").value = "";
  $("clearUserBtn").classList.add("hidden");
  $("errorBox").classList.add("hidden");
  const url = new URL(location.href);
  url.searchParams.delete("user");
  history.replaceState(null, "", url);
  render();
}

/* ---------- events ---------- */

$("userForm").addEventListener("submit", (e) => {
  e.preventDefault();
  checkUser($("userInput").value);
});
$("userInput").addEventListener("input", () => {
  $("clearUserBtn").classList.toggle("hidden", !$("userInput").value && !state.user);
});
$("exportSavedBtn")?.addEventListener("click", () => {
  const { active, upcoming } = splitBadges(state.badges);
  const savedSet = getSaved();
  const events = [...active, ...upcoming].filter((b) => savedSet.has(b.setID)).map((b) => calendarEvent(b)).filter(Boolean);
  if (!events.length) return;
  const blob = new Blob([icsMultiText(events)], { type: "text/calendar;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "badgestatus-saved.ics";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
});

$("clearUserBtn").addEventListener("click", clearUser);
for (const chip of $("filterChips").querySelectorAll(".chip")) {
  chip.addEventListener("click", () => {
    state.filter = chip.dataset.filter;
    render();
  });
}

/* ---------- init ---------- */

async function refreshChannel() {
  const next = await fetchChannel();
  if (next) state.channel = next;
  paintLiveIndicators(state.channel);
  render();
}

async function init() {
  const data = await loadBadges();
  state.badges = data.badges;
  $("footerSync").textContent = data.syncedAt ? `Updated ${formatDate(data.syncedAt)}` : "";
  const qp = new URLSearchParams(location.search);
  if (qp.get("free") === "1" || qp.get("filter") === "free") state.filter = "free";
  else if (qp.get("filter") === "paid") state.filter = "paid";
  render();

  const urlUser = new URLSearchParams(location.search).get("user");
  if (urlUser) await checkUser(urlUser);

  setInterval(tick, 1000);
  refreshChannel();
  setInterval(refreshChannel, 60_000);
  refreshRestrictedChannels();
  setInterval(refreshRestrictedChannels, 120_000);

  // New snapshot from the sync → redraw in place (keeps the checked user and filters)
  watchBadges(
    (next) => {
      state.badges = next.badges;
      $("footerSync").textContent = `Updated ${formatDate(next.syncedAt)}`;
      render();
    },
    { syncedAt: data.syncedAt }
  );
}

init();
