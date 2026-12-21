// Personal watchlist stored locally in the browser (no login, no server).
const KEY = "bs-saved";

export function getSaved() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "[]");
    return new Set(Array.isArray(raw) ? raw.filter((x) => typeof x === "string" && x) : []);
  } catch {
    return new Set();
  }
}

function writeSaved(set) {
  try {
    localStorage.setItem(KEY, JSON.stringify([...set]));
  } catch {}
}

export function isSaved(setID) {
  return Boolean(setID) && getSaved().has(setID);
}

/** Toggle saved state for a badge setID. Returns true if now saved. */
export function toggleSaved(setID) {
  if (!setID) return false;
  const set = getSaved();
  const next = !set.has(setID);
  if (next) set.add(setID);
  else set.delete(setID);
  writeSaved(set);
  return next;
}

export function savedCount() {
  return getSaved().size;
}
