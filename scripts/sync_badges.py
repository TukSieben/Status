"""Sync Twitch global badges, owner counts, and live event drop schedules.

Fetches:
1. Official global badges from Twitch GQL.
2. Public badge owner counts/percentages from PotatBotat.
3. Active and upcoming drop schedules + objectives from StreamDatabase & CatQuery.

Outputs `data/badges.json` and `data/changelog.json`.
"""

from __future__ import annotations

import json
import re
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from email.utils import format_datetime
from pathlib import Path
from typing import Any

GQL_URL = "https://gql.twitch.tv/gql"
TWITCH_WEB_CLIENT_ID = "kimne78kx3ncx6brgo4mv6wki5h1ko"
POTAT_BADGES_URL = "https://api.potat.app/twitch/badges"
CATQUERY_EVENTS_URL = "https://api.catquery.com/eventBadges"
SDB_BADGES_URL = "https://streamdatabase.com/twitch/global-badges"
SDB_EVENTS_URL = "https://streamdatabase.com/events"

GQL_QUERY = """
query GlobalBadges {
  badges {
    setID
    version
    title
    description
    image1x: imageURL(size: NORMAL)
    image2x: imageURL(size: DOUBLE)
    image4x: imageURL(size: QUADRUPLE)
    clickAction
    clickURL
  }
}
"""

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
BADGES_PATH = DATA_DIR / "badges.json"
CHANGELOG_PATH = DATA_DIR / "changelog.json"
DROPS_ICS_PATH = DATA_DIR / "drops.ics"
FEED_XML_PATH = DATA_DIR / "feed.xml"
EMOTES_PATH = DATA_DIR / "emotes.json"
PRICES_PATH = DATA_DIR / "prices.json"
COLLECTION_TEMPLATE = ROOT_DIR / "collection" / "index.html"
COLLECTIONS_DIR = ROOT_DIR / "c"
OG_DIR = ROOT_DIR / "assets" / "og"
OG_MANIFEST = OG_DIR / ".manifest.json"

ROLE_SET_IDS = {
    "admin",
    "ambassador",
    "artist-badge",
    "bot-badge",
    "broadcaster",
    "global_mod",
    "lead_moderator",
    "moderator",
    "no_audio",
    "no_video",
    "partner",
    "staff",
    "twitchbot",
    "vip",
}

ALWAYS_AVAILABLE_IDS = {
    "anonymous-cheerer",
    "bits",
    "bits-leader",
    "clips-leader",
    "founder",
    "hype-train",
    "mod-founder",
    "no_audio",
    "no_video",
    "predictions",
    "premium",
    "social-sharing",
    "sub-gift-leader",
    "sub-gifter",
    "subscriber",
    "turbo",
}

PLATFORM_SET_IDS = ALWAYS_AVAILABLE_IDS | {"glitchcon2020"}

PAID_PLATFORM_IDS = {
    "anonymous-cheerer",
    "bits",
    "bits-leader",
    "founder",
    "hype-train",
    "mod-founder",
    "premium",
    "sub-gift-leader",
    "sub-gifter",
    "subscriber",
    "turbo",
}

PAID_RE = re.compile(
    r"\b(sub|subbed|subbing|subscribe|subscribed|subscribing|gift|gifted|gifting|"
    r"bits|cheer|cheered|cheering|support|supported|supporting|purchas\w*|turbo|tier)\b",
    re.IGNORECASE,
)
WATCH_RE = re.compile(
    r"\b(watch|watched|watching|view|viewed|viewing|tuned in|drop|drops|livestream|premiere)\b",
    re.IGNORECASE,
)
ACTION_RE = re.compile(
    r"\b(clip|clipped|clipping|chat|chatted|chatting|vote|voted|voting|"
    r"quest|campaign|creator|raid|share|shared|sharing)\b",
    re.IGNORECASE,
)
YEAR_RE = re.compile(r"\b(20\d{2})\b")


def classify_badge(badge: dict[str, Any]) -> str:
    """Assign a display category based on official Twitch metadata."""
    sid = (badge.get("setID") or "").lower()
    desc = (badge.get("description") or "").strip()
    click_url = badge.get("clickURL") or ""

    if sid in ROLE_SET_IDS or "twitch staff" in desc.lower():
        return "Role"
    if sid in PLATFORM_SET_IDS:
        return "Platform"
    if PAID_RE.search(desc):
        return "Paid / Sub"
    if WATCH_RE.search(desc):
        return "Free / Watch"
    if ACTION_RE.search(desc):
        return "Action"
    if "/directory/game/" in click_url:
        return "Legacy"
    return "Event"


def classify_cost(badge: dict[str, Any], category: str) -> str:
    """Determine cost classification: 'free', 'paid', or 'role'."""
    sid = (badge.get("setID") or "").lower()
    desc = (badge.get("description") or "").strip()
    click_action = (badge.get("clickAction") or "").upper()

    if category == "Role":
        return "role"
    if (
        sid in PAID_PLATFORM_IDS
        or category == "Paid / Sub"
        or click_action in {"SUBSCRIBE", "GET_TURBO"}
        or PAID_RE.search(desc)
    ):
        return "paid"
    return "free"


def extract_year(badge: dict[str, Any]) -> int | None:
    """Extract an explicit 20xx year from title, setID, or description if present."""
    haystack = " ".join(
        filter(None, [badge.get("title"), badge.get("setID"), badge.get("description")])
    )
    years = [int(y) for y in YEAR_RE.findall(haystack) if 2010 <= int(y) <= 2035]
    return max(years) if years else None


def badge_key(badge: dict[str, Any]) -> str:
    """Return unique composite key for a badge version."""
    return f"{badge['setID']}::{badge['version']}"


def normalize_iso(date_str: str | None, time_str: str | None, default_time: str) -> str | None:
    """Combine YYYY-MM-DD and HH:MM[:SS.sss] into UTC ISO-8601 string."""
    if not date_str:
        return None
    t = (time_str or default_time).strip()
    if re.fullmatch(r"\d{2}:\d{2}", t):
        t = f"{t}:00"
    if not t.endswith("Z"):
        t = f"{t}Z"
    try:
        dt = datetime.fromisoformat(f"{date_str}T{t}".replace("Z", "+00:00"))
        return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    except ValueError:
        return None


def format_minutes(minutes: int) -> str:
    """Format watch duration nicely (e.g. 90 -> '1h 30m')."""
    if minutes >= 60:
        h, m = divmod(minutes, 60)
        return f"{h}h {m}m" if m else f"{h}h"
    return f"{minutes}m"


ANY_CATEGORY = "Any"  # game value for badges you can earn in every category


