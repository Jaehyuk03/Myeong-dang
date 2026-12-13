"use client";

import type * as ToneLib from "tone";

// Sound on the screen, made live with Tone.js (no sound files). Only the main interactions make sound, and the
// sound changes continuously with what moves, in one shared space (a long reverb and a soft echo):
//   기둥 (the height)  a low hum that rises a fifth and opens up as the pillars rise, with a metallic shimmer (사기)
//                     that grows with them. It sounds only while the height changes, and fades into the reverb
//                     about 2 s after it stops, so standing pillars stay quiet.
//   돌리기 · 확대       wind: its pitch follows how close the view is (closer = higher), it pans the way the view
//                     turns, and it is as loud as the view moves fast. A still view is silent.
//   동 고르기          a bell, higher for a dearer 동. Then, as its tower stacks up, one note per part climbing with
//                     it: wood for the 살기 parts, metal for the 사기 parts, and nothing for the 보이지 않는 몫.
//   선 긋기            the 동 on the line, played in order from left to right, each as high as it is dear.
//   도시 바꾸기         a flight: the cabin's two-note chime, then a jet passing from left to right, its roar rising
//                     as it takes off and falling as it flies away (lower, like a plane gone by), and a soft chime
//                     to land in the new city.
// Notes come from a five-note scale (궁 상 각 치 우), so any order of them sounds settled.
// Browsers let sound out only after a click or a tap: the screen shows "소리 켜기" until then.
// ENABLED = false turns all of it off (and the button).

const ENABLED = true;

type Tone = typeof ToneLib;
type Nodes = ReturnType<typeof build>;
let Tone: Tone | null = null;
let nodes: Nodes | null = null;
let on = false; // only the screen (and the laptop alone) makes sound; the iPad stays quiet

const SCALE = [0, 2, 4, 7, 9];
// The k-th note of the scale from `base` Hz, going up octave after octave
const note = (k: number, base: number) => base * 2 ** ((SCALE[((k % 5) + 5) % 5] + 12 * Math.floor(k / 5)) / 12);
// 0–1 → a step of the scale, 0 … steps − 1
const step = (x: number, steps: number) => Math.round(Math.min(1, Math.max(0, x)) * (steps - 1));

function build(T: Tone) {
  const out = new T.Limiter(-3).toDestination();
  const space = new T.Reverb({ decay: 7, preDelay: 0.03, wet: 0.45 }).connect(out);
  const echo = new T.PingPongDelay({ delayTime: 0.28, feedback: 0.25, wet: 0.2 }).connect(space);

  // 기둥: a warm hum (살기) and a metallic shimmer (사기), through one filter that opens as they rise
  const hum = new T.Gain(0).connect(space);
  const humTone = new T.Filter({ type: "lowpass", frequency: 250, Q: 0.7 }).connect(hum);
  const live = new T.FatOscillator({ frequency: 110, type: "sine", count: 3, spread: 18, volume: -4 }).connect(humTone);
  const shimmer = new T.Gain(0).connect(humTone);
  const buy = new T.FMOscillator({ frequency: 220, harmonicity: 3.01, modulationIndex: 1, volume: -12 }).connect(shimmer);
  live.start();
  buy.start();

  // 돌리기 · 확대: pink noise through a narrow band (a whistling wind), panned
  const wind = new T.Gain(0).connect(space);
  const windPan = new T.Panner(0).connect(wind);
  const windTone = new T.Filter({ type: "bandpass", frequency: 600, Q: 4 }).connect(windPan);
  new T.Noise({ type: "pink", volume: 16 }).connect(windTone).start();

  // 동 고르기 · 선 긋기: a bell; the tower's parts: wood and metal
  const bellPan = new T.Panner(0).connect(echo);
  const bell = new T.PolySynth(T.FMSynth, {
    harmonicity: 3.5, modulationIndex: 8, volume: -6,
    envelope: { attack: 0.003, decay: 1.8, sustain: 0, release: 1.8 },
    modulationEnvelope: { attack: 0.002, decay: 0.5, sustain: 0, release: 0.5 },
  }).connect(bellPan);
  const wood = new T.PolySynth(T.Synth, {
    oscillator: { type: "triangle" }, volume: -8,
    envelope: { attack: 0.002, decay: 0.25, sustain: 0, release: 0.3 },
  }).connect(space);
  const metal = new T.PolySynth(T.FMSynth, {
    harmonicity: 5.1, modulationIndex: 12, volume: -18,
    envelope: { attack: 0.002, decay: 0.6, sustain: 0, release: 0.8 },
    modulationEnvelope: { attack: 0.002, decay: 0.2, sustain: 0, release: 0.2 },
  }).connect(echo);

  // 도시 바꾸기: a jet (brown noise for the roar, a sawtooth for the turbine's whine) and the cabin chime
  const jet = new T.Gain(0).connect(space);
  const jetPan = new T.Panner(-1).connect(jet);
  const roar = new T.Filter({ type: "lowpass", frequency: 200, Q: 0.5 }).connect(jetPan);
  new T.Noise({ type: "brown", volume: 6 }).connect(roar).start();
  const whineTone = new T.Filter({ type: "bandpass", frequency: 1200, Q: 6 }).connect(jetPan);
  const whine = new T.Oscillator({ frequency: 400, type: "sawtooth", volume: -26 }).connect(whineTone);
  whine.start();
  const chime = new T.PolySynth(T.Synth, {
    oscillator: { type: "sine" }, volume: -10,
    envelope: { attack: 0.005, decay: 1.4, sustain: 0, release: 1.4 },
  }).connect(space);

  return { hum, humTone, live, shimmer, buy, wind, windPan, windTone, bell, bellPan, wood, metal, jet, jetPan, roar, whine, whineTone, chime };
}

