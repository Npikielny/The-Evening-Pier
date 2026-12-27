"""Expedition dates and recent videos for Okeanos Explorer and Nautilus."""
from __future__ import annotations

import re
import urllib.error
from datetime import date, datetime
from html import unescape

import feedparser

from .common import FetchError, get, load_config, read_json, write_json

MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august",
          "september", "october", "november", "december"]
MONTH = "(" + "|".join(name[:3] + f"(?:{name[3:]})?" if name[3:] else name for name in MONTHS) + r")\.?"
RANGE = re.compile(rf"\b{MONTH}\s+(\d{{1,2}})(?:,?\s+(\d{{4}}))?\s*(?:-|–|—|to|through)\s*"
                   rf"(?:{MONTH}\s+)?(\d{{1,2}})(?:,?\s+(\d{{4}}))?\b", re.I)
PAGES = {
    "nautilus": "https://nautiluslive.org/expeditions/{year}",
    "okeanos": "https://oceanexplorer.noaa.gov/expedition-{year}-expeditions/",
}
LINKS = {
    "nautilus": "https://nautiluslive.org/cruise/{code}",
    "okeanos": "https://oceanexplorer.noaa.gov/expedition/{code}/",
}


def month_number(name: str) -> int:
    return next(i for i, month in enumerate(MONTHS, 1) if month.startswith(name.lower()[:3]))


def parse_range(text: str, year: int) -> tuple[str, str] | None:
    """Read dates such as "June 28 – July 21, 2026" or "November 2-16"."""
    match = RANGE.search(text)
    if not match:
        return None
    month1, day1, year1, month2, day2, year2 = match.groups()
    first, second = month_number(month1), month_number(month2 or month1)
    end_year = int(year2 or year1 or year)
    start_year = int(year1) if year1 else end_year - (first > second)
    if not year1 and not year2 and first > second:
        start_year, end_year = year, year + 1
    try:
        start, end = date(start_year, first, int(day1)), date(end_year, second, int(day2))
    except ValueError:
        return None
    return (start.isoformat(), end.isoformat()) if start <= end and (end - start).days < 120 else None


def page_lines(page: str) -> list[str]:
    page = re.sub(r"<(script|style|head|nav|footer)\b.*?</\1>", " ", page, flags=re.S | re.I)
    # Keep the code when it only appears in a link such as /cruise/na178.
    page = re.sub(r"<a\b[^>]*href=\"[^\"]*/(?:cruise|expeditions?)/((?:na|ex)\d+)/?\"[^>]*>",
                  lambda m: f"\n[[{m[1].upper()}]]\n", page, flags=re.I)
    page = re.sub(r"</?(?:a|b|em|i|span|strong|time)\b[^>]*>", "", page, flags=re.I)
    lines = (re.sub(r"\s+", " ", unescape(line)).strip() for line in re.sub(r"<[^>]+>", "\n", page).split("\n"))
    return [line for line in lines if line]


def parse_noaa(lines: list[str], year: int) -> list[tuple]:
    """NOAA lists both ships: "2026 Cook Islands ROV Exploration (EX2605)", a photo credit, then dates."""
    heads = [(i, match) for i, line in enumerate(lines)
             for match in [re.fullmatch(r"(?:\d{4}\s+)?(.{4,120}?)\s*\((NA\d{3}|EX\d{4})\)", line)] if match]
    trips = []
    for n, (i, head) in enumerate(heads):
        end = min(i + 10, heads[n + 1][0] if n + 1 < len(heads) else len(lines))
        for j in range(i + 1, end):
            span = parse_range(lines[j], year) if len(lines[j]) < 80 else None
            if span:
                trips.append((head[2], head[1], span, "Live Video" in lines[j + 1:j + 3]))
                break
    return trips


def parse_nautilus(lines: list[str], year: int) -> list[tuple]:
    """Nautilus Live lists a link, the name, then the dates."""
    trips = []
    for i, line in enumerate(lines[:-2]):
        link = re.fullmatch(r"\[\[(NA\d{3})\]\]", line)
        span = link and parse_range(lines[i + 2], year)
        if span:
            trips.append((link[1], lines[i + 1], span, has_dives(lines[i + 1])))
    return trips


