// Small visual effects for the site pages: cursor spotlight on cards, sections fading in, live badge marquee on home.
import { el, badgeHref, statusOf } from "./utils.js";

const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const SPOT = ".card, .mini-row, .up-card, .em-tile, .hero, .sched";

// spotlight: the hovered element gets the cursor position as --mx/--my
addEventListener("pointermove", (e) => {
  const t = e.target.closest?.(SPOT);
  if (!t) return;
  const r = t.getBoundingClientRect();
  t.style.setProperty("--mx", `${e.clientX - r.left}px`);
  t.style.setProperty("--my", `${e.clientY - r.top}px`);
}, { passive: true });

function reveal() {
  if (calm || !("IntersectionObserver" in window)) return;
  const nodes = [...document.querySelectorAll("main > .section, main > section:not(.hero):not(.up-tools):not(.em-tools), .home-cols > .section")]
    .filter((n) => n.getBoundingClientRect().top > innerHeight * 0.9);
  const io = new IntersectionObserver((entries) => {
    for (const en of entries) if (en.isIntersecting) { en.target.classList.add("is-in"); io.unobserve(en.target); }
  }, { rootMargin: "0px 0px -8% 0px" });
  for (const n of nodes) { n.classList.add("fx-reveal"); io.observe(n); }
}

function left(ms) {
  const d = ms - Date.now();
  const days = Math.floor(d / 86_400_000), h = Math.floor((d / 3_600_000) % 24), m = Math.floor((d / 60_000) % 60);
  return days ? `${days}d ${h}h` : `${h}h ${m}m`;
}

async function marquee() {
  const hero = document.querySelector("main .hero");
  if (!hero || location.pathname !== "/") return;
  let badges = [];
  try { badges = (await fetch("/data/badges.json").then((r) => r.json())).badges || []; } catch { return; }
  const seen = new Set();
  const live = badges.filter((b) => statusOf(b) === "active" && !seen.has(b.setID) && seen.add(b.setID));
  if (live.length < 3) return;
  const chip = (b) => {
    const a = el("a", "fx-chip");
    a.href = badgeHref(b);
    const i = el("img"); i.src = b.image2x || b.image4x; i.alt = ""; i.width = 30; i.height = 30; i.loading = "lazy";
    const free = b.cost === "free";
    a.append(i, el("b", "", b.title), el("span", free ? "fx-free" : "fx-paid", free ? "Free" : "Paid"), el("small", "", left(Date.parse(b.endAt))));
    return a;
  };
  const wrap = el("section", "fx-marquee");
  wrap.setAttribute("aria-label", "Badges live right now");
  const track = el("div", "fx-track");
  const items = live.map(chip);
  track.append(...items, ...live.map(chip)); // twice, so the loop is seamless
  track.style.setProperty("--fx-dur", `${Math.max(30, live.length * 4)}s`);
  wrap.append(track);
  hero.after(wrap);
}

const start = () => { if (document.documentElement.classList.contains("pro")) return; reveal(); marquee(); }; // pro skin: no extras
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
else start();
