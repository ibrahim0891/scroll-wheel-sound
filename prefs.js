// SPDX-License-Identifier: GPL-2.0-or-later

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import { SoundEngine } from './src/soundEngine.js';
import { CLICK_PROFILES, SOUND_PROFILES } from './src/soundSynth.js';

const SCROLL_SOURCES = [
    { id: 'all', label: 'All Scroll Devices' },
    { id: 'wheel', label: 'Mouse Wheel Only' },
    { id: 'touchpad', label: 'Touchpad & Smooth Scroll Only' },
];

function hasReadableInputDevice() {
    const devDir = Gio.File.new_for_path('/dev/input');
    try {
        const enumerator = devDir.enumerate_children(
            'standard::name',
            Gio.FileQueryInfoFlags.NONE,
            null
        );
        let info;
        while ((info = enumerator.next_file(null)) !== null) {
            const name = info.get_name();
            if (!name.startsWith('event'))
                continue;

            const relPath = `/sys/class/input/${name}/device/capabilities/rel`;
            const absPath = `/sys/class/input/${name}/device/capabilities/abs`;
            const relFile = Gio.File.new_for_path(relPath);
            const absFile = Gio.File.new_for_path(absPath);

            const hasRel = relFile.query_exists(null);
            const hasAbs = absFile.query_exists(null);
            if (!hasRel && !hasAbs)
                continue;

            const devFile = Gio.File.new_for_path(`/dev/input/${name}`);
            const accessInfo = devFile.query_info('access::can-read', Gio.FileQueryInfoFlags.NONE, null);
            if (!accessInfo.get_attribute_boolean('access::can-read'))
                continue;

            try {
                if (hasRel) {
                    const [, bytes] = relFile.load_contents(null);
                    const val = new TextDecoder().decode(bytes).trim();
                    if (val && val !== '0')
                        return true;
                }
                if (hasAbs) {
                    const [, bytes] = absFile.load_contents(null);
                    const val = new TextDecoder().decode(bytes).trim();
                    if (val && val !== '0')
                        return true;
                }
            } catch (_e) {
                // ignore unreadable sysfs
            }
        }
    } catch (_e) {
        return false;
    }
    return false;
}

