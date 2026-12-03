// Badge showcase: a Twitch name → one picture of all earned badges (rarest first) to download and share.
// The name only lives in the URL (?user=), nothing is stored.
import "../lib/background.js?v=33";
import { $, el, extractUuid, img, loadBadges, gql, normalizeLogin, formatDate } from "../lib/utils.js";
import { paintLiveIndicators, fetchChannel } from "../lib/twitch.js";

let byUuid = new Map();
let mode = "all";
let last = null; // { user, list }
let blobUrl = "";

const W = 1600, PAD = 72, TILE = 88, GAP = 14, ICON = 72;
// badges that only belong to one channel (roles, subs, cheers there) or come with a paid service (Turbo, Prime) — not part of a collection
const CHANNEL_ONLY = new Set(["broadcaster", "moderator", "lead_moderator", "vip", "artist-badge", "bot-badge", "subscriber", "founder", "bits", "bits-leader", "sub-gifter", "sub-gift-leader", "clips-leader", "no_audio", "no_video", "turbo", "premium", "predictions", "hype-train", "moments", "social-sharing"]);
const FONT = "Inter, system-ui, sans-serif";

async function fetchUser(login) {
  const data = await gql(
    `query ShowcaseUser($login: String!) {
      user(login: $login) { id login displayName profileImageURL(width: 150) }
      channelViewer(channelLogin: $login, userLogin: $login) { earnedBadges { setID version imageURL(size: QUADRUPLE) } }
    }`,
    { login }
  );
  if (!data?.user?.id) throw new Error(`Twitch user "${login}" was not found.`);
  const seen = new Set();
  const list = [];
  for (const b of data.channelViewer?.earnedBadges || []) {
    const u = extractUuid(b.imageURL);
    if (!u || seen.has(u) || CHANNEL_ONLY.has(b.setID)) continue;
    seen.add(u);
    const known = byUuid.get(u);
    if (!known) continue; // not a global Twitch badge (a channel's own badge image)
    if (CHANNEL_ONLY.has(known.setID)) continue; // also when Twitch names the set differently than our list
    list.push({
      title: known?.title || b.setID.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
      owners: typeof known?.userCount === "number" ? known.userCount : null,
      src: b.imageURL,
    });
  }
  // rarest first, unknown counts at the end
  list.sort((a, b) => (a.owners ?? Infinity) - (b.owners ?? Infinity) || a.title.localeCompare(b.title));
  return { user: data.user, list };
}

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

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

