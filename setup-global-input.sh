#!/usr/bin/env bash
set -euo pipefail

RULE_PATH="/etc/udev/rules.d/70-scroll-wheel-sound.rules"

cat > "$RULE_PATH" <<'EOF'
# Allow the active local desktop session user (uaccess) to read mouse/touchpad
# scroll & click events for the Scroll Wheel Sound GNOME extension.
SUBSYSTEM=="input", KERNEL=="event[0-9]*", ENV{ID_INPUT_MOUSE}=="1", TAG+="uaccess"
SUBSYSTEM=="input", KERNEL=="event[0-9]*", ENV{ID_INPUT_TOUCHPAD}=="1", TAG+="uaccess"
EOF

chmod 0644 "$RULE_PATH"
udevadm control --reload-rules
udevadm trigger --subsystem-match=input --action=change
echo "Global input uaccess rule installed and triggered."
