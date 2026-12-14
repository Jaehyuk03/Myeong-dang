"use client";

import type * as ToneLib from "tone";
import { musicOut } from "./musicVolume";

// Background music, made live with Tone.js (the ♪ button). Any of the four can be on at once:
//   대금, 해금,        four parts of one very slow piece, on one clock, so together they are a small ensemble:
//   가야금, 장구       대금 sings the tune, 해금 draws a second, slower line under it, 가야금 answers each phrase,
//                     장구 keeps the beat. Each alone still makes sense.
//   산사 · 풍경        a mountain temple, on its own time: wind, the small bell under the eaves (풍경), and now and
//                     then a great bell (범종) far away, with the slow beat of its two close tones (맥놀이).
// All of it on the same five notes as the interaction sounds (sound.ts: E F# A B C#, 평조 on E), so nothing clashes.
// Only the screen (and the laptop alone) plays it; the choice is shared, so the iPad can pick it.

export type Layer = "daegeum" | "haegeum" | "gayageum" | "janggu" | "temple";
type Part = Exclude<Layer, "temple">;
export const LAYERS: { key: Layer; ko: string; en: string }[] = [
  { key: "daegeum", ko: "대금 · 가락", en: "Daegeum · the tune" },
  { key: "haegeum", ko: "해금 · 둘째 가락", en: "Haegeum · the second line" },
  { key: "gayageum", ko: "가야금 · 받는 소리", en: "Gayageum · the answer" },
  { key: "janggu", ko: "장구 · 장단", en: "Janggu · the beat" },
  { key: "temple", ko: "산사 · 풍경", en: "Temple · wind bell" },
];

type Tone = typeof ToneLib;
let T: Tone | null = null;
let want: Layer[] = [];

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

// ---- The piece ----
// Very slow: 36 beats a minute, 6 beats a bar (like 진양조, the slowest 장단), 8 bars, about 80 seconds, then again.
const BPM = 36, BAR = 6, BARS = 8, LENGTH = BAR * BARS;
// 대금's tune: [bar, beat, how many beats, note]. Four phrases of two bars: it rises from E, opens up to the
// high E, and comes back down to E.
const TUNE: [number, number, number, string][] = [
  [0, 0, 3, "E4"], [0, 3, 1, "F#4"], [0, 4, 2, "A4"],
  [1, 0, 4, "B4"], [1, 4, 2, "A4"],
  [2, 0, 2, "B4"], [2, 2, 2, "C#5"], [2, 4, 2, "B4"],
  [3, 0, 3, "A4"], [3, 3, 1, "F#4"], [3, 4, 2, "E4"],
  [4, 0, 2, "A4"], [4, 2, 2, "B4"], [4, 4, 2, "E5"],
  [5, 0, 4, "C#5"], [5, 4, 2, "B4"],
  [6, 0, 2, "A4"], [6, 2, 2, "F#4"], [6, 4, 2, "A4"],
  [7, 0, 5, "E4"],
];
// 해금's line: longer notes under the tune (a fourth or a sixth below it, moving against it), meeting it on E at
// the end. Same shape: [bar, beat, how many beats, note].
const SECOND: [number, number, number, string][] = [
  [0, 0, 3, "B3"], [0, 3, 3, "C#4"],
  [1, 0, 6, "E4"],
  [2, 0, 3, "E4"], [2, 3, 3, "F#4"],
  [3, 0, 3, "E4"], [3, 3, 3, "C#4"],
  [4, 0, 6, "E4"],
  [5, 0, 3, "A4"], [5, 3, 3, "F#4"],
  [6, 0, 3, "E4"], [6, 3, 3, "C#4"],
  [7, 0, 5, "E4"],
];
// 가야금: a low string on each bar's first beat (LOW), then on beat 4 the tune's note of that bar an octave lower,
// answered half a beat later by the next note up
const LOW = ["E2", "B2", "E3", "A2", "A2", "C#3", "B2", "E2"];
const STEP = ["E", "F#", "A", "B", "C#"];
const down = (note: string) => note.replace(/\d$/, (o) => String(Number(o) - 1));
const next = (note: string) => {
  const name = note.replace(/\d$/, ""), o = Number(note.slice(-1)), k = STEP.indexOf(name);
  return k === STEP.length - 1 ? `${STEP[0]}${o + 1}` : `${STEP[k + 1]}${o}`;
};
// 장구: per bar, [beat, stroke, strength]. 덩 = both sides, 쿵 = the low left side, 덕 = the stick on the right.
type Stroke = [number, "덩" | "쿵" | "덕", number];
const STROKES: Stroke[] = [[0, "덩", 1], [3, "쿵", 0.8], [4, "덕", 0.55], [4.5, "덕", 0.3]];
const ROLL: Stroke[] = [[5, "덕", 0.45], [5.25, "덕", 0.3], [5.5, "덕", 0.35], [5.75, "덕", 0.5]]; // 더러러러, closing the piece