def format_objective(av: dict[str, Any], event_title: str | None) -> tuple[str | None, str | None]:
    """Build clean human-readable unlock objective and category/game string."""
    cats = list(
        dict.fromkeys(
            c.get("game", {}).get("name")
            for c in (av.get("categories") or [])
            if isinstance(c, dict) and isinstance(c.get("game"), dict) and c["game"].get("name")
        )
    )
    if len(cats) > 2:
        game_name = f"{cats[0]}, {cats[1]} (+{len(cats) - 2} categories)"
    elif cats:
        game_name = ", ".join(cats)
    elif av.get("scope") == "global" and not av.get("channels") and not av.get("channel_count"):
        # no category and no channel list: earnable anywhere ("Bonus Round Gifter Badges" is a campaign, not a category)
        game_name = ANY_CATEGORY
    else:
        game_name = event_title

    parts: list[str] = []
    for group in av.get("objectives") or []:
        if not isinstance(group, list):
            continue
        group_parts: list[str] = []
        for obj in group:
            if not isinstance(obj, dict):
                continue
            otype = obj.get("type")
            if otype == "twitch_watch":
                mins = obj.get("minutes")
                days = obj.get("days")
                if isinstance(mins, int) and mins > 0:
                    group_parts.append(f"Watch {format_minutes(mins)}")
                elif isinstance(days, int) and days > 0:
                    group_parts.append(f"Watch {days} day(s)")
                else:
                    group_parts.append("Watch stream")
            elif otype == "twitch_subscription":
                tier = obj.get("tier") or 1
                amt = obj.get("amount") or 1
                group_parts.append(
                    f"Subscribe (Tier {tier})" if amt == 1 else f"{amt}x Tier {tier} Subs"
                )
            elif otype == "twitch_gift_subscription":
                tier = obj.get("tier") or 1
                amt = obj.get("amount") or 1
                group_parts.append(
                    f"Gift {amt} Tier {tier} Sub" if amt == 1 else f"Gift {amt} Tier {tier} Subs"
                )
            elif otype == "twitch_bits":
                amt = obj.get("amount")
                group_parts.append(f"Cheer {amt} Bits" if amt else "Cheer Bits")
            elif otype == "twitch_clip":
                group_parts.append("Create or share a Clip")
        if group_parts:
            joined = " or ".join(dict.fromkeys(group_parts))
            if joined not in parts:
                parts.append(joined)

    objective = " & ".join(parts) if parts else None
    if objective and game_name == ANY_CATEGORY:
        objective = f"{objective} in any category"
    elif objective and game_name:
        objective = f"{objective} in {game_name}"
    ch_count = av.get("channel_count")
    if objective and isinstance(ch_count, int) and ch_count > 0:
        objective = f"{objective} ({ch_count} eligible channels)"
    return objective, game_name


LOGIN_RE = re.compile(r"^[a-z0-9_]{2,25}$")


SKIP_KEYS = {"categories", "game", "objectives", "submitted_by", "submitter", "author", "created_by", "user", "votes", "likes"}


def extract_channels(av: dict[str, Any]) -> list[dict[str, str]]:
    """Find the channels a badge is restricted to (if any) in a StreamDatabase availability block.

    StreamDatabase nests channel objects in different shapes, so walk the structure and pick up
    every dict that carries a Twitch login. Categories, objectives and the person who submitted
    the entry are skipped. Returns [] for badges that can be earned on any channel.
    """
    count = av.get("channel_count")
    if not isinstance(count, int) or count <= 0:
        return []
    found: dict[str, dict[str, str]] = {}

    def walk(node: Any, key: str = "", skip: frozenset[str] = frozenset(SKIP_KEYS)) -> None:
        if key in skip:
            return
        if isinstance(node, dict):
            login = node.get("login") or node.get("user_login") or node.get("broadcaster_login")
            if isinstance(login, str) and LOGIN_RE.match(login.lower()):
                login = login.lower()
                found.setdefault(
                    login,
                    {
                        "login": login,
                        "displayName": str(node.get("display_name") or node.get("displayName") or login),
                        "avatar": str(
                            node.get("profile_image_url") or node.get("profileImageURL") or node.get("avatar") or ""
                        ),
                    },
                )
            for k, v in node.items():
                walk(v, k, skip)
        elif isinstance(node, list):
            for v in node:
                walk(v, key, skip)

    # Inside an explicit channel list, entries look like {"user": {"login": ...}} — allow "user" there
    in_list = frozenset(SKIP_KEYS - {"user"})
    preferred = [k for k in ("channels", "twitch_channels", "allowed_channels") if k in av]
    for k in preferred:
        walk(av[k], "", in_list)
    if not found:
        walk(av)
    return list(found.values())[:count]


def fetch_badge_channels(set_id: str, version: str, count: int) -> list[dict[str, str]]:
    """Read the eligible channels from a badge's StreamDatabase page."""
    url = f"https://streamdatabase.com/twitch/global-badges/{set_id}/{version}"
    try:
        props = fetch_next_page_props(url, timeout=20)
    except Exception as exc:
        print(f"Warning: could not load channels for {set_id}: {exc}")
        return []
    blocks: list[dict[str, Any]] = []

    def collect(node: Any) -> None:
        if isinstance(node, dict):
            if "channel_count" in node or isinstance(node.get("channels"), list):
                blocks.append(node)
            for v in node.values():
                collect(v)
        elif isinstance(node, list):
            for v in node:
                collect(v)

    collect(props)
    for block in blocks:
        block = {**block, "channel_count": block.get("channel_count") or count}
        found = extract_channels(block)
        if found:
            return found
    return []


def fetch_json(url: str, data: bytes | None = None, headers: dict[str, str] | None = None, timeout: int = 20) -> Any:
    """Perform HTTP request and decode JSON response."""
    req = urllib.request.Request(
        url,
        data=data,
        headers=headers or {"User-Agent": "Mozilla/5.0 (compatible; badgestatus-sync/1.0)"},
        method="POST" if data is not None else "GET",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def fetch_next_page_props(url: str, timeout: int = 22) -> dict[str, Any]:
    """Extract Next.js __NEXT_DATA__ pageProps from StreamDatabase SSR pages."""
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"},
    )
    html = urllib.request.urlopen(req, timeout=timeout).read().decode("utf-8", "ignore")
    m = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', html)
    if not m:
        return {}
    return json.loads(m.group(1)).get("props", {}).get("pageProps", {})


def fetch_live_badges() -> list[dict[str, Any]]:
    """Query Twitch GQL for the current global badge list."""
    payload = json.dumps({"query": GQL_QUERY}).encode("utf-8")
    data = fetch_json(
        GQL_URL,
        data=payload,
        headers={
            "Client-ID": TWITCH_WEB_CLIENT_ID,
            "Content-Type": "application/json",
            "User-Agent": "badgestatus-sync/1.0",
        },
        timeout=30,
    )
    raw_badges = data.get("data", {}).get("badges")
    if not isinstance(raw_badges, list) or not raw_badges:
        raise RuntimeError(f"Unexpected Twitch GQL response: {data}")
    return raw_badges


def fetch_user_counts() -> dict[str, tuple[int, float]]:
    """Fetch public Twitch badge ownership counts from PotatBotat API."""
    counts: dict[str, tuple[int, float]] = {}
    try:
        payload = fetch_json(POTAT_BADGES_URL, timeout=20)
        for item in payload.get("data", []):
            key = f"{item['badge']}::{item['version']}"
            uc = item.get("user_count")
            pct = item.get("percentage")
            if isinstance(uc, int):
                counts[key] = (uc, round(float(pct), 4) if pct is not None else 0.0)
    except Exception as exc:
        print(f"Warning: PotatBotat fetch failed: {exc}")
    return counts


