"""Runs the daily refresh and sends the results to GitHub.

  python -m fetchers.run             refresh everything now
  python -m fetchers.run --if-due    do nothing unless a refresh is due (the timer uses this)
  python -m fetchers.run --only news refresh one widget
  python -m fetchers.run --no-push   keep the results on this computer
  python -m fetchers.run --by-hand   allowed on any computer until an always-on one is set up
"""
from __future__ import annotations

import argparse
import fcntl
import hashlib
import json
import os
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from .common import ROOT, load_config, read_json, write_json

# Widget, the module that fetches it, and how many minutes it may take.
# Satellite goes last because filling in a new place can take a while.
JOBS = {"news": ("news", 5), "ships": ("ships", 5), "photos": ("photos", 10),
        "ocean-heat": ("ocean_heat", 15), "satellite": ("satellite", 60)}
LOCAL = ROOT / ".local"  # never sent to GitHub
RETRY_AFTER = timedelta(hours=2)


def say(text: str) -> None:
    print(f"{datetime.now():%Y-%m-%d %H:%M:%S}  {text}", flush=True)


def git(*arguments: str, check: bool = True) -> subprocess.CompletedProcess:
    done = subprocess.run(["git", *arguments], cwd=ROOT, capture_output=True, text=True, timeout=600)
    if check and done.returncode:
        raise RuntimeError(f"git {arguments[0]} failed: {done.stderr.strip()[-500:]}")
    return done


def file_hash(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def state() -> dict:
    try:
        return json.loads((LOCAL / "state.json").read_text())
    except (FileNotFoundError, ValueError):
        return {}


def save_state(**changes) -> None:
    LOCAL.mkdir(exist_ok=True)
    temporary = LOCAL / "state.json.new"
    temporary.write_text(json.dumps({**state(), **changes}))
    temporary.replace(LOCAL / "state.json")


def due(config: dict, known: dict, now: datetime, settings: str) -> list[str]:
    """Which widgets to refresh right now."""
    local = now.astimezone(ZoneInfo(config["refresh"]["timezone"]))
    hour, minute = map(int, str(config["refresh"]["time"]).split(":"))
    today = local.replace(hour=hour, minute=minute, second=0, microsecond=0)
    scheduled = today if local >= today else today - timedelta(days=1)
    last = datetime.fromisoformat(known["full_run"]) if known.get("full_run") else None
    if not last or last < scheduled or known.get("settings") != settings:
        return list(JOBS)
    tried = datetime.fromisoformat(known.get("last_try") or known["full_run"])
    if known.get("failed") and now - tried >= RETRY_AFTER:
        return [job for job in JOBS if job in known["failed"]]
    return []


def refresh(jobs: list[str]) -> list[str]:
    """Run each fetcher on its own, so one failing source cannot affect another."""
    failed, status = [], read_json("status.json", {"widgets": {}})
    for job in jobs:
        module, minutes = JOBS[job]
        say(f"{job}: starting")
        try:
            code = subprocess.run([sys.executable, "-m", f"fetchers.{module}"], cwd=ROOT,
                                  timeout=minutes * 60).returncode
        except subprocess.TimeoutExpired:
            code = "too slow"
        now = datetime.now(timezone.utc).isoformat(timespec="seconds")
        widget = status["widgets"].setdefault(job, {})
        widget["ok"] = code == 0
        if code == 0:
            widget["updated"] = now
        else:
            failed.append(job)
        say(f"{job}: {'done' if code == 0 else 'failed, keeping the previous data'}")
    status["finished"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    write_json("status.json", status)
    return failed


def is_refresher(by_hand: bool = False) -> bool:
    """Only the computer named in data/refresher.json may publish, once one is named."""
    mine = LOCAL / "computer-id"
    named = read_json("refresher.json", {}).get("id")
    if by_hand and not named:
        return True
    return mine.exists() and mine.read_text().strip() == named


def sync(restart_arguments: list[str]) -> None:
    """Get the newest settings and code, then start again if the code changed."""
    before = git("rev-parse", "HEAD").stdout
    git("pull", "--rebase", "--autostash", "--quiet")
    changed = git("rev-parse", "HEAD").stdout != before
    needs = file_hash(ROOT / "fetchers" / "requirements.txt")
    if state().get("requirements") != needs:
        say("installing updated Python packages")
        subprocess.run([sys.executable, "-m", "pip", "install", "--quiet", "--disable-pip-version-check",
                        "-r", "fetchers/requirements.txt"], cwd=ROOT, check=True)
        save_state(requirements=needs)
    if changed:
        os.execv(sys.executable, [sys.executable, "-m", "fetchers.run", *restart_arguments, "--synced"])


def publish() -> None:
    git("add", "--all", "data")
    if git("diff", "--cached", "--quiet", check=False).returncode:
        git("-c", "user.name=Dashboard", "-c", "user.email=dashboard@localhost",
            "commit", "--quiet", "-m", f"Daily data, {datetime.now():%B} {datetime.now().day}")
    if git("rev-list", "--count", "@{upstream}..HEAD").stdout.strip() == "0":
        return
    for attempt in range(3):
        if git("push", "--quiet", check=attempt == 2).returncode == 0:
            return say("sent to GitHub. The website updates in a couple of minutes.")
        git("pull", "--rebase", "--autostash", "--quiet")


def main() -> int:
    parser = argparse.ArgumentParser(description="Refresh the dashboard's data.")
    parser.add_argument("--if-due", action="store_true")
    parser.add_argument("--only", choices=JOBS)
    parser.add_argument("--no-push", action="store_true")
    parser.add_argument("--by-hand", action="store_true")
    parser.add_argument("--synced", action="store_true", help=argparse.SUPPRESS)
    options = parser.parse_args()

    LOCAL.mkdir(exist_ok=True)
    lock = open(LOCAL / "lock", "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        say("a refresh is already running")
        return 0

    if not options.no_push:
        if not options.synced:
            sync([a for a in sys.argv[1:] if a != "--synced"])
        if not is_refresher(options.by_hand):
            say("your always-on computer does the refreshing, so there is nothing to do here. "
                "To use this one instead, run ./install.sh --take-over"
                if read_json("refresher.json", {}).get("id") else "run ./install.sh first, or use ./refresh.sh")
            return 0

    settings, now = file_hash(ROOT / "config.yml"), datetime.now(timezone.utc)
    jobs = [options.only] if options.only else due(load_config(), state(), now, settings) if options.if_due else list(JOBS)
    if jobs:
        failed = refresh(jobs)
        stamp = now.isoformat()
        still = [job for job in state().get("failed", []) if job not in jobs] + failed
        full = {"full_run": stamp, "settings": settings} if set(jobs) == set(JOBS) else {}
        save_state(last_try=stamp, failed=still, **full)
    if not options.no_push:
        publish()
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (RuntimeError, subprocess.SubprocessError) as problem:
        say(f"stopped: {problem}")
        sys.exit(1)
