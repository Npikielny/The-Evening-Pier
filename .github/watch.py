"""Finds widgets whose data is too old and keeps one GitHub issue about it."""
import json
import subprocess
from datetime import datetime, timedelta, timezone
from pathlib import Path

TITLE = "The dashboard's data is out of date"
LIMIT = timedelta(days=2)  # a single bad day at one source is not worth an email


def find_old(data: Path, now: datetime) -> list[str]:
    if not (data / "refresher.json").exists():
        return []  # no home computer has been set up yet
    try:
        status = json.loads((data / "status.json").read_text())
    except FileNotFoundError:
        return ["The home computer has not sent any data yet."]
    finished = datetime.fromisoformat(status["finished"])
    if now - finished > LIMIT:
        return [f"The home computer has not sent anything since {finished:%B} {finished.day}. "
                "Check that it is on and online, then run ./install.sh there again."]
    lines = []
    for name, widget in status["widgets"].items():
        updated = widget.get("updated")
        if not updated:
            lines.append(f"{name} has never updated.")
        elif now - datetime.fromisoformat(updated) > LIMIT:
            when = datetime.fromisoformat(updated)
            lines.append(f"{name} last updated on {when:%B} {when.day}. Its source may be down or may have changed.")
    return lines


def gh(*arguments: str) -> str:
    return subprocess.run(["gh", *arguments], check=True, capture_output=True, text=True).stdout


def main() -> None:
    old = find_old(Path("data"), datetime.now(timezone.utc))
    issues = json.loads(gh("issue", "list", "--state", "open", "--limit", "100", "--json", "number,title"))
    number = next((str(issue["number"]) for issue in issues if issue["title"] == TITLE), None)
    print("\n".join(old) or "Everything is fresh.")
    if old and not number:
        gh("issue", "create", "--title", TITLE, "--body", "\n".join(f"- {line}" for line in old))
    elif number and not old:
        gh("issue", "close", number, "--comment", "Fresh data is arriving again.")


if __name__ == "__main__":
    main()
