# Scroll Wheel Sound

A GNOME Shell extension that gives your mouse a satisfying, tactile voice. It plays a crisp,
speed-reactive ratchet tick while you scroll and soft, natural switch sounds when you click —
in GNOME Shell **and** inside every application, on both **Wayland** and **X11**.

Inspired by the fine, organic interaction sounds at [auxinlab.com/work](https://auxinlab.com/work).

![GNOME Shell 45–49](https://img.shields.io/badge/GNOME%20Shell-45%E2%80%9349-4a86cf)
![Platform](https://img.shields.io/badge/platform-Wayland%20%7C%20X11-lightgrey)
![License](https://img.shields.io/badge/license-GPL--2.0--or--later-blue)

---

## Table of contents

- [Why this extension](#why-this-extension)
- [Features](#features)
- [Requirements](#requirements)
- [Installation](#installation)
- [Enabling sound in all applications](#enabling-sound-in-all-applications)
- [Usage](#usage)
- [Settings reference](#settings-reference)
- [Sound profiles](#sound-profiles)
- [How it works](#how-it-works)
- [Project layout](#project-layout)
- [Development](#development)
- [Troubleshooting](#troubleshooting)
- [Uninstall](#uninstall)
- [Privacy and security](#privacy-and-security)
- [Changelog](#changelog)
- [Credits](#credits)
- [License](#license)

---

## Why this extension

Mouse wheels and touchpads are mechanically silent, which makes fast scrolling feel detached.
Adding a quiet tick restores a sense of physical detent — the subtle "click-click-click" of a
precision instrument — without becoming distracting.

The sound is deliberately **not** a browser beep or a UI notification. Every tick is synthesized
from filtered noise and damped resonances, then shaped to stay low-fatigue during long coding,
reading, or design sessions.

## Features

- **Scroll ticks** on mouse wheels (including high-resolution wheels), touchpads, and smooth
  scroll gestures.
- **Click sounds** on left, right, and middle mouse buttons, with a separate, softer release
  sound.
- **Five scroll profiles** and **three click profiles**, all synthesized in real time — no
  copyrighted samples.
- **Speed-reactive dynamics**: faster scrolling produces slightly stronger ticks, while cooldowns
  and delta accumulation keep the rhythm natural.
- **Organic variation**: each tick is picked from a bank of randomized pitch/tone variants so
  repetition never sounds robotic.
- **Works across all applications** on Wayland via a tiny, dependency-free evdev helper.
- **Works in GNOME Shell UI** (panel, overview, app grid) even without extra permissions.
- **Live preferences**: volume, profiles, sensitivity, and device filtering apply instantly.
- **Polished audio path**: low-latency GStreamer `appsrc` pipeline with automatic
  `Meta.SoundPlayer` fallback and idle suspend to avoid holding the audio device open.
- **Top-bar indicator** (optional) for quick toggles, profile switching, and test sounds.
- **No network access, no telemetry, no background daemons** beyond the extension's own helper.

## Requirements

| Component | Details |
| --- | --- |
| GNOME Shell | 45, 46, 47, 48, or 49 |
| Session | Wayland or X11 |
| Python | Python 3.7+ (`python3` on `PATH`) |
| GJS | Provided by GNOME Shell |
| GLib tools | `glib-compile-schemas` (package `glib2-devel`, `libglib2.0-bin`, or `glib-utils` depending on distro) |
| Audio | GStreamer with PipeWire or PulseAudio sink, or a working `Meta.SoundPlayer` |
| Permissions | `pkexec` (PolicyKit) only if you choose to enable all-app input |

The extension has **no npm/pip dependencies**. Everything is plain GJS plus the Python standard
library.

## Installation

Clone the repository and run the installer:

```bash
git clone https://github.com/ibrahim0891/scroll-wheel-sound.git
cd scroll-wheel-sound
chmod +x install.sh
./install.sh
```

The installer:

1. Regenerates the fallback WAV assets from the synthesis code.
2. Compiles the GSettings schema.
3. Copies the extension to `~/.local/share/gnome-shell/extensions/scroll-wheel-sound@ibrahim`.
4. Reloads the extension if GNOME Shell already knows about it.

To install and grant all-app input access in one step:

```bash
./install.sh --global
```

> **Wayland note:** GNOME Shell discovers new extensions at login. If this is the first install,
> log out and back in once, then enable it:
>
> ```bash
> gnome-extensions enable scroll-wheel-sound@ibrahim
> ```

### Manual installation

If you prefer to install by hand:

```bash
gjs -m scripts/generate-sounds.js
glib-compile-schemas schemas
mkdir -p ~/.local/share/gnome-shell/extensions/scroll-wheel-sound@ibrahim
cp metadata.json extension.js prefs.js setup-global-input.sh \
   ~/.local/share/gnome-shell/extensions/scroll-wheel-sound@ibrahim/
cp -r src schemas sounds \
   ~/.local/share/gnome-shell/extensions/scroll-wheel-sound@ibrahim/
chmod +x ~/.local/share/gnome-shell/extensions/scroll-wheel-sound@ibrahim/setup-global-input.sh
gnome-extensions enable scroll-wheel-sound@ibrahim
```

## Enabling sound in all applications

On GNOME Wayland, Mutter delivers pointer and scroll events directly to the focused Wayland
client *before* Clutter's `captured-event` signal fires on `global.stage`. As a result, a
standard extension only hears scrolls that happen over GNOME Shell's own actors (panel, overview,
app grid).

To hear scroll and click sounds inside browsers, terminals, editors, and every other app, the
extension needs read access to the raw mouse/touchpad event nodes:

1. Open the extension **Preferences** and click **Enable for All Apps**, **or** click
   **Enable Scroll & Click in All Apps…** in the top-bar menu, **or** run:

   ```bash
   sudo ./setup-global-input.sh
   ```

2. Authenticate with PolicyKit. The script installs
   `/etc/udev/rules.d/70-scroll-wheel-sound.rules`, which applies `TAG+="uaccess"` to devices
   tagged as `ID_INPUT_MOUSE` or `ID_INPUT_TOUCHPAD`.
3. udev rules are reloaded and input devices are re-triggered immediately — **no logout or reboot
   required**.

The udev rule intentionally targets only mice and touchpads. **Keyboards are never exposed**, and
the helper process only reads the event device nodes.

If you cannot or do not want to use udev, the extension still works normally within the GNOME
Shell UI. The indicator and preferences will report `Shell UI only`.

## Usage

Once enabled, just scroll and click. Configuration lives in two places:

### Top-bar indicator (optional, hidden by default)

Enable **Show Panel Icon** in preferences to add an audio icon to the top bar. The menu provides:

- **Scroll Sound** toggle
- **Click Sound** toggle
- **Global App Input** status / setup action
- **Scroll Sound Profile** and **Click Sound Profile** submenus
- **Test Scroll Tick** and **Test Click**
- **Preferences**
- **Hide Panel Icon**
- **Middle-click** the icon to mute/unmute both scroll and click sounds at once.

### Preferences

Open with:

```bash
gnome-extensions prefs scroll-wheel-sound@ibrahim
```

or via **Extensions → Scroll Wheel Sound → Settings**. Preferences include live preview buttons,
device filtering, cooldown, and smooth-scroll sensitivity.

## Settings reference

All settings are stored in GSettings under
`org.gnome.shell.extensions.scroll-wheel-sound` and apply immediately.

| Key | Type | Default | Range / options | Description |
| --- | --- | --- | --- | --- |
| `enabled` | boolean | `true` | — | Enable scroll tick sounds. |
| `show-indicator` | boolean | `false` | — | Show the top-bar icon. |
| `sound-profile` | string | `natural-ratchet` | see [profiles](#sound-profiles) | Scroll tick preset. |
| `volume` | double | `0.65` | `0.05`–`1.5` | Scroll volume multiplier. |
| `speed-reactive` | boolean | `true` | — | Increase tick amplitude during faster scrolling. |
| `pitch-variation` | boolean | `true` | — | Randomize pitch/tone slightly per tick. |
| `cooldown-ms` | integer | `45` | `10`–`250` | Minimum time between consecutive ticks. |
| `smooth-threshold` | double | `0.75` | `0.1`–`5.0` | Accumulated delta required per tick on smooth/high-res input. |
| `scroll-source` | string | `all` | `all`, `wheel`, `touchpad` | Which input devices trigger scroll sounds. |
| `click-sound` | boolean | `true` | — | Enable mouse button sounds. |
| `click-profile` | string | `soft-pebble` | see [profiles](#sound-profiles) | Click preset. |
| `click-volume` | double | `0.55` | `0.05`–`1.5` | Click volume multiplier. |
| `click-release` | boolean | `true` | — | Play a softer release sound when a button is released. |

You can also change settings from the command line:

```bash
gsettings --schemadir ~/.local/share/gnome-shell/extensions/scroll-wheel-sound@ibrahim/schemas \
  set org.gnome.shell.extensions.scroll-wheel-sound volume 0.8
```

## Sound profiles

### Scroll

| ID | Name | Character |
| --- | --- | --- |
| `natural-ratchet` | Natural Precision Ratchet | Warm, softly damped tick tuned for comfortable everyday use. |
| `silk-scroll` | Silk Whisper | Ultra-light, low-fatigue brushed tick for quiet rooms and long sessions. |
| `auxin-ratchet` | Auxin Ratchet (Web Replica) | Crisp, high-passed fine ratchet inspired by auxinlab.com/work. |
| `soft-tick` | Soft Tactile | Rounded low-mid tactile notch with a gentle body. |
| `wood-tap` | Warm Wood Tick | Subtle organic wooden percussive micro-tap. |

### Click

| ID | Name | Character |
| --- | --- | --- |
| `soft-pebble` | Soft Pebble (Everyday) | Muffled, rounded silent-switch click that stays gentle all day. |
| `quiet-tactile` | Quiet Micro-Switch | Clean damped mechanical switch inside a solid shell. |
| `auxin-switch` | AuxinLab Switch | Crisp micro-switch press and release inspired by auxinlab.com/work. |

Every profile is generated from code (noise bursts, resonant modes, biquad filtering, envelopes,
and peak normalization), so it is easy to tweak or add your own.

## How it works

```text
                    Wayland / X11
                         │
        ┌────────────────┴─────────────────┐
        │                                  │
 GNOME Shell UI events             evdev helper (optional)
 (Clutter captured-event)          src/inputHelper.py
        │                                  │
        │  SCROLL / CLICK lines over stdout │
        └────────────────┬─────────────────┘
                         ▼
                  extension.js
        cooldown · speed factor · device filter
                         ▼
                 SoundEngine (src/soundEngine.js)
         variant bank · gain · GStreamer appsrc
                         ▼
              PipeWire / PulseAudio sink
```

- **`extension.js`** owns the lifecycle, settings, top-bar indicator, event handling, and the
  helper subprocess. It filters by scroll source, accumulates smooth-scroll deltas, applies the
  cooldown, and computes a speed factor.
- **`src/inputHelper.py`** is a dependency-free Linux `evdev` reader. It discovers mice and
  touchpads through sysfs capability bitmasks, uses `epoll` for low overhead, understands
  `REL_WHEEL`, `REL_HWHEEL`, high-resolution wheel events, and two-finger touchpad motion, and
  emits simple line-oriented `SCROLL`, `CLICK`, and `STATUS` messages.
- **`src/soundSynth.js`** contains the DSP. Ticks and clicks are synthesized as Int16 PCM at
  48 kHz using noise envelopes, sine modes, Audio-EQ-Cookbook biquads, DC removal, fades, and
  peak normalization. It also encodes RIFF/WAV data for the generated fallback assets.
- **`src/soundEngine.js`** builds a small bank of randomized variants, mixes in volume/gain, and
  pushes PCM into a GStreamer `appsrc ! audioconvert ! audioresample ! pipewiresink` pipeline.
  The pipeline is suspended after five seconds of silence, and playback falls back to
  `Meta.SoundPlayer` if GStreamer is unavailable.
- **`prefs.js`** builds an Adwaita preferences window with live test buttons using an isolated
  preview engine.
- **`schemas/`** defines the GSettings schema; **`scripts/generate-sounds.js`** regenerates the
  bundled fallback WAVs from the same synthesis code used at runtime.

### Latency and performance

- The helper runs as a single Python process and sleeps in `epoll`; it does no polling when idle.
- Sound variants are built lazily off the login path and cached.
- The audio pipeline is created only on first playback and released after five idle seconds.
- Tick cooldowns and event debouncing prevent duplicate triggers when multiple input nodes report
  the same physical click.

## Project layout

```text
scroll-wheel-sound/
├── extension.js                 # Extension entry point, events, indicator, helper manager
├── prefs.js                     # Adwaita preferences window
├── metadata.json                # GNOME Shell extension manifest
├── install.sh                   # Installer (supports --global)
├── setup-global-input.sh        # Installs the udev uaccess rule
├── schemas/
│   └── org.gnome.shell.extensions.scroll-wheel-sound.gschema.xml
├── src/
│   ├── soundEngine.js           # GStreamer playback, variant bank, fallback
│   ├── soundSynth.js            # DSP synthesis and WAV encoding
│   └── inputHelper.py           # evdev reader for Wayland all-app input
├── scripts/
│   └── generate-sounds.js       # Regenerates fallback WAV assets
├── sounds/                      # Generated fallback WAV files
└── README.md
```

## Development

### Requirements

- A GNOME 45–49 development session
- `gjs`, `glib-compile-schemas`, and Python 3
- Optional: `gst-inspect-1.0` to verify available sinks

### Regenerate sounds

After changing filters, envelopes, or profiles in `src/soundSynth.js`:

```bash
gjs -m scripts/generate-sounds.js
```

This rewrites all `sounds/*.wav` fallback assets.

### Install and reload

```bash
./install.sh
```

On Wayland, GNOME Shell cannot reload extension code in place. Use a nested session for rapid
iteration:

```bash
dbus-run-session -- gnome-shell --nested --wayland
```

On X11, you can reload the shell with `Alt+F2`, then `r`.

### Inspect logs

```bash
journalctl --user -f -o cat | grep -i scroll-wheel-sound
```

### Validate settings

```bash
glib-compile-schemas --strict schemas
```

## Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| No sound at all | Audio sink or GStreamer issue | Run `gst-inspect-1.0 pipewiresink` (or `pulsesink`); check `journalctl --user -b` for `scroll-wheel-sound` warnings. |
| Sounds work only over the panel/overview | All-app input is not enabled | Use **Enable for All Apps** in preferences, or run `sudo ./setup-global-input.sh`. |
| "Permission denied" for input devices | udev rule missing or not applied | Re-run `sudo ./setup-global-input.sh`, then check `getfacl /dev/input/event*`. |
| Extension not listed | GNOME Shell has not rescanned extensions | Log out and back in on Wayland, then `gnome-extensions enable scroll-wheel-sound@ibrahim`. |
| Ticks feel too busy | Cooldown too low or threshold too small | Raise **Minimum Tick Interval** and/or **Smooth Scroll Threshold**. |
| Ticks feel delayed or sparse | Cooldown too high | Lower **Minimum Tick Interval** (45 ms matches the reference feel). |
| Touchpad scrolling is silent | Device filter excludes touchpads | Set **Input Devices** to **All Scroll Devices** or **Touchpad & Smooth Scroll Only**. |
| Click sounds are too loud | Click volume/profile | Lower **Click Volume** or choose **Soft Pebble**. |
| Duplicate clicks | Multiple event nodes for one device | The extension debounces within 12 ms; check `inputHelper.py` status output if it persists. |

Check the helper's view of the world directly:

```bash
python3 src/inputHelper.py
```

You should see `STATUS ok <n>` followed by `SCROLL ...` and `CLICK ...` lines as you interact.

## Uninstall

```bash
gnome-extensions disable scroll-wheel-sound@ibrahim
gnome-extensions uninstall scroll-wheel-sound@ibrahim

# Remove the optional udev rule
sudo rm -f /etc/udev/rules.d/70-scroll-wheel-sound.rules
sudo udevadm control --reload-rules
sudo udevadm trigger --subsystem-match=input --action=change
```

## Privacy and security

- **No network access.** The extension and helper never connect to the internet.
- **No telemetry or analytics.**
- **No keyboard access.** The udev rule only tags `ID_INPUT_MOUSE` and `ID_INPUT_TOUCHPAD`
  devices. The helper ignores keyboard event codes.
- **Minimal privileges.** The helper runs as your user and only reads `/dev/input/event*`.
  `sudo`/`pkexec` is used solely to install the udev rule.
- **No persistent services.** The Python helper is a child of GNOME Shell and exits when the
  extension is disabled.
- **Open source.** Licensed under GPL-2.0-or-later; audit or modify it freely.

## Changelog

### v1.0 — initial release

- Scroll tick sounds with five synthesized profiles.
- Mouse click press/release sounds with three profiles.
- Speed-reactive dynamics, cooldown, smooth-scroll threshold, and device filtering.
- Global all-app input on Wayland through a dependency-free evdev helper and udev `uaccess` rule.
- GStreamer low-latency playback with `Meta.SoundPlayer` fallback and idle suspend.
- Optional top-bar indicator with quick toggles, profile switching, and test sounds.
- Adwaita preferences with live previews.
- GNOME Shell 45–49 support on Wayland and X11.

## Credits

- Sound design and interaction inspiration: [auxinlab.com/work](https://auxinlab.com/work).
- DSP patterns follow the Audio EQ Cookbook biquad formulas by Robert Bristow-Johnson.
- Built with GNOME Shell, GJS, Clutter, GStreamer, and the Linux input subsystem.

## License

Copyright © 2026 Ibrahim.

This project is free software: you can redistribute it and/or modify it under the terms of the
GNU General Public License as published by the Free Software Foundation, either version 2 of the
License, or (at your option) any later version.

See [LICENSE](LICENSE) for the full text.
