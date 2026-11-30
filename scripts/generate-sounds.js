#!/usr/bin/env -S gjs -m
// Generates fallback WAV files in ../sounds/ from src/soundSynth.js

import Gio from 'gi://Gio';

import {
    CLICK_PROFILES,
    SOUND_PROFILES,
    pcm16ToWavBytes,
    synthesizeScrollTick,
    synthesizeSwitchClick,
} from '../src/soundSynth.js';

const scriptFile = Gio.File.new_for_uri(import.meta.url);
const rootDir = scriptFile.get_parent().get_parent();
const soundsDir = rootDir.get_child('sounds');

if (!soundsDir.query_exists(null))
    soundsDir.make_directory_with_parents(null);

function writeWav(name, pcm16) {
    const outFile = soundsDir.get_child(`${name}.wav`);
    const wavBytes = pcm16ToWavBytes(pcm16);
    outFile.replace_contents(
        wavBytes,
        null,
        false,
        Gio.FileCreateFlags.REPLACE_DESTINATION,
        null
    );
    print(`Generated ${outFile.get_path()} (${wavBytes.length} bytes)`);
}

for (const profile of SOUND_PROFILES)
    writeWav(profile.id, synthesizeScrollTick(profile.id, false));

for (const profile of CLICK_PROFILES) {
    writeWav(`click-${profile.id}-press`, synthesizeSwitchClick(false, false, profile.id));
    writeWav(`click-${profile.id}-release`, synthesizeSwitchClick(true, false, profile.id));
}