export default class ScrollWheelSoundPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        window.set_default_size(580, 760);

        const settings = this.getSettings();
        const previewEngine = new SoundEngine(this.path, false);
        previewEngine.init().catch(() => {});

        const syncPreviewEngine = () => {
            previewEngine.configure({
                profileId: settings.get_string('sound-profile'),
                clickProfileId: settings.get_string('click-profile'),
                pitchVariation: settings.get_boolean('pitch-variation'),
                volume: settings.get_double('volume'),
                clickVolume: settings.get_double('click-volume'),
            });
        };
        syncPreviewEngine();
        const settingsChangedId = settings.connect('changed', syncPreviewEngine);

        window.connect('close-request', () => {
            settings.disconnect(settingsChangedId);
            previewEngine.destroy();
            return false;
        });

        const page = new Adw.PreferencesPage({
            title: 'Sound & Feel',
            icon_name: 'audio-volume-high-symbolic',
        });
        window.add(page);

        // --- Wayland App Support ---
        const globalGroup = new Adw.PreferencesGroup({
            title: 'Global App Support (Wayland)',
            description: 'Allows scroll and click sounds to work inside browsers, terminals, and all apps',
        });
        page.add(globalGroup);

        const globalRow = new Adw.ActionRow({
            title: 'All Applications Input Access',
        });
        const grantButton = new Gtk.Button({
            label: 'Enable for All Apps',
            valign: Gtk.Align.CENTER,
            css_classes: ['suggested-action'],
        });

        const refreshGlobalRow = () => {
            if (hasReadableInputDevice()) {
                globalRow.set_subtitle('Active — works across all apps and GNOME Shell');
                grantButton.set_label('Active');
                grantButton.set_sensitive(false);
                grantButton.remove_css_class('suggested-action');
            } else {
                globalRow.set_subtitle('Shell UI only — click to authorize reading mouse/touchpad events');
                grantButton.set_label('Enable for All Apps');
                grantButton.set_sensitive(true);
                grantButton.add_css_class('suggested-action');
            }
        };
        refreshGlobalRow();

        grantButton.connect('clicked', () => {
            grantButton.set_sensitive(false);
            grantButton.set_label('Authorizing...');
            try {
                const proc = Gio.Subprocess.new(
                    ['pkexec', '/bin/bash', `${this.path}/setup-global-input.sh`],
                    Gio.SubprocessFlags.NONE
                );
                proc.wait_async(null, (_src, res) => {
                    try {
                        proc.wait_finish(res);
                    } catch (_e) {
                        // cancelled or failed
                    }
                    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 400, () => {
                        refreshGlobalRow();
                        return GLib.SOURCE_REMOVE;
                    });
                });
            } catch (_e) {
                refreshGlobalRow();
            }
        });
        globalRow.add_suffix(grantButton);
        globalGroup.add(globalRow);

        const indicatorRow = new Adw.SwitchRow({
            title: 'Show Panel Icon',
            subtitle: 'Hidden by default; show a quick mute/profile icon in the top bar (middle-click mutes/unmutes)',
        });
        settings.bind('show-indicator', indicatorRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        globalGroup.add(indicatorRow);

        // --- Scroll Sound ---
        const scrollGroup = new Adw.PreferencesGroup({
            title: 'Scroll Sound',
            description: 'Tuned to stay light, tactile, and non-fatiguing for everyday work',
        });
        page.add(scrollGroup);

        const enabledRow = new Adw.SwitchRow({
            title: 'Enable Scroll Sound',
            subtitle: 'Play a gentle tactile tick while scrolling',
        });
        settings.bind('enabled', enabledRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        scrollGroup.add(enabledRow);

        const profileModel = Gtk.StringList.new(SOUND_PROFILES.map(p => p.label));
        const profileRow = new Adw.ComboRow({
            title: 'Scroll Profile',
            model: profileModel,
        });
        const updateProfileSelection = () => {
            const current = settings.get_string('sound-profile');
            const idx = Math.max(0, SOUND_PROFILES.findIndex(p => p.id === current));
            profileRow.set_selected(idx);
            profileRow.set_subtitle(SOUND_PROFILES[idx].description);
        };
        updateProfileSelection();
        profileRow.connect('notify::selected', () => {
            const chosen = SOUND_PROFILES[profileRow.get_selected()];
            if (chosen) {
                settings.set_string('sound-profile', chosen.id);
                profileRow.set_subtitle(chosen.description);
                previewEngine.playScrollTick(0.85);
            }
        });
        scrollGroup.add(profileRow);

        const volumeRow = new Adw.ActionRow({
            title: 'Scroll Volume',
            subtitle: 'Subtle everyday default is 0.65',
        });
        const volumeScale = new Gtk.Scale({
            orientation: Gtk.Orientation.HORIZONTAL,
            adjustment: new Gtk.Adjustment({
                lower: 0.05,
                upper: 1.5,
                step_increment: 0.05,
                page_increment: 0.15,
                value: settings.get_double('volume'),
            }),
            digits: 2,
            draw_value: true,
            value_pos: Gtk.PositionType.RIGHT,
            hexpand: true,
            width_request: 200,
            valign: Gtk.Align.CENTER,
        });
        volumeScale.add_mark(0.65, Gtk.PositionType.BOTTOM, null);
        volumeScale.connect('value-changed', () => {
            settings.set_double('volume', volumeScale.get_value());
        });
        volumeRow.add_suffix(volumeScale);

        const testScrollBtn = new Gtk.Button({
            label: 'Test',
            valign: Gtk.Align.CENTER,
        });
        testScrollBtn.connect('clicked', () => previewEngine.playScrollTick(0.85));
        volumeRow.add_suffix(testScrollBtn);
        scrollGroup.add(volumeRow);

        const speedReactiveRow = new Adw.SwitchRow({
            title: 'Speed-Reactive Volume',
            subtitle: 'Subtly vary tick weight with scroll speed',
        });
        settings.bind('speed-reactive', speedReactiveRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        scrollGroup.add(speedReactiveRow);

        const pitchVariationRow = new Adw.SwitchRow({
            title: 'Organic Tone Variation',
            subtitle: 'Slightly randomize each tick and click so repetition feels natural',
        });
        settings.bind('pitch-variation', pitchVariationRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        scrollGroup.add(pitchVariationRow);

        // --- Click Sound ---
        const clickGroup = new Adw.PreferencesGroup({
            title: 'Click Sound',
            description: 'Soft, low-fatigue mouse button feedback designed for everyday use',
        });
        page.add(clickGroup);

        const clickSoundRow = new Adw.SwitchRow({
            title: 'Enable Click Sound',
            subtitle: 'Play a natural click sound on mouse button presses',
        });
        settings.bind('click-sound', clickSoundRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        clickGroup.add(clickSoundRow);

        const clickProfileModel = Gtk.StringList.new(CLICK_PROFILES.map(p => p.label));
        const clickProfileRow = new Adw.ComboRow({
            title: 'Click Profile',
            model: clickProfileModel,
        });
        const updateClickProfileSelection = () => {
            const current = settings.get_string('click-profile');
            const idx = Math.max(0, CLICK_PROFILES.findIndex(p => p.id === current));
            clickProfileRow.set_selected(idx);
            clickProfileRow.set_subtitle(CLICK_PROFILES[idx].description);
        };
        updateClickProfileSelection();
        clickProfileRow.connect('notify::selected', () => {
            const chosen = CLICK_PROFILES[clickProfileRow.get_selected()];
            if (chosen) {
                settings.set_string('click-profile', chosen.id);
                clickProfileRow.set_subtitle(chosen.description);
                previewEngine.playClick(false);
            }
        });
        clickGroup.add(clickProfileRow);

        const clickVolRow = new Adw.ActionRow({
            title: 'Click Volume',
            subtitle: 'Subtle everyday default is 0.55',
        });
        const clickVolScale = new Gtk.Scale({
            orientation: Gtk.Orientation.HORIZONTAL,
            adjustment: new Gtk.Adjustment({
                lower: 0.05,
                upper: 1.5,
                step_increment: 0.05,
                page_increment: 0.15,
                value: settings.get_double('click-volume'),
            }),
            digits: 2,
            draw_value: true,
            value_pos: Gtk.PositionType.RIGHT,
            hexpand: true,
            width_request: 200,
            valign: Gtk.Align.CENTER,
        });
        clickVolScale.add_mark(0.55, Gtk.PositionType.BOTTOM, null);
        clickVolScale.connect('value-changed', () => {
            settings.set_double('click-volume', clickVolScale.get_value());
        });
        clickVolRow.add_suffix(clickVolScale);

        const testClickBtn = new Gtk.Button({
            label: 'Test',
            valign: Gtk.Align.CENTER,
        });
        testClickBtn.connect('clicked', () => {
            previewEngine.playClick(false);
            if (settings.get_boolean('click-release')) {
                GLib.timeout_add(GLib.PRIORITY_DEFAULT, 80, () => {
                    previewEngine.playClick(true);
                    return GLib.SOURCE_REMOVE;
                });
            }
        });
        clickVolRow.add_suffix(testClickBtn);
        clickGroup.add(clickVolRow);

        const clickReleaseRow = new Adw.SwitchRow({
            title: 'Play Soft Release Sound',
            subtitle: 'Add a quieter spring-return tick when releasing a mouse button',
        });
        settings.bind('click-release', clickReleaseRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        clickGroup.add(clickReleaseRow);

        // --- Scroll Sensitivity ---
        const inputGroup = new Adw.PreferencesGroup({
            title: 'Scroll Sensitivity',
            description: 'Control which input devices trigger sounds and minimum tick spacing',
        });
        page.add(inputGroup);

        const sourceModel = Gtk.StringList.new(SCROLL_SOURCES.map(s => s.label));
        const sourceRow = new Adw.ComboRow({
            title: 'Input Devices',
            model: sourceModel,
        });
        const currentSource = settings.get_string('scroll-source');
        sourceRow.set_selected(Math.max(0, SCROLL_SOURCES.findIndex(s => s.id === currentSource)));
        sourceRow.connect('notify::selected', () => {
            const chosen = SCROLL_SOURCES[sourceRow.get_selected()];
            if (chosen)
                settings.set_string('scroll-source', chosen.id);
        });
        inputGroup.add(sourceRow);

        const cooldownRow = new Adw.SpinRow({
            title: 'Minimum Tick Interval (ms)',
            subtitle: 'Cooldown between consecutive ticks (45 ms matches auxinlab.com/work)',
            adjustment: new Gtk.Adjustment({
                lower: 10,
                upper: 250,
                step_increment: 5,
                page_increment: 15,
                value: settings.get_int('cooldown-ms'),
            }),
        });
        settings.bind('cooldown-ms', cooldownRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        inputGroup.add(cooldownRow);

        const thresholdRow = new Adw.SpinRow({
            title: 'Smooth Scroll Threshold',
            subtitle: 'Accumulated scroll delta required per tick on touchpads / high-res mice',
            digits: 2,
            adjustment: new Gtk.Adjustment({
                lower: 0.1,
                upper: 5.0,
                step_increment: 0.05,
                page_increment: 0.25,
                value: settings.get_double('smooth-threshold'),
            }),
        });
        settings.bind('smooth-threshold', thresholdRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        inputGroup.add(thresholdRow);
    }
}
