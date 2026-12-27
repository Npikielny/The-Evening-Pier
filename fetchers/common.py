"""Things every fetcher needs: settings, web requests and safe file writes."""
from __future__ import annotations

import json
import os
import ssl
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

import certifi
import yaml

ROOT = Path(__file__).resolve().parent.parent
DATA = Path(os.environ.get("DASHBOARD_DATA", ROOT / "data"))
# Deliberately generic: it goes to every site we read from.
USER_AGENT = "daily-ocean-dashboard/1.0 (personal, non-commercial; one visit a day)"


# Python from python.org on a Mac comes without a list of trusted certificates.
SECURE = ssl.create_default_context()
SECURE.load_verify_locations(certifi.where())


class FetchError(Exception):
    """The source answered, but not with something we can use."""


def load_config() -> dict:
    path = Path(os.environ.get("DASHBOARD_CONFIG", ROOT / "config.yml"))
    return yaml.safe_load(path.read_text(encoding="utf-8"))


def get(url: str, timeout: int = 30, tries: int = 3) -> bytes:
    """Fetch a page. Retries brief failures, but not a plain "no" such as 404."""
    if not url.startswith("https://"):
        raise FetchError(f"refusing a link that is not https: {url[:80]}")
    for attempt in range(tries):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(request, timeout=timeout, context=SECURE) as reply:
                return reply.read()
        except urllib.error.HTTPError as error:
            if error.code < 500 and error.code != 429:
                raise
            last = error
            wait = error.headers.get("Retry-After", "")
            if wait.isdigit():
                time.sleep(min(int(wait), 60))
        except (urllib.error.URLError, TimeoutError, ConnectionError) as error:
            last = error
        time.sleep(2 * (attempt + 1))
    raise last


def read_json(name: str, default):
    try:
        return json.loads((DATA / name).read_text(encoding="utf-8"))
    except FileNotFoundError:
        return default


def write_bytes(name: str, content: bytes) -> None:
    """Replace a file in one step, so a crash never leaves half a file."""
    path = DATA / name
    path.parent.mkdir(parents=True, exist_ok=True)
    handle, temporary = tempfile.mkstemp(dir=path.parent, prefix=".new-")
    try:
        with os.fdopen(handle, "wb") as file:
            file.write(content)
        os.chmod(temporary, 0o644)
        os.replace(temporary, path)
    except BaseException:
        Path(temporary).unlink(missing_ok=True)
        raise


def write_json(name: str, value) -> None:
    write_bytes(name, (json.dumps(value, indent=1, ensure_ascii=False) + "\n").encode())