// Each part: its sounds, and what it plays in one beat (`at` its time, `sec` one beat in seconds)
type Voice = { out: ToneLib.Gain; play: (beat: number, at: number, sec: number) => void };
const LEVEL: Record<Part, number> = { daegeum: 0.4, haegeum: 0.3, gayageum: 0.55, janggu: 0.5 };

function makeBand(t: Tone): Record<Part, Voice> {
  const space = new t.Reverb({ decay: 9, preDelay: 0.05, wet: 0.45 }).connect(musicOut(t));
  const out = () => new t.Gain(0).connect(space);

  // 대금: a soft tone and its breath, sliding up into each note (시김새) and swaying on it (농음),
  // over the soft held fifth of a mouth organ (생황)
  const dOut = out();
  const reedTone = new t.Filter({ type: "lowpass", frequency: 600 }).connect(dOut);
  ["E3", "B3"].forEach((n, k) => new t.FatOscillator({ type: "sawtooth", count: 2, spread: 10, frequency: n, volume: -40 - k * 2 }).connect(reedTone).start());
  new t.LFO(0.06, 300, 1000).connect(reedTone.frequency).start();
  const flute = new t.Synth({ oscillator: { type: "sine" }, envelope: { attack: 0.45, decay: 0.3, sustain: 0.8, release: 1.4 }, volume: -10 }).connect(dOut);
  const breathTone = new t.Filter({ type: "bandpass", frequency: 1400, Q: 0.8 }).connect(dOut);
  const breath = new t.NoiseSynth({ noise: { type: "pink" }, envelope: { attack: 0.4, decay: 0.3, sustain: 0.4, release: 1.2 }, volume: -32 }).connect(breathTone);

  // 해금: two bowed silk strings, a nasal, reedy tone: a sawtooth, darkened, its middle lifted; each note slid into
  // from above and shaken more and more as it is held
  const hOut = out();
  const hNose = new t.Filter({ type: "peaking", frequency: 1200, Q: 1.2, gain: 8 }).connect(hOut);
  const fiddle = new t.MonoSynth({
    oscillator: { type: "sawtooth" }, volume: -16,
    filter: { type: "lowpass", Q: 1.5, rolloff: -24 },
    filterEnvelope: { attack: 0.5, decay: 0.8, sustain: 0.7, release: 1, baseFrequency: 500, octaves: 2 },
    envelope: { attack: 0.35, decay: 0.4, sustain: 0.85, release: 0.9 },
  }).connect(hNose);

  // 가야금: plucked strings, each note shaken (농현) or pushed up and let down (꺾는 소리)
  const gOut = out();
  const string = (volume: number) => new t.FMSynth({
    harmonicity: 1, modulationIndex: 6, oscillator: { type: "triangle" }, volume,
    envelope: { attack: 0.004, decay: 3, sustain: 0, release: 1.2 },
    modulationEnvelope: { attack: 0.002, decay: 0.12, sustain: 0, release: 0.1 },
  }).connect(gOut);
  const strings = [string(-2), string(-2), string(-2)]; // in turn, so one still rings and wavers while the next is plucked
  const low = string(-4);
  let turn = 0;
  const pluck = (note: string, at: number, strength: number, ring: number) => {
    const s = strings[turn++ % strings.length];
    s.detune.cancelScheduledValues(at);
    s.detune.setValueAtTime(0, at);
    if (Math.random() < 0.3) { s.detune.linearRampToValueAtTime(200, at + 0.5); s.detune.linearRampToValueAtTime(0, at + 1.1); }
    else s.detune.setValueCurveAtTime(sway(ring, 5, 40), at + 0.3, ring);
    s.triggerAttackRelease(note, 2.5, at, strength);
  };

  // 장구: the low side (궁편), a soft drum; the stick side (채편), a dry crack with a little body
  const jOut = out();
  const gung = new t.MembraneSynth({ pitchDecay: 0.09, octaves: 2.5, envelope: { attack: 0.001, decay: 0.7, sustain: 0, release: 0.4 }, volume: -2 }).connect(jOut);
  const crackTone = new t.Filter({ type: "bandpass", frequency: 2800, Q: 1.2 }).connect(jOut);
  const crack = new t.NoiseSynth({ noise: { type: "white" }, envelope: { attack: 0.001, decay: 0.06, sustain: 0 }, volume: -2 }).connect(crackTone);
  const chae = new t.MembraneSynth({ pitchDecay: 0.02, octaves: 1.5, envelope: { attack: 0.001, decay: 0.12, sustain: 0, release: 0.1 }, volume: -12 }).connect(jOut);

  return {
    daegeum: {
      out: dOut,
      play: (beat, at, sec) => {
        for (const [bar, b, len, note] of TUNE) {
          if (bar * BAR + b !== beat) continue;
          const long = len * sec - 0.35; // a short breath before the next note
          flute.detune.cancelScheduledValues(at);
          flute.detune.setValueAtTime(-120, at); // from a little below ...
          flute.detune.linearRampToValueAtTime(0, at + 0.4); // ... up into the note
          if (long > 1.5) flute.detune.setValueCurveAtTime(sway(long - 0.9, 4, 22), at + 0.6, long - 0.9); // swaying on it
          flute.triggerAttackRelease(note, long, at);
          breath.triggerAttackRelease(long * 0.8, at);
        }
      },
    },
    haegeum: {
      out: hOut,
      play: (beat, at, sec) => {
        for (const [bar, b, len, note] of SECOND) {
          if (bar * BAR + b !== beat) continue;
          const long = len * sec - 0.25;
          fiddle.detune.cancelScheduledValues(at);
          fiddle.detune.setValueAtTime(90, at); // from a little above ...
          fiddle.detune.linearRampToValueAtTime(0, at + 0.3); // ... down into the note
          fiddle.detune.setValueCurveAtTime(sway(long - 0.5, 5.5, 30), at + 0.4, long - 0.5); // shaken as it is held
          fiddle.triggerAttackRelease(note, long, at);
        }
      },
    },
    gayageum: {
      out: gOut,
      play: (beat, at, sec) => {
        const bar = Math.floor(beat / BAR), b = beat % BAR;
        const heard = TUNE.find(([tb, tbeat]) => tb === bar && tbeat === 0)![3]; // the tune's note at the bar's start
        if (b === 0) low.triggerAttackRelease(LOW[bar], 4, at, 0.8);
        if (b === 3) {
          pluck(down(heard), at, 0.8, sec * 1.4);
          pluck(next(down(heard)), at + sec / 2, 0.5, sec);
        }
        if (bar === BARS - 1 && b === 5) pluck("E3", at, 0.6, sec); // the last bar settles on E
      },
    },
    janggu: {
      out: jOut,
      play: (beat, at, sec) => {
        const bar = Math.floor(beat / BAR), b = beat % BAR;
        for (const [sb, stroke, strength] of bar === BARS - 1 ? [...STROKES, ...ROLL] : STROKES) {
          if (Math.floor(sb) !== b) continue;
          const when = at + (sb - b) * sec;
          if (stroke !== "덕") gung.triggerAttackRelease("D2", 0.6, when, strength);
          if (stroke !== "쿵") { crack.triggerAttackRelease(0.06, when, strength); chae.triggerAttackRelease("A3", 0.1, when, strength * 0.8); }
        }
      },
    },
  };
}

