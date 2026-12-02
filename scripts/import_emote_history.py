#!/usr/bin/env python3
"""One-time import: removed Twitch global emotes and real "added" dates from Stream Database (by Ravenbtw),
merged into data/emotes.json. Run by .github/workflows/import-emote-history.yml (manual)."""
import json
import re
import urllib.request
from pathlib import Path

PATH = Path(__file__).resolve().parent.parent / "data" / "emotes.json"
URL = "https://www.streamdatabase.com/twitch/global-emotes"


def main() -> None:
    req = urllib.request.Request(URL, headers={"User-Agent": "Mozilla/5.0 (badgestatus.net emote history import)"})
    html = urllib.request.urlopen(req, timeout=30).read().decode("utf-8")
    m = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', html, re.S)
    if not m:
        raise SystemExit("no __NEXT_DATA__ on the page")
    items = json.loads(m.group(1))["props"]["pageProps"]["twitchGlobalEmotes"]
    doc = json.loads(PATH.read_text(encoding="utf-8"))
    current = {e["id"]: e for e in doc.get("emotes", [])}
    removed = {e["id"]: e for e in doc.get("removed", [])}
    dated = added_removed = 0
    for it in items:
        cur = it.get("current") or {}
        eid, name = str(cur.get("id") or ""), cur.get("name")
        if not eid or not name:
            continue
        hist = it.get("history") or []
        added = next((h.get("timestamp") for h in hist if h.get("type") == "added" and h.get("timestamp")), None)
        last = hist[-1] if hist else {}
        animated = "animated" in (cur.get("format") or [])
        if eid in current:
            if added and not current[eid].get("addedAt"):
                current[eid]["addedAt"] = added
                dated += 1
        elif last.get("type") == "removed" and eid not in removed:
            removed[eid] = {"id": eid, "name": name, "animated": animated, "order": 10_000, "firstSeen": added or last.get("timestamp"),
                            "seed": True, "addedAt": added, "removedAt": last.get("timestamp"), "source": "streamdatabase"}
            added_removed += 1
    doc["removed"] = sorted(removed.values(), key=lambda e: e.get("removedAt") or "", reverse=True)
    doc["historySource"] = {"name": "Stream Database", "by": "Ravenbtw", "url": URL}
    PATH.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"Imported {added_removed} removed emotes, real added dates for {dated} current emotes")


if __name__ == "__main__":
    main()
