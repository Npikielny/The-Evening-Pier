"""Satellite pictures of each place, from the free Sentinel-2 archive.

Every clear picture is kept, so the history grows over time. A new place (or a
place that was moved) also gets one picture a month going back a few years.
"""
from __future__ import annotations

import hashlib
import io
import os
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

# These have to be set before rasterio is loaded.
os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
os.environ.setdefault("GDAL_HTTP_TIMEOUT", "30")
os.environ.setdefault("GDAL_HTTP_MAX_RETRY", "3")
os.environ.setdefault("GDAL_HTTP_RETRY_DELAY", "2")

import mgrs
import numpy as np
import rasterio
from PIL import Image
from rasterio.enums import Resampling
from rasterio.transform import from_origin
from rasterio.vrt import WarpedVRT
from rasterio.warp import transform

from .common import FetchError, get, load_config, read_json, write_bytes, write_json

BUCKET = "https://sentinel-cogs.s3.us-west-2.amazonaws.com/"
SIZE = (1200, 900)
CLOUD_CLASSES = [3, 8, 9, 10]  # cloud shadow, probable cloud, cloud, thin cloud
DEFAULT_CLOUD_LIMIT = 6
DAYS_BETWEEN = 4  # neighbouring satellite passes look alike, so keep one of them
LOOK_BACK = 45  # days checked on an ordinary run, in case the computer was off


def frame_id(place: dict) -> str:
    """Changes when a place is moved, so old and new framings never mix."""
    key = f"{place['latitude']:.4f},{place['longitude']:.4f},{place['width_km']:.2f}"
    return hashlib.sha1(key.encode()).hexdigest()[:8]


