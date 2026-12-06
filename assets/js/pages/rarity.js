// Badge rarity: every global badge ranked by how many people own it (owner counts from PotatBotat, via the sync).
import "../lib/background.js?v=34";
import { $, el, badgeImg, badgeHref, formatDate, loadBadges, watchBadges, statusOf as scheduleOf, countdown } from "../lib/utils.js";
import { getPrices, money, usdRate, badgeDate, isChannelBadge } from "../lib/collection.js?v=3";

const PAGE_SIZE = 100;

/* Rarity tiers by owner count, rarest first. One amber ramp: the rarer, the brighter (validated ordinal ramp). */
const TIERS = [
  { id: "mythic", name: "Mythic", max: 100, range: "under 100", color: "#ffc752" },
  { id: "legendary", name: "Legendary", max: 1_000, range: "100 – 999", color: "#edb044" },
  { id: "epic", name: "Epic", max: 10_000, range: "1K – 10K", color: "#cc9941" },
  { id: "rare", name: "Rare", max: 100_000, range: "10K – 100K", color: "#aa8343" },
  { id: "uncommon", name: "Uncommon", max: 1_000_000, range: "100K – 1M", color: "#886d41" },
  { id: "common", name: "Common", max: Infinity, range: "1M and more", color: "#66553b" },
];
const tierOf = (n) => TIERS.find((t) => n < t.max);

const state = {
  rows: [], // ranked badges with an owner count
  prices: {},
  fmt: null, // price formatter in the viewer's currency
  rate: 1,
  query: "",
  status: "all",
  tier: "",
  category: "",
  cost: "",
  sort: "rare",
  shown: PAGE_SIZE,
};

/* ---------- data ---------- */

function statusOf(b, now = Date.now()) {
  if (b.alwaysAvailable) return "permanent";
  return scheduleOf(b, now);
}

const isAvailable = (r) => r.status === "active" || r.status === "permanent";

function priceUsdOf(b) {
  const t = state.prices[`${b.setID}/${b.version}`] || state.prices[`${b.setID}/1`];
  if (t) return t.cost === "paid" && typeof t.priceUsd === "number" && t.priceUsd > 0 ? t.priceUsd : null;
  return null;
}

function costOf(b) {
  const t = state.prices[`${b.setID}/${b.version}`] || state.prices[`${b.setID}/1`];
  return t?.cost || (b.cost === "paid" ? "paid" : "free");
}

function buildRows(badges) {
  const now = Date.now();
  const seen = new Set();
  const rows = [];
  for (const b of badges) {
    const key = `${b.setID}/${b.version}`;
    if (seen.has(key) || isChannelBadge(b.setID)) continue;
    seen.add(key);
    if (typeof b.userCount !== "number" || b.userCount < 1) continue;
    rows.push({
      b,
      key,
      owners: b.userCount,
      pct: typeof b.percentage === "number" ? b.percentage : null,
      tier: tierOf(b.userCount),
      status: statusOf(b, now),
      cost: costOf(b),
      usd: priceUsdOf(b),
      search: `${b.title} ${b.setID} ${b.eventName || ""} ${b.game || ""}`.toLowerCase(),
    });
  }
  // same title on several badges (old game badges): tell them apart
  const titles = new Map();
  for (const r of rows) titles.set(r.b.title, (titles.get(r.b.title) || 0) + 1);
  for (const r of rows) {
    if (titles.get(r.b.title) < 2) continue;
    const m = r.b.setID.match(/_(\d+)$/);
    r.variant = m ? `No. ${m[1]}` : r.b.version !== "1" ? `Version ${r.b.version}` : "";
  }
  // global rarity rank: same owner count = same rank (1, 1, 1, 4 …)
  rows.sort((a, b) => a.owners - b.owners || a.b.title.localeCompare(b.b.title));
  rows.forEach((r, i) => {
    r.rank = i > 0 && rows[i - 1].owners === r.owners ? rows[i - 1].rank : i + 1;
  });
  return rows;
}

/* ---------- formatting ---------- */

