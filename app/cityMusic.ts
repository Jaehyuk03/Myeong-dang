"use client";

import type * as ToneLib from "tone";
import { musicOut, musicVolume } from "./musicVolume";

// Background music of the other cities (the ♪ button, one item there): one slow melody each, made with Tone.js,
// played over and over with a rest between, like Seoul's (music.ts). Seoul keeps its own layers.
//   뉴욕   the opening of Gershwin's Rhapsody in Blue (1924, public domain): the clarinet's trill and its long
//         slide up, then a slow blue line in its mood (new) over soft piano chords
//   런던   Big Ben's chime (the Westminster Quarters, 1793) on bells, then "London Bridge Is Falling Down"
//         (traditional) on a music box
//   파리   Satie's Gymnopédie No. 1 (1888, public domain), its first phrases, on a soft piano
//   대전   a new slow tune in the manner of an old Korean blues (트로트 블루스, the 1950s–60s), a muted trumpet
//         over a slow organ, a night train passing at the start (대전역, the night train)
// A sound file can take a city's place, for a class on this laptop only: public/music-local/<city>.mp3
// (that folder is never committed: .gitignore). If it is there it plays instead, looped.
// Only the screen (and the laptop alone) plays it.

export type CityMusicKey = "nyc" | "london" | "paris" | "daejeon";
export const CITY_SONGS: Record<CityMusicKey, { ko: string; en: string }> = {
  nyc: { ko: "랩소디 인 블루 · 오프닝", en: "Rhapsody in Blue · the opening" },
  london: { ko: "빅벤 종소리 · 런던 브리지", en: "Big Ben · London Bridge" },
  paris: { ko: "짐노페디 1번", en: "Gymnopédie No. 1" },
  daejeon: { ko: "대전 블루스풍 · 밤기차", en: "A Daejeon blues · the night train" },
};

type Tone = typeof ToneLib;
// A note: [beat, how many beats, note]
type Note = [number, number, string];
// One piece: its tempo, its length in beats (a rest included), and what it plays from `at` (seconds, Tone's clock)
// `gain`: how loud, so the four come out about as loud as each other (measured)
type Piece = { bpm: number; beats: number; gain: number; play: (at: number, sec: number) => void; parts: { dispose: () => void }[] };

const notes = (list: Note[], synth: { triggerAttackRelease: (n: string, d: number, t: number, v?: number) => void }, at: number, sec: number, velocity = 0.8) =>
  list.forEach(([beat, len, note]) => synth.triggerAttackRelease(note, len * sec * 0.95, at + beat * sec, velocity));

// ---- 뉴욕: Rhapsody in Blue, the opening, then a slow blue line (B♭) ----
function newYork(t: Tone, out: ToneLib.Gain): Piece {
  // A clarinet: a hollow square wave, darkened, with a little vibrato
  const vibrato = new t.Vibrato(5, 0.08).connect(out);
  const clarinet = new t.MonoSynth({
    oscillator: { type: "square" }, volume: -14, portamento: 0,
    filter: { type: "lowpass", Q: 1, rolloff: -24 },
    filterEnvelope: { attack: 0.05, decay: 0.3, sustain: 0.8, release: 0.5, baseFrequency: 700, octaves: 2.2 },
    envelope: { attack: 0.04, decay: 0.2, sustain: 0.9, release: 0.6 },
  }).connect(vibrato);
  const piano = new t.PolySynth(t.FMSynth, {
    harmonicity: 2, modulationIndex: 3, volume: -18,
    envelope: { attack: 0.005, decay: 2.5, sustain: 0.1, release: 1.5 },
    modulationEnvelope: { attack: 0.005, decay: 0.4, sustain: 0, release: 0.3 },
  }).connect(out);
  // The blue line after the slide: [beat, beats, note], from beat 6
  const LINE: Note[] = [
    [6, 1.5, "Ab5"], [7.5, 0.5, "F5"], [8, 1, "Eb5"], [9, 1, "F5"],
    [10, 1, "Db5"], [11, 1, "C5"], [12, 3, "Bb4"],
    [16, 1, "F4"], [17, 1, "Bb4"], [18, 1, "Db5"], [19, 1, "Eb5"],
    [20, 1.5, "F5"], [21.5, 0.5, "Eb5"], [22, 1, "Db5"], [23, 1, "Bb4"],
    [24, 4, "C5"],
    [29, 1, "Bb4"], [30, 1, "Db5"], [31, 1, "C5"], [32, 4, "Bb4"],
  ];
  // Slow chords under it, one a bar of four beats from beat 6
  const CHORDS: [number, string[]][] = [
    [6, ["Bb2", "D4", "Ab4"]], [10, ["Eb3", "G4", "Db5"]], [14, ["Bb2", "D4", "F4"]], [18, ["Gb2", "Bb3", "Eb4"]],
    [22, ["F2", "A3", "Eb4"]], [26, ["Bb2", "D4", "Ab4"]], [30, ["Eb3", "G3", "Db4"]], [32, ["Bb2", "F3", "D4"]],
  ];
  return {
    bpm: 60, beats: 42, gain: 0.5,
    parts: [clarinet, vibrato, piano],
    play: (at, sec) => {
      // the trill: F and G, faster and faster, about three seconds
      let when = at, gap = 0.11;
      clarinet.triggerAttack("F3", when, 0.7);
      for (let i = 0; when < at + 2.8; i++) {
        clarinet.frequency.setValueAtTime(t.Frequency(i % 2 ? "F3" : "G3").toFrequency(), when);
        when += gap; gap = Math.max(0.06, gap * 0.97);
      }
      // the slide up two and a half octaves, slow, then faster, to the high B♭
      clarinet.frequency.setValueAtTime(t.Frequency("F3").toFrequency(), when);
      clarinet.frequency.exponentialRampToValueAtTime(t.Frequency("Bb5").toFrequency(), when + 1.6);
      clarinet.triggerRelease(at + 6 * sec - 0.1);
      notes(LINE, clarinet, at, sec, 0.7);
      CHORDS.forEach(([beat, chord]) => piano.triggerAttackRelease(chord, 3.5 * sec, at + beat * sec, 0.5));
    },
  };
}

