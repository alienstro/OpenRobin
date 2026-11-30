#!/usr/bin/env bash
# Installs a .desktop file so xdg-desktop-portal can identify the dev build (Wayland GlobalShortcuts).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
mkdir -p "$DIR"
cat > "$DIR/dev.openrobin.OpenRobin.desktop" <<DESK
[Desktop Entry]
Type=Application
Name=openrobin
Comment=AI buddy next to your cursor
Exec=$ROOT/node_modules/electron/dist/electron $ROOT
Icon=dialog-information
Terminal=false
Categories=Utility;
NoDisplay=true
DESK
update-desktop-database "$DIR" 2>/dev/null || true
echo "installed $DIR/dev.openrobin.OpenRobin.desktop"