class Frame:
    """The rectangle of ground a picture covers."""

    def __init__(self, latitude: float, longitude: float, width_km: float):
        self.width = width_km * 1000
        self.height = self.width * 3 / 4
        zone = int((longitude + 180) // 6) % 60 + 1
        self.crs = f"EPSG:{(32600 if latitude >= 0 else 32700) + zone}"
        xs, ys = transform("EPSG:4326", self.crs, [longitude], [latitude])
        self.x, self.y = xs[0], ys[0]

    def tiles(self) -> list[str]:
        """Satellite tiles that could hold part of the frame, such as 18/T/WL."""
        w, h = self.width / 2, self.height / 2
        xs = [self.x + dx for dx in (0, -w, w, -w, w)]
        ys = [self.y + dy for dy in (0, -h, -h, h, h)]
        lons, lats = transform(self.crs, "EPSG:4326", xs, ys)
        names = [mgrs.MGRS().toMGRS(la, lo, MGRSPrecision=0) for la, lo in zip(lats, lons)]
        tiles = [re.fullmatch(r"(\d+)([A-Z])([A-Z]{2})", name).groups() for name in names]
        return list(dict.fromkeys("/".join(tile) for tile in tiles))

    def read(self, scenes: list[str], asset: str, shape: tuple[int, int], how) -> np.ndarray:
        """Cut the frame out of one day's scenes and join the pieces."""
        rows, columns = shape
        grid = from_origin(self.x - self.width / 2, self.y + self.height / 2,
                           self.width / columns, self.height / rows)
        joined = None
        for scene in scenes:
            with rasterio.open(f"/vsicurl/{BUCKET}{scene}{asset}") as source:
                with WarpedVRT(source, crs=self.crs, transform=grid, width=columns, height=rows,
                               resampling=how, src_nodata=0, nodata=0) as view:
                    piece = view.read()
            joined = piece if joined is None else np.where(joined.max(0) == 0, piece, joined)
            if (joined.max(0) > 0).all():
                break
        return joined


def list_scenes(tiles: list[str], months: list[tuple[int, int]]) -> dict[str, list[str]]:
    """All scenes in the given months, grouped by day."""

    def one(job):
        tile, (year, month) = job
        prefix = f"sentinel-s2-l2a-cogs/{tile}/{year}/{month}/"
        page = get(f"{BUCKET}?list-type=2&delimiter=/&prefix={prefix}").decode()
        return re.findall(r"<Prefix>([^<]+_L2A/)</Prefix>", page)

    days: dict[str, list[str]] = {}
    with ThreadPoolExecutor(16) as pool:
        for found in pool.map(one, [(tile, month) for tile in tiles for month in months]):
            for scene in found:
                stamp = re.search(r"_(\d{4})(\d{2})(\d{2})_", scene)
                if stamp:
                    days.setdefault("-".join(stamp.groups()), []).append(scene)
    return days


def cloudiness(frame: Frame, scenes: list[str]) -> float | None:
    """Percentage of the frame under cloud, or None if the picture is incomplete."""
    try:
        classes = frame.read(scenes, "SCL.tif", (60, 80), Resampling.nearest)[0]
    except (rasterio.errors.RasterioError, OSError):
        return None
    if (classes == 0).mean() > 0.01:
        return None
    return float(np.isin(classes, CLOUD_CLASSES).mean() * 100)


def picture(frame: Frame, scenes: list[str]) -> bytes:
    columns = int(min(max(frame.width / 10, 64), 2 * SIZE[0]))
    pixels = frame.read(scenes, "TCI.tif", (columns * 3 // 4, columns), Resampling.bilinear)
    if (pixels.max(0) == 0).mean() > 0.01:
        raise FetchError("the picture has missing parts")
    image = Image.fromarray(np.moveaxis(pixels, 0, 2).astype("uint8"))
    out = io.BytesIO()
    image.resize(SIZE, Image.Resampling.LANCZOS).save(out, "WEBP", quality=82, method=6)
    return out.getvalue()


def months_back(today: date, count: int) -> list[tuple[int, int]]:
    index = today.year * 12 + today.month - 1
    return [((index - n) // 12, (index - n) % 12 + 1) for n in range(count)]


def choose(clouds: dict[str, float], have: set[str], limit: float, backfill: bool) -> list[str]:
    """Pick which days to save out of the days we measured."""
    clear = {day: cloud for day, cloud in clouds.items() if cloud <= limit}
    if backfill:
        best: dict[str, str] = {}
        for day in sorted(clear):
            month = day[:7]
            if month not in best or clear[day] < clear[best[month]]:
                best[month] = day
        chosen = set(best.values())
        if clear:
            chosen.add(max(clear))
        return sorted(chosen - have)
    chosen = []
    kept = [date.fromisoformat(day) for day in have]
    for day in sorted(clear, reverse=True):
        when = date.fromisoformat(day)
        if all(abs((when - other).days) >= DAYS_BETWEEN for other in kept):
            chosen.append(day)
            kept.append(when)
    return sorted(chosen)


def refresh_place(place: dict, years: float, today: date) -> dict:
    folder = f"satellite/{place['id']}/{frame_id(place)}"
    index = read_json(f"{folder}/index.json", {"filled": False, "pictures": []})
    pictures = {entry["date"]: entry for entry in index["pictures"]}
    frame = Frame(place["latitude"], place["longitude"], place["width_km"])
    backfill = not index["filled"]
    months = months_back(today, round(years * 12) + 1) if backfill else sorted(
        {((today - timedelta(d)).year, (today - timedelta(d)).month) for d in range(LOOK_BACK)})

    days = list_scenes(frame.tiles(), months)
    if not days:
        raise FetchError(f"no satellite passes listed for {place['name']}")
    oldest = (today - timedelta(LOOK_BACK)).isoformat()
    todo = [day for day in days if day not in pictures and (backfill or day >= oldest)]
    with ThreadPoolExecutor(16) as pool:
        measured = dict(zip(todo, pool.map(lambda day: cloudiness(frame, days[day]), todo)))
        limit = place.get("cloud_limit") or DEFAULT_CLOUD_LIMIT
        clouds = {day: cloud for day, cloud in measured.items() if cloud is not None}
        chosen = choose(clouds, set(pictures), limit, backfill)
        if backfill and not chosen and not pictures and clouds:
            chosen = [min(clouds, key=clouds.get)]  # a very cloudy place still gets one

        def save(day):
            try:
                write_bytes(f"{folder}/{day}.webp", picture(frame, days[day]))
                return day
            except (rasterio.errors.RasterioError, OSError, FetchError) as error:
                print(f"  {place['name']} {day}: skipped ({type(error).__name__})")

        saved = [day for day in pool.map(save, chosen) if day]
    if chosen and not saved:
        raise FetchError(f"could not download any pictures of {place['name']}")
    for day in saved:
        pictures[day] = {"date": day, "file": f"{day}.webp"}
    write_json(f"{folder}/index.json", {
        "filled": True, "latitude": place["latitude"], "longitude": place["longitude"],
        "width_km": place["width_km"], "pictures": [pictures[day] for day in sorted(pictures)]})
    print(f"  {place['name']}: {len(saved)} new, {len(pictures)} in all")
    return {"folder": folder, "newest": max(pictures) if pictures else None}


def refresh() -> None:
    config = load_config()
    today = date.today()
    places, problems = read_json("satellite/index.json", {}), []
    wanted = {place["id"] for place in config["places"]}
    places = {key: value for key, value in places.items() if key in wanted}
    for place in config["places"]:
        try:
            places[place["id"]] = refresh_place(place, config["satellite"]["history_years"], today)
        except Exception as error:  # one bad place must not stop the others
            print(f"  {place['name']}: {type(error).__name__}: {error}")
            problems.append(place["name"])
    write_json("satellite/index.json", places)
    if problems:
        raise FetchError("no update for " + ", ".join(problems))


if __name__ == "__main__":
    refresh()
