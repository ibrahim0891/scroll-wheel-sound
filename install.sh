#!/usr/bin/env bash
set -euo pipefail

UUID="scroll-wheel-sound@ibrahim"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TARGET_DIR="$HOME/.local/share/gnome-shell/extensions/$UUID"

echo "Generating fallback WAV assets..."
gjs -m "$ROOT_DIR/scripts/generate-sounds.js"

echo "Compiling GSettings schema..."
glib-compile-schemas "$ROOT_DIR/schemas"

echo "Installing to $TARGET_DIR..."
mkdir -p "$TARGET_DIR"
rm -rf "$TARGET_DIR/src" "$TARGET_DIR/schemas" "$TARGET_DIR/sounds"
cp "$ROOT_DIR/metadata.json" "$ROOT_DIR/extension.js" "$ROOT_DIR/prefs.js" "$ROOT_DIR/setup-global-input.sh" "$TARGET_DIR/"
chmod +x "$TARGET_DIR/setup-global-input.sh"
cp -r "$ROOT_DIR/src" "$ROOT_DIR/schemas" "$ROOT_DIR/sounds" "$TARGET_DIR/"
chmod +x "$TARGET_DIR/src/inputHelper.py"

if [[ "${1:-}" == "--global" ]]; then
    echo "Installing udev uaccess rule for all-app Wayland input..."
    sudo "$TARGET_DIR/setup-global-input.sh"
fi

echo "Installed $UUID."
if gnome-extensions list | grep -qx "$UUID"; then
    gnome-extensions disable "$UUID" || true
    sleep 0.5
    gnome-extensions enable "$UUID" || true
    echo "Extension reloaded and enabled."
else
    echo "Note: On Wayland, log out and back in once so GNOME Shell discovers the new extension, then run:"
    echo "  gnome-extensions enable $UUID"
fi
