"use client";

// Sound effects on the screen (public/sounds, from Pixabay; see public/sounds/README.md).
//   open / close  the hands open the layers / close them again
//   turn          the view turns (two fingers on the iPad, or the hands)
//   pick          a place is picked
//   line          a line is drawn through several places
//   wood / coin   a picked place comes apart: a knock of wood for each 살기 part, a coin for each 사기 part
//   unseen        the 보이지 않는 몫 on top of the tower appears
//   card          a card of the presentation mode opens
//
// ENABLED = false: no sound at all (and no "소리 켜기" button). Put the files in public/sounds, then set it to true.
// A file that is not there yet stays silent.
//
// Browsers play sound only after a click or a tap on the page. The screen shows a "소리 켜기" button until then
// (on the exhibition PC, Chrome can be started with --autoplay-policy=no-user-gesture-required to skip it).

const ENABLED = false;

export type SoundName = "open" | "close" | "turn" | "pick" | "line" | "wood" | "coin" | "unseen" | "card";
const NAMES: SoundName[] = ["open", "close", "turn", "pick", "line", "wood", "coin", "unseen", "card"];
const VOLUME: Record<SoundName, number> = { open: 0.7, close: 0.5, turn: 0.35, pick: 0.8, line: 0.6, wood: 0.7, coin: 0.5, unseen: 0.6, card: 0.6 };

let context: AudioContext | null = null;
const buffers = new Map<SoundName, AudioBuffer>();
let on = false; // only the screen (and the laptop alone) makes sound; the iPad stays quiet
const last = new Map<SoundName, number>();

export const sound = {
  // Load the files once. Call on the device that should make sound.
  start() {
    if (!ENABLED || context || typeof window === "undefined") return;
    on = true;
    context = new AudioContext();
    for (const name of NAMES) {
      fetch(`/sounds/${name}.mp3`).then((r) => r.arrayBuffer()).then((b) => context!.decodeAudioData(b)).then((buf) => buffers.set(name, buf)).catch(() => {});
    }
  },
  // After a click or tap: let the sound out
  unlock: () => context?.resume(),
  ready: () => !ENABLED || context?.state === "running",
  // rate: 1 = as recorded, higher = higher and shorter. gap: at most once per this many ms (for things that repeat fast).
  play(name: SoundName, { volume = 1, rate = 1, delay = 0, gap = 0 } = {}) {
    const buf = buffers.get(name);
    if (!on || !context || !buf || context.state !== "running") return;
    const now = performance.now();
    if (gap && now - (last.get(name) ?? 0) < gap) return;
    last.set(name, now);
    const src = context.createBufferSource(), level = context.createGain();
    src.buffer = buf;
    src.playbackRate.value = rate;
    level.gain.value = VOLUME[name] * volume;
    src.connect(level).connect(context.destination);
    src.start(context.currentTime + delay / 1000);
  },
};
