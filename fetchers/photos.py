"""Picks a few photos a day that have not been shown before.

Only the credit and the address of each photo are saved. The picture itself is
always loaded from the site it lives on.
"""
from __future__ import annotations

import html
import json
import random
import re
from datetime import date
from urllib.parse import urlencode

from .common import FetchError, get, load_config, read_json, write_json

API = "https://commons.wikimedia.org/w/api.php"
RECENT = 40  # earlier photos listed on the page


def plain(text: str) -> str:
    text = re.sub(r"<(style|script)\b.*?</\1>", "", text or "", flags=re.S | re.I)
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", text))).strip()


def shorten(text: str, limit: int) -> str:
    return text if len(text) <= limit else text[:limit].rsplit(" ", 1)[0].rstrip(" ,;:.") + "…"


def parse_commons(reply: dict) -> list[dict]:
    photos = []
    for page in (reply.get("query") or {}).get("pages", []):
        info = (page.get("imageinfo") or [{}])[0]
        details = {key: value.get("value", "") for key, value in (info.get("extmetadata") or {}).items()}
        image, link = (info.get("thumburl") or "").split("?")[0], info.get("descriptionurl")
        if not image or not link or not str(info.get("mime", "")).startswith("image/"):
            continue
        if min(info.get("width", 0), info.get("height", 0)) < 700:
            continue
        name = re.sub(r"^File:|\.\w{3,4}$", "", page["title"]).replace("_", " ")
        licence_url = details.get("LicenseUrl", "")
        photos.append({
            "id": f"commons:{page['pageid']}",
            "title": shorten(name, 80),
            "about": shorten(plain(details.get("ImageDescription")), 260),
            "artist": shorten(re.sub(r"\(?\s*https?://\S+\s*\)?", "", plain(details.get("Artist"))).strip(), 80) or "Unknown",
            "licence": plain(details.get("LicenseShortName")),
            "licence_url": licence_url if licence_url.startswith("https://") else "",
            "page": link,
            "image": image,
            "source": "Wikimedia Commons",
        })
    return photos


def search_commons(query: str) -> list[dict]:
    photos, carry = [], {}
    for _ in range(12):
        parameters = {
            "action": "query", "format": "json", "formatversion": 2, "generator": "search",
            "gsrsearch": f"{query} filetype:bitmap", "gsrnamespace": 6, "gsrlimit": 50,
            "prop": "imageinfo", "iiprop": "url|size|mime|extmetadata", "iiurlwidth": 1280,
            "iiextmetadatafilter": "ImageDescription|Artist|LicenseShortName|LicenseUrl", **carry}
        reply = json.loads(get(f"{API}?{urlencode(parameters)}"))
        if "error" in reply:
            raise FetchError(f"Commons said: {reply['error'].get('code')}")
        photos += parse_commons(reply)
        carry = reply.get("continue")
        if not carry:
            break
    return photos


def own_picks(config: dict) -> list[dict]:
    picks = []
    for pick in config.get("picks") or []:
        if not all(str(pick.get(key, "")).startswith("https://") for key in ("page", "image")):
            raise FetchError("each of your own photos needs a page and an image that start with https://")
        picks.append({"id": f"pick:{pick['image']}", "title": pick.get("title") or "Untitled", "about": "",
                      "artist": pick.get("artist") or "Unknown", "licence": "", "licence_url": "",
                      "page": pick["page"], "image": pick["image"], "source": ""})
    return picks


def choose(picks: list[dict], pool: list[dict], shown: dict[str, str], count: int, rng) -> list[dict]:
    """Your own picks first, then unseen photos, then whichever was shown longest ago."""
    unique = {photo["id"]: photo for photo in [*pool, *picks]}
    first = [photo for photo in picks if photo["id"] not in shown]
    fresh = [photo for key, photo in unique.items() if key not in shown and photo not in first]
    rng.shuffle(fresh)
    again = sorted((photo for key, photo in unique.items() if key in shown), key=lambda p: shown[p["id"]])
    return (first + fresh + again)[:count]


def refresh() -> None:
    config = load_config()["photos"]
    today = date.today().isoformat()
    old = read_json("photos/index.json", {"date": None, "today": [], "earlier": []})
    if old["date"] == today:
        return print("  today's photos are already picked")
    pool = [photo for query in config["commons_searches"] for photo in search_commons(query)]
    skip = [word.lower() for word in config.get("skip_words") or []]
    pool = [photo for photo in pool if not any(word in f"{photo['title']} {photo['about']}".lower() for word in skip)]
    picks = own_picks(config)
    if not pool and not picks:
        raise FetchError("no photos found")
    shown = read_json("photos/shown.json", {})
    chosen = choose(picks, pool, shown, config["per_day"], random.Random())
    earlier = [{**photo, "shown": old["date"]} for photo in old["today"]] + old["earlier"]
    ids = {photo["id"] for photo in chosen}
    write_json("photos/shown.json", {**shown, **{key: today for key in ids}})
    write_json("photos/index.json", {
        "date": today, "today": chosen,
        "earlier": [photo for photo in earlier if photo["id"] not in ids][:RECENT]})
    print(f"  {len(chosen)} photos from a pool of {len({photo['id'] for photo in [*pool, *picks]})}")


if __name__ == "__main__":
    refresh()
