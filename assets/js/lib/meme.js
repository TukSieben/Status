// Looping meme clip for stream overlays. The 24/7 stream serves /memes/<KEY>.webm from the server
// (YouTube link in .env: MEME_OSRS=…, MEME_GTA6=…, MEME=… for all others). On the website there's no clip → stays hidden.
// URL options: ?meme=0 turns it off · ?meme=preview shows the meme layout with a placeholder (to check it in a browser).

/** Fills `box` with the clip for `key` (falls back to DEFAULT); `onShow(visible)` lets the page make room. */
export function startMeme(box, key, onShow = () => {}) {
  const mode = new URLSearchParams(location.search).get("meme");
  if (!box || mode === "0") return;
  if (mode === "preview") {
    const ph = document.createElement("div");
    ph.style.cssText = "position:absolute;inset:0;display:grid;place-items:center;text-align:center;background:repeating-linear-gradient(135deg,#141518 0 22px,#18191d 22px 44px);color:#8a857a;font:600 30px/1.4 system-ui,sans-serif";
    ph.innerHTML = `<div>Meme preview<br><span style="font-size:20px;opacity:.8">the clip from MEME_${String(key || "").toUpperCase()} plays here · 1536 × 864</span></div>`;
    box.replaceChildren(ph);
    box.hidden = false;
    onShow(true);
    return;
  }
  const keys = [...new Set([String(key || "").toUpperCase(), "DEFAULT"].filter(Boolean))];
  let i = 0;
  let objectUrl = "";
  let reqId = 0;
  const revoke = () => {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = "";
    }
  };
  const show = (on) => {
    box.hidden = !on;
    onShow(on);
  };
  const showPlaceholder = () => {
    revoke();
    const ph = document.createElement("div");
    ph.style.cssText = "width:100%;height:100%;background:#000";
    box.replaceChildren(ph);
    show(true);
  };
  const showVideo = (blob) => {
    revoke();
    objectUrl = URL.createObjectURL(blob);
    const video = document.createElement("video");
    video.loop = true;
    video.playsInline = true;
    video.preload = "auto";
    video.src = objectUrl;
    box.replaceChildren(video);
    video.addEventListener("loadeddata", () => {
      show(true);
      video.play().catch(() => {
        video.muted = true; // stream without page sound: play silently instead of not at all
        video.play().catch(() => {});
      });
    }, { once: true });
    video.addEventListener("error", () => {
      revoke();
      i++;
      load();
    }, { once: true });
    video.load();
  };
  const load = async () => {
    const id = ++reqId;
    if (i >= keys.length) {
      revoke();
      box.replaceChildren();
      return show(false);
    }
    const url = `/memes/${encodeURIComponent(keys[i])}.webm?t=${Date.now()}`;
    try {
      const res = await fetch(url, { cache: "no-store" });
      if (id !== reqId) return;
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (!res.ok || ct.includes("text/html")) {
        i++;
        return load();
      }
      const lenHeader = res.headers.get("content-length");
      const blob = await res.blob();
      if (id !== reqId) return;
      const size = lenHeader ? Number(lenHeader) || blob.size : blob.size;
      // stream.js serves a tiny black placeholder (blank.webm, ~627 B) and composites the real clip in ffmpeg:
      // render a static black div instead of a looping <video> so Chromium doesn't repaint continuously.
      if (size <= 8192) showPlaceholder();
      else showVideo(blob);
    } catch {
      if (id !== reqId) return;
      i++;
      load();
    }
  };
  // the stream tells us when a link in .env changed
  addEventListener("memeupdate", () => {
    i = 0;
    load();
  });
  load();
}
