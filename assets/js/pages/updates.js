// Updates: every Twitch global badge as a timeline, newest first, loading more as you scroll.
// Sources: data/changelog.json (exact times since tracking started) and data/badges.json for everything older
// (campaign start date, else the year, else "date unknown" at the very end).
import "../lib/background.js?v=32";
import { $, el, badgeHref, onImgError, compactNumber, formatDate } from "../lib/utils.js";
import { paintLiveIndicators, fetchChannel } from "../lib/twitch.js";

const PAGE = 40;
const DAY = 86_400_000;
const state = { all: [], list: [], shown: 0, type: "all", cost: "all", q: "" };

const monthKey = (t) => new Date(t).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
const dayKey = (t) => new Date(t).toISOString().slice(0, 10);

function costOf(b) {
  if (b.cost === "free" || b.cost === "paid") return b.cost;
  return /sub|gift|bits|cheer|paid|turbo|prime/i.test(`${b.category || ""} ${b.description || ""}`) ? "paid" : "free";
}

function relative(t, now = Date.now()) {
  const d = now - t;
  if (d < 60_000) return "just now";
  if (d < 3_600_000) return `${Math.floor(d / 60_000)}m ago`;
  if (d < DAY) return `${Math.floor(d / 3_600_000)}h ago`;
  if (d < 30 * DAY) return `${Math.floor(d / DAY)}d ago`;
  return "";
}

function buildEvents(badges, changelog) {
  const byKey = new Map(badges.map((b) => [`${b.setID}:${b.version}`, b]));
  const events = [];
  const covered = new Set();
  for (const e of changelog) {
    const t = Date.parse(e.timestamp);
    if (Number.isNaN(t)) continue;
    const b = byKey.get(`${e.setID}:${e.version}`) || {};
    if (e.type === "added") covered.add(`${e.setID}:${e.version}`);
    events.push({
      type: e.type, t, precision: "time", setID: e.setID, title: e.title || b.title || e.setID,
      desc: e.description || b.description || "", image: b.image4x || e.image2x || b.image2x || "",
      cost: costOf({ ...b, ...e }), owners: b.userCount, fields: e.fields || [], gone: e.type === "removed" && !byKey.has(`${e.setID}:${e.version}`),
    });
  }
  for (const b of badges) {
    const key = `${b.setID}:${b.version}`;
    if (covered.has(key)) continue;
    let t = NaN;
    let precision = "none";
    if (!b.isInitialSeed && b.firstSeen) { t = Date.parse(b.firstSeen); precision = "time"; }
    if (Number.isNaN(t) && b.startAt) { t = Date.parse(b.startAt); precision = "day"; }
    if (Number.isNaN(t) && b.year) { t = Date.UTC(Number(b.year), 0, 1) - 1; precision = "year"; }
    if (Number.isNaN(t)) { t = -Infinity; precision = "none"; }
    events.push({ type: "added", t, precision, year: b.year, setID: b.setID, title: b.title, desc: b.description || "",
      image: b.image4x || b.image2x || "", cost: costOf(b), owners: b.userCount, fields: [] });
  }
  // newest first; equal times keep the title order so the list doesn't jump between visits
  return events.sort((a, b) => (b.t - a.t) || a.title.localeCompare(b.title));
}

function groupLabel(e) {
  if (e.precision === "none") return { key: "none", title: "Classic badges", note: "Release date unknown" };
  if (e.precision === "year") return { key: `y${e.year}`, title: String(e.year), note: "Month unknown" };
  return { key: monthKey(e.t), title: monthKey(e.t), note: "" };
}

const TYPE_TEXT = { added: "Added", updated: "Changed", removed: "Removed" };
const FIELD_TEXT = { title: "name", description: "description", image4x: "image", clickURL: "link" };

function row(e, showDay) {
  const r = el("article", `up-row is-${e.type}`);
  const day = el("div", "up-day");
  if (showDay && (e.precision === "time" || e.precision === "day")) {
    const d = new Date(e.t);
    day.append(el("b", "", String(d.getUTCDate()).padStart(2, "0")), el("span", "", d.toLocaleString("en-US", { month: "short", timeZone: "UTC" })));
  }
  r.append(day, el("span", "up-dot"));

  const card = el(e.gone ? "div" : "a", "up-card");
  if (!e.gone) card.href = badgeHref({ setID: e.setID });
  const pic = el("div", "up-pic");
  if (e.image) {
    const i = el("img");
    i.src = e.image; i.alt = ""; i.loading = "lazy"; i.width = 56; i.height = 56;
    i.addEventListener("error", onImgError);
    pic.append(i);
  }
  const body = el("div", "up-body");
  const top = el("div", "up-top");
  top.append(el("span", "up-name", e.title));
  body.append(top);
  const sub = e.type === "updated" && e.fields.length ? `Changed: ${e.fields.map((f) => FIELD_TEXT[f] || f).join(", ")}`
    : e.type === "removed" ? "Removed from Twitch" : e.desc;
  body.append(el("p", "up-desc", sub));

  const side = el("div", "up-side");
  const tags = el("div", "up-tags");
  tags.append(el("span", `up-pill is-${e.type}`, TYPE_TEXT[e.type] || e.type));
  if (e.type === "added") tags.append(el("span", `up-cost is-${e.cost}`, e.cost === "free" ? "Free" : "Paid"));
  side.append(tags);
  const when = el("span", "up-when");
  if (e.precision === "time") {
    const rel = relative(e.t);
    when.textContent = rel || new Date(e.t).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
    when.title = formatDate(new Date(e.t).toISOString());
  } else if (e.precision === "day") {
    when.textContent = new Date(e.t).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
    when.title = "Campaign start";
  } else if (e.precision === "year") when.textContent = String(e.year);
  if (e.owners) when.append(el("span", "up-owners", `${when.textContent ? " · " : ""}${compactNumber(e.owners)} own it`));
  side.append(when);

  card.append(pic, body, side);
  r.append(card);
  return r;
}

