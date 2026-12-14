"use client";

import { FilesetResolver, HandLandmarker, type NormalizedLandmark } from "@mediapipe/tasks-vision";
import { useEffect, useRef, useState } from "react";

// Webcam hands → the map. MediaPipe Hand Landmarker runs in the browser, no server. It reacts to one gesture only:
//   pinch (thumb tip on index tip) with one hand, and move it up or down → the pillars follow, like lifting a handle
//   let go → the pillars stay where they are (the iPad's slider still works)
// The pillars move by how far the pinch moves from where it closed, so they never jump when you take hold again:
// lift in several strokes (pinch, lift, let go, lower the hand, pinch again). Either hand works; with both pinching,
// the one that took hold first keeps it. A pinch must last a moment before it counts, so people walking past,
// waving or pointing do nothing.
// Pictures are mirrored, so moving your right hand moves things to the right.
// Any camera the browser sees works, including an Intel RealSense (its RGB camera shows up as a webcam).

// The hand model and its wasm engine, first from this site (public/mediapipe, works without the internet),
// and if that fails, from the internet. The wasm files are copied from node_modules/@mediapipe/tasks-vision/wasm
// (keep the same version as package.json); the model is Google's hand_landmarker.task (float16, v1).
const SOURCES = [
  { wasm: "/mediapipe", model: "/mediapipe/hand_landmarker.task" },
  {
    wasm: "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm",
    model: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
  },
];

async function loadLandmarker() {
  for (const [k, source] of SOURCES.entries()) {
    try {
      const files = await FilesetResolver.forVisionTasks(source.wasm);
      return await HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: source.model, delegate: "GPU" },
        runningMode: "VIDEO",
        numHands: 2,
        // a little easier than the defaults (0.5), so hands further away or half turned are still found
        minHandDetectionConfidence: 0.4,
        minHandPresenceConfidence: 0.4,
        minTrackingConfidence: 0.4,
      });
    } catch (e) {
      if (k === SOURCES.length - 1) throw e;
    }
  }
  throw new Error("no hand model");
}
const PINCH_ON = 0.3, PINCH_OFF = 0.45; // thumb–index gap as a share of the hand's size: closes below ON, opens above OFF
const HOLD = 120; // a pinch must last this long (ms) before it takes hold
const LET_GO = 200; // and must be open this long before it lets go (a pinch the camera loses for a frame or two holds on)
const GAIN = 3; // spread per picture height the pinch moves: a third of the picture raises 0 → 1
const SMOOTH = 0.4; // how fast the followed height of the pinch catches up (0–1 per frame); lower = steadier

export type HandStatus = "off" | "loading" | "running" | "no-camera" | "error";
export type Point = { x: number; y: number }; // 0–1, mirrored
export type HandView = { palms: Point[]; pinching: boolean[]; grip: Point | null; spread: number; mode: string };
export type HandActions = {
  spread: (spread: number) => void;
  orbit: (turn: number, tilt: number) => void; // radians: turn around the map, tilt the view (+ = towards the side)
  zoom: (factor: number) => void; // > 1 = closer
  cursor: (at: Point | null, pinching: boolean) => void; // at: 0–1 of the screen
  pick: (at: Point) => void;
};

const gap3 = (a: NormalizedLandmark, b: NormalizedLandmark) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
// Palm centre: the wrist and the four knuckles.
const palm = (hand: NormalizedLandmark[]) => {
  const ids = [0, 5, 9, 13, 17];
  return { x: 1 - ids.reduce((s, i) => s + hand[i].x, 0) / ids.length, y: ids.reduce((s, i) => s + hand[i].y, 0) / ids.length };
};
// The pinch: thumb tip to index tip under PINCH_ON of the hand's size (wrist to middle knuckle), in 3D. A little sticky
// (`was`), so it does not flicker open and shut. Where it is: between the two tips, mirrored.
function pinched(hand: NormalizedLandmark[], was: boolean) {
  return gap3(hand[4], hand[8]) / (gap3(hand[0], hand[9]) || 1) < (was ? PINCH_OFF : PINCH_ON);
}
const pinchAt = (hand: NormalizedLandmark[]): Point => ({ x: 1 - (hand[4].x + hand[8].x) / 2, y: (hand[4].y + hand[8].y) / 2 });

export type Camera = { id: string; label: string };

