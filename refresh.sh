#!/usr/bin/env bash
# Refreshes the dashboard once and publishes it. Installs no timer.
# Use this until an always-on computer is set up with ./install.sh.
exec "$(dirname "$0")/install.sh" --by-hand