// ---- The temple, on its own time ----
function temple(t: Tone) {
  const out = new t.Gain(0).connect(musicOut(t));
  out.gain.rampTo(1, 4); // fades in
  const space = new t.Reverb({ decay: 9, preDelay: 0.05, wet: 0.5 }).connect(out);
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
  const BELL = [82.4, 83.1, 227.5];
  const bell = BELL.map((_, k) => new t.Synth({
    oscillator: { type: "sine" }, volume: k === 2 ? -22 : -12,
    envelope: { attack: 0.02, decay: k === 2 ? 6 : 16, sustain: 0, release: 4 },
  }).connect(bellTone));
  const notes = ["E6", "F#6", "A6", "B6", "C#7"];
  let alive = true, timer = 0, toBell = between(8, 20); // seconds to the great bell
  const step = () => {
    if (!alive) return;
    const now = t.now() + 0.05, wait = between(4, 12);
    // the wind sets the small bell going: once to three times, close together
    const n = pick([1, 1, 2, 3]), note = pick(notes);
    for (let i = 0; i < n; i++) chime.triggerAttackRelease(i ? pick([note, pick(notes)]) : note, 2, now + i * between(0.18, 0.5), between(0.3, 0.8));
    toBell -= wait;
    if (toBell <= 0) { bell.forEach((b, k) => b.triggerAttackRelease(BELL[k], 12, now + 1)); toBell = between(35, 60); }
    timer = window.setTimeout(step, wait * 1000);
  };
  step();
  return () => {
    alive = false;
    clearTimeout(timer);
    out.gain.rampTo(0, 2); // fades out, then is let go
    setTimeout(() => [windLevel, windTone, wind, wander, gusts, chime, bellTone, ...bell, space, out].forEach((n) => n.dispose()), 4000);
  };
}

