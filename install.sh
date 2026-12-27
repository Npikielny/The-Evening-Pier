#!/usr/bin/env bash
# Sets this computer up to refresh the dashboard every day. Works on Linux and Mac.
#
#   ./install.sh               set up, or repair an earlier setup
#   ./install.sh --take-over   make this the computer that refreshes, instead of another one
#   ./install.sh --uninstall   stop refreshing from this computer
#
# To refresh by hand from a computer that is not always on, use ./refresh.sh.
set -euo pipefail
cd "$(dirname "$0")"
here=$(pwd -P)
name=evening-pier
label=local.$name
system=$(uname -s)
units="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
plist="$HOME/Library/LaunchAgents/$label.plist"
key="$HOME/.config/$name/github-key"

say() { printf '\n%s\n' "$*"; }
stop() { printf '\n%s\n' "$*" >&2; exit 1; }

uninstall() {
  if [ "$system" = Darwin ]; then
    launchctl bootout "gui/$(id -u)/$label" 2>/dev/null || true
    rm -f "${HOME:?}/Library/LaunchAgents/${label:?}.plist"
  else
    systemctl --user disable --now "$name.timer" 2>/dev/null || true
    rm -f "${units:?}/${name:?}.timer" "${units:?}/${name:?}.service"
    systemctl --user daemon-reload 2>/dev/null || true
  fi
  say "This computer no longer refreshes the dashboard. The website keeps its latest data."
  say "To finish, remove the key named \"$name\" from the repository's deploy keys on GitHub."
}

take_over=no
by_hand=no
case "${1:-}" in
  "") ;;
  --take-over) take_over=yes ;;
  --uninstall) uninstall; exit 0 ;;
  --by-hand) by_hand=yes ;; # how refresh.sh starts this
  *) stop "Use --take-over, --uninstall, or nothing." ;;
esac

[ "$(id -u)" -ne 0 ] || stop "Please run this as yourself, without sudo."
case "$system" in
  Linux) [ "$by_hand" = yes ] || command -v systemctl >/dev/null || stop "This Linux does not use systemd, which runs the daily timer." ;;
  Darwin)
    [ "$by_hand" = yes ] || case "$here" in "$HOME/Documents"*|"$HOME/Desktop"*|"$HOME/Downloads"*)
      stop "macOS keeps background jobs out of this folder. Move the project to your home folder, for example $HOME/the-evening-pier, and run this again." ;;
    esac ;;
  *) stop "This works on Linux and Mac only." ;;
esac
command -v git >/dev/null || stop "Install git first."
command -v ssh-keygen >/dev/null || stop "Install the SSH tools first (on Ubuntu or Debian: sudo apt install openssh-client)."
[ -d .git ] || stop "Get the project with \"git clone\", so it can send updates back to GitHub."
[ "$(git symbolic-ref --short -q HEAD)" = main ] || stop "Switch to the main branch first: git switch main"

python=""
for candidate in python3 python3.14 python3.13 python3.12 python3.11 python3.10; do
  if command -v "$candidate" >/dev/null && "$candidate" -c 'import sys; sys.exit(sys.version_info < (3, 10))'; then
    python=$candidate; break
  fi
done
if [ -z "$python" ]; then
  if [ "$system" = Darwin ]; then stop "Install Python 3.10 or newer from https://www.python.org/downloads/ and run this again."
  else stop "Install Python 3.10 or newer (on Ubuntu or Debian: sudo apt install python3 python3-venv) and run this again."; fi
fi

say "Installing what the refresh needs…"
[ -x .venv/bin/pip ] || "$python" -m venv .venv || stop "Python could not make its folder. On Ubuntu or Debian: sudo apt install python3-venv"
.venv/bin/python -m pip install --quiet --disable-pip-version-check -r fetchers/requirements.txt

