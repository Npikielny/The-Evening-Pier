import io
import json
import random
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import h5py
import numpy as np
import pytest

from fetchers import common, news, ocean_heat, photos, run, satellite, ships

sys.path.insert(0, str(common.ROOT / ".github"))
import watch  # noqa: E402

CONFIG = common.load_config()


# Settings

def test_settings_are_complete():
    ids = [place["id"] for place in CONFIG["places"]]
    assert len(ids) == len(set(ids))
    for place in CONFIG["places"]:
        assert -80 < place["latitude"] < 80 and -180 <= place["longitude"] <= 180
    datetime.strptime(CONFIG["refresh"]["time"], "%H:%M")


# Satellite

def test_moving_a_place_starts_a_new_folder():
    place = dict(CONFIG["places"][0])
    before = satellite.frame_id(place)
    assert satellite.frame_id(place) == before
    assert satellite.frame_id({**place, "latitude": place["latitude"] + 0.01}) != before
    assert satellite.frame_id({**place, "width_km": place["width_km"] + 1}) != before


@pytest.mark.parametrize("latitude, longitude, tile", [
    (40.797, -73.968, "18/T/WL"), (25.697, -80.166, "17/R/NJ"), (-18.101, 179.346, "60/K/YF"), (36.622, -121.9, "10/S/EF")])
def test_satellite_tiles(latitude, longitude, tile):
    assert tile in satellite.Frame(latitude, longitude, 8).tiles()


def test_backfill_keeps_the_clearest_day_of_each_month_and_the_newest():
    clouds = {"2026-01-03": 4, "2026-01-09": 1, "2026-02-02": 30, "2026-03-01": 0, "2026-03-20": 2}
    assert satellite.choose(clouds, set(), 6, True) == ["2026-01-09", "2026-03-01", "2026-03-20"]


def test_daily_run_skips_cloudy_days_and_near_repeats():
    clouds = {"2026-03-02": 0, "2026-03-10": 0, "2026-03-12": 0, "2026-03-15": 50}
    assert satellite.choose(clouds, {"2026-03-01"}, 6, False) == ["2026-03-12"]


def test_months_back_crosses_the_year():
    assert satellite.months_back(date(2026, 2, 5), 3) == [(2026, 2), (2026, 1), (2025, 12)]


# Ocean heat

def sample_ocean(fill=100):
    raw = np.full((1, 1, 720, 1440), fill, dtype="int16")
    raw[..., :400] = -999
    out = io.BytesIO()
    with h5py.File(out, "w") as file:
        file["anom"] = raw
    return out.getvalue()


def test_reads_anomaly_in_fahrenheit():
    values = ocean_heat.read_anomaly(sample_ocean())
    assert np.isnan(values[0, 0]) and values[0, 700] == pytest.approx(1.8)


def test_rejects_nonsense():
    with pytest.raises(common.FetchError):
        ocean_heat.read_anomaly(sample_ocean(fill=9000))


def test_region_can_cross_the_date_line():
    values = np.zeros((720, 1440))
    values[:, 700:740] = 4  # 175°E to 175°W
    assert ocean_heat.region_average(values, [175, -175, -10, 10]) == 4
    assert ocean_heat.region_average(values, [174, -174, -10, 10]) == pytest.approx(3.3)
    assert ocean_heat.region_average(np.full((720, 1440), np.nan), [0, 10, 0, 10]) is None


def test_month_ends():
    assert ocean_heat.month_ends(date(2026, 3, 9), 2) == [date(2026, 1, 31), date(2026, 2, 28)]


# Photos

def photo(key):
    return {"id": key, "title": key}


def test_photos_are_not_repeated_until_the_pool_runs_out():
    pool, shown, seen = [photo(str(n)) for n in range(7)], {}, []
    for day in range(1, 5):
        today = photos.choose([], pool, shown, 2, random.Random(day))
        seen += [p["id"] for p in today]
        shown |= {p["id"]: f"2026-01-0{day}" for p in today}
    assert len(set(seen[:7])) == 7
    assert seen[7] in seen[:2]  # the longest unseen comes back first