// ---- 런던: Big Ben's chime, then London Bridge (E major) ----
function london(t: Tone, out: ToneLib.Gain): Piece {
  const bells = new t.PolySynth(t.FMSynth, {
    harmonicity: 2.01, modulationIndex: 9, volume: -14,
    envelope: { attack: 0.002, decay: 4, sustain: 0, release: 3 },
    modulationEnvelope: { attack: 0.002, decay: 1.2, sustain: 0, release: 1 },
  }).connect(out);
  const hour = new t.FMSynth({ harmonicity: 1.41, modulationIndex: 12, volume: -15, envelope: { attack: 0.002, decay: 7, sustain: 0, release: 4 } }).connect(out);
  const box = new t.PolySynth(t.FMSynth, {
    harmonicity: 4, modulationIndex: 2, volume: -16,
    envelope: { attack: 0.002, decay: 1.4, sustain: 0, release: 1 },
    modulationEnvelope: { attack: 0.002, decay: 0.2, sustain: 0, release: 0.2 },
  }).connect(out);
  // The hour: four changes of four bells (the last of each longer), then the great bell
  const CHANGES = [["E4", "G#4", "F#4", "B3"], ["E4", "F#4", "G#4", "E4"], ["G#4", "E4", "F#4", "B3"], ["B3", "F#4", "G#4", "E4"]];
  const CHIME: Note[] = CHANGES.flatMap((c, k) => c.map((n, i): Note => [k * 5 + i, i === 3 ? 2 : 1, n]));
  // London Bridge, from beat 26, on the music box: G A G F E F G (in C) moved to E
  const SONG: Note[] = [
    [0, 1.5, "B4"], [1.5, 0.5, "C#5"], [2, 1, "B4"], [3, 1, "A4"], [4, 1, "G#4"], [5, 1, "A4"], [6, 2, "B4"],
    [8, 1, "F#4"], [9, 1, "G#4"], [10, 2, "A4"], [12, 1, "G#4"], [13, 1, "A4"], [14, 2, "B4"],
    [16, 1.5, "B4"], [17.5, 0.5, "C#5"], [18, 1, "B4"], [19, 1, "A4"], [20, 1, "G#4"], [21, 1, "A4"], [22, 2, "B4"],
    [24, 2, "F#4"], [26, 2, "B4"], [28, 1, "G#4"], [29, 3, "E4"],
  ];
  const BASS = ["E3", "E3", "B2", "E3", "E3", "E3", "B2", "E3"]; // one a bar
  return {
    bpm: 66, beats: 30 + 32 + 8, gain: 7, // the chime (a little slower), the song, a rest
    parts: [bells, hour, box],
    play: (at, sec) => {
      notes(CHIME, bells, at, sec * 1.15, 0.7);
      [0, 1, 2].forEach((k) => hour.triggerAttackRelease("E2", 6, at + (20 + k * 2) * sec * 1.15, 0.8));
      const song = at + 26 * sec * 1.15;
      notes(SONG, box, song, sec, 0.6);
      BASS.forEach((n, k) => box.triggerAttackRelease(n, 3 * sec, song + k * 4 * sec, 0.35));
    },
  };
}