let lastGroup = null;
let lastDay = null;
let groupBox = null;

function renderMore() {
  const feed = $("upFeed");
  const next = state.list.slice(state.shown, state.shown + PAGE);
  for (const e of next) {
    const g = groupLabel(e);
    if (g.key !== lastGroup) {
      lastGroup = g.key;
      lastDay = null;
      const sec = el("section", "up-group");
      const h = el("h2", "up-month");
      h.append(el("span", "", g.title));
      const count = state.list.filter((x) => groupLabel(x).key === g.key).length;
      h.append(el("small", "", `${count} update${count === 1 ? "" : "s"}${g.note ? ` · ${g.note}` : ""}`));
      groupBox = el("div", "up-list");
      sec.append(h, groupBox);
      feed.append(sec);
    }
    const dk = e.precision === "time" || e.precision === "day" ? dayKey(e.t) : null;
    groupBox.append(row(e, dk !== lastDay));
    lastDay = dk;
  }
  state.shown += next.length;
  const done = state.shown >= state.list.length;
  $("upSentinel").classList.toggle("hidden", done);
  const end = $("upEnd");
  end.classList.toggle("hidden", !done);
  if (done) {
    end.textContent = state.list.length
      ? `That's all of them — ${state.list.length} update${state.list.length === 1 ? "" : "s"}.`
      : "No badge matches these filters.";
  }
}

function applyFilters() {
  const q = state.q.trim().toLowerCase();
  state.list = state.all.filter((e) =>
    (state.type === "all" || e.type === state.type) &&
    (state.cost === "all" || (e.type === "added" ? e.cost === state.cost : false)) &&
    (!q || e.title.toLowerCase().includes(q) || e.setID.includes(q)));
  state.shown = 0;
  lastGroup = lastDay = null;
  $("upFeed").replaceChildren();
  renderMore();
}

function stats(total) {
  const now = Date.now();
  const added = state.all.filter((e) => e.type === "added");
  const week = added.filter((e) => e.precision === "time" && now - e.t < 7 * DAY).length;
  const month = added.filter((e) => e.precision !== "none" && e.precision !== "year" && now - e.t < 30 * DAY).length;
  const box = $("upStats");
  const stat = (n, label) => { const s = el("div", "up-stat"); s.append(el("b", "", String(n)), el("span", "", label)); return s; };
  box.replaceChildren(stat(week, "new this week"), stat(month, "new in 30 days"), stat(total, "global badges today"));
}

function chipGroup(id, key) {
  $(id).addEventListener("click", (ev) => {
    const b = ev.target.closest("button[data-v]");
    if (!b) return;
    for (const x of $(id).querySelectorAll("button")) x.classList.toggle("is-active", x === b);
    state[key] = b.dataset.v;
    applyFilters();
  });
}

async function load() {
  const [badgesDoc, logDoc] = await Promise.all([
    fetch("/data/badges.json", { cache: "no-cache" }).then((r) => r.json()).catch(() => ({})),
    fetch("/data/changelog.json", { cache: "no-cache" }).then((r) => r.json()).catch(() => ({})),
  ]);
  state.all = buildEvents(badgesDoc.badges || [], logDoc.events || []);
  stats((badgesDoc.badges || []).length);
  applyFilters();
  const sync = $("footerSync");
  if (sync && badgesDoc.syncedAt) sync.textContent = `Updated ${formatDate(badgesDoc.syncedAt)}`;
}

chipGroup("upType", "type");
chipGroup("upCost", "cost");
let qTimer;
$("upSearch").addEventListener("input", (ev) => {
  clearTimeout(qTimer);
  qTimer = setTimeout(() => { state.q = ev.target.value; applyFilters(); }, 150);
});
new IntersectionObserver((entries) => {
  if (entries.some((x) => x.isIntersecting) && state.shown < state.list.length) renderMore();
}, { rootMargin: "800px 0px" }).observe($("upSentinel"));

fetchChannel().then(paintLiveIndicators).catch(() => {});
load();
