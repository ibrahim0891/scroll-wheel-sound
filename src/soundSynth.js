// SPDX-License-Identifier: GPL-2.0-or-later

export const SAMPLE_RATE = 48000;

export const SOUND_PROFILES = [
    {
        id: 'natural-ratchet',
        label: 'Natural Precision Ratchet',
        description: 'Warm, softly damped scroll-wheel tick tuned for comfortable everyday use',
    },
    {
        id: 'silk-scroll',
        label: 'Silk Whisper',
        description: 'Ultra-light, low-fatigue brushed tick for quiet rooms and long sessions',
    },
    {
        id: 'auxin-ratchet',
        label: 'Auxin Ratchet (Web Replica)',
        description: 'Crisp high-passed fine ratchet tick inspired by auxinlab.com/work',
    },
    {
        id: 'soft-tick',
        label: 'Soft Tactile',
        description: 'Rounded low-mid tactile notch with gentle body',
    },
    {
        id: 'wood-tap',
        label: 'Warm Wood Tick',
        description: 'Subtle organic wooden percussive micro-tap',
    },
];

export const CLICK_PROFILES = [
    {
        id: 'soft-pebble',
        label: 'Soft Pebble (Everyday)',
        description: 'Muffled, rounded silent-switch click that stays gentle all day',
    },
    {
        id: 'quiet-tactile',
        label: 'Quiet Micro-Switch',
        description: 'Clean damped mechanical mouse switch inside a solid shell',
    },
    {
        id: 'auxin-switch',
        label: 'AuxinLab Switch',
        description: 'Crisp micro-switch press and release inspired by auxinlab.com/work',
    },
];

/**
 * Apply a 2nd-order Audio EQ Cookbook biquad filter on Float32 samples.
 */
function applyBiquad(samples, type, freqHz, q = 1.0, sampleRate = SAMPLE_RATE) {
    const clampedFreq = Math.max(20, Math.min(sampleRate * 0.45, freqHz));
    const w0 = (2 * Math.PI * clampedFreq) / sampleRate;
    const cosW0 = Math.cos(w0);
    const sinW0 = Math.sin(w0);
    const alpha = sinW0 / (2 * q);

    let b0, b1, b2, a0, a1, a2;
    if (type === 'highpass') {
        b0 = (1 + cosW0) / 2;
        b1 = -(1 + cosW0);
        b2 = (1 + cosW0) / 2;
        a0 = 1 + alpha;
        a1 = -2 * cosW0;
        a2 = 1 - alpha;
    } else if (type === 'lowpass') {
        b0 = (1 - cosW0) / 2;
        b1 = 1 - cosW0;
        b2 = (1 - cosW0) / 2;
        a0 = 1 + alpha;
        a1 = -2 * cosW0;
        a2 = 1 - alpha;
    } else {
        b0 = alpha;
        b1 = 0;
        b2 = -alpha;
        a0 = 1 + alpha;
        a1 = -2 * cosW0;
        a2 = 1 - alpha;
    }

    const nb0 = b0 / a0;
    const nb1 = b1 / a0;
    const nb2 = b2 / a0;
    const na1 = a1 / a0;
    const na2 = a2 / a0;

    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    const out = new Float32Array(samples.length);
    for (let i = 0; i < samples.length; i++) {
        const x0 = samples[i];
        const y0 = nb0 * x0 + nb1 * x1 + nb2 * x2 - na1 * y1 - na2 * y2;
        out[i] = y0;
        x2 = x1;
        x1 = x0;
        y2 = y1;
        y1 = y0;
    }
    return out;
}

/**
 * Remove any sub-30 Hz DC thump, smooth attack/tail, and normalize to a
 * comfortable everyday peak level (calibrated so sounds are tactile, not harsh).
 */
