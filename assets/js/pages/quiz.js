import "../lib/background.js?v=34";
import { $, el, img, onImgError, badgeHref, formatDate, loadBadges, showToast } from "../lib/utils.js";
import { isChannelBadge } from "../lib/collection.js?v=3";
import { fetchChannel, paintLiveIndicators } from "../lib/twitch.js";

const BEST_KEY = "bs-quiz-best";
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

let pool = [];
let mode = "normal"; // "normal" | "hard"
let left = null;
let right = null;
let streak = 0;
let best = 0;
let recent = [];
let phase = "loading"; // "playing" | "revealed" | "over"
let animFrame = 0;

try {
  best = Math.max(0, Number(localStorage.getItem(BEST_KEY)) || 0);
} catch {}

function saveBest(val) {
  best = val;
  try {
    localStorage.setItem(BEST_KEY, String(best));
  } catch {}
  $("qzBest").textContent = String(best);
}

function fmtCount(n) {
  return Number(n || 0).toLocaleString("en-US") + " owners";
}

function fmtShare(b) {
  if (typeof b.percentage !== "number") return "";
  if (b.percentage < 0.01) return "<0.01% of Twitch";
  return `${b.percentage < 1 ? b.percentage.toFixed(2) : b.percentage.toFixed(1)}% of Twitch`;
}

function metaTags(b) {
  const tags = [];
  if (b.cost === "paid") tags.push(el("span", "tag is-paid", "Paid"));
  else tags.push(el("span", "tag is-free", "Free"));
  if (b.startAt && /^\d{4}/.test(b.startAt)) tags.push(el("span", "tag", b.startAt.slice(0, 4)));
  return tags;
}