def parse_page(page: str, ship: str, year: int) -> list[dict]:
    trips = (parse_noaa if ship == "okeanos" else parse_nautilus)(page_lines(page), year)
    found = {}
    for code, name, (start, end), dives in trips:
        owner = "nautilus" if code.startswith("NA") else "okeanos"
        found[code] = {"ship": owner, "code": code, "name": name, "start": start, "end": end,
                       "dives": dives, "url": LINKS[owner].format(code=code.lower())}
    return list(found.values())


def has_dives(name: str) -> bool:
    """Mapping trips have no robot dives, so there is nothing to watch live."""
    return bool(re.search(r"\bROV\b|dive", name, re.I)) or not re.search(r"mapping|transit|shakedown|technology", name, re.I)


def videos(channel: str) -> list[dict]:
    feed = feedparser.parse(get(f"https://www.youtube.com/feeds/videos.xml?channel_id={channel}"))
    clips = {}
    for entry in feed.entries:
        # The same clip is often posted twice, once long and once as a Short.
        title = re.sub(r"(\s*\|\s*Nautilus Live)+\b.*$|(\s*#\w+)+\s*$", "", entry["title"]).strip()
        if re.fullmatch(r"[\w-]{11}", entry.get("yt_videoid", "")) and title:
            clips.setdefault(title.lower(), {"id": entry["yt_videoid"], "title": title, "date": entry["published"][:10]})
    return list(clips.values())[:8]


def merge(earlier: list[dict], found: list[dict], extra: list[dict]) -> list[dict]:
    joined = {trip["code"]: trip for trip in earlier}
    for trip in found:
        old = joined.get(trip["code"])
        # Only NOAA's page says which trips have live dives, so once known, keep it.
        joined[trip["code"]] = {**trip, "dives": trip["dives"] or old["dives"]} if old else trip
    for trip in extra:
        trip = {key: value.isoformat() if isinstance(value, (date, datetime)) else value for key, value in trip.items()}
        code = trip.get("code") or f"{trip['ship']}-{trip['start']}"
        joined[code] = {"name": code, "dives": True, "url": "", **joined.get(code, {}), **trip, "code": code}
    return sorted(joined.values(), key=lambda trip: (trip["start"], trip["code"]))


def refresh() -> None:
    config, today = load_config(), date.today()
    old = read_json("ships/index.json", {"videos": {}, "expeditions": []})
    found, clips, problems = [], dict(old["videos"]), []
    for ship in config["ships"]:
        try:
            clips[ship["id"]] = videos(ship["youtube_channel"]) or clips.get(ship["id"], [])
        except Exception as error:
            print(f"  {ship['name']} videos: {type(error).__name__}: {error}")
            problems.append(f"{ship['name']} videos")
        if ship["id"] not in PAGES:
            continue
        for year in (today.year, today.year + 1):
            try:
                page = get(PAGES[ship["id"]].format(year=year)).decode("utf-8", "replace")
                trips = parse_page(page, ship["id"], year)
                if not trips and year == today.year and today.month > 5:
                    raise FetchError("the schedule page has no dates that can be read")
                found += trips
            except Exception as error:
                # Next year's page, or this year's in winter, may simply not be up yet.
                missing = isinstance(error, urllib.error.HTTPError) and error.code == 404
                if missing and (year > today.year or today.month <= 5):
                    continue
                print(f"  {ship['name']} {year} schedule: {type(error).__name__}: {error}")
                if year == today.year:
                    problems.append(f"{ship['name']} schedule")
    known = {ship["id"] for ship in config["ships"]}
    trips = merge(old["expeditions"], found, config.get("extra_expeditions") or [])
    write_json("ships/index.json", {
        "videos": {key: value for key, value in clips.items() if key in known},
        "expeditions": [trip for trip in trips if trip["ship"] in known
                        and trip["end"] >= date(today.year - 1, 1, 1).isoformat()]})
    print(f"  {len(found)} expeditions read, {len(trips)} known")
    if problems:
        raise FetchError("no update for " + ", ".join(problems))


if __name__ == "__main__":
    refresh()
