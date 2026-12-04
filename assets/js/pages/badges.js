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
  URGENT_MS,
} from "../lib/utils.js";
import { fetchChannel, earnableOnStream, paintLiveIndicators } from "../lib/twitch.js";

const state = {
  badges: [],
  filter: "all",
  user: null,
  ownedSetIDs: new Set(),
  ownedUuids: new Set(),
  earned: [], // the checked user's global badges (setID, version, image)
  channel: null,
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

/* ---------- collection: totals, estimated cost, years (all from Twitch + our badge data) ---------- */
const SUB_USD = 5.99; // one Tier 1 sub in the US
const WORDS = { one: 1, a: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

/** Estimated price of a paid badge in USD, or null if we can't tell (bits, Prime, specials) */
export function priceUsd(b) {
  if (!b || b.cost !== "paid") return null;
  const o = (b.objective || "").toLowerCase();
  const d = (b.description || "").toLowerCase();
  let m;
  if ((m = d.match(/\$\s?(\d+(?:\.\d+)?)/))) return Number(m[1]); // "donating $5 or more"
  if ((m = o.match(/gift\s+(\d+)\s+tier\s*1/))) return Number(m[1]) * SUB_USD; // "Gift 3 Tier 1 Subs"
  if ((m = o.match(/(\d+)x\s+tier\s*1/))) return Number(m[1]) * SUB_USD;
  if (/subscribe|tier\s*1/.test(o)) return SUB_USD;
  // "gifting two subs", "subscribing or gifting three times"
  if ((m = d.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s+(?:times|subs\b|subscriptions)/)) && /sub|gift/.test(d)) return (WORDS[m[1]] ?? Number(m[1])) * SUB_USD;
  if (/subscri|subbing|subbed|\bsubs?\b/.test(d)) return SUB_USD; // "purchasing a subscription", "gifted a sub"
  return null;
}

/** Year a badge came out: its start date, a year in its name/text, or when we first saw it */
function badgeYear(b) {
  if (b.startAt) return Number(b.startAt.slice(0, 4));
  const m = `${b.title} ${b.description || ""}`.match(/\b(201[1-9]|202\d)\b/);
  if (m) return Number(m[1]);
  if (b.firstSeen && !b.isInitialSeed) return Number(b.firstSeen.slice(0, 4));
  return null;
}

/** Badges that belong to one channel (roles, sub months, channel campaigns), not counted as global badges */
const CHANNEL_SETS = new Set([
  "broadcaster", "subscriber", "founder", "moderator", "lead_moderator", "vip", "partner", "sub-gifter", "bits",
  "bits-leader", "sub-gift-leader", "clips-leader", "social-sharing", "moments", "predictions", "artist-badge", "hype-train",
]);
const isChannelBadge = (setID) => CHANNEL_SETS.has(setID) || /^campaign-\d+-/.test(setID);

/** The checked user's global badges: { key, b } per badge (set + version), b = our data for it (or null) */
function ownedEntries() {
  const byUuid = new Map();
  const bySet = new Map();
  for (const b of state.badges) {
    const u = extractUuid(img(b));
    if (u && !byUuid.has(u)) byUuid.set(u, b);
    if (!bySet.has(`${b.setID}/${b.version}`)) bySet.set(`${b.setID}/${b.version}`, b);
    if (!bySet.has(b.setID)) bySet.set(b.setID, b);
  }
  const seen = new Set();
  const out = [];
  for (const e of state.earned) {
    const key = `${e.setID}/${e.version}`;
    if (seen.has(key) || isChannelBadge(e.setID)) continue;
    seen.add(key);
    out.push({ key, setID: e.setID, b: byUuid.get(extractUuid(e.imageURL)) || bySet.get(key) || bySet.get(e.setID) || null });
  }
  return out;
}

/** PotatBotat's price table (data/prices.json, refreshed by the sync): "set/version" -> { cost, priceUsd } */
let pricesP = null;
const getPrices = () =>
  (pricesP ||= fetch("/data/prices.json", { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : {}))
    .then((d) => d.prices || {})
    .catch(() => ({})));

/** cost ("free" | "paid" | null = unknown) and price (USD, null = no price) of one owned badge */
function priceOf(item, table) {
  const t = table[item.key] || table[`${item.setID}/1`];
  if (t) return { cost: t.cost ?? null, usd: t.cost === "paid" && typeof t.priceUsd === "number" ? t.priceUsd : null };
  if (!item.b) return { cost: null, usd: null };
  return { cost: item.b.cost === "paid" ? "paid" : "free", usd: priceUsd(item.b) };
}

function money() {
  const lang = String(navigator.languages?.[0] || navigator.language || "en-US");
  const l = lang.toLowerCase();
  const [base, region = ""] = l.split("-");
  const euro = ["de", "fr", "es", "it", "nl", "pt", "fi", "el", "sk", "sl", "et", "lv", "lt", "hr", "mt", "lb", "ga"];
  const currency = l === "en-gb" ? "GBP" : euro.includes(base) || ["at", "be", "ie", "lu"].includes(region) ? "EUR" : "USD";
  return { lang, currency };
}

/** USD -> EUR/GBP with the ECB rate of the day (cached for the visit), null if it can't be loaded */
let fxP = null;
function usdRate(currency) {
  if (currency === "USD") return Promise.resolve(1);
  fxP ||= (async () => {
    try {
      const cached = JSON.parse(sessionStorage.getItem("bs-fx") || "null");
      if (cached?.rates) return cached.rates;
    } catch {}
    try {
      const r = await fetch("https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR,GBP").then((x) => x.json());
      try { sessionStorage.setItem("bs-fx", JSON.stringify({ rates: r.rates })); } catch {}
      return r.rates || null;
    } catch {
      return null;
    }
  })();
  return fxP.then((rates) => rates?.[currency] ?? null);
}

async function renderCollection(active, owned) {
  if (!state.user) return;
  const login = state.user.login;
  const table = await getPrices();
  if (state.user?.login !== login) return;
  const list = ownedEntries();
  const total = list.length;
  const rows = list.map((item) => ({ ...item, ...priceOf(item, table) }));
  const free = rows.filter((r) => r.cost === "free").length;
  const paid = rows.filter((r) => r.cost === "paid");
  const unknown = total - free - paid.length;
  const priced = paid.filter((r) => r.usd !== null).map((r) => [r.b || { setID: r.setID, title: r.setID }, r.usd]);
  const usd = priced.reduce((sum, [, p]) => sum + p, 0);
  const unpriced = paid.length - priced.length;

  $("userLogin").textContent = `@${state.user.login} · checked just now`;
  $("cTotal").textContent = total.toLocaleString("en-US");
  $("cTotalSub").textContent = `${free} free · ${paid.length} paid${unknown ? ` · ${unknown} unknown` : ""}`;
  const left = active.length - owned.length;
  $("cLiveSub").textContent = left ? `${left} still to get` : "You have all of them";

  // priciest
  const top = priced.filter(([b]) => b.image2x || b.image4x).sort((a, b) => b[1] - a[1] || (a[0].userCount || 0) - (b[0].userCount || 0))[0];
  const topBox = $("cTop");
  topBox.classList.toggle("hidden", !top);

  // years: stacked bar, newest first
  const years = new Map();
  for (const { b } of list) {
    const now = new Date().getFullYear();
    const y = b ? Math.min(badgeYear(b) || 0, now) : 0;
    const k = y >= now - 2 ? String(y) : "Older";
    years.set(k, (years.get(k) || 0) + 1);
  }
  const order = [...years.keys()].sort((a, b) => (a === "Older") - (b === "Older") || Number(b) - Number(a));
  const bar = el("div", "coll-bar");
  const legend = el("div", "coll-legend");
  order.forEach((k, i) => {
    const n = years.get(k);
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
    $("cCost").textContent = priced.length ? fmt(usd * k, cur) : "—";
    $("cCostSub").textContent = priced.length
      ? `${priced.length} paid badge${priced.length === 1 ? "" : "s"}${unpriced ? ` · ${unpriced} without a price` : ""}${cur !== "USD" ? ` · ${fmt(usd, "USD")}` : ""}`
      : "No paid badges";
    if (top) {
      topBox.href = badgeHref(top[0]);
      $("cTopImg").src = img(top[0], 2);
      $("cTopName").textContent = top[0].title;
      $("cTopSub").textContent = fmt(top[1] * k, cur);
    }
  };
  show(currency === "USD" ? 1 : null);
  shareData = { login, name: state.user.displayName || login, avatar: state.user.profileImageURL, total, free, paid: paid.length, unknown,
    live: `${owned.length}/${active.length}`, left, top, years: order.map((k) => [k, years.get(k)]), fmt, usd, rate: 1, currency: "USD" };
  const rate = await usdRate(currency);
  if (rate && state.user?.login === login) {
    show(rate);
    Object.assign(shareData, { rate, currency });
  }
}

/* ---------- share: link + picture of the collection (drawn here, nothing is uploaded) ---------- */
let shareData = null;

function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const i = new Image();
    i.crossOrigin = "anonymous";
    i.onload = () => resolve(i);
    i.onerror = () => resolve(null);
    i.src = src;
  });
}