const num = (n) => n.toLocaleString("en-US");
const owners = (n) => `${num(n)} ${n === 1 ? "owner" : "owners"}`;
function share(p) {
  if (p == null) return "—";
  if (p < 0.01) return "<0.01%";
  return `${p.toLocaleString("en-US", { maximumFractionDigits: p < 1 ? 2 : 1 })}%`;
}
function price(r) {
  if (r.usd != null && state.fmt) return state.fmt.format(r.usd * state.rate);
  return r.cost === "paid" ? "Paid" : "Free";
}
function left(ms) {
  const d = ms - Date.now();
  if (d <= 0) return "ending now";
  const days = Math.floor(d / 86_400_000);
  if (days >= 2) return `ends in ${days} days`;
  const h = Math.floor(d / 3_600_000);
  return h >= 1 ? `ends in ${h}h` : `ends in ${countdown(ms)}`;
}
const LOG_MAX = () => Math.log10((state.rows.at(-1)?.owners || 10) + 1);

/* ---------- highlights ---------- */

function tile(label, b, title, sub, href, extra = "") {
  const a = el(href ? "a" : "div", `rr-hl ${extra}`.trim());
  if (href) a.href = href;
  const row = el("div", "rr-hl-row");
  const text = el("span", "rr-hl-text");
  text.append(el("b", "", title), el("span", "", sub));
  row.append(b ? badgeImg(b, "", 2) : el("i"), text);
  a.append(el("small", "", label), row);
  return a;
}

function renderHighlights() {
  const rows = state.rows;
  const box = $("rHighlights");
  if (!rows.length) return box.replaceChildren();
  const rarest = rows[0];
  const tied = rows.filter((r) => r.owners === rarest.owners).length;
  const common = rows.at(-1);
  const now = Date.now();
  // time-limited badges first: those are the ones you can miss
  const gettable = rows.find((r) => r.status === "active") || rows.find((r) => isAvailable(r));
  const priced = rows.filter((r) => r.usd != null);
  const top = priced.length ? priced.reduce((a, r) => (r.usd > a.usd || (r.usd === a.usd && badgeDate(r.b) > badgeDate(a.b)) ? r : a)) : null;
  const topTied = top ? priced.filter((r) => r.usd === top.usd).length : 0;

  const tiles = [
    tile("Rarest badge", rarest.b, rarest.b.title, `${owners(rarest.owners)}${tied > 1 ? ` · tied with ${tied - 1} more` : ""}`, badgeHref(rarest.b), "is-gold"),
  ];
  if (gettable) {
    const end = Date.parse(gettable.b.endAt || "");
    const when = gettable.status === "active" && end > now ? ` · ${left(end)}` : "";
    tiles.push(tile("Rarest you can still get", gettable.b, gettable.b.title, `${owners(gettable.owners)}${when}`, badgeHref(gettable.b), "is-live"));
  }
  tiles.push(tile("Most owned", common.b, common.b.title, `${compact(common.owners)} owners · ${share(common.pct)}`, badgeHref(common.b)));
  if (top) tiles.push(tile("Priciest", top.b, price(top), `${top.b.title}${topTied > 1 ? ` · ${topTied} at this price` : ""}`, badgeHref(top.b), "is-price"));
  box.replaceChildren(...tiles);
}

const compact = (n) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);

/* ---------- tier bar ---------- */

let tip = null;
function showTip(node, text) {
  tip ||= document.body.appendChild(el("div", "rr-tip"));
  tip.textContent = text;
  const r = node.getBoundingClientRect();
  tip.style.left = `${Math.round(r.left + r.width / 2 + scrollX)}px`;
  tip.style.top = `${Math.round(r.top + scrollY - 8)}px`;
  tip.classList.add("is-on");
}
const hideTip = () => tip?.classList.remove("is-on");