function finalizeFloatToPcm16(samples, targetPeak = 0.28, fadeInMs = 0.7) {
    const dcFree = applyBiquad(samples, 'highpass', 45, 0.707);

    let peak = 0;
    for (let i = 0; i < dcFree.length; i++) {
        const a = Math.abs(dcFree[i]);
        if (a > peak)
            peak = a;
    }

    const scale = peak > 1e-6 ? targetPeak / peak : 0;
    const fadeInSamples = Math.max(4, Math.floor((fadeInMs / 1000) * SAMPLE_RATE));
    const fadeOutSamples = Math.min(96, Math.floor(dcFree.length * 0.18));
    const pcm = new Int16Array(dcFree.length);

    for (let i = 0; i < dcFree.length; i++) {
        let env = 1.0;
        if (i < fadeInSamples) {
            // Half-cosine fade-in avoids sharp step transients
            env *= 0.5 * (1 - Math.cos((Math.PI * i) / fadeInSamples));
        }
        if (i >= dcFree.length - fadeOutSamples) {
            const rem = dcFree.length - 1 - i;
            env *= 0.5 * (1 - Math.cos((Math.PI * rem) / fadeOutSamples));
        }

        const v = Math.max(-1, Math.min(1, dcFree[i] * scale * env));
        pcm[i] = Math.round(v * 32767);
    }
    return pcm;
}

/**
 * Natural Precision Ratchet:
 * Warm low-mid housing thump + soft damped friction burst (no harsh high-frequency hiss).
 */
function synthesizeNaturalRatchet(rate = 1.0) {
    const outLen = Math.floor(SAMPLE_RATE * 0.022);
    const noise = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
        const t = i / SAMPLE_RATE;
        noise[i] = (Math.random() * 2 - 1) * Math.exp(-t / 0.0022);
    }

    const midAir = applyBiquad(noise, 'bandpass', 2100 * rate, 1.4);
    const softened = applyBiquad(midAir, 'lowpass', 4600, 0.707);

    for (let i = 0; i < outLen; i++) {
        const t = i / SAMPLE_RATE;
        const body = Math.sin(2 * Math.PI * (340 * rate) * t) * Math.exp(-t / 0.0036) * 0.55;
        const tick = Math.sin(2 * Math.PI * (1450 * rate) * t) * Math.exp(-t / 0.0014) * 0.28;
        softened[i] = softened[i] * 0.65 + body + tick;
    }

    return finalizeFloatToPcm16(softened, 0.27, 0.8);
}

/**
 * Silk Whisper:
 * Ultra-gentle papery micro-tick for quiet rooms and long coding/reading sessions.
 */
function synthesizeSilkScroll(rate = 1.0) {
    const outLen = Math.floor(SAMPLE_RATE * 0.018);
    const noise = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
        const t = i / SAMPLE_RATE;
        noise[i] = (Math.random() * 2 - 1) * Math.exp(-t / 0.0028);
    }

    const brushed = applyBiquad(noise, 'bandpass', 1450 * rate, 1.8);
    for (let i = 0; i < outLen; i++) {
        const t = i / SAMPLE_RATE;
        brushed[i] += Math.sin(2 * Math.PI * (270 * rate) * t) * Math.exp(-t / 0.0032) * 0.32;
    }
    return finalizeFloatToPcm16(brushed, 0.21, 1.0);
}

/**
 * AuxinLab.com/work scroll ratchet tick replica:
 * 50ms cubic-decayed noise resampled at playbackRate (1.6..2.0),
 * 3500 Hz high-pass filter, 20ms exponential decay, gently calibrated for desktop use.
 */
function synthesizeAuxinRatchet(rate = 1.8) {
    const srcLen = Math.floor(SAMPLE_RATE * 0.05);
    const noise = new Float32Array(srcLen);
    for (let i = 0; i < srcLen; i++) {
        const decay = Math.pow(1 - i / srcLen, 3);
        noise[i] = (Math.random() * 2 - 1) * decay;
    }

    const outLen = Math.floor(SAMPLE_RATE * 0.028);
    const resampled = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
        const pos = i * rate;
        const idx = Math.floor(pos);
        if (idx >= srcLen - 1)
            break;
        const frac = pos - idx;
        resampled[i] = noise[idx] * (1 - frac) + noise[idx + 1] * frac;
    }

    const filtered = applyBiquad(resampled, 'highpass', 3500, 1.0);
    const decayRate = Math.log(10000) / 0.02;
    for (let i = 0; i < outLen; i++) {
        const t = i / SAMPLE_RATE;
        filtered[i] *= Math.exp(-t * decayRate);
    }
    return finalizeFloatToPcm16(filtered, 0.25, 0.6);
}