def fetch_event_schedules() -> dict[str, dict[str, Any]]:
    """Collect active/upcoming badge schedule windows and objectives by setID."""
    schedules: dict[str, dict[str, Any]] = {}

    # 1. CatQuery (fast JSON fallback/baseline)
    try:
        cat_data = fetch_json(CATQUERY_EVENTS_URL, timeout=12)
        for b in cat_data.get("badges", []):
            sid = b.get("id")
            if not sid:
                continue
            schedules[sid] = {
                "startAt": b.get("startAt"),
                "endAt": b.get("endAt"),
                "cost": "free" if b.get("free") else "paid",
                "eventName": None,
                "objective": None,
                "game": None,
            }
    except Exception as exc:
        print(f"Warning: CatQuery fetch failed: {exc}")

    # 2. StreamDatabase global-badges SSR (authoritative start/end & cost)
    try:
        gb_props = fetch_next_page_props(SDB_BADGES_URL, timeout=25)
        for item in gb_props.get("initialTwitchGlobalBadges", []):
            sid = item.get("current", {}).get("set_id")
            if not sid:
                continue
            start_at = normalize_iso(item.get("start_at_date"), item.get("start_at_time"), "00:00:00")
            end_at = normalize_iso(item.get("end_at_date"), item.get("end_at_time"), "23:59:59")
            cost_val = item.get("cost")
            entry = schedules.setdefault(sid, {})
            if start_at:
                entry["startAt"] = start_at
            if end_at:
                entry["endAt"] = end_at
            if cost_val in {"free", "paid"}:
                entry["cost"] = cost_val
            if item.get("added_at"):
                entry["addedAt"] = item["added_at"]
    except Exception as exc:
        print(f"Warning: StreamDatabase global-badges fetch failed: {exc}")

    # 3. StreamDatabase /events SSR (exact objective, game category & event window)
    try:
        ev_props = fetch_next_page_props(SDB_EVENTS_URL, timeout=25)
        for ev in ev_props.get("initialEvents", []):
            ev_title = ev.get("title")
            ev_start = normalize_iso(ev.get("start_at_date"), ev.get("start_at_time"), "00:00:00")
            ev_end = normalize_iso(ev.get("end_at_date"), ev.get("end_at_time"), "23:59:59")
            for b in ev.get("twitch_global_badges", []):
                sid = b.get("current", {}).get("set_id")
                if not sid:
                    continue
                av_list = b.get("availability") or []
                av = av_list[0] if av_list else {}
                objective, game_name = format_objective(av, ev_title)
                entry = schedules.setdefault(sid, {})
                channels = extract_channels(av)
                count = av.get("channel_count")
                if not channels and isinstance(count, int) and count > 0:
                    # The events page only has the count — the list lives on the badge's own page
                    ver = (b.get("current") or {}).get("version")
                    version = ver.get("id") if isinstance(ver, dict) else ver
                    channels = fetch_badge_channels(sid, str(version or "1"), count)
                if channels:
                    entry["channels"] = channels
                if ev_start and not entry.get("startAt"):
                    entry["startAt"] = ev_start
                if ev_end and not entry.get("endAt"):
                    entry["endAt"] = ev_end
                if ev_title:
                    entry["eventName"] = ev_title
                if objective:
                    entry["objective"] = objective
                if game_name:
                    entry["game"] = game_name
                if av.get("cost") in {"free", "paid"}:
                    entry["cost"] = av["cost"]
    except Exception as exc:
        print(f"Warning: StreamDatabase events fetch failed: {exc}")

    return schedules


def load_json(path: Path, default: Any) -> Any:
    """Load JSON file if it exists, otherwise return default."""
    if not path.exists():
        return default
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


# Badges whose game StreamDatabase doesn't name yet (no event at first) — same table as the bot's SET_GAMES
SET_GAMES = {"arc-logo": "ARC Raiders", "arc-duck": "ARC Raiders"}


def normalize_badge(
    raw: dict[str, Any],
    prev: dict[str, Any] | None,
    count_info: tuple[int, float] | None,
    sched: dict[str, Any] | None,
    now_iso: str,
    now_dt: datetime,
    is_seed: bool,
) -> dict[str, Any]:
    """Build normalized badge record combining Twitch, owner counts, and drop schedules."""
    sid = raw["setID"]
    description = (raw.get("description") or "").strip()
    category = classify_badge(raw)
    cost = (sched or {}).get("cost") or classify_cost(raw, category)

    # Preserve unexpired schedule info from previous snapshot if current fetch missed it
    start_at = (sched or {}).get("startAt")
    end_at = (sched or {}).get("endAt")
    objective = (sched or {}).get("objective")
    event_name = (sched or {}).get("eventName")
    game_name = (sched or {}).get("game")
    channels = (sched or {}).get("channels") or []

    if not end_at and prev and prev.get("endAt"):
        try:
            if datetime.fromisoformat(prev["endAt"].replace("Z", "+00:00")) > now_dt:
                start_at = prev.get("startAt")
                end_at = prev.get("endAt")
                objective = objective or prev.get("objective")
                event_name = event_name or prev.get("eventName")
                game_name = game_name or prev.get("game")
                channels = channels or prev.get("channels") or []
        except ValueError:
            pass

    game_name = game_name or SET_GAMES.get(sid)

    user_count = count_info[0] if count_info else (prev.get("userCount") if prev else None)
    percentage = count_info[1] if count_info else (prev.get("percentage") if prev else None)

    return {
        "setID": sid,
        "version": str(raw["version"]),
        "title": (raw.get("title") or sid).strip(),
        "description": description,
        "category": category,
        "cost": cost,
        "alwaysAvailable": sid.lower() in ALWAYS_AVAILABLE_IDS,
        "year": extract_year(raw),
        "userCount": user_count,
        "percentage": percentage,
        "startAt": start_at,
        "endAt": end_at,
        "eventName": event_name,
        "game": game_name,
        "objective": objective,
        "channels": channels,
        "image1x": raw["image1x"],
        "image2x": raw["image2x"],
        "image4x": raw["image4x"],
        "clickAction": raw.get("clickAction"),
        "clickURL": raw.get("clickURL"),
        "firstSeen": (sched or {}).get("addedAt") or (prev["firstSeen"] if prev and prev.get("firstSeen") else now_iso),
        "lastUpdated": prev.get("lastUpdated", now_iso) if prev else now_iso,
        "isInitialSeed": prev.get("isInitialSeed", is_seed) if prev else is_seed,
        # Dominant color of the badge image (filled in by add_colors); kept while the image stays the same
        "color": prev.get("color") if prev and prev.get("image4x") == raw["image4x"] else None,
    }


def badge_color(url: str) -> str | None:
    """Dominant color of a badge image as "#rrggbb" (vivid hues win over grey/black/white outlines)."""
    try:
        import colorsys
        import io

        from PIL import Image
    except ImportError:
        return None
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "badgestatus-sync"})
        with urllib.request.urlopen(req, timeout=15) as res:
            img = Image.open(io.BytesIO(res.read())).convert("RGBA").resize((36, 36))
    except Exception:
        return None

    bins = [[0.0, 0.0, 0.0, 0.0] for _ in range(12)]  # weight, r, g, b per 30° hue slice
    neutral = [0.0, 0.0, 0.0, 0.0]
    for r, g, b, a in img.getdata():
        if a < 160:
            continue
        h, l, s = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
        if s < 0.25 or l < 0.12 or l > 0.92:
            target, w = neutral, 1.0
        else:
            target, w = bins[int(h * 12) % 12], s * (1 - abs(l - 0.5))
        target[0] += w
        target[1] += r * w
        target[2] += g * w
        target[3] += b * w

    colored = sum(x[0] for x in bins)
    best = max(bins, key=lambda x: x[0])
    pick = best if best[0] > 0 and colored >= 0.15 * neutral[0] else neutral
    if pick[0] <= 0:
        return None
    return "#{:02x}{:02x}{:02x}".format(*(round(pick[i] / pick[0]) for i in (1, 2, 3)))


def add_colors(badges: list[dict[str, Any]]) -> None:
    """Fill in missing colors for time-limited badges (those are the ones the bot features)."""
    from concurrent.futures import ThreadPoolExecutor

    todo = [b for b in badges if b.get("endAt") and not b.get("color")]
    if not todo:
        return
    with ThreadPoolExecutor(max_workers=12) as pool:
        for badge, color in zip(todo, pool.map(lambda b: badge_color(b["image4x"]), todo)):
            badge["color"] = color
    print(f"Colors: {sum(1 for b in todo if b.get('color'))}/{len(todo)} new")



EMOTES_QUERY = "{ emoteSet(id: \"0\") { emotes { id token assetType } } }"


