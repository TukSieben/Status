// Badge showcase: a Twitch name → one picture of the collection (numbers, estimated cost, rarest badges) to download
// and share. Same card as the badges page (lib/collection.js). The name only lives in the URL (?user=), nothing is stored.
import "../lib/background.js?v=34";
import { $, el, extractUuid, img, loadBadges, gql, normalizeLogin, formatDate, splitBadges } from "../lib/utils.js";
import { paintLiveIndicators, fetchChannel } from "../lib/twitch.js";
import { getPrices, summarize, money, usdRate, drawCard, toPng, globalEarned } from "../lib/collection.js?v=3";

let badges = [];
let mode = "card"; // "card" (1200x630, rarest 8) | "all" (every badge)
let last = null; // card data
let blobUrl = "";

async function fetchUser(login) {
  const data = await gql(
    `query ShowcaseUser($login: String!) {
      user(login: $login) { id login displayName profileImageURL(width: 150) }
      channelViewer(channelLogin: $login, userLogin: $login) { earnedBadges { setID version imageURL(size: QUADRUPLE) } }
    }`,
    { login }
  );
  if (!data?.user?.id) throw new Error(`Twitch user "${login}" was not found.`);
  const earned = globalEarned(data.channelViewer?.earnedBadges); // global badges only
  const sets = new Set(earned.map((b) => b.setID));
  const uuids = new Set(earned.map((b) => extractUuid(b.imageURL)).filter(Boolean));
  const isOwned = (b) => sets.has(b.setID) || uuids.has(extractUuid(img(b)));
  const { active } = splitBadges(badges);
  const d = summarize({ earned, badges, table: await getPrices(), active, isOwned });
  const user = data.user;
  const out = { ...d, login: user.login, name: user.displayName || user.login, avatar: user.profileImageURL, currency: "USD", rate: 1 };
  const { currency } = money();
  const rate = await usdRate(currency);
  if (rate) Object.assign(out, { currency, rate });
  return out;
}

function setLoading(on) {
  $("scBtn").disabled = on;
  $("scSpin").classList.toggle("hidden", !on);
  $("scLabel").textContent = on ? "Loading…" : "Show badges";
}

async function render() {
  if (!last) return;
  // showcase = the collection itself: badges in order (newest first), nothing about what is still missing
  const blob = await toPng(await drawCard(last, { grid: mode === "all", order: "newest", live: false }));
  if (!blob) throw new Error("Your browser blocked the picture. Try another browser.");
  if (blobUrl) URL.revokeObjectURL(blobUrl);
  blobUrl = URL.createObjectURL(blob);
  $("scImage").src = blobUrl;
  $("scSummary").replaceChildren(el("b", "", last.name), ` has ${last.total} badge${last.total === 1 ? "" : "s"}`);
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
    url.searchParams.set("user", last.login);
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
  a.download = `${last.login}-twitch-badges${mode === "all" ? "-all" : ""}.png`;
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
badges = data.badges;
$("footerSync").textContent = data.syncedAt ? `Updated ${formatDate(data.syncedAt)}` : "";
const q = new URLSearchParams(location.search).get("user");
if (q) {
  $("scUser").value = q;
  show(q);
} else $("scUser").focus();
fetchChannel().then(paintLiveIndicators).catch(() => {});