# A key that can change this one repository and nothing else on the GitHub account.
origin=$(git config --get remote.origin.url)
repository=$(printf '%s' "$origin" | sed -E 's#^(https://([^@/]*@)?github\.com/|git@github\.com:|ssh://git@github\.com/)##; s#/$##; s#\.git$##')
[[ "$repository" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || stop "The project's address is not on GitHub: $origin"
can_push() { GIT_TERMINAL_PROMPT=0 git push --dry-run --quiet origin HEAD:refs/heads/setup-check 2>/dev/null; }
use_key() {
  git config core.sshCommand "ssh -i '$key' -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new"
  git remote set-url origin "https://github.com/$repository.git"
  git remote set-url --push origin "git@github.com:$repository.git"
}
git config user.name >/dev/null || git config user.name Dashboard
git config user.email >/dev/null || git config user.email dashboard@localhost
# By hand, use the GitHub sign-in this computer already has, if there is one.
if [ "$by_hand" = no ] || ! can_push; then
  if [ ! -f "$key" ]; then
    mkdir -p "$(dirname "$key")"
    chmod 700 "$(dirname "$key")"
    ssh-keygen -q -t ed25519 -N "" -C "$name" -f "$key"
  fi
  use_key
  until can_push; do
    say "Let this computer update the repository:"
    echo "  1. Open https://github.com/$repository/settings/keys/new"
    echo "  2. Title: $name"
    echo "  3. Key: $(cat "$key.pub")"
    echo "  4. Tick \"Allow write access\", then press \"Add key\""
    [ -t 0 ] || stop "Run this again in a terminal once the key is added."
    read -r -p "Press Enter when that is done. "
  done
fi

if [ "$by_hand" = yes ]; then
  say "Refreshing. This usually takes a minute or two…"
  exec .venv/bin/python -m fetchers.run --by-hand
fi

# Exactly one computer refreshes, so two never overwrite each other.
git pull --quiet --rebase --autostash
mkdir -p .local
[ -s .local/computer-id ] || "$python" -c 'import secrets; print(secrets.token_hex(8))' > .local/computer-id
mine=$(cat .local/computer-id)
current=$(sed -nE 's/.*"id": *"([0-9a-f]+)".*/\1/p' data/refresher.json 2>/dev/null || true)
if [ -n "$current" ] && [ "$current" != "$mine" ] && [ "$take_over" = no ]; then
  stop "Another computer already refreshes this dashboard. To switch to this one: ./install.sh --take-over"
fi
if [ "$current" != "$mine" ]; then
  printf '{"id": "%s"}\n' "$mine" > data/refresher.json
  git add data/refresher.json
  git commit --quiet -m "Refresh from a new computer" -- data/refresher.json
  git push --quiet
fi

say "Doing the first refresh. New places can take a few minutes…"
.venv/bin/python -m fetchers.run

# The timer checks every 15 minutes whether a refresh is due. That way a missed
# time is caught up, and changed settings are picked up the same day.
if [ "$system" = Darwin ]; then
  xml() { printf '%s' "$1" | sed 's/&/\&amp;/g; s/</\&lt;/g; s/>/\&gt;/g'; }
  mkdir -p "$(dirname "$plist")"
  cat > "$plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$label</string>
  <key>ProgramArguments</key><array>
    <string>$(xml "$here")/.venv/bin/python</string><string>-m</string><string>fetchers.run</string><string>--if-due</string>
  </array>
  <key>WorkingDirectory</key><string>$(xml "$here")</string>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string></dict>
  <key>StartInterval</key><integer>900</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>$(xml "$here")/.local/refresh.log</string>
  <key>StandardErrorPath</key><string>$(xml "$here")/.local/refresh.log</string>
</dict></plist>
PLIST
  launchctl bootout "gui/$(id -u)/$label" 2>/dev/null || true
  launchctl bootstrap "gui/$(id -u)" "$plist"
  say "All set. The log is in .local/refresh.log. Keep this Mac signed in; if it sleeps, it catches up when it wakes."
else
  mkdir -p "$units"
  escaped=${here//%/%%}
  cat > "$units/$name.service" <<UNIT
[Unit]
Description=Refresh the dashboard if it is due

[Service]
Type=oneshot
WorkingDirectory=$escaped
ExecStart="$escaped/.venv/bin/python" -m fetchers.run --if-due
TimeoutStartSec=2h
UNIT
  cat > "$units/$name.timer" <<UNIT
[Unit]
Description=Check every 15 minutes whether the dashboard needs a refresh

[Timer]
OnCalendar=*:0/15
RandomizedDelaySec=60
Persistent=true

[Install]
WantedBy=timers.target
UNIT
  systemctl --user daemon-reload
  systemctl --user enable --now --quiet "$name.timer"
  loginctl enable-linger "$(id -un)" 2>/dev/null || say "One more step, so it also runs while you are signed out: sudo loginctl enable-linger $(id -un)"
  say "All set. To see the log: journalctl --user -u $name"
fi
