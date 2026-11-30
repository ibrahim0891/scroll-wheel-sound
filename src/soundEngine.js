// SPDX-License-Identifier: GPL-2.0-or-later

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {
    SAMPLE_RATE,
    scalePcm16ToBytes,
    synthesizeScrollTick,
    synthesizeSwitchClick,
} from './soundSynth.js';

const VARIANT_COUNT = 8;
const IDLE_SUSPEND_SECONDS = 5;

let GstModule = null;
let gstLoadAttempted = false;

async function loadGst() {
    if (gstLoadAttempted)
        return GstModule;
    gstLoadAttempted = true;
    try {
        const mod = (await import('gi://Gst')).default;
        mod.init(null);
        GstModule = mod;
    } catch (e) {
        console.warn(`scroll-wheel-sound: GStreamer unavailable, falling back to Meta.SoundPlayer: ${e.message}`);
        GstModule = null;
    }
    return GstModule;
}

export class SoundEngine {
    constructor(extensionPath, useMetaFallback = true) {
        this._extensionPath = extensionPath;
        this._useMetaFallback = useMetaFallback;

        this._profileId = 'natural-ratchet';
        this._clickProfileId = 'soft-pebble';
        this._pitchVariation = true;
        this._volume = 0.65;
        this._clickVolume = 0.55;
        this._scrollEnabled = true;
        this._clickEnabled = true;
        this._clickReleaseEnabled = true;

        this._tickVariants = null;
        this._pressVariants = null;
        this._releaseVariants = null;
        this._lastTickIdx = -1;
        this._lastClickIdx = -1;

        this._gst = null;
        this._pipeline = null;
        this._appsrc = null;
        this._pipelinePlaying = false;
        this._idleTimeoutId = 0;
        this._destroyed = false;
    }

    async init() {
        // Load GStreamer lazily without opening a PipeWire sink until playback
        this._gst = await loadGst();
    }

    warmup() {
        if (this._destroyed)
            return;
        if (this._scrollEnabled && !this._tickVariants)
            this._rebuildTickBank();
        if (this._clickEnabled && !this._pressVariants)
            this._rebuildClickBank();
    }

    configure({
        profileId,
        clickProfileId = 'soft-pebble',
        pitchVariation,
        volume,
        clickVolume = 0.55,
        scrollEnabled = true,
        clickEnabled = true,
        clickReleaseEnabled = true,
    }) {
        const pitchChanged = pitchVariation !== this._pitchVariation;
        const tickDirty = profileId !== this._profileId || pitchChanged;
        const clickDirty =
            clickProfileId !== this._clickProfileId ||
            pitchChanged ||
            (clickReleaseEnabled && !this._releaseVariants);

        this._profileId = profileId;
        this._clickProfileId = clickProfileId;
        this._pitchVariation = pitchVariation;
        this._volume = volume;
        this._clickVolume = clickVolume;
        this._scrollEnabled = scrollEnabled;
        this._clickEnabled = clickEnabled;
        this._clickReleaseEnabled = clickReleaseEnabled;

        // Invalidate lazily instead of eagerly synthesizing on startup
        if (tickDirty)
            this._tickVariants = null;
        if (clickDirty) {
            this._pressVariants = null;
            this._releaseVariants = null;
        }
    }

    _rebuildTickBank() {
        const count = this._pitchVariation ? VARIANT_COUNT : 1;
        this._tickVariants = [];
        this._lastTickIdx = -1;
        for (let i = 0; i < count; i++)
            this._tickVariants.push(synthesizeScrollTick(this._profileId, this._pitchVariation));
    }

    _rebuildClickBank() {
        const count = this._pitchVariation ? VARIANT_COUNT : 1;
        this._pressVariants = [];
        this._releaseVariants = this._clickReleaseEnabled ? [] : null;
        this._lastClickIdx = -1;
        for (let i = 0; i < count; i++) {
            this._pressVariants.push(synthesizeSwitchClick(false, this._pitchVariation, this._clickProfileId));
            if (this._clickReleaseEnabled)
                this._releaseVariants.push(synthesizeSwitchClick(true, this._pitchVariation, this._clickProfileId));
        }
    }

    _pickVariant(variants, isClick = false) {
        if (variants.length <= 1)
            return variants[0];

        const prev = isClick ? this._lastClickIdx : this._lastTickIdx;
        let idx = Math.floor(Math.random() * variants.length);
        if (idx === prev)
            idx = (idx + 1) % variants.length;
        if (isClick)
            this._lastClickIdx = idx;
        else
            this._lastTickIdx = idx;
        return variants[idx];
    }

