#!/usr/bin/env bash
# Explicit native launch: prepare Wayland and run Tauri in this terminal.
# noVNC is opt-in through `bun run desktop-attach`.
set -euo pipefail
script_dir=$(dirname "${BASH_SOURCE[0]}")
repo=$(realpath "$script_dir/../../..")
desk="$repo/target/desktop"
export XDG_DATA_HOME="$repo/target/dev-data"

if [ -f /.dockerenv ] || [ -f /run/.containerenv ] || [ -z "${WAYLAND_DISPLAY:-}${DISPLAY:-}" ]; then
  if [ -f "$repo/target/desktop.env" ]; then
    # shellcheck source=/dev/null
    . "$repo/target/desktop.env"
  fi
  if [ -z "${SWAYSOCK:-}" ] || ! timeout 2 swaymsg -t get_version >/dev/null 2>&1; then
    bash "$repo/tooling/scripts/desktop/screen.sh"
  fi
  # shellcheck source=/dev/null
  . "$repo/target/desktop.env"
  export DBUS_SESSION_BUS_ADDRESS
  DBUS_SESSION_BUS_ADDRESS=$(python3 "$repo/tooling/scripts/desktop/lifecycle.py" dbus ensure --env-file "$repo/target/desktop.env" --address-only)
  unset DISPLAY WAYLAND_SOCKET

  # Send Study's HTTP links to persistent Chromium inside the container. It
  # shares localhost with Study, so OAuth can finish its callback. xdg-open tries
  # MIME handlers before BROWSER, hence both settings below. Keep them in target/
  # rather than changing the user's system browser or host configuration.
  export BROWSER="$repo/tooling/scripts/desktop/browser.sh"
  export XDG_CONFIG_HOME="$desk/config"
  mkdir -p "$XDG_CONFIG_HOME" "$XDG_DATA_HOME/applications"
  cat >"$XDG_CONFIG_HOME/mimeapps.list" <<'MIME'
[Default Applications]
x-scheme-handler/http=study-browser.desktop
x-scheme-handler/https=study-browser.desktop
MIME
  cat >"$XDG_DATA_HOME/applications/study-browser.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Study development browser
Exec="$BROWSER" %u
MimeType=x-scheme-handler/http;x-scheme-handler/https;
DESKTOP
fi

# Keep build output and errors in the invoking terminal. Ctrl+C reaches
# Cargo/the app through the foreground process group.
export WEBKIT_DISABLE_DMABUF_RENDERER=1
export GDK_BACKEND=wayland
bun run desktop:dev