/**
 * Soft damped tactile tick.
 */
function synthesizeSoftTick(rate = 1.0) {
    const outLen = Math.floor(SAMPLE_RATE * 0.024);
    const noise = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
        const t = i / SAMPLE_RATE;
        noise[i] = (Math.random() * 2 - 1) * Math.exp(-t / 0.0038);
    }
    const filtered = applyBiquad(noise, 'bandpass', 1550 * rate, 1.9);
    for (let i = 0; i < outLen; i++) {
        const t = i / SAMPLE_RATE;
        filtered[i] += Math.sin(2 * Math.PI * (380 * rate) * t) * Math.exp(-t / 0.0038) * 0.35;
    }
    return finalizeFloatToPcm16(filtered, 0.26, 0.8);
}

/**
 * Warm organic wooden tap.
 */
function synthesizeWoodTap(rate = 1.0) {
    const outLen = Math.floor(SAMPLE_RATE * 0.026);
    const modes = [
        [680 * rate, 0.0038, 0.82],
        [1350 * rate, 0.0020, 0.38],
        [2150 * rate, 0.0010, 0.16],
    ];
    const buf = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
        const t = i / SAMPLE_RATE;
        let s = t < 0.0005 ? (Math.random() * 2 - 1) * (1 - t / 0.0005) * 0.25 : 0;
        for (const [freq, tau, amp] of modes)
            s += Math.sin(2 * Math.PI * freq * t) * Math.exp(-t / tau) * amp;
        buf[i] = s;
    }
    return finalizeFloatToPcm16(applyBiquad(buf, 'lowpass', 4200, 0.707), 0.27, 0.7);
}

/**
 * Soft Pebble click: muffled, rounded silent-switch feel for all-day use.
 */
function synthesizeSoftPebbleClick(isRelease, rate) {
    const scale = (isRelease ? 1.18 : 1.0) * rate;
    const targetPeak = isRelease ? 0.13 : 0.26;
    const outLen = Math.floor(SAMPLE_RATE * 0.024);
    const buf = new Float32Array(outLen);

    for (let i = 0; i < outLen; i++) {
        const t = i / SAMPLE_RATE;
        const thud = Math.sin(2 * Math.PI * (440 * scale) * t) * Math.exp(-t / 0.0030) * 0.78;
        const snap = Math.sin(2 * Math.PI * (1550 * scale) * t) * Math.exp(-t / 0.0014) * 0.42;
        const contact = t < 0.0007 ? (Math.random() * 2 - 1) * (1 - t / 0.0007) * 0.38 : 0;
        buf[i] = thud + snap + contact;
    }

    const warm = applyBiquad(buf, 'lowpass', isRelease ? 3200 : 3600, 0.707);
    return finalizeFloatToPcm16(warm, targetPeak, 0.65);
}

/**
 * Quiet Micro-Switch: crisp yet dampened mechanical click inside a solid PBT shell.
 */
function synthesizeQuietTactileClick(isRelease, rate) {
    const scale = (isRelease ? 1.15 : 1.0) * rate;
    const targetPeak = isRelease ? 0.14 : 0.28;
    const outLen = Math.floor(SAMPLE_RATE * 0.028);
    const modes = [
        [3600 * scale, 0.0011, 0.40],
        [2150 * scale, 0.0020, 0.68],
        [980 * scale, 0.0036, 0.55],
    ];
    const buf = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
        const t = i / SAMPLE_RATE;
        let s = t < 0.0006 ? (Math.random() * 2 - 1) * (1 - t / 0.0006) * 0.52 : 0;
        for (const [freq, tau, amp] of modes)
            s += Math.sin(2 * Math.PI * freq * t) * Math.exp(-t / tau) * amp;
        buf[i] = s;
    }
    const filtered = applyBiquad(buf, 'lowpass', 5200, 0.707);
    return finalizeFloatToPcm16(filtered, targetPeak, 0.5);
}

