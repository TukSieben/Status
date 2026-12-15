// Global emotes: every Twitch global emote as a grid, click to copy its name. Data: data/emotes.json (sync_badges.py)
// plus data/special-emotes.json: emotes viewers can earn (Legendary, Piñata, event, Hype Train), also kept by the sync.
import "../lib/background.js?v=34";
import { $, el, formatDate } from "../lib/utils.js";
import { paintLiveIndicators, fetchChannel } from "../lib/twitch.js";

const DAY = 86_400_000;
/** tag text per kind of special emote (filter chips use the same keys) */
const KIND_TAG = { legendary: (e) => (e.rarity || "Legendary").toUpperCase(), pinata: () => "PIÑATA", hype: () => "HYPE TRAIN", event: () => "EVENT" };
const NEW_DAYS = 14;
const state = { emotes: [], removed: [], kind: "all", sort: "new", q: "" };

const url = (id, still = false) => `https://static-cdn.jtvnw.net/emoticons/v2/${id}/${still ? "static" : "default"}/dark/3.0`;
const addedMs = (e) => (e.addedAt ? Date.parse(e.addedAt) : !e.seed ? Date.parse(e.firstSeen) : NaN);
const isNew = (e) => !e.removedAt && Date.now() - addedMs(e) < NEW_DAYS * DAY;
const day = (iso) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

function toast(text) {
  const t = $("emToast");
  t.textContent = text;
  t.classList.add("is-on");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove("is-on"), 1400);
}

