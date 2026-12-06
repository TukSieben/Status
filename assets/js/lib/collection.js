// Collection of one Twitch user: which global badges they own, what they cost, a picture to share.
// Used by the badges page (stats panel) and the showcase page (the picture). Nothing about the user is stored.
import { extractUuid, img } from "./utils.js";

/* ---------- prices ---------- */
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
/** When a badge came out, as a number to sort by (0 = unknown, ends up last) */
export function badgeDate(b) {
  const t = Date.parse(b.startAt || (!b.isInitialSeed && b.firstSeen) || "");
  if (!Number.isNaN(t)) return t;
  const y = badgeYear(b);
  return y ? Date.UTC(y, 0, 1) : 0;
}

export function badgeYear(b) {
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
  "pinata-breaker", "pinata-mvp", "bot-badge", "twitchbot", "default-creator-campaign-reward",
]);
export const isChannelBadge = (setID) => CHANNEL_SETS.has(setID) || /^campaign-\d+-/.test(setID);
/** Only the global badges of a user's earned list (drops sub months, roles, leaderboards, channel campaigns) */
export const globalEarned = (earned) => (earned || []).filter((e) => e?.setID && !isChannelBadge(e.setID));

/** The checked user's global badges: { key, b } per badge (set + version), b = our data for it (or null) */
export function ownedEntries(earned, badges) {
  const byUuid = new Map();
  const bySet = new Map();
  for (const b of badges) {
    const u = extractUuid(img(b));
    if (u && !byUuid.has(u)) byUuid.set(u, b);
    if (!bySet.has(`${b.setID}/${b.version}`)) bySet.set(`${b.setID}/${b.version}`, b);
    if (!bySet.has(b.setID)) bySet.set(b.setID, b);
  }
  const seen = new Set();
  const out = [];
  for (const e of earned) {
    const key = `${e.setID}/${e.version}`;
    if (seen.has(key) || isChannelBadge(e.setID)) continue;
    seen.add(key);
    out.push({ key, setID: e.setID, b: byUuid.get(extractUuid(e.imageURL)) || bySet.get(key) || bySet.get(e.setID) || null });
  }
  return out;
}

/** PotatBotat's price table (data/prices.json, refreshed by the sync): "set/version" -> { cost, priceUsd } */
let pricesP = null;
export const getPrices = () =>
  (pricesP ||= fetch("/data/prices.json", { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : {}))
    .then((d) => d.prices || {})
    .catch(() => ({})));

/** cost ("free" | "paid" | null = unknown) and price (USD, null = no price) of one owned badge */
export function priceOf(item, table) {
  const t = table[item.key] || table[`${item.setID}/1`];
  if (t) return { cost: t.cost ?? null, usd: t.cost === "paid" && typeof t.priceUsd === "number" ? t.priceUsd : null };
  if (!item.b) return { cost: null, usd: null };
  return { cost: item.b.cost === "paid" ? "paid" : "free", usd: priceUsd(item.b) };
}

export function money() {
  const lang = String(navigator.languages?.[0] || navigator.language || "en-US");
  const l = lang.toLowerCase();
  const [base, region = ""] = l.split("-");
  const euro = ["de", "fr", "es", "it", "nl", "pt", "fi", "el", "sk", "sl", "et", "lv", "lt", "hr", "mt", "lb", "ga"];
  const currency = l === "en-gb" ? "GBP" : euro.includes(base) || ["at", "be", "ie", "lu"].includes(region) ? "EUR" : "USD";
  return { lang, currency };
}

