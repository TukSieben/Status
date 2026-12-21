import "../lib/background.js?v=34";
import { $, loadBadges, formatDate } from "../lib/utils.js";
import { fetchChannel, paintLiveIndicators } from "../lib/twitch.js";

const search = $("faqSearch");
const items = [...document.querySelectorAll(".faq-item")];
const empty = $("faqEmpty");

if (search) {
  search.addEventListener("input", () => {
    const q = search.value.trim().toLowerCase();
    let shown = 0;
    for (const item of items) {
      const hit = !q || item.textContent.toLowerCase().includes(q);
      item.classList.toggle("hidden", !hit);
      if (hit) {
        if (q) item.open = true;
        shown++;
      }
    }
    empty?.classList.toggle("hidden", shown > 0);
  });
}

async function init() {
  const [data, channel] = await Promise.all([loadBadges(), fetchChannel()]);
  if (data?.syncedAt && $("footerSync")) {
    $("footerSync").textContent = `Updated ${formatDate(data.syncedAt)}`;
  }
  paintLiveIndicators(channel);
}

init();
