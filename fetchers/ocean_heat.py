"""World map of how far the sea surface is from normal, from NOAA OISST."""
from __future__ import annotations

import hashlib
import io
import json
import urllib.error
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

import h5py
import numpy as np
from PIL import Image

from .common import DATA, FetchError, get, load_config, read_json, write_bytes, write_json

BUCKET = ("https://noaa-cdr-sea-surface-temp-optimum-interpolation-pds.s3.amazonaws.com"
          "/data/v2.1/avhrr/")
MONTHS = 12
SIZE = (2160, 750)
SOUTH, NORTH, WEST = -60, 65, 30  # the map runs east from 30°E, so no reef is cut in half
LAND = np.array([58, 88, 94.0])
# Degrees Fahrenheit from normal, and the colour for it.
STOPS = [(-5, (14, 61, 126)), (-3, (35, 112, 205)), (-1.5, (120, 178, 240)),
         (-0.4, (236, 238, 236)), (0.4, (236, 238, 236)), (1.5, (246, 178, 150)),
         (3, (224, 84, 66)), (5, (140, 20, 40))]


def download(day: date) -> bytes | None:
    name = f"{BUCKET}{day:%Y%m}/oisst-avhrr-v02r01.{day:%Y%m%d}"
    for ending in (".nc", "_preliminary.nc"):
        try:
            return get(name + ending, timeout=60)
        except urllib.error.HTTPError as error:
            if error.code not in (403, 404):
                raise
    return None


def read_anomaly(content: bytes) -> np.ndarray:
    """Degrees Fahrenheit from normal; rows go south to north, columns from 0°E."""
    with h5py.File(io.BytesIO(content)) as file:
        raw = file["anom"][0, 0].astype(float)
    if raw.shape != (720, 1440):
        raise FetchError("the ocean temperature file has a new layout")
    values = np.where(raw < -900, np.nan, raw * 0.01 * 1.8)
    if not 0.5 < np.isfinite(values).mean() < 0.9 or np.nanmax(np.abs(values)) > 40:
        raise FetchError("the ocean temperature values look wrong")
    return values


def region_average(values: np.ndarray, box: list[float]) -> float | None:
    west, east, south, north = box
    latitudes = np.arange(720) * 0.25 - 89.875
    longitudes = np.arange(1440) * 0.25 + 0.125
    rows = (latitudes > south) & (latitudes < north)
    across = (longitudes - west) % 360
    columns = across < (east - west) % 360
    patch = values[np.ix_(rows, columns)]
    if not np.isfinite(patch).any():
        return None
    weights = np.cos(np.radians(latitudes[rows]))[:, None] * np.isfinite(patch)
    return round(float((np.nan_to_num(patch) * weights).sum() / weights.sum()), 1)


def draw(values: np.ndarray) -> bytes:
    latitudes = np.arange(720) * 0.25 - 89.875
    crop = values[(latitudes > SOUTH) & (latitudes < NORTH)][::-1]
    crop = np.roll(crop, -WEST * 4, 1)
    land = np.isnan(crop)
    # Carry sea colours a little way inland, so coasts do not look washed out.
    filled, known = np.where(land, 0, crop), (~land).astype(float)
    for _ in range(12):
        steps = [(shift, axis) for shift in (1, -1) for axis in (0, 1)]
        total = sum(np.roll(filled * known, *step) for step in steps)
        count = sum(np.roll(known, *step) for step in steps)
        new = (known == 0) & (count > 0)
        filled[new], known[new] = total[new] / count[new], 1

    def enlarge(array):
        image = Image.fromarray(array.astype("float32"))
        return np.asarray(image.resize(SIZE, Image.Resampling.BICUBIC))

    smooth = enlarge(filled)
    points = [stop for stop, _ in STOPS]
    colours = np.stack([np.interp(smooth, points, [colour[i] for _, colour in STOPS])
                        for i in range(3)], -1)
    mask = np.clip((enlarge(land.astype(float)) - 0.35) / 0.3, 0, 1)[..., None]
    out = io.BytesIO()
    Image.fromarray((colours * (1 - mask) + LAND * mask).astype("uint8")).save(
        out, "WEBP", quality=84, method=6)
    return out.getvalue()


def month_ends(latest: date, count: int) -> list[date]:
    days, first = [], latest.replace(day=1)
    for _ in range(count):
        last = first - timedelta(1)
        days.append(last)
        first = last.replace(day=1)
    return days[::-1]


def refresh() -> None:
    regions = load_config()["ocean_heat_regions"]
    key = hashlib.sha1(json.dumps(regions, sort_keys=True).encode()).hexdigest()[:8]
    old = {entry["date"]: entry for entry in read_json("ocean-heat/index.json", {"dates": []})["dates"]}

    latest, content = None, None
    for back in range(1, 25):  # new days appear one or two weeks late at worst
        latest = date.today() - timedelta(back)
        content = download(latest)
        if content:
            break
    if not content:
        raise FetchError("no recent ocean temperature file")

    def entry_for(day: date, content: bytes | None = None):
        name = day.isoformat()
        if name in old and old[name].get("regions_key") == key and (DATA / "ocean-heat" / f"{name}.webp").exists():
            return old[name]
        content = content or download(day)
        if not content:
            return None
        values = read_anomaly(content)
        write_bytes(f"ocean-heat/{name}.webp", draw(values))
        averages = {region: region_average(values, box) for region, box in regions.items()}
        return {"date": name, "file": f"{name}.webp", "regions_key": key,
                "regions": {region: value for region, value in averages.items() if value is not None}}

    newest = entry_for(latest, content)
    with ThreadPoolExecutor(3) as pool:
        entries = [entry for entry in pool.map(entry_for, month_ends(latest, MONTHS - 1)) if entry]
    entries.append(newest)
    write_json("ocean-heat/index.json", {
        "map": {"west": WEST, "south": SOUTH, "north": NORTH}, "regions": regions, "dates": entries})
    keep = {entry["file"] for entry in entries}
    for path in (DATA / "ocean-heat").glob("*.webp"):
        if path.name not in keep:
            path.unlink()
    print(f"  map for {latest}, {len(entries)} dates in all")


if __name__ == "__main__":
    refresh()