function pickRandom(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function pickNext(ref) {
  const avoid = new Set(recent.slice(-14));
  if (ref) avoid.add(ref.setID);

  let candidates = pool.filter((b) => !avoid.has(b.setID) && (!ref || b.userCount !== ref.userCount));
  if (!candidates.length) {
    candidates = pool.filter((b) => !ref || (b.setID !== ref.setID && b.userCount !== ref.userCount));
  }
  if (!ref) return pickRandom(candidates);

  if (mode === "hard") {
    const close = candidates.filter((b) => {
      const ratio = Math.max(b.userCount, ref.userCount) / Math.max(1, Math.min(b.userCount, ref.userCount));
      return ratio <= 4.5;
    });
    if (close.length >= 3) return pickRandom(close);
  } else if (streak >= 4) {
    const tighter = candidates.filter((b) => {
      const ratio = Math.max(b.userCount, ref.userCount) / Math.max(1, Math.min(b.userCount, ref.userCount));
      return ratio <= 12;
    });
    if (tighter.length >= 4) return pickRandom(tighter);
  }
  return pickRandom(candidates);
}

function remember(b) {
  recent.push(b.setID);
  if (recent.length > 24) recent.shift();
}

function renderCardLeft(b) {
  const lImg = $("qzLeftImg");
  lImg.src = img(b, 4);
  lImg.alt = b.title;
  lImg.onerror = onImgError;
  $("qzLeftTitle").textContent = b.title;
  $("qzLeftMeta").replaceChildren(...metaTags(b));
  $("qzLeftCount").textContent = fmtCount(b.userCount);
  $("qzLeftShare").textContent = fmtShare(b);
  $("qzLeftLink").href = badgeHref(b);
}

function renderCardRight(b) {
  const card = $("qzRight");
  card.classList.remove("is-correct", "is-wrong");
  $("qzRightLabel").textContent = "Your guess";
  const rImg = $("qzRightImg");
  rImg.src = img(b, 4);
  rImg.alt = b.title;
  rImg.onerror = onImgError;
  $("qzRightTitle").textContent = b.title;
  $("qzRightMeta").replaceChildren(...metaTags(b));
  $("qzRightLink").href = badgeHref(b);
  $("qzChoices").classList.remove("hidden");
  $("qzReveal").classList.add("hidden");
}

function animateCount(node, target) {
  cancelAnimationFrame(animFrame);
  if (reducedMotion) {
    node.textContent = fmtCount(target);
    return;
  }
  const start = performance.now();
  const duration = 380;
  const step = (now) => {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    node.textContent = fmtCount(Math.round(target * eased));
    if (t < 1) animFrame = requestAnimationFrame(step);
  };
  animFrame = requestAnimationFrame(step);
}

function startRun() {
  if (pool.length < 2) return;
  streak = 0;
  recent = [];
  $("qzStreak").textContent = "0";
  $("qzOver").classList.add("hidden");
  $("qzArena").classList.remove("hidden");
  left = pickNext(null);
  remember(left);
  right = pickNext(left);
  remember(right);
  renderCardLeft(left);
  renderCardRight(right);
  phase = "playing";
}

function guess(choice) {
  if (phase !== "playing" || !left || !right) return;
  const isRarer = right.userCount < left.userCount;
  const correct = (choice === "rarer" && isRarer) || (choice === "common" && !isRarer);

  const card = $("qzRight");
  const verdict = $("qzVerdict");
  $("qzChoices").classList.add("hidden");
  $("qzReveal").classList.remove("hidden");
  $("qzRightLabel").textContent = isRarer ? "Rarer than reference" : "More common";
  animateCount($("qzRightCount"), right.userCount);
  $("qzRightShare").textContent = fmtShare(right);

  if (correct) {
    streak++;
    $("qzStreak").textContent = String(streak);
    if (streak > best) saveBest(streak);
    card.classList.add("is-correct");
    verdict.textContent = "Correct!";
    verdict.className = "qz-verdict is-ok";
    $("qzNext").textContent = "Next round →";
    phase = "revealed";
  } else {
    card.classList.add("is-wrong");
    verdict.textContent = "Wrong!";
    verdict.className = "qz-verdict is-bad";
    $("qzNext").textContent = "See score →";
    phase = "over-pending";
  }
}

function showGameOver() {
  phase = "over";
  $("qzArena").classList.add("hidden");
  $("qzOver").classList.remove("hidden");
  const isRecord = streak > 0 && streak === best;
  $("qzOverKicker").textContent = isRecord ? "New personal best" : "Run ended";
  $("qzOverKicker").classList.toggle("is-record", isRecord);
  $("qzFinalStreak").textContent = String(streak);
  $("qzOverSub").textContent =
    streak === 0
      ? `Best streak: ${best}. Try another run!`
      : isRecord
        ? `You beat your record! Share your streak with friends.`
        : `Personal best: ${best}.`;

  const pair = $("qzOverPair");
  pair.replaceChildren(
    ...[left, right].map((b) => {
      const a = el("a", "qz-over-badge");
      a.href = badgeHref(b);
      const im = el("img");
      im.src = img(b, 2);
      im.alt = "";
      im.onerror = onImgError;
      const tx = el("div");
      tx.append(el("b", "", b.title), el("span", "", fmtCount(b.userCount)));
      a.append(im, tx);
      return a;
    })
  );
}

function advance() {
  if (phase === "revealed") {
    left = right;
    right = pickNext(left);
    remember(right);
    renderCardLeft(left);
    renderCardRight(right);
    phase = "playing";
  } else if (phase === "over-pending") {
    showGameOver();
  } else if (phase === "over") {
    startRun();
  }
}

$("qzBtnRarer")?.addEventListener("click", () => guess("rarer"));
$("qzBtnCommon")?.addEventListener("click", () => guess("common"));
$("qzNext")?.addEventListener("click", advance);
$("qzRestart")?.addEventListener("click", startRun);

$("qzCopy")?.addEventListener("click", async () => {
  const text = `BadgeStatus Rarity Streak: ${streak} (Best: ${best}) — https://badgestatus.net/quiz/`;
  try {
    await navigator.clipboard.writeText(text);
    showToast("Score copied");
  } catch {
    showToast("Copy failed");
  }
});

for (const chip of document.querySelectorAll("#qzMode .chip")) {
  chip.addEventListener("click", () => {
    mode = chip.dataset.mode === "hard" ? "hard" : "normal";
    for (const c of document.querySelectorAll("#qzMode .chip")) c.classList.toggle("is-active", c === chip);
    startRun();
  });
}

window.addEventListener("keydown", (e) => {
  if (document.querySelector(".nv-pal.is-open")) return;
  if (/input|textarea|select/i.test(document.activeElement?.tagName || "")) return;
  if (phase === "playing") {
    if (e.key === "1" || e.key === "ArrowDown" || e.key.toLowerCase() === "r") {
      e.preventDefault();
      guess("rarer");
    } else if (e.key === "2" || e.key === "ArrowUp" || e.key.toLowerCase() === "m") {
      e.preventDefault();
      guess("common");
    }
  } else if ((e.key === "Enter" || e.key === " ") && (phase === "revealed" || phase === "over-pending" || phase === "over")) {
    e.preventDefault();
    advance();
  }
});

async function init() {
  $("qzBest").textContent = String(best);
  const [data, channel] = await Promise.all([loadBadges(), fetchChannel()]);
  paintLiveIndicators(channel);
  if (data?.syncedAt && $("footerSync")) {
    $("footerSync").textContent = `Updated ${formatDate(data.syncedAt)}`;
  }

  const bySet = new Map();
  for (const b of data.badges || []) {
    if (!b?.setID || isChannelBadge(b.setID)) continue;
    if (typeof b.userCount !== "number" || b.userCount <= 0 || !img(b)) continue;
    const prev = bySet.get(b.setID);
    if (!prev || Number(b.version || 0) > Number(prev.version || 0)) {
      bySet.set(b.setID, b);
    }
  }
  pool = [...bySet.values()];
  $("qzLoading").classList.add("hidden");
  $("qzPool").textContent = `${pool.length.toLocaleString("en-US")} global badges loaded`;

  if (pool.length < 2) {
    $("qzPool").textContent = "Not enough badge owner data available right now.";
    return;
  }
  startRun();
}

init();
