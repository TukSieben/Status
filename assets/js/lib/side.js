// Sidebar tabs, drawn before the page shows (a plain script right after <body>), so switching pages never jumps.
// nav.js adds the counts, the next drop, the live dot and the ☰ button later.
(function () {
  if (document.querySelector(".pro-side")) return;
  var root = document.documentElement;
  var path = location.pathname.replace(/index\.html$/, "");
  var ICON = {
    home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z",
    badge: "M12 2l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 15.3 6.8 18.1l1-5.8L3.5 8.2l5.9-.9z",
    archive: "M3 4h18v4H3zM5 10h14v10H5zM9 13h6",
    updates: "M12 8v5l3 2M21 12a9 9 0 1 1-3-6.7M21 4v5h-5",
    compare: "M8 3v18M16 3v18M3 8h5M16 16h5",
    showcase: "M4 5h16v12H4zM8 21h8M12 17v4",
    rarity: "M6.5 4h11l3.5 5-9 11L3 9zM3 9h18M10 4l-1 5 3 11 3-11-1-5",
    emote: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.5 14.5s1.3 2 3.5 2 3.5-2 3.5-2M9 9.5h.01M15 9.5h.01",
    schedule: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
    quiz: "M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3",
    faq: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.5a2.5 2.5 0 1 1 3.8 2.1c-.8.5-1.3 1-1.3 1.9M12 17h.01",
    widget: "M3 4h18v7H3zM3 15h8v5H3zM15 15h6v5h-6z",
  };
  var BRAND = {
    twitch: "M4.3 3 3 6.4v13.1h4.4V22h2.5l2.4-2.5h3.6l4.8-4.8V3H4.3zm14.9 10.9-2.8 2.8h-4.4l-2.4 2.4v-2.4H5.9V4.6h13.3v9.3zM16.4 7.1h-1.6v4.8h1.6V7.1zm-4.4 0h-1.6v4.8H12V7.1z",
    discord: "M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.6 1.3a18.3 18.3 0 0 0-5.5 0L8.7 3a19.7 19.7 0 0 0-4.9 1.5C.6 9.1-.3 13.6.1 18.1a19.9 19.9 0 0 0 6 3l1.3-2a13 13 0 0 1-1.9-.9l.4-.3a14.2 14.2 0 0 0 12.1 0l.4.3a12.3 12.3 0 0 1-1.9.9l1.2 2a19.8 19.8 0 0 0 6-3c.5-5.2-.8-9.7-3.4-13.7zM8 15.3c-1.2 0-2.2-1.1-2.2-2.4S6.8 10.5 8 10.5s2.2 1.1 2.2 2.4-1 2.4-2.2 2.4zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4z",
    x: "M18.2 2.3h3.3l-7.2 8.3 8.5 11.2h-6.7l-5.2-6.8-6 6.8H1.7l7.7-8.8L1.3 2.3h6.8l4.7 6.2zm-1.1 17.5h1.8L7.1 4.1h-2z",
  };
  var on = function () {
    for (var i = 0; i < arguments.length; i++) if (path.indexOf(arguments[i]) === 0) return true;
    return false;
  };
  var svg = function (d, fill) {
    return '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"' + (fill ? ' class="is-fill"' : "") + '><path d="' + d + '"/></svg>';
  };
  var tab = function (label, href, ic, active) {
    return '<a class="pro-side-tab' + (active ? ' is-active" aria-current="page' : "") + '" href="' + href + '" data-count="' + href + '">' +
      svg(ICON[ic]) + "<span>" + label + "</span></a>";
  };
  var ext = function (label, href, ic, extra) {
    return '<a class="pro-side-tab is-ext" href="' + href + '" target="_blank" rel="noopener noreferrer"' + (extra || "") + ">" +
      svg(BRAND[ic], true) + "<span>" + label + "</span>" + (ic === "twitch" ? '<span class="pro-side-dot"></span>' : "") + "</a>";
  };
  var label = function (t) { return '<div class="pro-side-label">' + t + "</div>"; };

  var side = document.createElement("aside");
  side.className = "pro-side";
  side.setAttribute("aria-label", "Pages");
  side.innerHTML =
    '<nav class="pro-side-nav">' +
    tab("Home", "/", "home", path === "/") +
    tab("Schedule", "/#schedule", "schedule", false) +
    label("Badges") +
    tab("All badges", "/badges/", "badge", on("/badges/", "/badge/", "/c/")) +
    tab("Archive", "/archive/", "archive", on("/archive/")) +
    tab("Rarity", "/rarity/", "rarity", on("/rarity/")) +
    tab("Compare", "/compare/", "compare", on("/compare/")) +
    tab("Showcase", "/showcase/", "showcase", on("/showcase/")) +
    tab("Rarity Quiz", "/quiz/", "quiz", on("/quiz/")) +
    label("Twitch") +
    tab("Emotes", "/emotes/", "emote", on("/emotes/")) +
    tab("Updates", "/updates/", "updates", on("/updates/")) +
    tab("FAQ & Guide", "/faq/", "faq", on("/faq/")) +
    tab("OBS Widget", "/widget/", "widget", on("/widget/")) +
    label("Community") +
    ext("Our stream", "https://www.twitch.tv/badgestatus", "twitch", " data-live-indicator") +
    ext("Discord", "https://discord.com/invite/YWjK79aR9g", "discord") +
    ext("X / Twitter", "https://x.com/badgestatus_", "x") +
    "</nav>" +
    '<a class="pro-side-next hidden"></a>' +
    '<p class="pro-side-note">Fan project, not affiliated with Twitch.</p>';
  // The top bar too, finished before the first paint (nav.js only wires it up later); the static <header> in the
  // page stays as the no-JS fallback and is hidden by pro.css (html.has-side).
  var TWITCH = "https://www.twitch.tv/badgestatus";
  var mac = /Mac/.test(navigator.platform || "");
  var bar = document.createElement("header");
  bar.className = "nav nv";
  bar.setAttribute("data-pre", "1");
  bar.innerHTML =
    '<div class="nv-bar wrap"><div class="nv-shell">' +
    '<button type="button" class="nv-icon nv-side-btn" aria-label="Show or hide the menu"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>' +
    '<a class="nv-brand" href="/"><img src="/assets/img/logo.png" alt="" width="24" height="24"><span>BadgeStatus</span></a>' +
    '<div class="nv-right">' +
    '<button type="button" class="nv-search"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M10 3a7 7 0 1 0 4.4 12.4L20 21l1-1-5.6-5.6A7 7 0 0 0 10 3z"/></svg>' +
    '<span class="nv-search-text">Search badges, games, @user\u2026</span><kbd>' + (mac ? "\u2318K" : "Ctrl K") + "</kbd></button>" +
    '<a class="nv-live" href="' + TWITCH + '" target="_blank" rel="noopener noreferrer" data-live-indicator><span class="nv-live-dot"></span><span class="nv-live-label">Stream</span></a>' +
    '<button type="button" class="nv-icon nv-menu-btn" aria-label="Menu"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>' +
    "</div></div><span class=\"nv-progress\"></span></div>";

  // Start loading the shared scripts and the badge data right away instead of one after another
  // (keep these versions in step with background.js / nav.js imports).
  var MODS = ["background.js?v=34", "nav.js?v=10", "softnav.js?v=4", "utils.js", "fx.js?v=3", "seasonal.js?v=1", "twitch.js"];
  for (var m = 0; m < MODS.length; m++) {
    var l = document.createElement("link");
    l.rel = "modulepreload";
    l.href = "/assets/js/lib/" + MODS[m];
    document.head.appendChild(l);
  }
  try {
    if (window.fetch && !window.__bsSnap) {
      window.__bsSnap = fetch("/data/badges.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : Promise.reject(new Error(String(r.status))); });
      window.__bsSnap.catch(function () { window.__bsSnap = null; });
    }
  } catch (e) {}

  var shade = document.createElement("div");
  shade.className = "pro-side-shade";
  document.body.insertBefore(shade, document.body.firstChild);
  document.body.insertBefore(side, document.body.firstChild);
  document.body.insertBefore(bar, document.body.firstChild);
  root.classList.add("has-side");
  try { if (localStorage.getItem("bs-side") === "closed") root.classList.add("side-closed"); } catch (e) {}
})();