// ---- 파리: Gymnopédie No. 1 (D major, three beats a bar) ----
function paris(t: Tone, out: ToneLib.Gain): Piece {
  const piano = new t.PolySynth(t.FMSynth, {
    harmonicity: 2, modulationIndex: 2.5, volume: -16,
    envelope: { attack: 0.01, decay: 3, sustain: 0.15, release: 2 },
    modulationEnvelope: { attack: 0.01, decay: 0.5, sustain: 0, release: 0.4 },
  }).connect(out);
  // The left hand: a low note on beat 1, a chord on beat 2, bars of G major 7 and D major 7 in turn
  const BARS = 22;
  const LEFT: [string, string[]][] = [["G2", ["B3", "D4", "F#4"]], ["D2", ["A3", "C#4", "F#4"]]];
  // The tune, from bar 4: [beat, beats, note]
  const b = (bar: number, beat: number) => bar * 3 + beat;
  const TUNE: Note[] = [
    [b(4, 1), 1, "F#5"], [b(4, 2), 1, "A5"],
    [b(5, 0), 1, "G5"], [b(5, 1), 1, "F#5"], [b(5, 2), 1, "C#5"],
    [b(6, 0), 1, "B4"], [b(6, 1), 1, "C#5"], [b(6, 2), 1, "D5"],
    [b(7, 0), 3, "A4"],
    [b(8, 0), 12, "F#4"],
    [b(12, 1), 1, "F#5"], [b(12, 2), 1, "A5"],
    [b(13, 0), 1, "G5"], [b(13, 1), 1, "F#5"], [b(13, 2), 1, "C#5"],
    [b(14, 0), 1, "B4"], [b(14, 1), 1, "C#5"], [b(14, 2), 1, "D5"],
    [b(15, 0), 3, "A4"],
    [b(16, 0), 3, "C#5"], [b(17, 0), 3, "F#5"], [b(18, 0), 3, "E5"], [b(19, 0), 6, "D5"],
  ];
  return {
    bpm: 66, beats: BARS * 3 + 4, gain: 4,
    parts: [piano],
    play: (at, sec) => {
      for (let bar = 0; bar < BARS; bar++) {
        const [low, chord] = LEFT[bar % 2];
        piano.triggerAttackRelease(low, 3 * sec, at + b(bar, 0) * sec, 0.45);
        piano.triggerAttackRelease(chord, 2 * sec, at + b(bar, 1) * sec, 0.3);
      }
      notes(TUNE, piano, at, sec, 0.6);
    },
  };
}

// ---- 대전: a new slow blues (A minor, the old five-note minor A B C E F), after a night train ----
function daejeon(t: Tone, out: ToneLib.Gain): Piece {
  // A muted trumpet: a bright sawtooth, held back, with a slow vibrato
  const vibrato = new t.Vibrato(4.5, 0.12).connect(out);
  const trumpet = new t.MonoSynth({
    oscillator: { type: "sawtooth" }, volume: -18,
    filter: { type: "lowpass", Q: 2, rolloff: -24 },
    filterEnvelope: { attack: 0.08, decay: 0.4, sustain: 0.6, release: 0.6, baseFrequency: 600, octaves: 2 },
    envelope: { attack: 0.06, decay: 0.3, sustain: 0.8, release: 0.7 },
  }).connect(vibrato);
  const organ = new t.PolySynth(t.Synth, { oscillator: { type: "triangle" }, volume: -24, envelope: { attack: 0.3, decay: 0.5, sustain: 0.7, release: 1.5 } }).connect(out);
  const bass = new t.Synth({ oscillator: { type: "sine" }, volume: -12, envelope: { attack: 0.01, decay: 0.8, sustain: 0.3, release: 0.5 } }).connect(out);
  // The train: steam (noise, in fours), and its whistle (two notes)
  const steamTone = new t.Filter({ type: "bandpass", frequency: 900, Q: 0.7 }).connect(out);
  const steam = new t.NoiseSynth({ noise: { type: "pink" }, envelope: { attack: 0.01, decay: 0.15, sustain: 0 }, volume: -14 }).connect(steamTone);
  const whistle = new t.PolySynth(t.Synth, { oscillator: { type: "sine" }, volume: -22, envelope: { attack: 0.15, decay: 0.2, sustain: 0.8, release: 0.8 } }).connect(out);
  const START = 8; // the tune starts after two bars of train
  const TUNE: Note[] = [
    [0, 2, "E5"], [2, 1, "C5"], [3, 1, "B4"],
    [4, 2, "A4"], [6, 1, "B4"], [7, 1, "C5"],
    [8, 1.5, "E5"], [9.5, 0.5, "F5"], [10, 1, "E5"], [11, 1, "C5"],
    [12, 4, "B4"],
    [16, 1, "C5"], [17, 1, "B4"], [18, 1, "A4"], [19, 1, "E4"],
    [20, 2, "F4"], [22, 1, "E4"], [23, 1, "F4"],
    [24, 1.5, "A4"], [25.5, 0.5, "B4"], [26, 1, "C5"], [27, 1, "B4"],
    [28, 4, "A4"],
  ];
  const CHORDS: [string, string[]][] = [
    ["A2", ["A3", "C4", "E4"]], ["D2", ["A3", "D4", "F4"]], ["A2", ["A3", "C4", "E4"]], ["E2", ["G#3", "B3", "D4"]],
    ["A2", ["A3", "C4", "E4"]], ["D2", ["A3", "D4", "F4"]], ["E2", ["G#3", "B3", "D4"]], ["A2", ["A3", "C4", "E4"]],
  ];
  const fifth = (n: string) => t.Frequency(n).transpose(7).toNote();
  return {
    bpm: 62, beats: START + 32 + 4, gain: 1,
    parts: [trumpet, vibrato, organ, bass, steamTone, steam, whistle],
    play: (at, sec) => {
      for (let k = 0; k < START * 2; k++) steam.triggerAttackRelease(0.12, at + k * sec * 0.5, k % 4 === 0 ? 0.7 : 0.35);
      whistle.triggerAttackRelease(["A5", "C6"], 1.6, at + 1, 0.5);
      const tune = at + START * sec;
      notes(TUNE, trumpet, tune, sec, 0.75);
      CHORDS.forEach(([low, chord], k) => {
        organ.triggerAttackRelease(chord, 3.8 * sec, tune + k * 4 * sec, 0.5);
        bass.triggerAttackRelease(low, 1.5 * sec, tune + k * 4 * sec, 0.7);
        bass.triggerAttackRelease(fifth(low), 1.5 * sec, tune + (k * 4 + 2) * sec, 0.5);
      });
    },
  };
}