def test_own_picks_go_first():
    assert photos.choose([photo("mine")], [photo("a")], {}, 2, random.Random(1))[0]["id"] == "mine"


def test_commons_reply():
    page = {"pageid": 5, "title": "File:Moth_wing.jpg", "imageinfo": [{
        "thumburl": "https://thumb.example/1280px-Moth.jpg?utm_source=x", "descriptionurl": "https://commons.example/Moth",
        "mime": "image/jpeg", "width": 4000, "height": 3000, "extmetadata": {
            "Artist": {"value": '<a href="//x">Ann &amp; Bo</a> ( https://orcid.org/1 )'},
            "LicenseShortName": {"value": "CC BY 4.0"}, "LicenseUrl": {"value": "javascript:alert(1)"}}}]}
    small = {**page, "pageid": 6, "imageinfo": [{**page["imageinfo"][0], "width": 300}]}
    [found] = photos.parse_commons({"query": {"pages": [page, small]}})
    assert (found["title"], found["artist"], found["licence_url"]) == ("Moth wing", "Ann & Bo", "")
    assert found["image"] == "https://thumb.example/1280px-Moth.jpg"


# News

FEED = b"""<rss version="2.0"><channel><title>T</title>
<item><title>Otters nap in kelp</title><link>https://x.example/1</link><description>&lt;p&gt;So &lt;b&gt;cosy&lt;/b&gt;.&lt;/p&gt;</description><pubDate>Sat, 26 Dec 2026 10:00:00 +0000</pubDate></item>
<item><title>Bad link</title><link>javascript:alert(1)</link><pubDate>Sat, 26 Dec 2026 10:00:00 +0000</pubDate></item>
<item><title>Whale killed</title><link>https://x.example/2</link><pubDate>Fri, 25 Dec 2026 10:00:00 +0000</pubDate></item>
<item><title>Old coral story</title><link>https://x.example/3</link><pubDate>Fri, 25 Dec 2020 10:00:00 +0000</pubDate></item>
</channel></rss>"""


def test_news():
    stories = news.parse_feed(FEED, "T")
    assert [s["title"] for s in stories] == ["Otters nap in kelp", "Whale killed", "Old coral story"]
    assert (stories[0]["summary"], stories[0]["topic"], stories[2]["topic"]) == ("So cosy .", "Wildlife", "Reefs")
    assert [s["title"] for s in news.tidy(stories * 2, ["killed"], "2026-12-01")] == ["Otters nap in kelp"]


# Ships

@pytest.mark.parametrize("text, expected", [
    ("June 28 – July 21, 2026", ("2026-06-28", "2026-07-21")), ("From November 2-16", ("2026-11-02", "2026-11-16")),
    ("July 19-August 13, 2026", ("2026-07-19", "2026-08-13")), ("December 20, 2026 to January 5, 2027", ("2026-12-20", "2027-01-05")),
    ("December 20 - January 5", ("2026-12-20", "2027-01-05")), ("In 2026", None), ("February 30 - March 2, 2026", None)])
def test_expedition_dates(text, expected):
    assert ships.parse_range(text, 2026) == expected


def test_nautilus_page():
    page = """<h3><a href="/cruise/na179">Deep-Sea Habitats</a></h3><div>June 28 &ndash; July 21, 2026</div><a href="/cruise/na179">NA179</a>"""
    [trip] = ships.parse_page(page, "nautilus", 2026)
    assert (trip["code"], trip["name"], trip["start"], trip["dives"]) == ("NA179", "Deep-Sea Habitats", "2026-06-28", True)


