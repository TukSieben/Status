import { $, el, img, onImgError, badgeHref, isFreeBadge, splitBadges, timerSpan, refreshTimers, loadBadges, watchBadges, formatDate, URGENT_MS } from "../lib/utils.js";

const params = new URLSearchParams(location.search);
const EMBED = params.get("embed") === "1";
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

const cfg = {
  theme: ["dark", "transparent", "light"].includes(params.get("theme")) ? params.get("theme") : "dark",
  layout: params.get("layout") === "card" ? "card" : "bar",
  free: params.get("free") === "0" ? "0" : "1",
  limit: [3, 5, 8].includes(Number(params.get("limit"))) ? Number(params.get("limit")) : 5,
};

let allBadges = [];

function pickItems() {
  const { active } = splitBadges(allBadges);
  const filtered = cfg.free === "1" ? active.filter(isFreeBadge) : active;
  return filtered.sort((a, b) => Date.parse(a.endAt) - Date.parse(b.endAt)).slice(0, cfg.limit);
}

function buildWidget() {
  const items = pickItems();
  const box = el("div", `wd-box is-${cfg.theme} is-${cfg.layout}`);

  const brand = el("a", "wd-brand");
  brand.href = "https://badgestatus.net/badges/" + (cfg.free === "1" ? "?free=1" : "");
  brand.target = "_blank";
  brand.rel = "noopener noreferrer";
  const logo = el("img");
  logo.src = "/assets/img/logo.png";
  logo.alt = "";
  brand.append(logo, el("span", "", "badgestatus.net"));

  if (cfg.layout === "card") {
    const head = el("div", "wd-card-head");
    head.append(brand, el("span", "wd-card-sub", cfg.free === "1" ? "Free drops" : "Live drops"));
    box.append(head);
  } else {
    box.append(brand);
  }

  const list = el("div", "wd-items");
  if (!items.length) {
    list.append(el("span", "wd-empty", cfg.free === "1" ? "No active free drops right now" : "No active drops right now"));
  } else {
    for (const b of items) {
      const a = el("a", "wd-item");
      a.href = `https://badgestatus.net${badgeHref(b)}`;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      const im = el("img");
      im.src = img(b, 2);
      im.alt = "";
      im.onerror = onImgError;
      const tx = el("span", "wd-item-tx");
      const endMs = Date.parse(b.endAt);
      tx.append(el("b", "", b.title), timerSpan(endMs, endMs - Date.now() < URGENT_MS ? "is-urgent" : ""));
      a.append(im, tx);
      list.append(a);
    }
  }
  box.append(list);
  return box;
}

function renderWidget() {
  const host = EMBED ? $("wdEmbedRoot") : $("wdLivePreview");
  if (!host) return;
  host.replaceChildren(buildWidget());
  if (!EMBED) {
    const stage = $("wdPreviewStage");
    stage?.classList.toggle("is-checker", cfg.theme === "transparent");
    stage?.classList.toggle("is-light-bg", cfg.theme === "light");
    const w = cfg.layout === "card" ? 360 : cfg.limit <= 3 ? 620 : cfg.limit <= 5 ? 920 : 1280;
    const h = cfg.layout === "card" ? 80 + cfg.limit * 44 : 68;
    const url = `https://badgestatus.net/widget/?embed=1&theme=${cfg.theme}&layout=${cfg.layout}&free=${cfg.free}&limit=${cfg.limit}`;
    $("wdDims").textContent = `Recommended OBS size: ${w} × ${h}`;
    $("wdUrlOut").value = url;
    $("wdIframeOut").value = `<iframe src="${url}" width="${w}" height="${h}" style="border:0;overflow:hidden;background:transparent;" loading="lazy" title="BadgeStatus Live Drops"></iframe>`;
  }
}

async function init() {
  if (!EMBED) {
    import("../lib/background.js?v=34");
    import("../lib/twitch.js").then(({ fetchChannel, paintLiveIndicators }) =>
      fetchChannel().then((ch) => paintLiveIndicators(ch))
    );
    for (const group of document.querySelectorAll(".wd-config .chips")) {
      const key = group.dataset.opt;
      for (const btn of group.querySelectorAll(".chip")) {
        btn.classList.toggle("is-active", String(cfg[key]) === btn.dataset.v);
        btn.addEventListener("click", () => {
          cfg[key] = key === "limit" ? Number(btn.dataset.v) : btn.dataset.v;
          for (const b of group.querySelectorAll(".chip")) b.classList.toggle("is-active", b === btn);
          renderWidget();
        });
      }
    }
    for (const btn of document.querySelectorAll(".wd-copy-btn")) {
      btn.addEventListener("click", async () => {
        const target = $(btn.dataset.copy);
        try {
          await navigator.clipboard.writeText(target.value);
          btn.textContent = "Copied!";
          setTimeout(() => (btn.textContent = btn.dataset.copy === "wdUrlOut" ? "Copy URL" : "Copy HTML"), 1600);
        } catch {}
      });
    }
  }

  const data = await loadBadges();
  allBadges = data.badges;
  if (!EMBED && $("footerSync") && data.syncedAt) {
    $("footerSync").textContent = `Updated ${formatDate(data.syncedAt)}`;
  }
  renderWidget();
  setInterval(refreshTimers, reduced ? 30_000 : 1000);
  watchBadges(
    (next) => {
      allBadges = next.badges;
      if (!EMBED && $("footerSync") && next.syncedAt) {
        $("footerSync").textContent = `Updated ${formatDate(next.syncedAt)}`;
      }
      renderWidget();
    },
    { syncedAt: data.syncedAt }
  );
}

init();
