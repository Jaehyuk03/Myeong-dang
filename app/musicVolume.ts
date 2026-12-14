"use client";

import type * as ToneLib from "tone";

// The background music's own volume (the slider in the ♪ list): Seoul's layers (music.ts) and the other cities'
// melodies (cityMusic.ts) all play through it. The interaction sounds (sound.ts) keep their own level.
// 1 = as made; 0 = silent; up to 1.5. The slider is shared, so the iPad can turn the screen's music up or down.

let level = 1;
let bus: ToneLib.Gain | null = null;
const followers = new Set<(level: number) => void>(); // sound files (cityMusic.ts), which are not Tone.js nodes

// Where the music goes: one gain, made the first time, then shared
export function musicOut(t: typeof ToneLib) {
  bus ??= new t.Gain(level * level).toDestination(); // squared, so the slider's middle sounds like half
  return bus;
}

export const musicVolume = {
  get: () => level,
  set(v: number) {
    level = v;
    bus?.gain.rampTo(v * v, 0.1);
    followers.forEach((f) => f(v));
  },
  // Call `f` with each new level; returns a function that stops it
  follow(f: (level: number) => void) {
    followers.add(f);
    return () => { followers.delete(f); };
  },
};