    _pickSinkName(Gst) {
        for (const sink of ['pipewiresink', 'pulsesink', 'autoaudiosink']) {
            if (Gst.ElementFactory.find(sink))
                return sink;
        }
        return 'autoaudiosink';
    }

    _ensurePipeline() {
        if (!this._gst || this._destroyed)
            return false;

        if (!this._pipeline) {
            const Gst = this._gst;
            const sink = this._pickSinkName(Gst);
            const desc =
                `appsrc name=src format=time is-live=true ` +
                `caps=audio/x-raw,format=S16LE,channels=1,rate=${SAMPLE_RATE},layout=interleaved ` +
                `! audioconvert ! audioresample ! ${sink} sync=false`;

            try {
                this._pipeline = Gst.parse_launch(desc);
                this._appsrc = this._pipeline.get_by_name('src');
            } catch (e) {
                console.warn(`scroll-wheel-sound: failed to create Gst pipeline: ${e.message}`);
                this._pipeline = null;
                this._appsrc = null;
                return false;
            }
        }

        if (!this._pipelinePlaying) {
            this._pipeline.set_state(this._gst.State.PLAYING);
            this._pipelinePlaying = true;
            const preroll = new Uint8Array(Math.floor(SAMPLE_RATE * 0.006) * 2);
            this._appsrc.emit('push-buffer', this._gst.Buffer.new_wrapped(preroll));
        }

        this._resetIdleTimer();
        return true;
    }

    _resetIdleTimer() {
        if (this._idleTimeoutId) {
            GLib.source_remove(this._idleTimeoutId);
            this._idleTimeoutId = 0;
        }

        this._idleTimeoutId = GLib.timeout_add_seconds(
            GLib.PRIORITY_DEFAULT,
            IDLE_SUSPEND_SECONDS,
            () => {
                this._idleTimeoutId = 0;
                if (this._pipeline && this._pipelinePlaying && this._gst) {
                    this._pipeline.set_state(this._gst.State.NULL);
                    this._pipelinePlaying = false;
                }
                return GLib.SOURCE_REMOVE;
            }
        );
    }

    _pushPcm(pcm16, gain) {
        if (!this._gst)
            loadGst().then(gst => { this._gst = gst; }).catch(() => {});

        if (!this._ensurePipeline())
            return false;

        const bytes = scalePcm16ToBytes(pcm16, gain);
        const buf = this._gst.Buffer.new_wrapped(bytes);
        const ret = this._appsrc.emit('push-buffer', buf);
        return ret === this._gst.FlowReturn.OK;
    }

    _playFallbackWav(fileName) {
        if (!this._useMetaFallback || typeof global === 'undefined')
            return;
        try {
            const file = Gio.File.new_for_path(`${this._extensionPath}/sounds/${fileName}.wav`);
            if (file.query_exists(null))
                global.display.get_sound_player().play_from_file(file, fileName, null);
        } catch (e) {
            console.warn(`scroll-wheel-sound: fallback playback failed: ${e.message}`);
        }
    }

    playScrollTick(speedFactor = 1.0) {
        if (this._destroyed)
            return;

        if (!this._tickVariants)
            this._rebuildTickBank();

        const variant = this._pickVariant(this._tickVariants, false);
        const gain = Math.max(0.03, Math.min(1.8, this._volume * speedFactor));

        if (!this._pushPcm(variant, gain))
            this._playFallbackWav(this._profileId);
    }

    playClick(isRelease = false) {
        if (this._destroyed)
            return;

        if (!this._pressVariants || (isRelease && !this._releaseVariants))
            this._rebuildClickBank();

        const variants = isRelease ? this._releaseVariants : this._pressVariants;
        if (!variants || variants.length === 0)
            return;

        const variant = this._pickVariant(variants, true);
        const gain = Math.max(0.03, Math.min(1.6, this._clickVolume));

        if (!this._pushPcm(variant, gain))
            this._playFallbackWav(`click-${this._clickProfileId}-${isRelease ? 'release' : 'press'}`);
    }

    destroy() {
        this._destroyed = true;

        if (this._idleTimeoutId) {
            GLib.source_remove(this._idleTimeoutId);
            this._idleTimeoutId = 0;
        }

        if (this._pipeline) {
            if (this._gst)
                this._pipeline.set_state(this._gst.State.NULL);
            this._pipeline = null;
            this._appsrc = null;
            this._pipelinePlaying = false;
        }

        this._tickVariants = null;
        this._pressVariants = null;
        this._releaseVariants = null;
    }
}