function rounded(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fitText(ctx, text, max) {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

async function drawShare(d) {
  const W = 1200, H = 630, P = 56;
  const F = `Inter, ui-sans-serif, system-ui, sans-serif`;
  const M = `"JetBrains Mono", ui-monospace, monospace`;
  const rare = rarestOwned(8);
  const [avatar, logo, topImg, ...icons] = await Promise.all([
    loadImage(d.avatar), loadImage("/assets/img/logo.png"), loadImage(d.top ? img(d.top[0], 2) : ""), ...rare.map((b) => loadImage(img(b, 2))),
  ]);
  await Promise.all([document.fonts.load(`700 48px Inter`), document.fonts.load(`600 14px "JetBrains Mono"`)]).catch(() => {});

  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const x = c.getContext("2d");
  // background: near black, soft light at the top, dot grid fading out
  x.fillStyle = "#09090b"; x.fillRect(0, 0, W, H);
  let g = x.createRadialGradient(W / 2, -120, 0, W / 2, -120, 620);
  g.addColorStop(0, "rgba(255,255,255,0.10)"); g.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  for (let yy = 14; yy < H; yy += 22) {
    const a = Math.max(0, 0.11 - yy / 3200);
    if (a <= 0) break;
    x.fillStyle = `rgba(255,255,255,${a})`;
    for (let xx = 14; xx < W; xx += 22) x.fillRect(xx, yy, 1.6, 1.6);
  }

  // header
  const AS = 84;
  x.save(); x.beginPath(); x.arc(P + AS / 2, P + AS / 2, AS / 2, 0, Math.PI * 2); x.clip();
  if (avatar) x.drawImage(avatar, P, P, AS, AS); else { x.fillStyle = "#18181b"; x.fillRect(P, P, AS, AS); }
  x.restore();
  x.strokeStyle = "#2c2c33"; x.lineWidth = 2; x.beginPath(); x.arc(P + AS / 2, P + AS / 2, AS / 2 + 3, 0, Math.PI * 2); x.stroke();
  x.textBaseline = "alphabetic";
  x.fillStyle = "#ededf0"; x.font = `700 44px ${F}`;
  x.fillText(fitText(x, d.name, 640), P + AS + 26, P + 46);
  x.fillStyle = "#6e6e78"; x.font = `500 20px ${F}`;
  x.fillText(`@${d.login} · Twitch badge collection`, P + AS + 26, P + 78);
  if (logo) x.drawImage(logo, W - P - 196, P + 14, 30, 30);
  x.fillStyle = "#ededf0"; x.font = `650 22px ${F}`;
  x.fillText("BadgeStatus", W - P - 156, P + 37);

  // four stat tiles
  const whole = (v, c) => new Intl.NumberFormat(navigator.language || "en-US", { style: "currency", currency: c, maximumFractionDigits: v >= 1000 ? 0 : 2 }).format(v);
  const cur = (v) => whole(v * d.rate, d.currency);
  const tiles = [
    ["BADGES", d.total.toLocaleString("en-US"), `${d.free} free · ${d.paid} paid${d.unknown ? ` · ${d.unknown} unknown` : ""}`, "#ededf0"],
    ["SPENT (EST.)", d.usd ? cur(d.usd) : "—", d.currency !== "USD" ? whole(d.usd, "USD") : "on paid badges", "#ededf0"],
    ["LIVE RIGHT NOW", d.live, d.left ? `${d.left} still to get` : "All of them", "#4ade80"],
    ["PRICIEST", d.top ? cur(d.top[1]) : "—", d.top ? d.top[0].title : "", "#f2b544"],
  ];
  const TY = 196, TH = 150, GAP = 16, TW = (W - P * 2 - GAP * 3) / 4;
  tiles.forEach(([label, value, sub, color], i) => {
    const tx = P + i * (TW + GAP);
    rounded(x, tx, TY, TW, TH, 14); x.fillStyle = "#111114"; x.fill();
    x.strokeStyle = "#1f1f24"; x.lineWidth = 1.5; x.stroke();
    x.fillStyle = "#6e6e78"; x.font = `600 13px ${F}`;
    x.fillText(label.split("").join(String.fromCharCode(8202)), tx + 22, TY + 36);
    let vx = tx + 22;
    if (i === 3 && topImg) { x.drawImage(topImg, vx, TY + 54, 40, 40); vx += 50; }
    x.fillStyle = color; x.font = `700 ${i === 3 ? 34 : 44}px ${F}`;
    x.fillText(fitText(x, value, TW - (vx - tx) - 18), vx, TY + (i === 3 ? 88 : 94));
    x.fillStyle = "#8b8b95"; x.font = `500 15px ${F}`;
    x.fillText(fitText(x, sub, TW - 40), tx + 22, TY + 126);
  });

  // rarest badges
  const RY = 392;
  x.fillStyle = "#6e6e78"; x.font = `600 13px ${F}`;
  x.fillText("RAREST BADGES".split("").join(String.fromCharCode(8202)), P, RY);
  const RG = 14, RS = (W - P * 2 - RG * 7) / 8;
  rare.forEach((b, i) => {
    const rx = P + i * (RS + RG), ry = RY + 16;
    rounded(x, rx, ry, RS, 134, 12); x.fillStyle = "#111114"; x.fill();
    x.strokeStyle = "#1f1f24"; x.lineWidth = 1.5; x.stroke();
    if (icons[i]) x.drawImage(icons[i], rx + (RS - 56) / 2, ry + 18, 56, 56);
    x.fillStyle = "#ededf0"; x.font = `600 14px ${M}`; x.textAlign = "center";
    x.fillText(b.userCount.toLocaleString("en-US"), rx + RS / 2, ry + 100);
    x.fillStyle = "#6e6e78"; x.font = `500 12px ${F}`;
    x.fillText("owners", rx + RS / 2, ry + 118);
    x.textAlign = "left";
  });

  // footer
  x.fillStyle = "#1f1f24"; x.fillRect(P, H - 64, W - P * 2, 1);
  x.fillStyle = "#ededf0"; x.font = `600 17px ${F}`;
  x.fillText("badgestatus.net", P, H - 30);
  x.fillStyle = "#6e6e78"; x.font = `500 14px ${F}`; x.textAlign = "right";
  x.fillText(`Prices and owner counts: PotatBotat API · ${new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`, W - P, H - 31);
  x.textAlign = "left";
  return c;
}

$("cPng").addEventListener("click", async () => {
  if (!shareData) return;
  const btn = $("cPng");
  btn.disabled = true;
  btn.textContent = "Drawing…";
  try {
    const canvas = await drawShare(shareData);
    const blob = await new Promise((r) => { try { canvas.toBlob(r, "image/png"); } catch { r(null); } });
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

function renderCard(badge) {
  const owned = isOwned(badge);
  const endMs = Date.parse(badge.endAt);
  const urgent = endMs - Date.now() < URGENT_MS;

  const card = el("a", "card");
  card.href = badgeHref(badge);
  card.title = objectiveText(badge);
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

function renderRow(badge) {
  const row = el("a", "mini-row");
  row.href = badgeHref(badge);
  row.title = objectiveText(badge);

  const title = el("span", "mini-title", badge.title);
  title.appendChild(el("span", "mini-sub", shortDate(badge.startAt)));

  const side = el("span", "mini-side");
  if (isOwned(badge)) side.appendChild(el("span", "tag is-owned", "Owned"));
  side.append(costTag(badge), timerSpan(Date.parse(badge.startAt)));

  row.append(badgeImg(badge, "mini-img", 2), title, side);
  return row;
}

function render() {
  const { active, upcoming } = splitBadges(state.badges);
  const owned = active.filter(isOwned);
  const missing = active.filter((b) => !isOwned(b));
  const checked = Boolean(state.user);

  // Meta line
  $("mAvailable").textContent = String(active.length);
  $("mUpcoming").textContent = String(upcoming.length);
  $("mMissing").textContent = String(missing.length);
  $("mOwned").textContent = String(owned.length);
  $("mMissingWrap").classList.toggle("hidden", !checked);
  $("mOwnedWrap").classList.toggle("hidden", !checked);

  // Filter chips (missing/owned only exist after a check)
  for (const chip of $("filterChips").querySelectorAll(".chip")) {
    const needsUser = chip.dataset.filter === "missing" || chip.dataset.filter === "owned";
    chip.classList.toggle("hidden", needsUser && !checked);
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
    renderCollection(active, owned);
  }

  renderRarest();

  // Grid
  let list = active;
  if (state.filter === "missing") list = missing;
  else if (state.filter === "owned") list = owned;
  else if (state.filter === "free") list = active.filter((b) => b.cost !== "paid");
  else if (state.filter === "paid") list = active.filter((b) => b.cost === "paid");

  list = list.slice().sort((a, b) => {
    if (checked) {
      const oa = isOwned(a);
      const ob = isOwned(b);
      if (oa !== ob) return oa ? 1 : -1;
    }
    if ((a.cost === "paid") !== (b.cost === "paid")) return a.cost === "paid" ? 1 : -1;
    return Date.parse(a.endAt) - Date.parse(b.endAt);
  });

  $("activeGrid").replaceChildren(...list.map(renderCard));
  $("activeEmpty").classList.toggle("hidden", list.length > 0);
  const allDone = checked && state.filter === "missing" && active.length > 0 && missing.length === 0;
  $("activeEmpty").textContent = active.length === 0 ? "No active badge drops right now." : allDone ? "You have every active badge. Nice." : "No badges match this filter.";
  $("activeEmpty").dataset.mood = allDone ? "happy" : "bored";

  // Upcoming
  $("upcomingList").replaceChildren(
    ...(upcoming.length ? upcoming.map(renderRow) : [el("div", "mini-empty", "No upcoming badges announced yet.")])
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
    state.earned = data.channelViewer?.earnedBadges || [];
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
  render();

  const urlUser = new URLSearchParams(location.search).get("user");
  if (urlUser) await checkUser(urlUser);

  setInterval(tick, 1000);
  refreshChannel();
  setInterval(refreshChannel, 60_000);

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