function renderTiers() {
  const counts = TIERS.map((t) => state.rows.filter((r) => r.tier === t).length);
  const total = counts.reduce((a, b) => a + b, 0) || 1;
  const bar = $("rBar");
  const legend = $("rLegend");
  const segs = [];
  const keys = [];
  TIERS.forEach((t, i) => {
    const n = counts[i];
    const on = state.tier === t.id;
    const dim = state.tier && !on;
    const label = `${t.name} · ${t.range} · ${n} ${n === 1 ? "badge" : "badges"} (${Math.round((n / total) * 100)}%)`;
    if (n) {
      const s = el("button", `rr-seg${on ? " is-on" : ""}${dim ? " is-dim" : ""}`);
      s.type = "button";
      s.style.flexGrow = String(n);
      s.style.background = t.color;
      s.setAttribute("aria-label", label);
      s.setAttribute("aria-pressed", String(on));
      s.addEventListener("mouseenter", () => showTip(s, label));
      s.addEventListener("mouseleave", hideTip);
      s.addEventListener("focus", () => showTip(s, label));
      s.addEventListener("blur", hideTip);
      s.addEventListener("click", () => update({ tier: on ? "" : t.id }));
      segs.push(s);
    }
    const k = el("button", `rr-key${on ? " is-on" : ""}${dim ? " is-dim" : ""}`);
    k.type = "button";
    const dot = el("i");
    dot.style.background = t.color;
    const txt = el("span", "rr-key-t");
    txt.append(el("b", "", t.name), el("span", "", t.range));
    k.append(dot, txt, el("em", "", String(n)));
    k.disabled = !n;
    k.addEventListener("click", () => update({ tier: on ? "" : t.id }));
    keys.push(k);
  });
  bar.replaceChildren(...segs);
  legend.replaceChildren(...keys);
}

/* ---------- list ---------- */

function renderRow(r) {
  const b = r.b;
  const a = el("a", `rr-row${r.status === "ended" ? " is-ended" : ""}`);
  a.href = badgeHref(b);
  a.setAttribute("role", "row");
  a.title = `${b.title} · ${owners(r.owners)} · ${r.tier.name}`;

  const rank = el("span", "rr-rank", `#${r.rank}`);
  const badge = el("span", "rr-badge");
  const text = el("span", "rr-badge-t");
  const meta = [];
  if (isAvailable(r)) meta.push(el("span", "rr-live", r.status === "permanent" ? "Always available" : "Available now"));
  const y = b.startAt ? b.startAt.slice(0, 4) : b.year ? String(b.year) : "";
  const metaText = [b.category, y, r.variant].filter(Boolean).join(" · ");
  if (metaText) meta.push(el("span", "", metaText));
  const metaRow = el("span", "rr-meta");
  metaRow.append(...meta);
  text.append(el("b", "", b.title), metaRow);
  badge.append(badgeImg(b, "", 2), text);

  const tier = el("span", "rr-tier");
  const dot = el("i");
  dot.style.background = r.tier.color;
  tier.append(dot, el("span", "", r.tier.name));

  const own = el("span", "rr-own");
  const track = el("span", "rr-track");
  const fill = el("span", "rr-fill");
  fill.style.width = `${Math.max(2, (Math.log10(r.owners + 1) / LOG_MAX()) * 100).toFixed(1)}%`;
  fill.style.background = r.tier.color;
  track.append(fill);
  own.append(el("b", "", num(r.owners)), track);

  a.append(rank, badge, tier, own, el("span", "rr-pct rr-c-pct", share(r.pct)), el("span", `rr-price rr-c-price${r.usd != null ? " is-paid" : ""}`, price(r)));
  for (const c of a.children) c.setAttribute("role", "cell");
  return a;
}

function filtered() {
  const q = state.query.trim().toLowerCase();
  let list = state.rows.filter((r) => {
    if (state.status === "available" && !isAvailable(r)) return false;
    if (state.status === "ended" && r.status !== "ended") return false;
    if (state.tier && r.tier.id !== state.tier) return false;
    if (state.category && r.b.category !== state.category) return false;
    if (state.cost && r.cost !== state.cost) return false;
    if (q && !r.search.includes(q)) return false;
    return true;
  });
  if (state.sort === "common") list = list.slice().reverse();
  if (state.sort === "price") list = list.slice().sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1) || a.owners - b.owners);
  return list;
}