def sync_emotes(now_iso: str) -> None:
    """Twitch global emotes -> data/emotes.json. Twitch gives no dates, so we record when an emote first/last
    appears. The first run seeds everything in Twitch's order (newest first); later additions get exact times."""
    try:
        payload = json.dumps({"query": EMOTES_QUERY}).encode("utf-8")
        data = fetch_json(GQL_URL, data=payload, headers={"Client-ID": TWITCH_WEB_CLIENT_ID, "Content-Type": "application/json",
                                                          "User-Agent": "badgestatus-sync/1.0"}, timeout=30)
        live = (((data or {}).get("data") or {}).get("emoteSet") or {}).get("emotes") or []
    except Exception as exc:
        print(f"Emotes: skipped ({exc})")
        return
    live = [e for e in live if e.get("id") and e.get("token")]
    if len(live) < 50:  # a broken answer must never wipe the list
        print(f"Emotes: only {len(live)} returned, keeping the old list")
        return
    prev = load_json(EMOTES_PATH, {})
    prev_map = {e["id"]: e for e in prev.get("emotes", [])}
    removed = list(prev.get("removed", []))
    events = list(prev.get("events", []))
    seed = not prev_map
    live_ids = {e["id"] for e in live}
    out = []
    changed = seed
    for i, e in enumerate(live):
        old = prev_map.get(e["id"])
        item = {
            "id": e["id"],
            "name": e["token"],
            "animated": e.get("assetType") == "ANIMATED",
            "order": i,
            "firstSeen": old["firstSeen"] if old else now_iso,
            "seed": old["seed"] if old else seed,
        }
        added_at = (old or {}).get("addedAt") or (None if seed else now_iso)
        if added_at:
            item["addedAt"] = added_at
        if not old and not seed:
            events.insert(0, {"type": "added", "timestamp": now_iso, "id": e["id"], "name": e["token"], "animated": item["animated"]})
            removed = [r for r in removed if r["id"] != e["id"]]  # came back
            changed = True
        elif old and (old.get("name") != item["name"] or old.get("animated") != item["animated"] or old.get("order") != i):
            changed = True
        out.append(item)
    for oid, old in prev_map.items():
        if oid not in live_ids:
            removed.insert(0, {**old, "removedAt": now_iso})
            events.insert(0, {"type": "removed", "timestamp": now_iso, "id": oid, "name": old.get("name"), "animated": old.get("animated", False)})
            changed = True
    if not changed and EMOTES_PATH.exists():
        print(f"Emotes: {len(out)} global emotes, no changes")
        return
    with EMOTES_PATH.open("w", encoding="utf-8", newline="\n") as fh:
        json.dump({"syncedAt": now_iso, "total": len(out), "emotes": out, "removed": removed[:2000], "events": events[:5000],
                   **({"historySource": prev["historySource"]} if prev.get("historySource") else {})},
                  fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    print(f"Emotes: {len(out)} global emotes saved")


SPECIAL_EMOTES_PATH = DATA_DIR / "special-emotes.json"


def sync_special_emotes(now_iso: str) -> None:
    """Emotes outside the global set that viewers can earn: Legendary Emotes (chests), Piñata rewards, event emotes
    and Hype Train collections. The groups and their emote set IDs live by hand in data/special-emotes.json; this
    reads every set from Twitch and keeps the emote list current (new emotes in a known set get their exact time).
    An emote that leaves its set stays in the file with goneAt."""
    doc = load_json(SPECIAL_EMOTES_PATH, {})
    groups = doc.get("groups") or []
    sets = [(g["key"], sid) for g in groups for sid in g.get("sets") or []]
    if not sets:
        return
    found: dict[str, list] = {}
    headers = {"Client-ID": TWITCH_WEB_CLIENT_ID, "Content-Type": "application/json", "User-Agent": "badgestatus-sync/1.0"}
    for i in range(0, len(sets), 14):  # Twitch allows 15 aliases per query
        part = sets[i:i + 14]
        query = "{ " + " ".join(f's{j}: emoteSet(id: "{sid}") {{ id emotes {{ id token assetType }} }}' for j, (_, sid) in enumerate(part)) + " }"
        try:
            data = fetch_json(GQL_URL, data=json.dumps({"query": query}).encode("utf-8"), headers=headers, timeout=30) or {}
        except Exception as exc:
            print(f"Special emotes: skipped ({exc})")
            return
        if data.get("errors"):
            print(f"Special emotes: skipped ({data['errors'][0].get('message')})")
            return
        for j, (_, sid) in enumerate(part):
            got = ((data.get("data") or {}).get(f"s{j}") or {}).get("emotes")
            if got is None:  # a broken answer must never wipe the list
                print(f"Special emotes: set {sid} missing in the answer, keeping the old list")
                return
            found[sid] = got
    old_list = doc.get("emotes") or []
    prev = {e["id"]: e for e in old_list}
    seed = not prev
    out, seen = [], set()
    for key, sid in sets:
        for e in found[sid]:
            if not e.get("id") or not e.get("token") or e["id"] in seen:
                continue
            seen.add(e["id"])
            old = prev.get(e["id"]) or {}
            item = {"id": e["id"], "name": e["token"], "animated": e.get("assetType") == "ANIMATED", "group": key,
                    "firstSeen": old.get("firstSeen") or now_iso, "seed": old.get("seed", seed)}
            out.append(item)
    for e in old_list:  # gone from Twitch: keep, with the time we noticed
        if e["id"] not in seen:
            out.append({**e, "goneAt": e.get("goneAt") or now_iso})
    if out == old_list and SPECIAL_EMOTES_PATH.exists():
        print(f"Special emotes: {len(out)}, no changes")
        return
    doc["syncedAt"] = now_iso
    doc["emotes"] = out
    with SPECIAL_EMOTES_PATH.open("w", encoding="utf-8", newline="\n") as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    print(f"Special emotes: {len(out)} saved")


# Badge prices for the "Spent (est.)" stat on the badges page: PotatBotat enters them by hand and shows them on each
# user's badge card. Their API only answers potat.app in browsers, so we read the cards of the top collectors here
# (they own nearly every badge) and keep a price per badge in data/prices.json. Twice a day is plenty.
POTAT_CARD_URL = "https://api.potat.app/badges/card?platform=twitch&user={}"
POTAT_COLLECTORS_URL = "https://potat.app/badges/__data.json"
PRICE_USERS = ["necroniks", "baja26", "wuestenigel", "marc", "ryanpotat", "fringuant", "8hvdes", "tuk7"]


def potat_collectors() -> list[str]:
    """Top collectors listed on potat.app/badges (SvelteKit page data: a flat list with index references)."""
    try:
        doc = fetch_json(POTAT_COLLECTORS_URL, timeout=20)
        for node in doc.get("nodes") or []:
            data = (node or {}).get("data")
            if not isinstance(data, list) or not data or not isinstance(data[0], dict) or "collectors" not in data[0]:
                continue
            out = []
            for i in data[data[0]["collectors"]]:
                c = data[i] if isinstance(i, int) else None
                login = data[c["login"]] if isinstance(c, dict) and isinstance(c.get("login"), int) else None
                if isinstance(login, str):
                    out.append(login.lower())
            return out
    except Exception as exc:
        print(f"Prices: collector list skipped ({exc})")
    return []


def sync_prices(now_dt: datetime) -> None:
    exists = PRICES_PATH.exists()
    if exists and not (now_dt.hour % 12 == 3 and now_dt.minute < 15):  # ~03:00 and ~15:00 UTC
        return
    prev = load_json(PRICES_PATH, {})
    users = list(dict.fromkeys(potat_collectors() + PRICE_USERS))[:12]
    found: dict[str, dict[str, Any]] = {}
    for user in users:
        try:
            doc = fetch_json(POTAT_CARD_URL.format(urllib.parse.quote(user)), timeout=25)
            card = ((doc or {}).get("data") or [None])[0] or {}
            for b in card.get("badges") or []:
                key = f"{b.get('badge')}/{b.get('version')}"
                if not b.get("badge") or key in found:
                    continue
                price = b.get("priceUsd")
                found[key] = {"cost": b.get("cost"), "priceUsd": round(float(price), 2) if isinstance(price, (int, float)) else None}
        except Exception as exc:
            print(f"Prices: {user} skipped ({exc})")
        time.sleep(1)
    if len(found) < 100:  # a broken answer must never wipe the table
        print(f"Prices: only {len(found)} badges found, keeping the old table")
        return
    prices = {**(prev.get("prices") or {}), **found}  # badges no collector holds any more keep their last price
    prices = dict(sorted(prices.items()))
    if prices == prev.get("prices"):
        print(f"Prices: {len(prices)} badges, no changes")
        return
    with PRICES_PATH.open("w", encoding="utf-8", newline="\n") as fh:
        json.dump({"updatedAt": now_dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
                   "source": "PotatBotat API (api.potat.app). Prices are set by PotatBotat.",
                   "prices": prices}, fh, ensure_ascii=False, indent=0, separators=(",", ":"))
        fh.write("\n")
    print(f"Prices: {len(prices)} badges saved")


def main() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    now_dt = datetime.now(timezone.utc)
    now_iso = now_dt.strftime("%Y-%m-%dT%H:%M:%SZ")

    prev_doc = load_json(BADGES_PATH, {})
    prev_list = prev_doc.get("badges", []) if isinstance(prev_doc, dict) else []
    prev_map = {badge_key(b): b for b in prev_list}
    is_seed = len(prev_map) == 0

    changelog_doc = load_json(CHANGELOG_PATH, {"events": []})
    events: list[dict[str, Any]] = changelog_doc.get("events", [])

    live_raw = fetch_live_badges()
    user_counts = fetch_user_counts()
    schedules = fetch_event_schedules()
    live_sorted = sorted(live_raw, key=lambda b: (b["setID"].lower(), str(b["version"])))

    next_badges: list[dict[str, Any]] = []
    live_keys: set[str] = set()
    new_changes: list[dict[str, Any]] = []

    compare_fields = ("title", "description", "image4x", "clickURL")

    for raw in live_sorted:
        key = badge_key(raw)
        live_keys.add(key)
        prev = prev_map.get(key)
        norm = normalize_badge(
            raw,
            prev,
            user_counts.get(key),
            schedules.get(raw["setID"]),
            now_iso,
            now_dt,
            is_seed,
        )

        if not is_seed and prev is None:
            new_changes.append(
                {
                    "type": "added",
                    "timestamp": now_iso,
                    "setID": norm["setID"],
                    "version": norm["version"],
                    "title": norm["title"],
                    "description": norm["description"],
                    "category": norm["category"],
                    "cost": norm["cost"],
                    "image2x": norm["image2x"],
                }
            )
        elif not is_seed and prev is not None:
            changed = [f for f in compare_fields if prev.get(f) != norm.get(f)]
            if changed:
                norm["lastUpdated"] = now_iso
                new_changes.append(
                    {
                        "type": "updated",
                        "timestamp": now_iso,
                        "setID": norm["setID"],
                        "version": norm["version"],
                        "title": norm["title"],
                        "fields": changed,
                        "image2x": norm["image2x"],
                    }
                )

        next_badges.append(norm)

    if not is_seed:
        for key, prev in prev_map.items():
            if key not in live_keys:
                new_changes.append(
                    {
                        "type": "removed",
                        "timestamp": now_iso,
                        "setID": prev["setID"],
                        "version": prev["version"],
                        "title": prev.get("title", prev["setID"]),
                        "image2x": prev.get("image2x"),
                    }
                )

    add_colors(next_badges)
    badges_changed = prev_list != next_badges
    unique_sets = len({b["setID"] for b in next_badges})
    active_now_count = 0
    upcoming_count = 0
    for b in next_badges:
        if b.get("endAt"):
            try:
                end_dt = datetime.fromisoformat(b["endAt"].replace("Z", "+00:00"))
                start_dt = (
                    datetime.fromisoformat(b["startAt"].replace("Z", "+00:00"))
                    if b.get("startAt")
                    else now_dt
                )
                if end_dt > now_dt:
                    if start_dt > now_dt:
                        upcoming_count += 1
                    else:
                        active_now_count += 1
            except ValueError:
                pass

    if badges_changed or is_seed:
        output = {
            "syncedAt": now_iso,
            "totalBadges": len(next_badges),
            "uniqueSets": unique_sets,
            "trackedOwners": sum(1 for b in next_badges if b.get("userCount") is not None),
            "activeNow": active_now_count,
            "upcoming": upcoming_count,
            "badges": next_badges,
        }
        with BADGES_PATH.open("w", encoding="utf-8", newline="\n") as fh:
            json.dump(output, fh, ensure_ascii=False, indent=2)
            fh.write("\n")

    if new_changes or not CHANGELOG_PATH.exists():
        updated_events = (new_changes + events)[:5000]  # full history for /updates/
        with CHANGELOG_PATH.open("w", encoding="utf-8", newline="\n") as fh:
            json.dump(
                {"updatedAt": now_iso, "events": updated_events},
                fh,
                ensure_ascii=False,
                indent=2,
            )
            fh.write("\n")

    sync_emotes(now_iso)
    sync_special_emotes(now_iso)
    sync_prices(now_dt)
    write_collection_pages(next_badges)
    write_og_cards(next_badges, now_dt)
    write_badge_pages(next_badges)
    write_sitemap(next_badges)
    write_drops_ics(next_badges, now_dt)
    write_rss_feed(next_badges, now_dt)

    print(
        f"Synced {len(next_badges)} badges ({unique_sets} sets). "
        f"Active now: {active_now_count}, Upcoming: {upcoming_count}. "
        f"Changes recorded: {len(new_changes)}."
    )


def parse_dt(value: str | None) -> datetime | None:
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00")) if value else None
    except ValueError:
        return None


def collection_slug(game: str) -> str:
    """"PAYDAY 3" -> "payday-3" (same rule as the bot's links)"""
    return re.sub(r"[^a-z0-9]+", "-", game.lower()).strip("-")


def collection_name(b: dict[str, Any]) -> str:
    """Best collection label for a badge: single game name, else cleaned campaign/event name."""
    game = re.sub(r"\s*\((subscribe|watch|sub)\)\s*$", "", b.get("game") or "", flags=re.I).strip()
    if game and "," not in game and "(" not in game and game != ANY_CATEGORY:
        return game
    event = re.sub(r"\s*\((subscribe|watch|sub)\)\s*$", "", b.get("eventName") or "", flags=re.I).strip()
    if event and event != ANY_CATEGORY:
        return event
    return ""


def write_collection_pages(badges: list[dict[str, Any]]) -> None:
    """One page per game or campaign with 2+ current/upcoming badges: /c/<slug>/."""
    if not COLLECTION_TEMPLATE.exists():
        return
    template = COLLECTION_TEMPLATE.read_text(encoding="utf-8")
    now = datetime.now(timezone.utc)
    newest: dict[str, dict[str, Any]] = {}
    for b in badges:
        prev = newest.get(b["setID"])
        try:
            if prev is None or int(b.get("version") or 0) > int(prev.get("version") or 0):
                newest[b["setID"]] = b
        except ValueError:
            newest.setdefault(b["setID"], b)
    counts: dict[str, int] = {}
    display: dict[str, str] = {}
    for b in newest.values():
        end = parse_dt(b.get("endAt"))
        if not end or end < now - timedelta(days=3):
            continue
        name = collection_name(b)
        if not name:
            continue
        key = name.lower()
        display.setdefault(key, name)
        counts[key] = counts.get(key, 0) + 1
    wanted: dict[str, str] = {}
    for key, n in sorted(counts.items()):
        if n < 2:
            continue
        name = display[key]
        slug = collection_slug(name)
        if slug:
            wanted[slug] = name

    COLLECTIONS_DIR.mkdir(exist_ok=True)
    for slug, game in wanted.items():
        url = f"{SITE}/c/{slug}/"
        meta = f"Every {game} Twitch global badge at a glance — how to earn them, countdowns, and personal check."
        seo = (
            f"<title>{html_escape(game)} badges — BadgeStatus</title>\n"
            f'  <link rel="canonical" href="{url}">\n'
            f'  <meta property="og:title" content="{html_escape(game)} Twitch badges — BadgeStatus">\n'
            f'  <meta property="og:description" content="{html_escape(meta)}">\n'
            f'  <meta property="og:type" content="website">\n'
            f'  <meta property="og:url" content="{url}">'
        )
        page = template.replace("<body>", f'<body data-game="{html_escape(game)}">', 1).replace(
            "<title>Badge collection — BadgeStatus</title>", seo, 1
        )
        target = COLLECTIONS_DIR / slug / "index.html"
        target.parent.mkdir(parents=True, exist_ok=True)
        if not target.exists() or target.read_text(encoding="utf-8") != page:
            target.write_text(page, encoding="utf-8", newline="\n")
    for old in COLLECTIONS_DIR.iterdir():
        if old.is_dir() and old.name not in wanted:
            for f in old.iterdir():
                f.unlink()
            old.rmdir()
    print(f"Collection pages: {', '.join(sorted(wanted)) or 'none'}")


BADGE_TEMPLATE = Path(__file__).resolve().parent.parent / "badge" / "index.html"
BADGE_PAGES_DIR = BADGE_TEMPLATE.parent
SITE = "https://badgestatus.net"
SAFE_ID = re.compile(r"^[a-z0-9][a-z0-9_-]{0,80}$")


def newest_per_set(badges: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    newest: dict[str, dict[str, Any]] = {}
    for b in badges:
        prev = newest.get(b["setID"])
        try:
            if prev is None or int(b.get("version") or 0) > int(prev.get("version") or 0):
                newest[b["setID"]] = b
        except ValueError:
            newest.setdefault(b["setID"], b)
    return newest


def rough_count(n: Any) -> str | None:
    """2 significant digits, so the page does not change with every new owner: 1234 -> "1,200" """
    if not isinstance(n, (int, float)) or n <= 0:
        return None
    n = int(n)
    if n < 100:
        return str(n)
    digits = len(str(n)) - 2
    return f"{round(n, -digits):,}"


def day_text(value: str | None) -> str | None:
    dt = parse_dt(value)
    return f"{dt.strftime('%b')} {dt.day}, {dt.year}" if dt else None


def _load_og_font(size: int, bold: bool = False):
    from PIL import ImageFont

    candidates = (
        [
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
            "C:/Windows/Fonts/segoeuib.ttf",
            "C:/Windows/Fonts/arialbd.ttf",
        ]
        if bold
        else [
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
            "C:/Windows/Fonts/segoeui.ttf",
            "C:/Windows/Fonts/arial.ttf",
        ]
    )
    for path in candidates:
        if Path(path).exists():
            try:
                return ImageFont.truetype(path, size)
            except OSError:
                continue
    return ImageFont.load_default()


def _wrap_text(draw, text: str, font, max_width: int, max_lines: int = 2) -> list[str]:
    words = (text or "").split()
    if not words:
        return []
    lines: list[str] = []
    cur = ""
    for w in words:
        trial = f"{cur} {w}".strip()
        if draw.textlength(trial, font=font) <= max_width or not cur:
            cur = trial
        else:
            lines.append(cur)
            cur = w
            if len(lines) == max_lines - 1:
                break
    used = sum(len(ln.split()) for ln in lines)
    rest = " ".join(words[used:])
    if rest:
        line = rest
        while line and draw.textlength(line, font=font) > max_width:
            line = line[:-1].rstrip()
        if line != rest and len(line) > 1:
            line = line[:-1].rstrip() + "…"
        lines.append(line)
    return lines[:max_lines]


def write_og_cards(badges: list[dict[str, Any]], now_dt: datetime) -> None:
    """Generate 1200x630 OpenGraph PNG share cards for active & upcoming badges using Pillow."""
    try:
        from io import BytesIO
        from PIL import Image, ImageDraw
    except ImportError:
        print("OG cards: Pillow not installed, skipping")
        return

    import hashlib

    OG_DIR.mkdir(parents=True, exist_ok=True)
    manifest: dict[str, str] = {}
    if OG_MANIFEST.exists():
        try:
            manifest = json.loads(OG_MANIFEST.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            manifest = {}

    sets = {}
    for sid, b in newest_per_set(badges).items():
        if not SAFE_ID.match(sid):
            continue
        end_dt = parse_dt(b.get("endAt"))
        if end_dt is None or end_dt <= now_dt:
            continue
        sets[sid] = b

    font_kicker = _load_og_font(19, bold=True)
    font_pill = _load_og_font(18, bold=True)
    font_title_lg = _load_og_font(54, bold=True)
    font_title_sm = _load_og_font(44, bold=True)
    font_sub = _load_og_font(25, bold=False)
    font_foot = _load_og_font(22, bold=True)
    font_url = _load_og_font(19, bold=False)

    rendered = 0
    kept_manifest: dict[str, str] = {}
    for sid, b in sorted(sets.items()):
        title = (b.get("title") or sid).strip()
        is_paid = b.get("cost") == "paid"
        start_dt = parse_dt(b.get("startAt"))
        end_dt = parse_dt(b.get("endAt"))
        upcoming = bool(start_dt and start_dt > now_dt)
        status_label = "COMING SOON" if upcoming else "AVAILABLE NOW"
        if upcoming and start_dt:
            date_label = f"Starts {start_dt.strftime('%b')} {start_dt.day}, {start_dt.year} (UTC)"
        elif end_dt:
            date_label = f"Ends {end_dt.strftime('%b')} {end_dt.day}, {end_dt.year} (UTC)"
        else:
            date_label = "Limited-time Twitch drop"
        objective = (b.get("objective") or b.get("description") or "Global Twitch badge").strip()
        img_url = b.get("image4x") or b.get("image2x") or b.get("image1x") or ""

        fp_src = json.dumps(["v2", title, is_paid, status_label, date_label, objective, img_url], ensure_ascii=False)
        fp = hashlib.sha256(fp_src.encode("utf-8")).hexdigest()[:16]
        out_path = OG_DIR / f"{sid}.png"
        kept_manifest[sid] = fp

        if out_path.exists() and manifest.get(sid) == fp:
            continue

        W, H = 1200, 630
        canvas = Image.new("RGB", (W, H), "#0b0c0f")
        draw = ImageDraw.Draw(canvas)

        # Outer card + subtle accent strip
        draw.rounded_rectangle((40, 40, W - 40, H - 40), radius=28, fill="#14161c", outline="#262934", width=2)
        accent = "#f59e0b" if is_paid else "#22c55e"
        draw.rounded_rectangle((40, 96, 48, H - 96), radius=4, fill=accent)

        # Left icon container
        art_box = (96, 165, 396, 465)
        draw.rounded_rectangle(art_box, radius=28, fill="#1b1e26", outline="#2d3140", width=2)
        if img_url:
            try:
                req = urllib.request.Request(img_url, headers={"User-Agent": "BadgeStatus/1.0"})
                with urllib.request.urlopen(req, timeout=10) as resp:
                    raw = resp.read()
                icon_im = Image.open(BytesIO(raw)).convert("RGBA")
                max_side = max(icon_im.width, icon_im.height, 1)
                scale = 200.0 / max_side
                new_size = (max(1, int(round(icon_im.width * scale))), max(1, int(round(icon_im.height * scale))))
                icon_im = icon_im.resize(new_size, Image.Resampling.LANCZOS)
                px = art_box[0] + (300 - icon_im.width) // 2
                py = art_box[1] + (300 - icon_im.height) // 2
                canvas.paste(icon_im, (px, py), icon_im)
            except Exception:
                pass

        # Right column
        rx = 444
        rw = W - 80 - rx

        draw.text((rx, 108), "BADGESTATUS.NET · TWITCH GLOBAL BADGE", font=font_kicker, fill="#8b90a0")

        # Pills row
        cost_text = "PAID" if is_paid else "FREE"
        cost_bg = "#332614" if is_paid else "#143022"
        cost_fg = "#fbbf24" if is_paid else "#4ade80"
        cost_bd = "#6b4a16" if is_paid else "#1e5c3a"
        cw = int(draw.textlength(cost_text, font=font_pill)) + 32
        draw.rounded_rectangle((rx, 152, rx + cw, 190), radius=19, fill=cost_bg, outline=cost_bd, width=1)
        draw.text((rx + 16, 161), cost_text, font=font_pill, fill=cost_fg)

        sx = rx + cw + 12
        st_bg = "#1e2330"
        st_fg = "#cbd5e1" if upcoming else "#e5e7eb"
        st_bd = "#333a4d"
        sw = int(draw.textlength(status_label, font=font_pill)) + 32
        draw.rounded_rectangle((sx, 152, sx + sw, 190), radius=19, fill=st_bg, outline=st_bd, width=1)
        draw.text((sx + 16, 161), status_label, font=font_pill, fill=st_fg)

        # Title (max 2 lines)
        t_font = font_title_sm if len(title) > 22 else font_title_lg
        t_lines = _wrap_text(draw, title, t_font, rw, max_lines=2)
        ty = 218
        line_h = 54 if t_font is font_title_sm else 64
        for ln in t_lines:
            draw.text((rx, ty), ln, font=t_font, fill="#f4f4f6")
            ty += line_h

        # Objective (max 2 lines)
        o_lines = _wrap_text(draw, objective, font_sub, rw, max_lines=2)
        oy = max(ty + 18, 355)
        for ln in o_lines:
            draw.text((rx, oy), ln, font=font_sub, fill="#b4b9c8")
            oy += 36

        # Footer divider + date + slug URL
        draw.line((rx, 482, W - 88, 482), fill="#262934", width=1)
        draw.text((rx, 505), date_label, font=font_foot, fill="#e5e7eb")
        slug_label = f"badgestatus.net/badge/{sid}/"
        ul_w = draw.textlength(slug_label, font=font_url)
        if rx + draw.textlength(date_label, font=font_foot) + 24 + ul_w <= W - 88:
            draw.text((W - 88 - ul_w, 508), slug_label, font=font_url, fill="#6e7485")

        canvas.save(out_path, format="PNG", optimize=True)
        rendered += 1

    # Remove stale PNGs for ended badges
    removed = 0
    for old_png in OG_DIR.glob("*.png"):
        if old_png.stem not in sets:
            old_png.unlink(missing_ok=True)
            removed += 1

    if rendered or removed or not OG_MANIFEST.exists():
        OG_MANIFEST.write_text(json.dumps(kept_manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8", newline="\n")
    print(f"OG cards: {len(sets)} active/upcoming ({rendered} rendered, {removed} removed)")


def write_badge_pages(badges: list[dict[str, Any]]) -> None:
    """A static page per badge at /badge/<setID>/ so search engines can find it (title, text, image).
    It is the normal badge page with the facts already in the HTML; the script then shows the live view."""
    if not BADGE_TEMPLATE.exists():
        return
    template = BADGE_TEMPLATE.read_text(encoding="utf-8")
    sets = {sid: b for sid, b in newest_per_set(badges).items() if SAFE_ID.match(sid)}
    written = 0
    for sid, b in sets.items():
        title = b.get("title") or sid
        desc = (b.get("description") or "").strip()
        how = (b.get("objective") or "").strip()
        start, end = day_text(b.get("startAt")), day_text(b.get("endAt"))
        if b.get("alwaysAvailable"):
            when = "Always available."
        elif start and end:
            when = f"Available from {start} to {end} (UTC)."
        elif end:
            when = f"Available until {end} (UTC)."
        elif start:
            when = f"Available from {start} (UTC)."
        else:
            when = "Dates not announced."
        owners = rough_count(b.get("userCount"))
        meta = f"{title} is a Twitch badge. " + (how + ". " if how else "") + when
        if desc and len(meta) < 120:
            meta += " " + desc
        meta = meta[:300]
        img = b.get("image4x") or b.get("image2x") or b.get("image1x") or ""
        has_og = (OG_DIR / f"{sid}.png").exists()
        og_img = f"{SITE}/assets/og/{sid}.png" if has_og else img
        url = f"{SITE}/badge/{sid}/"
        head = (
            f"<title>{html_escape(title)} Twitch Badge: How to Get It | BadgeStatus</title>\n"
            f'  <meta name="description" content="{html_escape(meta)}">\n'
            f'  <link rel="canonical" href="{url}">\n'
            f'  <meta property="og:title" content="{html_escape(title)} Twitch Badge">\n'
            f'  <meta property="og:description" content="{html_escape(meta)}">\n'
            f'  <meta property="og:type" content="article">\n'
            f'  <meta property="og:url" content="{url}">\n'
            + (
                f'  <meta property="og:image" content="{html_escape(og_img)}">\n'
                + ('  <meta property="og:image:width" content="1200">\n  <meta property="og:image:height" content="630">\n' if has_og else "")
                if og_img
                else ""
            )
            + f'  <meta name="twitter:card" content="{"summary_large_image" if has_og else "summary"}">'
        )
        parts = [f'<section class="panel bd-seo" id="bdSeo">']
        if img:
            parts.append(f'<img src="{html_escape(img)}" alt="{html_escape(title)} Twitch badge" width="72" height="72">')
        parts.append(f"<h1>{html_escape(title)}</h1>")
        if desc:
            parts.append(f"<p>{html_escape(desc)}</p>")
        parts.append(f"<h2>How to get it</h2><p>{html_escape(how) if how else 'Not announced yet.'}</p>")
        parts.append(f"<h2>When</h2><p>{html_escape(when)}</p>")
        if owners:
            parts.append(f"<p>Owned by about {owners} Twitch users.</p>")
        parts.append('<p><a href="/badges/">All Twitch badges</a></p></section>')
        seo = "\n      ".join(parts)
        page = template
        page = re.sub(r"<title>.*?</title>\n\s*<meta name=\"description\" content=\"[^\"]*\">", head, page, count=1, flags=re.S)
        page = page.replace('<div class="bd-loading" id="bdLoading">', seo + '\n    <div class="bd-loading" id="bdLoading">', 1)
        target = BADGE_PAGES_DIR / sid / "index.html"
        target.parent.mkdir(parents=True, exist_ok=True)
        if not target.exists() or target.read_text(encoding="utf-8") != page:
            target.write_text(page, encoding="utf-8", newline="\n")
            written += 1
    for old in BADGE_PAGES_DIR.iterdir():
        if old.is_dir() and old.name not in sets and (old / "index.html").exists():
            for f in old.iterdir():
                f.unlink()
            old.rmdir()
    print(f"Badge pages: {len(sets)} ({written} changed)")


def write_sitemap(badges: list[dict[str, Any]]) -> None:
    root = BADGE_TEMPLATE.parent.parent
    urls = ["/", "/badges/", "/archive/", "/rarity/", "/compare/", "/showcase/", "/updates/", "/emotes/", "/quiz/", "/faq/", "/widget/"]
    if COLLECTIONS_DIR.exists():
        urls += [f"/c/{d.name}/" for d in sorted(COLLECTIONS_DIR.iterdir()) if d.is_dir()]
    urls += [f"/badge/{sid}/" for sid in sorted(newest_per_set(badges)) if SAFE_ID.match(sid)]
    body = "\n".join(f"  <url><loc>{SITE}{u}</loc></url>" for u in urls)
    xml = f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n{body}\n</urlset>\n'
    target = root / "sitemap.xml"
    if not target.exists() or target.read_text(encoding="utf-8") != xml:
        target.write_text(xml, encoding="utf-8", newline="\n")
    print(f"Sitemap: {len(urls)} pages")


def _ics_esc(text: str) -> str:
    return (
        str(text or "")
        .replace("\\", "\\\\")
        .replace(";", "\\;")
        .replace(",", "\\,")
        .replace("\r\n", "\\n")
        .replace("\n", "\\n")
        .replace("\r", "\\n")
    )


def _ics_dt(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def _ics_fold(line: str) -> str:
    """Fold RFC 5545 content lines longer than 75 chars (UTF-8 safe)."""
    if len(line) <= 75:
        return line
    out: list[str] = []
    cur = ""
    limit = 75
    for ch in line:
        if len((cur + ch).encode("utf-8")) > limit:
            out.append(cur)
            cur = " " + ch
            limit = 75
        else:
            cur += ch
    if cur:
        out.append(cur)
    return "\r\n".join(out)


def write_drops_ics(badges: list[dict[str, Any]], now_dt: datetime) -> None:
    """Generate subscribable data/drops.ics with active and upcoming Twitch badge drops."""
    items: list[tuple[datetime, datetime, str, dict[str, Any]]] = []
    for sid, b in newest_per_set(badges).items():
        if b.get("alwaysAvailable"):
            continue
        end_dt = parse_dt(b.get("endAt"))
        if not end_dt or end_dt <= now_dt:
            continue
        start_dt = parse_dt(b.get("startAt")) or (end_dt - timedelta(hours=1))
        items.append((start_dt, end_dt, sid, b))
    items.sort(key=lambda t: (t[0], t[1], t[2]))

    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//BadgeStatus//Twitch Badge Drops//EN",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        "X-WR-CALNAME:Twitch Badge Drops — BadgeStatus",
        "X-WR-CALDESC:Active and upcoming Twitch global badge drops from badgestatus.net",
        "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
        "X-PUBLISHED-TTL:PT1H",
    ]
    fallback_stamp = datetime(2026, 1, 1, 0, 0, 0, tzinfo=timezone.utc)
    for start_dt, end_dt, sid, b in items:
        title = (b.get("title") or sid).strip()
        cost_label = "Paid" if b.get("cost") == "paid" else "Free"
        summary = f"{title} ({cost_label} Twitch Badge)"
        game = (b.get("game") or b.get("eventName") or "").strip()
        how = (b.get("objective") or b.get("description") or "").strip()
        url = f"{SITE}/badge/{sid}/" if SAFE_ID.match(sid) else f"{SITE}/badge/?id={urllib.parse.quote(sid)}"
        desc_parts = []
        if game:
            desc_parts.append(f"{game} — {how}" if how else game)
        elif how:
            desc_parts.append(how)
        desc_parts.append(f"Details: {url}")
        description = "\n\n".join(desc_parts)
        stamp_dt = parse_dt(b.get("lastUpdated")) or parse_dt(b.get("firstSeen")) or parse_dt(b.get("startAt")) or fallback_stamp
        uid = f"{sid}-{start_dt.strftime('%Y%m%d')}@badgestatus.net"

        lines += [
            "BEGIN:VEVENT",
            f"UID:{uid}",
            f"DTSTAMP:{_ics_dt(stamp_dt)}",
            f"DTSTART:{_ics_dt(start_dt)}",
            f"DTEND:{_ics_dt(end_dt)}",
            f"SUMMARY:{_ics_esc(summary)}",
            f"DESCRIPTION:{_ics_esc(description)}",
            f"URL:{url}",
        ]
        if start_dt > now_dt:
            lines += [
                "BEGIN:VALARM",
                "TRIGGER:-PT15M",
                "ACTION:DISPLAY",
                f"DESCRIPTION:{_ics_esc(summary + ' starts in 15 minutes')}",
                "END:VALARM",
            ]
        lines.append("END:VEVENT")
    lines.append("END:VCALENDAR")

    ics_text = "\r\n".join(_ics_fold(line) for line in lines) + "\r\n"
    if not DROPS_ICS_PATH.exists() or DROPS_ICS_PATH.read_bytes().decode("utf-8") != ics_text:
        DROPS_ICS_PATH.write_bytes(ics_text.encode("utf-8"))
    print(f"Calendar feed: {len(items)} drops")


def write_rss_feed(badges: list[dict[str, Any]], now_dt: datetime) -> None:
    """Generate deterministic RSS 2.0 feed data/feed.xml for active and upcoming badge drops."""
    items: list[tuple[datetime, str, dict[str, Any], datetime | None, datetime]] = []
    fallback_dt = datetime(2026, 1, 1, 0, 0, 0, tzinfo=timezone.utc)
    for sid, b in newest_per_set(badges).items():
        if b.get("alwaysAvailable"):
            continue
        end_dt = parse_dt(b.get("endAt"))
        if not end_dt or end_dt <= now_dt:
            continue
        start_dt = parse_dt(b.get("startAt"))
        pub_dt = start_dt or parse_dt(b.get("firstSeen")) or fallback_dt
        items.append((pub_dt, sid, b, start_dt, end_dt))
    items.sort(key=lambda t: (t[0], t[1]), reverse=True)
    items = items[:40]
    build_dt = items[0][0] if items else fallback_dt

    xml_parts = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
        "  <channel>",
        "    <title>BadgeStatus — Twitch Badge Drops</title>",
        f"    <link>{SITE}/</link>",
        "    <description>Active and upcoming Twitch global badge drops, how to earn them, and when they end.</description>",
        "    <language>en</language>",
        f'    <atom:link href="{SITE}/data/feed.xml" rel="self" type="application/rss+xml"/>',
        f"    <lastBuildDate>{format_datetime(build_dt, usegmt=True)}</lastBuildDate>",
    ]
    for pub_dt, sid, b, start_dt, end_dt in items:
        title = (b.get("title") or sid).strip()
        cost_label = "Paid" if b.get("cost") == "paid" else "Free"
        status_label = "Coming soon" if (start_dt and start_dt > now_dt) else "Available now"
        game = (b.get("game") or b.get("eventName") or "").strip()
        how = (b.get("objective") or b.get("description") or "").strip()
        url = f"{SITE}/badge/{sid}/" if SAFE_ID.match(sid) else f"{SITE}/badge/?id={urllib.parse.quote(sid)}"
        end_label = f"{end_dt.strftime('%b')} {end_dt.day}, {end_dt.year}"
        desc_bits = [f"{status_label} · {cost_label}"]
        if game:
            desc_bits.append(game)
        if how:
            desc_bits.append(how)
        if end_label:
            desc_bits.append(f"Ends {end_label} (UTC)")
        desc = " — ".join(desc_bits)
        img = b.get("image4x") or b.get("image2x") or ""
        xml_parts += [
            "    <item>",
            f"      <title>{html_escape(title)} ({cost_label} Twitch Badge)</title>",
            f"      <link>{html_escape(url)}</link>",
            f'      <guid isPermaLink="false">{html_escape(sid)}-{pub_dt.strftime("%Y%m%d")}</guid>',
            f"      <pubDate>{format_datetime(pub_dt, usegmt=True)}</pubDate>",
            f"      <description>{html_escape(desc)}</description>",
            *([f'      <enclosure url="{html_escape(img)}" type="image/png" length="0"/>'] if img else []),
            "    </item>",
        ]
    xml_parts += ["  </channel>", "</rss>", ""]
    xml_text = "\n".join(xml_parts)
    if not FEED_XML_PATH.exists() or FEED_XML_PATH.read_text(encoding="utf-8") != xml_text:
        FEED_XML_PATH.write_text(xml_text, encoding="utf-8", newline="\n")
    print(f"RSS feed: {len(items)} items")


def html_escape(text: str) -> str:
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")


if __name__ == "__main__":
    main()
