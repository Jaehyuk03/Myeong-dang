"use client";

import type * as ToneLib from "tone";

// Background music, made live with Tone.js: three sketches to try (the ♪ button), quiet under the interaction
// sounds (sound.ts) and on the same five notes (E F# A B C#), so the two never clash.
//   대금 · 정악      court music: a breathy bamboo flute, slow, sliding up into each note (시김새) and swaying on
//                   it (농음), over the soft held fifth of a mouth organ (생황). 평조 (sol-la-do-re-mi), on E.
//   가야금 · 산조    a plucked zither: a few notes, then a long rest, each note shaken or bent (농현), in the slow
//                   진양조 time. 계면조, on F#.
//   산사 · 풍경      a mountain temple: wind, the small bell under the eaves (풍경) ringing when it blows, and now
//                   and then a great bell (범종) far away, with the slow beat of its two close tones (맥놀이).
// Only the screen (and the laptop alone) plays it; the choice is shared, so the iPad can pick it.

export type Music = "off" | "daegeum" | "gayageum" | "temple";
export const MUSIC: { key: Music; ko: string; en: string }[] = [
  { key: "off", ko: "배경음 끄기", en: "No music" },
  { key: "daegeum", ko: "대금 · 정악", en: "Daegeum · court music" },
  { key: "gayageum", ko: "가야금 · 산조", en: "Gayageum · sanjo" },
  { key: "temple", ko: "산사 · 풍경", en: "Temple · wind bell" },
];

type Tone = typeof ToneLib;
let T: Tone | null = null;
let want: Music = "off";
let playing: (() => void) | null = null; // stops what is playing

const pick = <X,>(list: X[]) => list[Math.floor(Math.random() * list.length)];
const between = (a: number, b: number) => a + Math.random() * (b - a);

// A wavering pitch, as a list of detune values (cents) for setValueCurveAtTime: `rate` sways a second, growing
// from nothing to `depth` (a string or a flute that is held, then shaken)
const sway = (seconds: number, rate: number, depth: number): number[] => {
  const n = Math.max(2, Math.ceil(seconds * 40));
  return Array.from({ length: n }, (_, i) => {
    const t = (i / (n - 1)) * seconds;
    return Math.sin(t * rate * 2 * Math.PI) * depth * Math.min(1, t / (seconds * 0.6));
  });
};

// Each sketch: builds its sounds, plays by itself (a step, then the time to the next step), returns its stop
function sketch(t: Tone, level: number, make: (space: ToneLib.ToneAudioNode, at: () => number) => { step: () => number; nodes: ToneLib.ToneAudioNode[] }) {
  const out = new t.Gain(0).toDestination();
  out.gain.rampTo(level, 4); // fades in
  const space = new t.Reverb({ decay: 9, preDelay: 0.05, wet: 0.5 }).connect(out);
  let alive = true, timer = 0;
  const { step, nodes } = make(space, () => t.now() + 0.05);
  const tick = () => { if (!alive) return; timer = window.setTimeout(tick, step() * 1000); };
  tick();
  return () => {
    alive = false;
    clearTimeout(timer);
    out.gain.rampTo(0, 2); // fades out, then is let go
    setTimeout(() => [...nodes, space, out].forEach((n) => n.dispose()), 4000);
  };
}