function render() {
  const list = filtered();
  const page = list.slice(0, state.shown);
  $("rList").replaceChildren(...page.map(renderRow));
  $("rEmpty").classList.toggle("hidden", list.length > 0);
  $("rMore").classList.toggle("hidden", list.length <= state.shown);
  $("rMore").textContent = `Show more (${list.length - page.length})`;
  for (const chip of $("rStatus").querySelectorAll(".chip")) chip.classList.toggle("is-active", chip.dataset.value === state.status);
  $("rTier").value = state.tier;
  renderTiers();

  const url = new URL(location.href);
  for (const [k, v, def] of [
    ["q", state.query.trim(), ""],
    ["status", state.status, "all"],
    ["tier", state.tier, ""],
    ["category", state.category, ""],
    ["cost", state.cost, ""],
    ["sort", state.sort, "rare"],
  ]) {
    if (v && v !== def) url.searchParams.set(k, v);
    else url.searchParams.delete(k);
  }
  history.replaceState(null, "", url);
}

function update(patch) {
  Object.assign(state, patch, { shown: PAGE_SIZE });
  render();
}

/* ---------- events ---------- */

let searchTimer = 0;
$("rQuery").addEventListener("input", (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => update({ query: e.target.value }), 120);
});
for (const chip of $("rStatus").querySelectorAll(".chip")) chip.addEventListener("click", () => update({ status: chip.dataset.value }));
$("rTier").addEventListener("change", (e) => update({ tier: e.target.value }));
$("rCategory").addEventListener("change", (e) => update({ category: e.target.value }));
$("rCost").addEventListener("change", (e) => update({ cost: e.target.value }));
$("rSort").addEventListener("change", (e) => update({ sort: e.target.value }));
$("rMore").addEventListener("click", () => {
  state.shown += PAGE_SIZE;
  render();
});
addEventListener("scroll", hideTip, { passive: true });

/* ---------- init ---------- */

function renderCounts(syncedAt) {
  $("rTotal").textContent = String(state.rows.length);
  $("rActive").textContent = String(state.rows.filter(isAvailable).length);
  $("rSync").textContent = syncedAt ? `Updated ${formatDate(syncedAt)}` : "";
  $("footerSync").textContent = syncedAt ? `Updated ${formatDate(syncedAt)}` : "";
  const select = $("rCategory");
  const have = new Set([...select.options].map((o) => o.value));
  const cats = [...new Set(state.rows.map((r) => r.b.category).filter(Boolean))].sort();
  select.append(...cats.filter((c) => !have.has(c)).map((c) => Object.assign(el("option", "", c), { value: c })));
}

async function init() {
  $("rTier").append(...TIERS.map((t) => Object.assign(el("option", "", `${t.name} (${t.range})`), { value: t.id })));
  const { lang, currency } = money();
  const [data, prices, rate] = await Promise.all([loadBadges(), getPrices(), usdRate(currency)]);
  state.prices = prices;
  if (rate) {
    state.rate = rate;
    state.fmt = new Intl.NumberFormat(lang, { style: "currency", currency });
  } else {
    state.fmt = new Intl.NumberFormat(lang, { style: "currency", currency: "USD" });
  }
  state.rows = buildRows(data.badges);
  renderCounts(data.syncedAt);

  const p = new URLSearchParams(location.search);
  state.query = p.get("q") || "";
  state.status = ["all", "available", "ended"].includes(p.get("status")) ? p.get("status") : "all";
  state.tier = TIERS.some((t) => t.id === p.get("tier")) ? p.get("tier") : "";
  state.category = p.get("category") || "";
  state.cost = p.get("cost") || "";
  state.sort = ["rare", "common", "price"].includes(p.get("sort")) ? p.get("sort") : "rare";
  $("rQuery").value = state.query;
  $("rCategory").value = state.category;
  $("rCost").value = state.cost;
  $("rSort").value = state.sort;

  renderHighlights();
  render();

  watchBadges(
    (next) => {
      state.rows = buildRows(next.badges);
      renderCounts(next.syncedAt);
      renderHighlights();
      render(); // keeps filters and paging
    },
    { syncedAt: data.syncedAt },
  );
}

init();
