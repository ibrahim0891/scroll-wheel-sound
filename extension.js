// SPDX-License-Identifier: GPL-2.0-or-later

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import { SoundEngine } from './src/soundEngine.js';
import { CLICK_PROFILES, SOUND_PROFILES } from './src/soundSynth.js';

function monotonicMs() {
    return GLib.get_monotonic_time() / 1000;
}

const ScrollSoundIndicator = GObject.registerClass(
class ScrollSoundIndicator extends PanelMenu.Button {
    _init(extension) {
        super._init(0.0, 'Scroll Wheel Sound', false);
        this._extension = extension;
        this._settings = extension.getSettings();

        this._icon = new St.Icon({
            icon_name: 'audio-volume-high-symbolic',
            style_class: 'system-status-icon',
        });
        this.add_child(this._icon);

        this._enableScrollItem = new PopupMenu.PopupSwitchMenuItem(
            'Scroll Sound',
            this._settings.get_boolean('enabled')
        );
        this._enableScrollItem.connect('toggled', (_item, state) => {
            this._settings.set_boolean('enabled', state);
        });
        this.menu.addMenuItem(this._enableScrollItem);

        this._enableClickItem = new PopupMenu.PopupSwitchMenuItem(
            'Click Sound',
            this._settings.get_boolean('click-sound')
        );
        this._enableClickItem.connect('toggled', (_item, state) => {
            this._settings.set_boolean('click-sound', state);
        });
        this.menu.addMenuItem(this._enableClickItem);

        this._globalStatusItem = new PopupMenu.PopupMenuItem('Global App Input: Checking...');
        this._globalStatusItem.connect('activate', () => {
            if (!this._extension.hasGlobalInput())
                this._extension.runGlobalInputSetup();
        });
        this.menu.addMenuItem(this._globalStatusItem);

        this._profileSubmenu = new PopupMenu.PopupSubMenuMenuItem('Scroll Sound Profile');
        this._profileItems = new Map();
        for (const profile of SOUND_PROFILES) {
            const item = new PopupMenu.PopupMenuItem(profile.label);
            item.connect('activate', () => {
                this._settings.set_string('sound-profile', profile.id);
                this._extension.playTestTick();
            });
            this._profileSubmenu.menu.addMenuItem(item);
            this._profileItems.set(profile.id, item);
        }
        this.menu.addMenuItem(this._profileSubmenu);

        this._clickProfileSubmenu = new PopupMenu.PopupSubMenuMenuItem('Click Sound Profile');
        this._clickProfileItems = new Map();
        for (const profile of CLICK_PROFILES) {
            const item = new PopupMenu.PopupMenuItem(profile.label);
            item.connect('activate', () => {
                this._settings.set_string('click-profile', profile.id);
                this._extension.playTestClick();
            });
            this._clickProfileSubmenu.menu.addMenuItem(item);
            this._clickProfileItems.set(profile.id, item);
        }
        this.menu.addMenuItem(this._clickProfileSubmenu);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        const testScrollItem = new PopupMenu.PopupMenuItem('Test Scroll Tick');
        testScrollItem.connect('activate', () => this._extension.playTestTick());
        this.menu.addMenuItem(testScrollItem);

        const testClickItem = new PopupMenu.PopupMenuItem('Test Click');
        testClickItem.connect('activate', () => this._extension.playTestClick());
        this.menu.addMenuItem(testClickItem);

        const prefsItem = new PopupMenu.PopupMenuItem('Preferences');
        prefsItem.connect('activate', () => this._extension.openPreferences());
        this.menu.addMenuItem(prefsItem);

        const hideItem = new PopupMenu.PopupMenuItem('Hide Panel Icon');
        hideItem.connect('activate', () => {
            this._settings.set_boolean('show-indicator', false);
        });
        this.menu.addMenuItem(hideItem);

        this.connect('button-press-event', (_actor, event) => {
            if (event.get_button() === Clutter.BUTTON_MIDDLE) {
                const anyActive = this._settings.get_boolean('enabled') ||
                    this._settings.get_boolean('click-sound');
                const next = !anyActive;
                this._settings.set_boolean('enabled', next);
                this._settings.set_boolean('click-sound', next);
                if (next)
                    this._extension.playTestTick();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });

        this.syncFromSettings();
    }

    syncFromSettings() {
        const scrollEnabled = this._settings.get_boolean('enabled');
        const clickEnabled = this._settings.get_boolean('click-sound');
        const anyEnabled = scrollEnabled || clickEnabled;
        const activeProfile = this._settings.get_string('sound-profile');
        const activeClickProfile = this._settings.get_string('click-profile');
        const globalActive = this._extension.hasGlobalInput();

        this._icon.icon_name = anyEnabled
            ? 'audio-volume-high-symbolic'
            : 'audio-volume-muted-symbolic';
        this._icon.opacity = anyEnabled ? 255 : 140;
        this._enableScrollItem.setToggleState(scrollEnabled);
        this._enableClickItem.setToggleState(clickEnabled);

        if (globalActive) {
            this._globalStatusItem.label.text = 'All Apps Input: Active';
            this._globalStatusItem.setSensitive(false);
        } else {
            this._globalStatusItem.label.text = 'Enable Scroll & Click in All Apps...';
            this._globalStatusItem.setSensitive(true);
        }

        for (const [id, item] of this._profileItems) {
            item.setOrnament(id === activeProfile
                ? PopupMenu.Ornament.DOT
                : PopupMenu.Ornament.NONE);
        }

        for (const [id, item] of this._clickProfileItems) {
            item.setOrnament(id === activeClickProfile
                ? PopupMenu.Ornament.DOT
                : PopupMenu.Ornament.NONE);
        }
    }
});

export default class ScrollWheelSoundExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._soundEngine = new SoundEngine(this.path, true);

        this._lastTickTimeMs = 0;
        this._lastScrollEventMs = 0;
        this._lastSmoothTimeMs = 0;
        this._lastClickEventMs = 0;
        this._scrollAcc = 0;
        this._indicator = null;
        this._globalInputActive = false;
        this._helperProc = null;
        this._helperStream = null;
        this._helperCancellable = null;
        this._startupHelperId = 0;
        this._startupAudioId = 0;

        this._syncSettings();
        this._settingsChangedId = this._settings.connect('changed', () => {
            this._syncSettings();
        });

        this._stage = global.get_stage();
        this._capturedEventId = this._stage.connect('captured-event', (_stage, event) => {
            return this._onCapturedEvent(event);
        });

        // Defer helper launch and GStreamer/DSP warmup past the login burst
        this._startupHelperId = GLib.timeout_add(GLib.PRIORITY_LOW, 1500, () => {
            this._startupHelperId = 0;
            this._startInputHelper();
            return GLib.SOURCE_REMOVE;
        });

        this._startupAudioId = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, 3, () => {
            this._startupAudioId = 0;
            this._soundEngine?.warmup();
            this._soundEngine?.init().catch(e => {
                console.warn(`scroll-wheel-sound: audio init error: ${e.message}`);
            });
            return GLib.SOURCE_REMOVE;
        });
    }

    disable() {
        if (this._startupHelperId) {
            GLib.source_remove(this._startupHelperId);
            this._startupHelperId = 0;
        }

        if (this._startupAudioId) {
            GLib.source_remove(this._startupAudioId);
            this._startupAudioId = 0;
        }

        this._stopInputHelper();

        if (this._capturedEventId && this._stage) {
            this._stage.disconnect(this._capturedEventId);
            this._capturedEventId = 0;
            this._stage = null;
        }

        if (this._settingsChangedId && this._settings) {
            this._settings.disconnect(this._settingsChangedId);
            this._settingsChangedId = 0;
        }

        this._destroyIndicator();

        if (this._soundEngine) {
            this._soundEngine.destroy();
            this._soundEngine = null;
        }

        this._settings = null;
    }

    hasGlobalInput() {
        return this._globalInputActive;
    }

    runGlobalInputSetup() {
        const scriptPath = `${this.path}/setup-global-input.sh`;
        try {
            const proc = Gio.Subprocess.new(
                ['pkexec', '/bin/bash', scriptPath],
                Gio.SubprocessFlags.NONE
            );
            proc.wait_async(null, (_src, res) => {
                try {
                    proc.wait_finish(res);
                    if (proc.get_successful()) {
                        this._stopInputHelper();
                        this._startInputHelper();
                    }
                } catch (e) {
                    console.warn(`scroll-wheel-sound: setup failed: ${e.message}`);
                }
            });
        } catch (e) {
            console.warn(`scroll-wheel-sound: could not launch pkexec setup: ${e.message}`);
        }
    }

    _startInputHelper() {
        if (this._helperProc)
            return;

        const helperPath = `${this.path}/src/inputHelper.py`;
        try {
            this._helperCancellable = new Gio.Cancellable();
            this._helperProc = Gio.Subprocess.new(
                ['python3', helperPath],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE
            );
            this._helperStream = new Gio.DataInputStream({
                base_stream: this._helperProc.get_stdout_pipe(),
            });
            this._readNextHelperLine();
        } catch (e) {
            console.warn(`scroll-wheel-sound: failed to start inputHelper: ${e.message}`);
            this._globalInputActive = false;
        }
    }

    _readNextHelperLine() {
        if (!this._helperStream || !this._helperCancellable || this._helperCancellable.is_cancelled())
            return;

        this._helperStream.read_line_async(
            GLib.PRIORITY_HIGH_IDLE,
            this._helperCancellable,
            (stream, res) => {
                let line;
                try {
                    const [bytes] = stream.read_line_finish_utf8(res);
                    line = bytes;
                } catch (e) {
                    if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        this._globalInputActive = false;
                    return;
                }

                if (line === null) {
                    this._globalInputActive = false;
                    this._indicator?.syncFromSettings();
                    return;
                }

                this._handleHelperLine(line);
                this._readNextHelperLine();
            }
        );
    }

    _handleHelperLine(line) {
        const parts = line.trim().split(' ');
        const cmd = parts[0];

        if (cmd === 'STATUS') {
            this._globalInputActive = parts[1] === 'ok';
            this._indicator?.syncFromSettings();
            return;
        }

        if (cmd === 'SCROLL' && this._enabled) {
            const source = parts[1];
            const delta = parseFloat(parts[2] ?? '1.0');
            if (!Number.isFinite(delta) || delta <= 0)
                return;

            if (this._scrollSourceFilter === 'wheel' && source !== 'wheel')
                return;
            if (this._scrollSourceFilter === 'touchpad' && source !== 'touchpad')
                return;

            const isDiscreteWheel = source === 'wheel' && delta >= 0.85;
            this._triggerScrollDelta(delta, isDiscreteWheel);
            return;
        }

        if (cmd === 'CLICK' && this._clickSound) {
            this._triggerClick(parts[1] === 'release');
        }
    }

    _stopInputHelper() {
        this._globalInputActive = false;

        if (this._helperCancellable) {
            this._helperCancellable.cancel();
            this._helperCancellable = null;
        }

        if (this._helperStream) {
            try {
                this._helperStream.close(null);
            } catch (_e) {
                // ignore
            }
            this._helperStream = null;
        }

        if (this._helperProc) {
            try {
                this._helperProc.force_exit();
            } catch (_e) {
                // ignore
            }
            this._helperProc = null;
        }
    }

    _syncSettings() {
        this._enabled = this._settings.get_boolean('enabled');
        this._showIndicator = this._settings.get_boolean('show-indicator');
        this._speedReactive = this._settings.get_boolean('speed-reactive');
        this._cooldownMs = this._settings.get_int('cooldown-ms');
        this._smoothThreshold = this._settings.get_double('smooth-threshold');
        this._scrollSourceFilter = this._settings.get_string('scroll-source');
        this._clickSound = this._settings.get_boolean('click-sound');
        this._clickRelease = this._settings.get_boolean('click-release');

        this._soundEngine?.configure({
            profileId: this._settings.get_string('sound-profile'),
            clickProfileId: this._settings.get_string('click-profile'),
            pitchVariation: this._settings.get_boolean('pitch-variation'),
            volume: this._settings.get_double('volume'),
            clickVolume: this._settings.get_double('click-volume'),
            scrollEnabled: this._enabled,
            clickEnabled: this._clickSound,
            clickReleaseEnabled: this._clickRelease,
        });

        if (this._showIndicator) {
            if (!this._indicator) {
                this._indicator = new ScrollSoundIndicator(this);
                Main.panel.addToStatusArea(this.uuid, this._indicator);
            }
            this._indicator.syncFromSettings();
        } else {
            this._destroyIndicator();
        }
    }

    _destroyIndicator() {
        if (this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
        }
    }

    playTestTick() {
        this._soundEngine?.playScrollTick(0.85);
    }

    playTestClick() {
        this._soundEngine?.playClick(false);
        if (this._clickRelease) {
            GLib.timeout_add(GLib.PRIORITY_DEFAULT, 80, () => {
                this._soundEngine?.playClick(true);
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    _isAllowedScrollSource(event) {
        if (this._scrollSourceFilter === 'all')
            return true;

        const source = event.get_scroll_source();
        if (this._scrollSourceFilter === 'wheel') {
            return source !== Clutter.ScrollSource.FINGER &&
                source !== Clutter.ScrollSource.CONTINUOUS;
        }
        if (this._scrollSourceFilter === 'touchpad') {
            return source === Clutter.ScrollSource.FINGER ||
                source === Clutter.ScrollSource.CONTINUOUS;
        }
        return true;
    }

    _computeSpeedFactor(nowMs, deltaMag = 1.0) {
        if (!this._speedReactive)
            return 0.85;

        const dt = this._lastTickTimeMs > 0 ? Math.max(20, nowMs - this._lastTickTimeMs) : 250;
        const rateBoost = Math.min(0.45, 28 / dt);
        const deltaBoost = Math.min(0.2, deltaMag * 0.08);
        return Math.min(1.2, 0.58 + rateBoost + deltaBoost);
    }

    _triggerClick(isRelease) {
        if (isRelease && !this._clickRelease)
            return;

        const nowMs = monotonicMs();
        // Prevent duplicate/bounce triggers if two input nodes report the same physical click
        if ((nowMs - this._lastClickEventMs) < 12)
            return;

        this._lastClickEventMs = nowMs;
        this._soundEngine?.playClick(isRelease);
    }

    _triggerScrollDelta(mag, isDiscrete) {
        const nowMs = monotonicMs();

        if ((nowMs - this._lastScrollEventMs) > 200)
            this._scrollAcc = 0;
        this._lastScrollEventMs = nowMs;

        if (isDiscrete) {
            if ((nowMs - this._lastTickTimeMs) >= this._cooldownMs) {
                const speedFactor = this._computeSpeedFactor(nowMs, mag);
                this._soundEngine?.playScrollTick(speedFactor);
                this._scrollAcc = 0;
                this._lastTickTimeMs = nowMs;
            }
            return;
        }

        this._scrollAcc += mag;
        if (this._scrollAcc >= this._smoothThreshold &&
            (nowMs - this._lastTickTimeMs) >= this._cooldownMs) {
            const speedFactor = this._computeSpeedFactor(nowMs, this._scrollAcc);
            this._soundEngine?.playScrollTick(speedFactor);
            this._scrollAcc = 0;
            this._lastTickTimeMs = nowMs;
        }
    }

    _onCapturedEvent(event) {
        if (this._globalInputActive)
            return Clutter.EVENT_PROPAGATE;

        try {
            const type = event.type();

            if (this._enabled && type === Clutter.EventType.SCROLL) {
                if (!this._isAllowedScrollSource(event))
                    return Clutter.EVENT_PROPAGATE;

                const nowMs = monotonicMs();
                const direction = event.get_scroll_direction();

                if (direction === Clutter.ScrollDirection.SMOOTH) {
                    const [dx, dy] = event.get_scroll_delta();
                    const mag = Math.abs(dy) + Math.abs(dx);
                    if (mag <= 1e-6)
                        return Clutter.EVENT_PROPAGATE;

                    this._lastSmoothTimeMs = nowMs;
                    this._triggerScrollDelta(mag, false);
                } else {
                    if ((nowMs - this._lastSmoothTimeMs) < 15)
                        return Clutter.EVENT_PROPAGATE;

                    this._triggerScrollDelta(1.0, true);
                }
            } else if (this._clickSound && type === Clutter.EventType.BUTTON_PRESS) {
                this._triggerClick(false);
            } else if (this._clickSound && type === Clutter.EventType.BUTTON_RELEASE) {
                this._triggerClick(true);
            }
        } catch (e) {
            console.warn(`scroll-wheel-sound: event error: ${e.message}`);
        }

        return Clutter.EVENT_PROPAGATE;
    }
}