/** USD -> EUR/GBP with the ECB rate of the day (cached for the visit), null if it can't be loaded */
let fxP = null;
export function usdRate(currency) {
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

/** Everything the panel and the picture show, from the user's earned badges.
    active = badges live right now, isOwned(b) = does the user have this badge */
export function summarize({ earned, badges, table, active = [], isOwned = () => false }) {
  const list = ownedEntries(earned, badges);
  const rows = list.map((item) => ({ ...item, ...priceOf(item, table) }));
  const free = rows.filter((r) => r.cost === "free").length;
  const paidRows = rows.filter((r) => r.cost === "paid");
  const priced = paidRows.filter((r) => r.usd !== null).map((r) => [r.b || { setID: r.setID, title: r.setID }, r.usd]);
  const top = priced.filter(([b]) => b.image2x || b.image4x).sort((a, b) => b[1] - a[1] || (a[0].userCount || 0) - (b[0].userCount || 0))[0] || null;
  const now = new Date().getFullYear();
  const years = new Map();
  for (const { b } of list) {
    const y = b ? Math.min(badgeYear(b) || 0, now) : 0;
    const k = y >= now - 2 ? String(y) : "Older";
    years.set(k, (years.get(k) || 0) + 1);
  }
  const order = [...years.keys()].sort((a, b) => (a === "Older") - (b === "Older") || Number(b) - Number(a));
  const owned = active.filter(isOwned).length;
  const seen = new Set();
  const known = list.map((r) => r.b).filter((b) => b && !seen.has(b.setID + "/" + b.version) && seen.add(b.setID + "/" + b.version));
  const rarest = known.filter((b) => typeof b.userCount === "number" && b.userCount > 0).sort((a, b) => a.userCount - b.userCount);
  return {
    list, total: list.length, free, paid: paidRows.length, unknown: list.length - free - paidRows.length,
    priced, unpriced: paidRows.length - priced.length, usd: priced.reduce((s, [, p]) => s + p, 0), top,
    years: order.map((k) => [k, years.get(k)]), live: `${owned}/${active.length}`, left: active.length - owned,
    rarest, known,
    newest: known.map((b) => [b, badgeDate(b)]).sort((a, b) => b[1] - a[1]).map(([b]) => b),
  };
}

/* ---------- the picture ---------- */
export function loadImage(src) {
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

/** Picture of a collection (1200 wide). d = summarize() + { login, name, avatar, currency, rate }.
    grid: false = the 8 rarest badges (1200x630, good for sharing), true = every badge below the numbers. */
export async function drawCard(d, { grid = false, order = "rarest", live = true } = {}) {
  const W = 1200, P = 56;
  const F = `Inter, ui-sans-serif, system-ui, sans-serif`;
  const M = `"JetBrains Mono", ui-monospace, monospace`;
  const rare = (order === "newest" ? d.newest : d.rarest).slice(0, 8);
  const all = !grid ? [] : order === "newest" ? d.newest
    : [...d.rarest, ...d.known.filter((b) => !(typeof b.userCount === "number" && b.userCount > 0))];
  const rarest1 = d.rarest[0] || null;
  const GS = 72, GG = 10, cols = Math.floor((W - P * 2 + GG) / (GS + GG));
  const gridW = cols * (GS + GG) - GG;
  const rows = Math.ceil(all.length / cols);
  const H = grid ? 392 + 20 + Math.max(1, rows) * (GS + GG) - GG + 110 : 630;

  const [avatar, logo, topImg, newImg, ...icons] = await Promise.all([
    loadImage(d.avatar), loadImage("/assets/img/logo.png"), loadImage(d.top ? img(d.top[0], 2) : ""), loadImage(!live && rarest1 ? img(rarest1, 2) : ""),
    ...(grid ? all : rare).map((b) => loadImage(img(b, 2))),
  ]);
  await Promise.all([document.fonts.load(`700 48px Inter`), document.fonts.load(`600 14px "JetBrains Mono"`)]).catch(() => {});

  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const x = c.getContext("2d");
  // background: near black, soft light at the top, dot grid fading out
  x.fillStyle = "#09090b"; x.fillRect(0, 0, W, H);
  let g = x.createRadialGradient(W / 2, -120, 0, W / 2, -120, 620);
  g.addColorStop(0, "rgba(255,255,255,0.10)"); g.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = g; x.fillRect(0, 0, W, Math.min(H, 700));
  for (let yy = 14; yy < H; yy += 22) {
    const a = Math.max(0, 0.11 - yy / 3200);
    if (a <= 0) break;
    x.fillStyle = `rgba(255,255,255,${a})`;
    for (let xx = 14; xx < W; xx += 22) x.fillRect(xx, yy, 1.6, 1.6);
  }
  const caps = (t) => t.split("").join(String.fromCharCode(8202));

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
  const whole = (v, cur) => new Intl.NumberFormat(navigator.language || "en-US", { style: "currency", currency: cur, maximumFractionDigits: v >= 1000 ? 0 : 2 }).format(v);
  const money = (v) => whole(v * (d.rate || 1), d.currency || "USD");
  const short = (b) => { const t = badgeDate(b); return t ? new Date(t).toLocaleDateString("en-US", { month: "short", year: "numeric" }) : "older"; };
  const tiles = [
    ["BADGES", d.total.toLocaleString("en-US"), `${d.free} free · ${d.paid} paid${d.unknown ? ` · ${d.unknown} unknown` : ""}`, "#ededf0", null],
    ["SPENT (EST.)", d.usd ? money(d.usd) : "—", d.currency && d.currency !== "USD" ? whole(d.usd, "USD") : "on paid badges", "#ededf0", null],
    live ? ["LIVE RIGHT NOW", d.live, d.left ? `${d.left} still to get` : "All of them", "#4ade80", null]
      : ["RAREST", rarest1 ? rarest1.title : "—", rarest1 ? `${rarest1.userCount.toLocaleString("en-US")} owner${rarest1.userCount === 1 ? "" : "s"}` : "", "#ededf0", newImg],
    ["PRICIEST", d.top ? money(d.top[1]) : "—", d.top ? d.top[0].title : "", "#f2b544", topImg],
  ];

  const TY = 196, TH = 150, GAP = 16, TW = (W - P * 2 - GAP * 3) / 4;
  tiles.forEach(([label, value, sub, color, pic], i) => {
    const tx = P + i * (TW + GAP);
    rounded(x, tx, TY, TW, TH, 14); x.fillStyle = "#111114"; x.fill();
    x.strokeStyle = "#1f1f24"; x.lineWidth = 1.5; x.stroke();
    x.fillStyle = "#6e6e78"; x.font = `600 13px ${F}`;
    x.fillText(caps(label), tx + 22, TY + 36);
    let vx = tx + 22;
    const small = !!pic || (i === 2 && !live);
    if (pic) { x.drawImage(pic, vx, TY + 54, 40, 40); vx += 50; }
    x.fillStyle = color; x.font = `700 ${small ? (i === 3 ? 34 : 24) : 44}px ${F}`;
    x.fillText(fitText(x, value, TW - (vx - tx) - 18), vx, TY + (small ? (i === 3 ? 88 : 83) : 94));
    x.fillStyle = "#8b8b95"; x.font = `500 15px ${F}`;
    x.fillText(fitText(x, sub, TW - 40), tx + 22, TY + 126);
  });

  const RY = 392;
  x.fillStyle = "#6e6e78"; x.font = `600 13px ${F}`;
  if (!grid) {
    // the 8 rarest badges with owner counts
    x.fillText(caps(order === "newest" ? "NEWEST BADGES" : "RAREST BADGES"), P, RY);
    const RG = 14, RS = (W - P * 2 - RG * 7) / 8;
    rare.forEach((b, i) => {
      const rx = P + i * (RS + RG), ry = RY + 16;
      rounded(x, rx, ry, RS, 134, 12); x.fillStyle = "#111114"; x.fill();
      x.strokeStyle = "#1f1f24"; x.lineWidth = 1.5; x.stroke();
      if (icons[i]) x.drawImage(icons[i], rx + (RS - 56) / 2, ry + 18, 56, 56);
      x.fillStyle = "#ededf0"; x.font = `600 14px ${M}`; x.textAlign = "center";
      if (order === "newest") {
        const [mon, yr] = short(b).split(" ");
        x.fillText(mon, rx + RS / 2, ry + 100);
        x.fillStyle = "#6e6e78"; x.font = `500 12px ${F}`;
        x.fillText(yr || "", rx + RS / 2, ry + 118);
      } else {
        x.fillText(b.userCount.toLocaleString("en-US"), rx + RS / 2, ry + 100);
        x.fillStyle = "#6e6e78"; x.font = `500 12px ${F}`;
        x.fillText("owners", rx + RS / 2, ry + 118);
      }
      x.textAlign = "left";
    });
  } else {
    // every badge, rarest first
    x.fillText(caps(`ALL BADGES · ${order === "newest" ? "NEWEST" : "RAREST"} FIRST (${all.length})`), P, RY);
    const gx = P + (W - P * 2 - gridW) / 2;
    all.forEach((b, i) => {
      const bx = gx + (i % cols) * (GS + GG), by = RY + 20 + Math.floor(i / cols) * (GS + GG);
      rounded(x, bx, by, GS, GS, 12);
      x.fillStyle = i < 3 ? "#16161a" : "#111114"; x.fill();
      x.strokeStyle = i < 3 ? "#3a3a42" : "#1f1f24"; x.lineWidth = 1.5; x.stroke();
      if (icons[i]) x.drawImage(icons[i], bx + 10, by + 10, GS - 20, GS - 20);
    });
  }

  // footer
  x.fillStyle = "#1f1f24"; x.fillRect(P, H - 64, W - P * 2, 1);
  x.fillStyle = "#ededf0"; x.font = `600 17px ${F}`;
  x.fillText("badgestatus.net", P, H - 30);
  x.fillStyle = "#6e6e78"; x.font = `500 14px ${F}`; x.textAlign = "right";
  x.fillText(`Prices and owner counts: PotatBotat API · ${new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`, W - P, H - 31);
  x.textAlign = "left";
  return c;
}

/** canvas -> PNG blob (null if the browser refuses) */
export function toPng(canvas) {
  return new Promise((r) => { try { canvas.toBlob(r, "image/png"); } catch { r(null); } });
}