const PIECES: Record<CityMusicKey, (t: Tone, out: ToneLib.Gain) => Piece> = { nyc: newYork, london, paris, daejeon };

// ---- What is on ----
let T: Tone | null = null;
let want: CityMusicKey | null = null;
let stopNow: (() => void) | null = null;

// A saved file for the class, if there is one
async function localFile(city: CityMusicKey) {
  const res = await fetch(`/music-local/${city}.mp3`, { method: "HEAD" }).catch(() => null);
  return res?.ok && res.headers.get("content-type")?.startsWith("audio") ? `/music-local/${city}.mp3` : null;
}

function playFile(url: string) {
  const audio = new Audio(url);
  audio.loop = true; audio.volume = 0;
  audio.play().catch(() => {});
  // its loudness follows the music's volume (musicVolume.ts); an <audio> cannot go past 1
  const loud = () => Math.min(1, 0.8 * musicVolume.get() ** 2);
  let fading = 0;
  const fade = (to: number, done?: () => void) => {
    clearInterval(fading);
    const step = fading = window.setInterval(() => {
      audio.volume = Math.max(0, Math.min(1, audio.volume + (to > audio.volume ? 0.05 : -0.05)));
      if (Math.abs(audio.volume - to) < 0.05) { audio.volume = to; clearInterval(step); done?.(); }
    }, 100);
  };
  fade(loud());
  const stopFollowing = musicVolume.follow(() => fade(loud()));
  return () => { stopFollowing(); fade(0, () => audio.pause()); };
}

function playPiece(t: Tone, city: CityMusicKey) {
  const out = new t.Gain(0).connect(musicOut(t));
  const space = new t.Reverb({ decay: 6, preDelay: 0.04, wet: 0.35 }).connect(out);
  const level = new t.Gain(1).connect(space);
  const piece = PIECES[city](t, level);
  level.gain.value = piece.gain;
  const sec = 60 / piece.bpm;
  out.gain.rampTo(0.9, 3);
  let alive = true, timer = 0;
  const round = (at: number) => {
    if (!alive) return;
    piece.play(at, sec);
    const next = at + piece.beats * sec;
    timer = window.setTimeout(() => round(next), (next - t.now() - 1) * 1000); // the next round, a second ahead
  };
  round(t.now() + 0.2);
  return () => {
    alive = false;
    clearTimeout(timer);
    out.gain.rampTo(0, 2);
    setTimeout(() => [...piece.parts, level, space, out].forEach((p) => p.dispose()), 3000);
  };
}

async function start(city: CityMusicKey) {
  const file = await localFile(city);
  if (want !== city) return; // changed while asking
  if (file) { stopNow = playFile(file); return; }
  T ??= await import("tone");
  if (want !== city) return;
  stopNow = playPiece(T, city);
}

export const cityMusic = {
  // The music of this city (null: none). Tone.js loads the first time; the sound comes once the page may play it.
  set(city: CityMusicKey | null) {
    if (city === want) return;
    stopNow?.(); stopNow = null;
    want = city;
    if (city) start(city);
  },
};