const SKETCHES: Record<Exclude<Music, "off">, (t: Tone) => () => void> = {
  daegeum: (t) => sketch(t, 0.35, (space, at) => {
    // 생황: a reedy fifth, held, slowly brighter and darker
    const reedTone = new t.Filter({ type: "lowpass", frequency: 600 }).connect(space);
    const reeds = ["E3", "B3"].map((n, k) => new t.FatOscillator({ type: "sawtooth", count: 2, spread: 10, frequency: n, volume: -36 - k * 2 }).connect(reedTone).start());
    const swell = new t.LFO(0.06, 300, 1000).connect(reedTone.frequency).start();
    // 대금: a soft tone and its breath
    const flute = new t.Synth({ oscillator: { type: "sine" }, envelope: { attack: 0.5, decay: 0.3, sustain: 0.8, release: 1.6 }, volume: -12 }).connect(space);
    const breathTone = new t.Filter({ type: "bandpass", frequency: 1400, Q: 0.8 }).connect(space);
    const breath = new t.NoiseSynth({ noise: { type: "pink" }, envelope: { attack: 0.4, decay: 0.3, sustain: 0.4, release: 1.2 }, volume: -32 }).connect(breathTone);
    const line = ["E4", "F#4", "A4", "B4", "C#5", "E5"];
    let k = 0;
    return {
      nodes: [reedTone, ...reeds, swell, flute, breathTone, breath],
      step: () => {
        if (Math.random() < 0.22) return between(3, 6); // a breath of silence
        k = Math.min(line.length - 1, Math.max(0, k + pick([-2, -1, -1, 1, 1, 2])));
        const now = at(), long = between(3, 6.5);
        flute.detune.setValueAtTime(-120, now); // from a little below ...
        flute.detune.linearRampToValueAtTime(0, now + 0.35); // ... up into the note (시김새)
        flute.detune.setValueCurveAtTime(sway(long - 0.6, 4.2, 22), now + 0.4, long - 0.6); // then swaying on it (농음)
        flute.triggerAttackRelease(line[k], long, now);
        breath.triggerAttackRelease(long * 0.8, now);
        return long + between(0.6, 2);
      },
    };
  }),

  gayageum: (t) => sketch(t, 0.55, (space, at) => {
    const string = () => new t.FMSynth({
      harmonicity: 1, modulationIndex: 6, oscillator: { type: "triangle" }, volume: -2,
      envelope: { attack: 0.004, decay: 2.8, sustain: 0, release: 1.2 },
      modulationEnvelope: { attack: 0.002, decay: 0.12, sustain: 0, release: 0.1 },
    }).connect(space);
    const strings = [string(), string()]; // two, in turn, so one can still ring and waver while the next is plucked
    const low = string();
    low.volume.value = -6;
    const scale = ["F#3", "A3", "B3", "C#4", "E4", "F#4", "A4", "B4"];
    let k = 3, phrase = 0, turn = 0;
    return {
      nodes: [...strings, low],
      step: () => {
        const now = at();
        if (phrase <= 0) { // a new phrase after a long rest, from the low string
          phrase = Math.floor(between(2, 6));
          low.triggerAttackRelease(pick(["F#2", "C#3"]), 3, now, 0.7);
          return between(1.2, 2);
        }
        phrase--;
        k = Math.min(scale.length - 1, Math.max(0, k + pick([-2, -1, -1, 1, 1, 2])));
        const gap = between(0.9, 1.9), s = strings[turn++ % 2], ring = gap * 2 - 0.4;
        s.detune.cancelScheduledValues(now);
        s.detune.setValueAtTime(0, now);
        if (Math.random() < 0.3) { // 꺾는 소리: pushed up a step, and let down
          s.detune.linearRampToValueAtTime(200, now + 0.5);
          s.detune.linearRampToValueAtTime(0, now + 1.1);
        } else s.detune.setValueCurveAtTime(sway(ring, 5, 45), now + 0.3, ring); // 농현: shaken
        s.triggerAttackRelease(scale[k], 2.5, now, between(0.5, 0.9));
        return phrase === 0 ? gap + between(4, 8) : gap;
      },
    };
  }),

  temple: (t) => sketch(t, 1, (space, at) => {
    // wind: pink noise, a band that wanders, in slow gusts
    const windLevel = new t.Gain(0.25).connect(space);
    const windTone = new t.Filter({ type: "bandpass", frequency: 600, Q: 1.2 }).connect(windLevel);
    const wind = new t.Noise({ type: "pink", volume: -8 }).connect(windTone).start();
    const wander = new t.LFO(0.04, 300, 1100).connect(windTone.frequency).start();
    const gusts = new t.LFO(0.025, 0.05, 0.45).connect(windLevel.gain).start();
    // 풍경: a small bronze bell, high
    const chime = new t.PolySynth(t.FMSynth, {
      harmonicity: 3.01, modulationIndex: 14, volume: -10,
      envelope: { attack: 0.002, decay: 3.5, sustain: 0, release: 3 },
      modulationEnvelope: { attack: 0.002, decay: 0.3, sustain: 0, release: 0.3 },
    }).connect(space);
    // 범종: two low tones a hair apart, so they beat slowly (맥놀이), and an overtone above
    const bellTone = new t.Gain(0.5).connect(space);
    const bell = [82.4, 83.1, 227.5].map((hz, k) => new t.Synth({
      oscillator: { type: "sine" }, volume: k === 2 ? -22 : -12,
      envelope: { attack: 0.02, decay: k === 2 ? 6 : 16, sustain: 0, release: 4 },
    }).connect(bellTone));
    const notes = ["E6", "F#6", "A6", "B6", "C#7"];
    let next = between(8, 20); // seconds to the great bell
    return {
      nodes: [windLevel, windTone, wind, wander, gusts, chime, bellTone, ...bell],
      step: () => {
        const now = at(), wait = between(4, 12);
        // the wind sets the small bell going: once to three times, close together
        const n = pick([1, 1, 2, 3]), note = pick(notes);
        for (let i = 0; i < n; i++) chime.triggerAttackRelease(i ? pick([note, pick(notes)]) : note, 2, now + i * between(0.18, 0.5), between(0.3, 0.8));
        next -= wait;
        if (next <= 0) { bell.forEach((b, k) => b.triggerAttackRelease([82.4, 83.1, 227.5][k], 12, now + 1)); next = between(35, 60); }
        return wait;
      },
    };
  }),
};

export const music = {
  // Play one sketch (or none). Tone.js loads the first time; the sound comes once the page is allowed to play it.
  set(kind: Music) {
    want = kind;
    if (!T) { if (kind !== "off") import("tone").then((t) => { T = t; music.set(want); }); return; }
    playing?.();
    playing = kind === "off" ? null : SKETCHES[kind](T);
  },
};
