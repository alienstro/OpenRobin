#!/bin/bash
# A private test desktop: a nested KDE session (virtual KWin on its own D-Bus) with a terminal
# that prints random lines, and the built app (`npm run build` first). No real session is touched.
#
#   scripts/nested-kwin.sh <workdir>          # starts it in the background
#   echo "shot name" > <workdir>/cmd          # Spectacle shot to <workdir>/shots/name.png
#   echo "ask some question" > <workdir>/cmd  # asks it (needs OPENROBIN_DEBUG_SIGNALS, set here)
#   echo "sig WINCH" > <workdir>/cmd           # sends a signal to the app (WINCH opens the box)
#   echo "run kcalc" > <workdir>/cmd           # starts a program inside the session
#   echo "quit" > <workdir>/cmd                # stops everything
#
# Environment: WIDTH, HEIGHT, SCALE (physical size and scale of the virtual screen), FILL=<lines> (default 2000, then the terminal waits), MOCK=1 (default: use
# scripts/mock-openrouter.mjs on :8787; MOCK=0 uses the key in .env), ONBOARD=1, SETTINGS=1.
# The app listens for the Chromium debug port on 9333: see scripts/cdp.mjs.
set -u
W=$(realpath -m "${1:?usage: nested-kwin.sh <workdir>}")
REPO=$(cd "$(dirname "$0")/.." && pwd)
if [ "${2:-}" != "--inner" ]; then
  mkdir -p "$W/shots"
  nohup dbus-run-session -- "$0" "$W" --inner > "$W/outer.log" 2>&1 &
  echo "started (log: $W/outer.log, commands: $W/cmd)"
  exit 0
fi
rm -f "$W/cmd"; mkfifo "$W/cmd"
# The nested session shares your HOME. Portal shortcuts would write to your real kglobalshortcutsrc,
# so it gets its own config and data folders (the portal needs the desktop entry in them).
mkdir -p "$W/xdg/config" "$W/xdg/data/applications"
cp "$HOME/.local/share/applications/dev.openrobin.OpenRobin.desktop" "$W/xdg/data/applications/" 2>/dev/null
export XDG_CONFIG_HOME="$W/xdg/config" XDG_DATA_HOME="$W/xdg/data"
# KWIN_WAYLAND_NO_PERMISSION_CHECKS lets a test tool send fake input to this KWin only.
KWIN_WAYLAND_NO_PERMISSION_CHECKS=1 kwin_wayland --virtual --socket wl-nest --width "${WIDTH:-1280}" --height "${HEIGHT:-800}" --scale "${SCALE:-1}" --no-lockscreen > "$W/kwin.log" 2>&1 &
sleep 3
export WAYLAND_DISPLAY=wl-nest XDG_SESSION_TYPE=wayland XDG_CURRENT_DESKTOP=KDE QT_QPA_PLATFORM=wayland
# The portal starts on demand with the environment of the outer session. Without this line, its
# dialogs (shortcuts, remote control) open on your REAL desktop.
dbus-update-activation-environment WAYLAND_DISPLAY QT_QPA_PLATFORM XDG_CURRENT_DESKTOP XDG_SESSION_TYPE XDG_CONFIG_HOME XDG_DATA_HOME
konsole --separate -e bash -c "for i in \$(seq 1 ${FILL:-2000}); do echo \"\$i \$(head -c 60 /dev/urandom | base64 -w0 | cut -c1-72)\"; [ \$i -gt 22 ] && sleep 0.7; done; sleep 99999" > "$W/konsole.log" 2>&1 &
sleep 5
MOCKENV="OPENROBIN_OPENROUTER_URL=http://127.0.0.1:8787/api/v1 OPENROUTER_API_KEY=mock"
[ "${MOCK:-1}" = 0 ] && MOCKENV=""
cd "$REPO"
# --password-store=basic: the keychain can hang in a bare session. The key comes from the env or .env.
env $MOCKENV OPENROBIN_DATA_DIR="$W/data" ELECTRON_ENABLE_LOGGING=1 OPENROBIN_DEBUG_TRACKER=1 \
  OPENROBIN_DEBUG_SIGNALS=1 OPENROBIN_ASK_FILE="$W/ask.txt" OPENROBIN_OPEN_ONBOARDING="${ONBOARD:-0}" \
  OPENROBIN_OPEN_SETTINGS="${SETTINGS:-0}" \
  npx electron-vite preview -- --password-store=basic --remote-debugging-port=9333 > "$W/app.log" 2>&1 &
sleep 14
PID=""
for p in $(pgrep -f "$REPO/node_modules/electron/dist/electron"); do
  ps -o args= -p "$p" | grep -q -- "--type" || PID=$p
done
echo "app pid $PID" > "$W/inner.log"
while read -r cmd rest < "$W/cmd"; do
  case "$cmd" in
    shot) spectacle -b -n -f -o "$W/shots/$rest.png" >> "$W/inner.log" 2>&1 ;;
    sig) kill "-$rest" "$PID" ;;
    ask) echo "$rest" > "$W/ask.txt"; kill -CONT "$PID" ;;
    run) bash -c "$rest" >> "$W/inner.log" 2>&1 & ;;
    quit) break ;;
  esac
done
kill "$PID" 2>/dev/null
pkill -P $$ 2>/dev/null
exit 0