// How things moved since the last frame (for the hum and the wind)
let height = { x: -1, t: 0, sent: 0 };
let view = { far: 0, turn: 0, t: 0, sent: 0, first: 0, pan: 0 };
const UPDATE = 33; // ms between changes sent to the sound (30 times a second is smooth enough)

export const sound = {
  // Load Tone.js and build the sounds. Call on the device that should make sound.
  start() {
    if (!ENABLED || on || typeof window === "undefined") return;
    on = true;
    import("tone").then((T) => { Tone = T; nodes = build(T); });
  },
  // After a click or tap: let the sound out
  unlock: () => (ENABLED && Tone ? Tone.start() : undefined),
  ready: () => !ENABLED || Tone?.getContext().state === "running",

  // Every frame: how high the pillars are (0 closed … 1 fully open)
  height(x: number) {
    if (!nodes || !Tone) return;
    const now = performance.now();
    if (height.x < 0) { height = { x, t: now, sent: 0 }; return; }
    if (now - height.sent < UPDATE) return;
    const speed = Math.abs(x - height.x) / Math.max(0.001, (now - height.t) / 1000); // share of the full height per second
    height = { x, t: now, sent: now };
    const at = Tone.now(), n = nodes;
    n.live.frequency.setTargetAtTime(110 * 1.5 ** x, at, 0.1); // A2 → E3
    n.buy.frequency.setTargetAtTime(220 * 1.5 ** x, at, 0.1);
    n.buy.modulationIndex.setTargetAtTime(1 + 6 * x, at, 0.1);
    n.shimmer.gain.setTargetAtTime(x ** 1.5, at, 0.1);
    n.humTone.frequency.setTargetAtTime(250 * 12 ** x, at, 0.1); // 250 → 3000 Hz
    const level = Math.min(1, Math.max(0, speed - 0.02) * 2.5) * 0.8;
    n.hum.gain.setTargetAtTime(level, at, level > n.hum.gain.value ? 0.05 : 0.7); // in fast, out slowly
  },

  // Every frame: how far the view is from what it looks at, and which way it is turned (radians)
  view(far: number, turn: number) {
    if (!nodes || !Tone) return;
    const now = performance.now();
    if (!view.t) { view = { far, turn, t: now, sent: 0, first: far, pan: 0 }; return; }
    if (now - view.sent < UPDATE) return;
    const dt = Math.max(0.001, (now - view.t) / 1000);
    const zooming = Math.abs(Math.log(far / view.far)) / dt; // per second
    const turning = Math.atan2(Math.sin(turn - view.turn), Math.cos(turn - view.turn)) / dt; // radians per second, signed
    view = { ...view, far, turn, t: now, sent: now, pan: view.pan + (Math.max(-1, Math.min(1, -turning * 0.8)) - view.pan) * 0.3 };
    const at = Tone.now(), n = nodes;
    const close = Math.log(view.first / far) / Math.log(2); // doublings closer than the first view
    n.windTone.frequency.setTargetAtTime(Math.min(4000, Math.max(150, 500 * 2 ** close)), at, 0.08); // 2 times closer = an octave higher
    n.windPan.pan.setTargetAtTime(view.pan, at, 0.1);
    const level = Math.min(1, Math.max(0, zooming - 0.05) * 1.2 + Math.max(0, Math.abs(turning) - 0.05) * 0.5) * 0.7;
    n.wind.gain.setTargetAtTime(level, at, level > n.wind.gain.value ? 0.05 : 0.4);
  },

  // A 동 is picked. dear: 0 = Seoul's cheapest 동 … 1 = its dearest
  pick(dear: number) {
    if (!nodes || !Tone || Tone.getContext().state !== "running") return;
    nodes.bellPan.pan.setValueAtTime(0, Tone.now());
    nodes.bell.triggerAttackRelease(note(step(dear, 10), 220), 1.5, Tone.now(), 0.8);
  },

  // A part of the picked 동's tower lifts off: the i-th from the bottom, a 살기 part, a 사기 part or the 보이지 않는 몫
  part(tone: "live" | "buy" | "other", i: number) {
    if (!nodes || !Tone || Tone.getContext().state !== "running" || tone === "other") return; // the unseen share is silent
    if (tone === "live") nodes.wood.triggerAttackRelease(note(i, 220), 0.2, Tone.now(), 0.6);
    else nodes.metal.triggerAttackRelease(note(i, 440), 0.4, Tone.now(), 0.5);
  },

  // Another city: a short flight (about 5 s)
  fly() {
    if (!nodes || !Tone || Tone.getContext().state !== "running") return;
    const n = nodes, at = Tone.now();
    // the cabin chime: high, then lower ("ding-dong")
    n.chime.triggerAttackRelease(880, 0.8, at, 0.6);
    n.chime.triggerAttackRelease(698.5, 1.2, at + 0.45, 0.6);
    // the jet: comes in on the left, roars up as it takes off, passes over to the right and fades, pitch falling
    const go = at + 0.6;
    n.jet.gain.cancelScheduledValues(go).setValueAtTime(0, go).linearRampToValueAtTime(0.9, go + 2).linearRampToValueAtTime(0.6, go + 3).linearRampToValueAtTime(0, go + 5);
    n.jetPan.pan.cancelScheduledValues(go).setValueAtTime(-0.9, go).linearRampToValueAtTime(0.9, go + 4.5);
    n.roar.frequency.cancelScheduledValues(go).setValueAtTime(200, go).exponentialRampToValueAtTime(1400, go + 2.2).exponentialRampToValueAtTime(350, go + 5);
    n.whine.frequency.cancelScheduledValues(go).setValueAtTime(400, go).exponentialRampToValueAtTime(1500, go + 2.2).exponentialRampToValueAtTime(700, go + 5);
    n.whineTone.frequency.cancelScheduledValues(go).setValueAtTime(800, go).exponentialRampToValueAtTime(3000, go + 2.2).exponentialRampToValueAtTime(1200, go + 5);
    // landing: one soft low chime
    n.chime.triggerAttackRelease(523.3, 1.4, go + 4.6, 0.35);
  },

  // A line is drawn: its 동 in order (0 = cheapest … 1 = dearest), played left to right
  line(dear: number[]) {
    if (!nodes || !Tone || Tone.getContext().state !== "running" || !dear.length) return;
    const list = dear.length > 16 ? Array.from({ length: 16 }, (_, k) => dear[Math.round((k * (dear.length - 1)) / 15)]) : dear;
    const gap = Math.min(0.16, 2 / list.length), at = Tone.now() + 0.05;
    list.forEach((x, k) => {
      nodes!.bellPan.pan.setValueAtTime(list.length > 1 ? -0.8 + (1.6 * k) / (list.length - 1) : 0, at + k * gap);
      nodes!.bell.triggerAttackRelease(note(step(x, 10), 220), 0.8, at + k * gap, 0.6);
    });
  },
};
