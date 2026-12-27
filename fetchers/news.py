"""Ocean headlines from the feeds in config.yml. Only headline, summary and link are kept."""
from __future__ import annotations

import calendar
import re
from datetime import datetime, timedelta, timezone

import feedparser

from .common import FetchError, get, load_config, read_json, write_json
from .photos import plain, shorten

# The first topic with a matching word wins.
TOPICS = {
    "Reefs": r"coral|reef|bleach\w*|parrotfish|atoll",
    "Deep sea": r"deep[- ]sea|deep[- ]ocean|abyss\w*|seafloor|hydrothermal|trench|seamount\w*|midwater|submersible|shipwreck\w*",
    "Wildlife": r"whale\w*|dolphin\w*|porpoise\w*|seals?|sea lions?|otters?|sharks?|rays?|manta|turtles?|octopus\w*|squid\w*"
                r"|jellyfish|seabird\w*|penguin\w*|puffin\w*|fish|fishes|crabs?|lobster\w*|manatee\w*|seahorse\w*|kelp|plankton|species",
}


def topic(text: str) -> str:
    for name, words in TOPICS.items():
        if re.search(rf"\b(?:{words})\b", text, re.I):
            return name
    return "Ocean"


def parse_feed(content: bytes, source: str) -> list[dict]:
    stories = []
    for entry in feedparser.parse(content).entries:
        link, title = entry.get("link", ""), plain(entry.get("title"))
        when = entry.get("published_parsed") or entry.get("updated_parsed")
        if not title or not when or not link.startswith(("https://", "http://")):
            continue
        summary = re.sub(r"\s*(The post .* appeared first on .*|\[(…|\.\.\.)\])\s*$", "", plain(entry.get("summary")))
        stories.append({
            "title": title, "summary": "" if summary == title else shorten(summary, 180),
            "link": re.sub(r"^http://", "https://", link), "source": source,
            "date": datetime.fromtimestamp(calendar.timegm(when), timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "topic": topic(f"{title} {summary}")})
    return stories


def tidy(stories: list[dict], skip_words: list[str], oldest: str) -> list[dict]:
    skip = re.compile(rf"\b(?:{'|'.join(map(re.escape, skip_words))})\b", re.I) if skip_words else None
    kept, titles = {}, set()
    for story in sorted(stories, key=lambda s: s["date"], reverse=True):
        key = re.sub(r"\W+", "", story["title"]).lower()
        if story["date"] < oldest or story["link"] in kept or key in titles:
            continue
        if skip and skip.search(f"{story['title']} {story['summary']}"):
            continue
        kept[story["link"]] = story
        titles.add(key)
    return list(kept.values())[:60]


def refresh() -> None:
    config = load_config()["news"]
    stories, problems = [], []
    for feed in config["feeds"]:
        try:
            found = parse_feed(get(feed["url"]), feed["name"])
            if not found:
                raise FetchError("the feed is empty")
            stories += found
        except Exception as error:
            print(f"  {feed['name']}: {type(error).__name__}: {error}")
            problems.append(feed["name"])
    if not stories:
        raise FetchError("no feed answered")
    names = {feed["name"] for feed in config["feeds"]}
    earlier = [s for s in read_json("news/index.json", {"stories": []})["stories"] if s["source"] in names]
    oldest = (datetime.now(timezone.utc) - timedelta(config["keep_days"])).strftime("%Y-%m-%dT%H:%M:%SZ")
    kept = tidy(stories + earlier, config.get("skip_words") or [], oldest)
    write_json("news/index.json", {"stories": kept})
    print(f"  {len(kept)} stories")
    if problems:
        raise FetchError("no answer from " + ", ".join(problems))


if __name__ == "__main__":
    refresh()