// ---- What is on ----
let band: Record<Part, Voice> | null = null;
let beat = 0, clock = -1; // where the piece is; the clock's id while it runs
let stopTemple: (() => void) | null = null;
let quiet = 0; // the timer that stops the clock once every part has faded out

function apply(t: Tone, layers: Layer[]) {
  if (layers.includes("temple") && !stopTemple) stopTemple = temple(t);
  if (!layers.includes("temple") && stopTemple) { stopTemple(); stopTemple = null; }

  const parts = layers.filter((l): l is Part => l !== "temple");
  if (!parts.length && !band) return;
  band ??= makeBand(t);
  for (const p of Object.keys(band) as Part[]) band[p].out.gain.rampTo(parts.includes(p) ? LEVEL[p] : 0, parts.includes(p) ? 3 : 2);

  const transport = t.getTransport();
  clearTimeout(quiet);
  if (parts.length && clock < 0) { // the first part on: the piece starts from its beginning
    beat = 0;
    transport.bpm.value = BPM;
    clock = transport.scheduleRepeat((at) => {
      for (const p of want) if (p !== "temple") band![p].play(beat, at, 60 / BPM);
      beat = (beat + 1) % LENGTH;
    }, "4n");
    transport.start("+0.1");
  } else if (!parts.length && clock >= 0) { // the last part off: once it has faded, the clock stops
    quiet = window.setTimeout(() => { transport.clear(clock); transport.stop(); clock = -1; }, 2500);
  }
}

export const music = {
  // Turn on these layers (and off the others). Tone.js loads the first time; the sound comes once the page is
  // allowed to play it.
  set(layers: Layer[]) {
    want = layers;
    if (!T) { if (layers.length) import("tone").then((t) => { T = t; apply(t, want); }); return; }
    apply(T, layers);
  },
};