async function draw({ user, list }) {
  const shown = mode === "rare" ? list.slice(0, 30) : list;
  const cols = Math.floor((W - PAD * 2 + GAP) / (TILE + GAP));
  const rows = Math.max(1, Math.ceil(shown.length / cols));
  const gridW = cols * (TILE + GAP) - GAP;
  const headH = 210, footH = 120;
  const H = PAD + headH + rows * (TILE + GAP) - GAP + footH;

  const [avatar, logo, ...icons] = await Promise.all([
    loadImage(user.profileImageURL),
    loadImage("/assets/img/logo.png"),
    ...shown.map((b) => loadImage(b.src)),
  ]);
  await document.fonts.load(`700 64px Inter`).catch(() => {});

  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d");

  // background: deep purple with soft light, faint dot grid
  ctx.fillStyle = "#0d0a19";
  ctx.fillRect(0, 0, W, H);
  let g = ctx.createRadialGradient(W * 0.82, 40, 0, W * 0.82, 40, 900);
  g.addColorStop(0, "rgba(124, 58, 237, 0.42)");
  g.addColorStop(1, "rgba(124, 58, 237, 0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  g = ctx.createRadialGradient(80, H, 0, 80, H, 700);
  g.addColorStop(0, "rgba(91, 33, 182, 0.28)");
  g.addColorStop(1, "rgba(91, 33, 182, 0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "rgba(255, 255, 255, 0.035)";
  for (let y = 18; y < H; y += 26) for (let x = 18; x < W; x += 26) ctx.fillRect(x, y, 2, 2);

  // header: avatar, name, count, rarest
  const ax = PAD, ay = PAD, AS = 120;
  ctx.save();
  ctx.beginPath();
  ctx.arc(ax + AS / 2, ay + AS / 2, AS / 2, 0, Math.PI * 2);
  ctx.clip();
  if (avatar) ctx.drawImage(avatar, ax, ay, AS, AS);
  else { ctx.fillStyle = "#2a1f4a"; ctx.fillRect(ax, ay, AS, AS); }
  ctx.restore();
  ctx.strokeStyle = "rgba(167, 139, 250, 0.7)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(ax + AS / 2, ay + AS / 2, AS / 2 + 4, 0, Math.PI * 2);
  ctx.stroke();

  const tx = ax + AS + 36;
  ctx.fillStyle = "#a78bfa";
  ctx.font = `600 22px ${FONT}`;
  ctx.fillText("TWITCH BADGES", tx, ay + 34);
  ctx.fillStyle = "#ffffff";
  ctx.font = `800 64px ${FONT}`;
  ctx.fillText(user.displayName || user.login, tx, ay + 98);
  ctx.fillStyle = "#c9c3e3";
  ctx.font = `500 26px ${FONT}`;
  const rare = list.find((b) => b.owners != null);
  const parts = [`${list.length} badge${list.length === 1 ? "" : "s"}`];
  if (rare) parts.push(`rarest: ${rare.title} (${rare.owners.toLocaleString("en-US")} owner${rare.owners === 1 ? "" : "s"})`);
  if (mode === "rare" && list.length > 30) parts.push("showing the 30 rarest");
  ctx.fillText(parts.join("  ·  "), tx, ay + 140);

  // grid
  const gx = (W - gridW) / 2, gy = PAD + headH;
  shown.forEach((b, i) => {
    const x = gx + (i % cols) * (TILE + GAP);
    const y = gy + Math.floor(i / cols) * (TILE + GAP);
    roundRect(ctx, x, y, TILE, TILE, 16);
    ctx.fillStyle = i < 3 && b.owners != null ? "rgba(167, 139, 250, 0.16)" : "rgba(255, 255, 255, 0.045)";
    ctx.fill();
    ctx.strokeStyle = i < 3 && b.owners != null ? "rgba(167, 139, 250, 0.55)" : "rgba(255, 255, 255, 0.08)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    if (icons[i]) ctx.drawImage(icons[i], x + (TILE - ICON) / 2, y + (TILE - ICON) / 2, ICON, ICON);
  });
  if (!shown.length) {
    ctx.fillStyle = "#c9c3e3";
    ctx.font = `500 30px ${FONT}`;
    ctx.fillText("No badges yet", gx, gy + 50);
  }

  // footer, centred: "made with badgestatus.net"
  const fy = H - footH / 2 + 10;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(PAD, H - footH + 14);
  ctx.lineTo(W - PAD, H - footH + 14);
  ctx.stroke();
  const label1 = "made with ", label2 = "badgestatus.net";
  ctx.font = `500 26px ${FONT}`;
  const w1 = ctx.measureText(label1).width;
  ctx.font = `700 26px ${FONT}`;
  const w2 = ctx.measureText(label2).width;
  const L = 36, total = L + 14 + w1 + w2;
  let x = (W - total) / 2;
  if (logo) ctx.drawImage(logo, x, fy - L / 2 - 9, L, L);
  x += L + 14;
  ctx.fillStyle = "#a9a3c4";
  ctx.font = `500 26px ${FONT}`;
  ctx.fillText(label1, x, fy);
  ctx.fillStyle = "#ffffff";
  ctx.font = `700 26px ${FONT}`;
  ctx.fillText(label2, x + w1, fy);

  return c;
}

function setLoading(on) {
  $("scBtn").disabled = on;
  $("scSpin").classList.toggle("hidden", !on);
  $("scLabel").textContent = on ? "Loading…" : "Show badges";
}

async function render() {
  if (!last) return;
  const canvas = await draw(last);
  const blob = await new Promise((r) => {
    try { canvas.toBlob(r, "image/png"); } catch { r(null); }
  });
  if (!blob) throw new Error("Your browser blocked the picture. Try another browser.");
  if (blobUrl) URL.revokeObjectURL(blobUrl);
  blobUrl = URL.createObjectURL(blob);
  $("scImage").src = blobUrl;
  const n = last.list.length;
  $("scSummary").replaceChildren(el("b", "", last.user.displayName || last.user.login), ` has ${n} badge${n === 1 ? "" : "s"}`);
  $("scResult").classList.remove("hidden");
}

async function show(raw) {
  const login = normalizeLogin(raw);
  $("errorBox").classList.add("hidden");
  if (!login) return;
  setLoading(true);
  try {
    last = await fetchUser(login);
    const url = new URL(location.href);
    url.searchParams.set("user", last.user.login);
    history.replaceState(null, "", url);
    await render();
  } catch (err) {
    $("errorBox").textContent = err?.message || "Could not load this user.";
    $("errorBox").classList.remove("hidden");
  } finally {
    setLoading(false);
  }
}

$("scForm").addEventListener("submit", (e) => {
  e.preventDefault();
  show($("scUser").value);
});
for (const chip of document.querySelectorAll(".sc-chip")) {
  chip.addEventListener("click", () => {
    mode = chip.dataset.mode;
    for (const c of document.querySelectorAll(".sc-chip")) c.classList.toggle("is-on", c === chip);
    render().catch(() => {});
  });
}
$("scDownload").addEventListener("click", () => {
  if (!blobUrl || !last) return;
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = `${last.user.login}-twitch-badges.png`;
  a.click();
});
$("scCopy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    $("scCopy").textContent = "Link copied";
    setTimeout(() => ($("scCopy").textContent = "Copy link"), 1800);
  } catch {}
});

const data = await loadBadges();
for (const b of data.badges) {
  const u = extractUuid(img(b));
  if (u && !byUuid.has(u)) byUuid.set(u, b);
}
$("footerSync").textContent = data.syncedAt ? `Updated ${formatDate(data.syncedAt)}` : "";
const q = new URLSearchParams(location.search).get("user");
if (q) {
  $("scUser").value = q;
  show(q);
} else $("scUser").focus();
fetchChannel().then(paintLiveIndicators).catch(() => {});