async function copy(name, tile) {
  try {
    await navigator.clipboard.writeText(name);
  } catch {
    const ta = Object.assign(document.createElement("textarea"), { value: name });
    document.body.append(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  tile.classList.remove("is-copied");
  void tile.offsetWidth; // restart the little pop
  tile.classList.add("is-copied");
  toast(`Copied ${name}`);
}

function tile(e) {
  const t = el("button", "em-tile");
  t.type = "button";
  t.title = `${e.name} — click to copy`;
  if (e.removedAt) t.classList.add("is-removed");
  const pic = el("span", "em-pic");
  const i = el("img");
  i.src = url(e.id);
  i.alt = e.name;
  i.loading = "lazy";
  i.decoding = "async";
  i.width = 112;
  i.height = 112;
  i.addEventListener("error", () => { if (!i.dataset.f) { i.dataset.f = 1; i.src = url(e.id, true).replace("/3.0", "/2.0"); } });
  pic.append(i);
  const name = el("span", "em-name", e.name);
  const tags = el("span", "em-tags");
  if (e.kind) tags.append(el("span", `em-tag is-${e.kind}${e.rarity ? ` is-r-${e.rarity.toLowerCase()}` : ""}`, KIND_TAG[e.kind](e)));
  if (e.animated && !e.kind) tags.append(el("span", "em-tag is-gif", "GIF"));
  if (isNew(e)) tags.append(el("span", "em-tag is-new", "NEW"));
  const added = addedMs(e);
  const meta = el("span", "em-meta", e.removedAt ? `Removed ${day(e.removedAt)}` : e.kind ? e.label : Number.isNaN(added) ? "" : `Added ${day(new Date(added).toISOString())}`);
  if (e.how) t.title = `${e.name} — ${e.how} — click to copy`;
  if (e.removedAt && !Number.isNaN(added)) t.title = `${e.name} — added ${day(new Date(added).toISOString())}, removed ${day(e.removedAt)} — click to copy`;
  t.append(tags, pic, name, meta);
  t.addEventListener("click", () => copy(e.name, t));
  return t;
}

function render() {
  const q = state.q.trim().toLowerCase();
  const base = state.kind === "removed" ? state.removed : state.emotes;
  let list = base.filter((e) =>
    (state.kind === "animated" ? e.animated : state.kind === "static" ? !e.animated : KIND_TAG[state.kind] ? e.kind === state.kind : true) &&
    (!q || e.name.toLowerCase().includes(q) || (e.group || "").toLowerCase().includes(q)));
  // newest: brand-new emotes (exact time) first, then Twitch's own order (it lists the newest first)
  // removed tab: by removal date; otherwise by the real added date, emotes without one after them in Twitch's order
  const key = (e) => (state.kind === "removed" ? Date.parse(e.removedAt || "") : addedMs(e));
  const newest = (a, b) => {
    const ka = key(a), kb = key(b);
    if (Number.isNaN(ka) !== Number.isNaN(kb)) return Number.isNaN(ka) ? 1 : -1;
    return (Number.isNaN(ka) ? 0 : kb - ka) || (a.order - b.order);
  };
  if (state.sort === "az") list = [...list].sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
  else if (state.sort === "old") list = [...list].sort(newest).reverse();
  else list = [...list].sort(newest);
  $("emGrid").replaceChildren(...list.map(tile));
  const empty = $("emEmpty");
  empty.classList.toggle("hidden", list.length > 0);
  empty.textContent = base.length ? "No emote matches." : state.kind === "removed" ? "No removed emotes yet — they show up here once Twitch takes one away." : "The emote list is being built, check back in a few minutes.";
}

function stats(doc) {
  const box = $("emStats");
  const stat = (n, label) => { const s = el("div", "em-stat"); s.append(el("b", "", String(n)), el("span", "", label)); return s; };
  const fresh = state.emotes.filter((e) => Date.now() - addedMs(e) < 30 * DAY).length;
  box.replaceChildren(
    stat(state.emotes.filter((e) => !e.kind).length, "global emotes"),
    stat(state.emotes.filter((e) => e.kind).length, "to earn"),
    stat(state.emotes.filter((e) => e.animated).length, "animated"),
    stat(fresh, "new in 30 days"),
    stat(state.removed.length, "removed"),
  );
  if (doc.syncedAt) $("footerSync").textContent = `Updated ${formatDate(doc.syncedAt)}`;
  const src = doc.historySource;
  if (src?.url) {
    const p = el("p", "em-credit");
    const a = el("a", "", src.name);
    a.href = src.url; a.target = "_blank"; a.rel = "noopener noreferrer";
    p.append("Older history (removed emotes, added dates) from ", a, src.by ? ` by ${src.by}` : "", ". Thanks!");
    box.after(p);
  }
}

function chipGroup(id, key, after = render) {
  $(id).addEventListener("click", (ev) => {
    const b = ev.target.closest("button[data-v]");
    if (!b) return;
    for (const x of $(id).querySelectorAll("button")) x.classList.toggle("is-active", x === b);
    state[key] = b.dataset.v;
    after();
  });
}

chipGroup("emKind", "kind");
chipGroup("emSort", "sort");
chipGroup("emBg", "bg", () => $("emGrid").classList.toggle("is-light", state.bg === "light"));
let timer;
$("emSearch").addEventListener("input", (ev) => {
  clearTimeout(timer);
  timer = setTimeout(() => { state.q = ev.target.value; render(); }, 120);
});

const getJson = (u) => fetch(u, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));

/** special emotes -> grid entries: group label, how to get it, rarity, and a date (the group's start, or the exact
    time the sync first saw an emote that joined a known set later) */
function specials(doc, globalIds) {
  const groups = new Map((doc.groups || []).map((g) => [g.key, g]));
  const since = (s) => (!s ? null : s.length === 7 ? `${s}-01T00:00:00Z` : `${s}T00:00:00Z`);
  return (doc.emotes || []).filter((e) => !globalIds.has(e.id)).map((e) => {
    const g = groups.get(e.group) || { kind: "event", title: "Special", how: "" };
    const rarity = g.kind === "legendary" ? (e.name.match(/(Uncommon|Rare|Epic|Divine)$/) || [])[1] || "" : "";
    const label = g.kind === "legendary" ? `Legendary · ${rarity || "?"}` : g.kind === "pinata" ? ((g.notes || {})[e.name] ? "Piñata · 24h" : "Piñata") : g.kind === "hype" ? `Hype Train · ${g.title}` : g.title;
    return {
      ...e, kind: g.kind, group: g.title, rarity, label, order: -1,
      how: (g.notes || {})[e.name] || g.how || "",
      addedAt: e.seed === false ? e.firstSeen : since(g.since),
      removedAt: e.goneAt || undefined,
    };
  });
}

Promise.all([getJson("/data/emotes.json"), getJson("/data/special-emotes.json")])
  .then(([doc, special]) => {
    const extra = specials(special, new Set((doc.emotes || []).map((e) => e.id)));
    state.emotes = [...extra.filter((e) => !e.removedAt), ...(doc.emotes || [])];
    state.removed = [...(doc.removed || []), ...extra.filter((e) => e.removedAt)];
    stats(doc);
    render();
  });
fetchChannel().then(paintLiveIndicators).catch(() => {});