// current: the spread as it is now (the slider may have moved it), so the hands carry on from there
export function useHands(enabled: boolean, actions: HandActions, cameraId = "", current = 0) {
  const video = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<HandStatus>("off");
  const [view, setView] = useState<HandView>({ palms: [], pinching: [], grip: null, spread: 0, mode: "" });
  const [cameras, setCameras] = useState<Camera[]>([]);
  const act = useRef(actions), now = useRef(current);
  useEffect(() => { act.current = actions; }, [actions]);
  useEffect(() => { now.current = current; }, [current]);

  useEffect(() => {
    if (!enabled) { setStatus("off"); return; }
    let stopped = false, frame = 0, stream: MediaStream | null = null, landmarker: HandLandmarker | null = null;
    (async () => {
      setStatus("loading");
      const size = { width: 640, height: 480 };
      try {
        // The chosen camera; if it is gone (unplugged), any camera.
        stream = await navigator.mediaDevices.getUserMedia({ video: cameraId ? { ...size, deviceId: { exact: cameraId } } : { ...size, facingMode: "user" } }) // default: the front camera (iPad)
          .catch(() => navigator.mediaDevices.getUserMedia({ video: size }));
      } catch {
        setStatus("no-camera");
        return;
      }
      // Camera names are only readable once a camera is allowed, so list them now.
      const devices = await navigator.mediaDevices.enumerateDevices();
      setCameras(devices.filter((dv) => dv.kind === "videoinput").map((dv, k) => ({ id: dv.deviceId, label: dv.label || `카메라 ${k + 1}` })));
      const v = video.current;
      if (stopped || !v) return;
      v.srcObject = stream;
      await v.play();
      landmarker = await loadLandmarker();
      if (stopped) return;
      setStatus("running");

      let lastFrame = -1, lastView = 0, pinching: boolean[] = [];
      // The hold: where the pinch closed, the spread then, and where it is now (followed smoothly)
      let grip: { from: number; spread: number; at: Point; y: number; open: number } | null = null;
      let closing: { at: Point; since: number } | null = null; // a pinch not yet held long enough
      const loop = () => {
        if (stopped) return;
        frame = requestAnimationFrame(loop);
        if (v.currentTime === lastFrame) return; // no new camera frame yet
        lastFrame = v.currentTime;
        const t = performance.now();
        const found = landmarker!.detectForVideo(v, t);
        // Left to right in the mirrored picture
        const order = found.landmarks.map((h) => ({ h, p: palm(h) })).sort((a, b) => a.p.x - b.p.x);
        pinching = order.map((o, j) => pinched(o.h, pinching[j] ?? false));
        const pinches = order.map((o) => pinchAt(o.h)).filter((_, j) => pinching[j]);
        // The pinch nearest a point (the one already held, or the one closing)
        const nearest = (p: Point) => pinches.reduce<Point | null>((best, q) => (!best || Math.hypot(q.x - p.x, q.y - p.y) < Math.hypot(best.x - p.x, best.y - p.y) ? q : best), null);

        let mode = order.length ? "엄지와 검지로 집어서 올리거나 내려요" : "";
        if (grip) {
          const q = nearest(grip.at);
          if (q) {
            grip.at = q; grip.open = 0;
            grip.y += (q.y - grip.y) * SMOOTH;
            const spread = Math.min(1, Math.max(0, grip.spread + (grip.from - grip.y) * GAIN)); // up the picture = higher
            if (Math.abs(spread - now.current) > 0.003) { act.current.spread(spread); now.current = spread; }
            mode = "잡았어요 · 올리면 솟고 내리면 내려가요";
          } else if (!grip.open) grip.open = t;
          else if (t - grip.open > LET_GO) grip = null; // let go: the pillars stay
        } else {
          const q = closing ? nearest(closing.at) : pinches[0] ?? null;
          if (!q) closing = null;
          else if (!closing) closing = { at: q, since: t };
          else if (t - closing.since > HOLD) { grip = { from: q.y, spread: now.current, at: q, y: q.y, open: 0 }; closing = null; } // take hold
          else { closing.at = q; mode = "준비"; }
        }
        if (t - lastView > 100) { // the preview, 10 times a second
          setView({ palms: order.map((o) => o.p), pinching, grip: grip && !grip.open ? grip.at : null, spread: now.current, mode });
          lastView = t;
        }
      };
      loop();
    })().catch(() => setStatus("error"));
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((t) => t.stop());
      landmarker?.close();
      act.current.cursor(null, false);
    };
  }, [enabled, cameraId]);

  return { video, status, view, cameras };
}