def test_noaa_page_does_not_borrow_a_neighbours_dates():
    page = """<h3>Shipwreck Coast</h3><p>July 13-28, 2026</p><h3>2026 Cook Islands ROV Exploration (EX2605)</h3>
    <p>Photo from the <a href="/cruise/na176">earlier</a> trip.</p><p><b>July 19-August 13, 2026</b></p><p>Live Video</p>
    <h3>American Samoa Mapping (EX2607)</h3><p>Dates to come</p><h3>Wake Island (NA181)</h3><p>August 20-September 18, 2026</p>"""
    trips = {trip["code"]: trip for trip in ships.parse_page(page, "okeanos", 2026)}
    assert set(trips) == {"EX2605", "NA181"}
    assert (trips["EX2605"]["start"], trips["EX2605"]["dives"], trips["NA181"]["ship"]) == ("2026-07-19", True, "nautilus")


def test_added_expeditions_win():
    trips = ships.merge([{"code": "NA1", "name": "Old", "start": "2026-01-01", "dives": True, "ship": "nautilus", "end": "2026-01-02", "url": ""}],
                        [], [{"ship": "nautilus", "code": "NA1", "start": date(2026, 2, 1), "end": date(2026, 2, 9)}])
    assert [(t["name"], t["start"]) for t in trips] == [("Old", "2026-02-01")]


# The daily run

def when(text):
    return datetime.fromisoformat(text).replace(tzinfo=timezone.utc)


def test_refresh_is_due_once_a_day_and_catches_up():
    config = {"refresh": {"time": "05:30", "timezone": "America/New_York"}}
    known = {"full_run": when("2026-12-26T10:31").isoformat(), "settings": "a", "failed": []}
    assert run.due(config, {}, when("2026-12-26T03:00"), "a") == list(run.JOBS)
    assert run.due(config, known, when("2026-12-27T10:29"), "a") == []
    assert run.due(config, known, when("2026-12-27T10:31"), "a") == list(run.JOBS)
    assert run.due(config, known, when("2026-12-29T02:00"), "a") == list(run.JOBS)  # was switched off
    assert run.due(config, known, when("2026-12-26T12:00"), "b") == list(run.JOBS)  # settings changed


def test_failed_widgets_are_tried_again_later():
    config = {"refresh": {"time": "05:30", "timezone": "America/New_York"}}
    known = {"full_run": when("2026-12-26T10:31").isoformat(), "last_try": when("2026-12-26T12:40").isoformat(), "settings": "a", "failed": ["news"]}
    assert run.due(config, known, when("2026-12-26T14:00"), "a") == []
    assert run.due(config, known, when("2026-12-26T14:41"), "a") == ["news"]


def test_a_crash_never_leaves_half_a_file(tmp_path, monkeypatch):
    monkeypatch.setattr(common, "DATA", tmp_path)
    common.write_json("a/b.json", {"x": 1})
    with pytest.raises(TypeError):
        common.write_bytes("a/b.json", "not bytes")
    assert common.read_json("a/b.json", None) == {"x": 1}
    assert [p.name for p in (tmp_path / "a").iterdir()] == ["b.json"]


# The alert

def test_alert(tmp_path: Path):
    now = when("2026-12-27T15:00")
    assert watch.find_old(tmp_path, now) == []
    (tmp_path / "refresher.json").write_text("{}")
    assert "not sent any data" in watch.find_old(tmp_path, now)[0]

    def status(finished, updated):
        stamp = lambda hours: (now - timedelta(hours=hours)).isoformat()  # noqa: E731
        (tmp_path / "status.json").write_text(json.dumps({"finished": stamp(finished), "widgets": {"news": {"updated": stamp(updated)}}}))
        return watch.find_old(tmp_path, now)
    assert status(5, 30) == []
    assert "news last updated" in status(5, 72)[0]
    assert "home computer" in status(60, 60)[0]


def test_by_hand_only_until_an_always_on_computer_is_named(tmp_path, monkeypatch):
    monkeypatch.setattr(common, "DATA", tmp_path / "data")
    monkeypatch.setattr(run, "LOCAL", tmp_path)
    assert run.is_refresher(by_hand=True) and not run.is_refresher()
    common.write_json("refresher.json", {"id": "abc"})
    assert not run.is_refresher(by_hand=True)
    (tmp_path / "computer-id").write_text("abc\n")
    assert run.is_refresher() and run.is_refresher(by_hand=True)