/**
 * AuxinLab micro-switch click sound (press or release), balanced for everyday volume.
 */
function synthesizeAuxinSwitchClick(isRelease, rate) {
    const scale = (isRelease ? 1.12 : 1.0) * rate;
    const targetPeak = isRelease ? 0.15 : 0.28;
    const outLen = Math.floor(SAMPLE_RATE * 0.036);
    const modes = [
        [5600 * scale, 0.0012, 0.55],
        [3300 * scale, 0.0025, 0.75],
        [2050 * scale, 0.0050, 0.45],
        [1150 * scale, 0.0090, 0.22],
    ];

    const buf = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
        const t = i / SAMPLE_RATE;
        let s = t < 0.0006 ? (Math.random() * 2 - 1) * (1 - t / 0.0006) * 0.85 : 0;
        for (const [freq, tau, amp] of modes)
            s += Math.sin(2 * Math.PI * freq * t) * Math.exp(-t / tau) * amp;
        buf[i] = s;
    }

    const filtered = applyBiquad(buf, 'lowpass', 8500, 0.707);
    return finalizeFloatToPcm16(filtered, targetPeak, 0.45);
}

/**
 * Synthesize one Int16 PCM click buffer for the given click profile.
 */
export function synthesizeSwitchClick(
    isRelease = false,
    pitchVariation = true,
    clickProfileId = 'soft-pebble'
) {
    const rate = pitchVariation ? 0.96 + Math.random() * 0.08 : 1.0;

    switch (clickProfileId) {
    case 'quiet-tactile':
        return synthesizeQuietTactileClick(isRelease, rate);
    case 'auxin-switch':
        return synthesizeAuxinSwitchClick(isRelease, rate);
    case 'soft-pebble':
    default:
        return synthesizeSoftPebbleClick(isRelease, rate);
    }
}

/**
 * Synthesize one Int16 PCM scroll tick buffer for the given profile.
 */
export function synthesizeScrollTick(profileId, pitchVariation = true) {
    switch (profileId) {
    case 'silk-scroll': {
        const rate = pitchVariation ? 0.94 + Math.random() * 0.12 : 1.0;
        return synthesizeSilkScroll(rate);
    }
    case 'auxin-ratchet': {
        const rate = pitchVariation ? 1.6 + Math.random() * 0.4 : 1.8;
        return synthesizeAuxinRatchet(rate);
    }
    case 'soft-tick': {
        const rate = pitchVariation ? 0.93 + Math.random() * 0.14 : 1.0;
        return synthesizeSoftTick(rate);
    }
    case 'wood-tap': {
        const rate = pitchVariation ? 0.94 + Math.random() * 0.12 : 1.0;
        return synthesizeWoodTap(rate);
    }
    case 'natural-ratchet':
    default: {
        const rate = pitchVariation ? 0.93 + Math.random() * 0.14 : 1.0;
        return synthesizeNaturalRatchet(rate);
    }
    }
}

/**
 * Scale an Int16Array template by gain into a fresh Uint8Array (little-endian S16LE).
 */
export function scalePcm16ToBytes(pcm16, gain) {
    const bytes = new Uint8Array(pcm16.length * 2);
    const clampedGain = Math.max(0, Math.min(2.0, gain));
    for (let i = 0; i < pcm16.length; i++) {
        const sample = Math.max(-32768, Math.min(32767, Math.round(pcm16[i] * clampedGain)));
        bytes[i * 2] = sample & 0xff;
        bytes[i * 2 + 1] = (sample >> 8) & 0xff;
    }
    return bytes;
}

/**
 * Encode Int16Array samples into a standard RIFF WAV byte buffer.
 */
export function pcm16ToWavBytes(pcm16, sampleRate = SAMPLE_RATE) {
    const dataSize = pcm16.length * 2;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    const writeStr = (offset, str) => {
        for (let i = 0; i < str.length; i++)
            view.setUint8(offset + i, str.charCodeAt(i));
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, dataSize, true);

    for (let i = 0; i < pcm16.length; i++)
        view.setInt16(44 + i * 2, pcm16[i], true);

    return new Uint8Array(buffer);
}
