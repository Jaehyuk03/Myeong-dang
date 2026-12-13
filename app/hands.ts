"use client";

import { FilesetResolver, HandLandmarker, type Landmark, type NormalizedLandmark } from "@mediapipe/tasks-vision";
import { useEffect, useRef, useState } from "react";

// Webcam hands → the map. MediaPipe Hand Landmarker runs in the browser, no server. It reacts to two gestures only,
// both with two hands that are not fists, so people walking past, waving or pointing do nothing:
//   palms up, lifted     → the pillars rise as far as the hands rise (like lifting something up)
//   palms down, lowered  → the pillars sink as far as the hands sink (like pressing it down)
// (kept loose on purpose: two stretched fingers count as open, and the two palms only need to face up or down on average)
//   anything else             → nothing changes, and the pillars stay where they are (the iPad's slider still works)
// Only lifting counts with the palms up, and only lowering with the palms down, so you can lift in several strokes:
// lift, drop the hands, lift again. Two hands, not one, because which hand is which is then sure (the person's right
// hand is on the right of the mirrored picture), and that is what tells the palm from the back of the hand.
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
const PINCH_ON = 0.22, PINCH_OFF = 0.38; // thumb–index gap as a share of the hand's size: closes below ON, opens above OFF
const HOLD = 150; // the palms must point the same way this long (ms) before the hands move the pillars
const UP = 0.25; // how squarely the palms must face up or down, on average over both hands (1 = straight up or down)
const GAIN = 3; // spread per picture height the hands move: lifting them by a third of the picture raises 0 → 1
const SMOOTH = 0.4; // how fast the followed height of the hands catches up (0–1 per frame); lower = steadier
const UPSIDE = 1; // if a camera reads palms up as down (the panel says which it sees), make this -1

export type HandStatus = "off" | "loading" | "running" | "no-camera" | "error";
export type Point = { x: number; y: number }; // 0–1, mirrored
export type HandView = { palms: Point[]; pinching: boolean[]; spread: number; mode: string };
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
// A hand's shape, with a little stickiness (`was`) so it does not flicker between shapes.
//   pinch: thumb tip to index tip under PINCH_ON of the hand's size (wrist to middle knuckle), in 3D
//   fist:  at least 3 of the 4 fingertips closer to the wrist than their knuckles are (curled)
//   open:  anything else
type Shape = "open" | "fist" | "pinch";
function shapeOf(hand: NormalizedLandmark[], was: Shape | undefined): Shape {
  const pinch = gap3(hand[4], hand[8]) / (gap3(hand[0], hand[9]) || 1);
  if (pinch < (was === "pinch" ? PINCH_OFF : PINCH_ON)) return "pinch";
  const curled = [[8, 5], [12, 9], [16, 13], [20, 17]].filter(([tip, knuckle]) => gap3(hand[tip], hand[0]) < gap3(hand[knuckle], hand[0]) * 1.15).length;
  return curled >= (was === "fist" ? 2 : 3) ? "fist" : "open";
}

// Open, loosely: at least 2 of the 4 fingers stretched out (the tip past the middle joint, from the wrist)
const stretched = (hand: NormalizedLandmark[]) =>
  [[8, 6], [12, 10], [16, 14], [20, 18]].filter(([tip, joint]) => gap3(hand[tip], hand[0]) > gap3(hand[joint], hand[0]) * 1.05).length >= 2;
// Which way the palm faces, up (−1) or down (+1), from the hand's 3D shape in metres (MediaPipe's world landmarks, y down).
// Across the hand (wrist → index knuckle × wrist → little-finger knuckle) points out of the palm of a right hand
// and out of the back of a left hand, so a left hand's is turned round.
function palmUpDown(hand: Landmark[], right: boolean) {
  const a = [hand[5].x - hand[0].x, hand[5].y - hand[0].y, hand[5].z - hand[0].z];
  const b = [hand[17].x - hand[0].x, hand[17].y - hand[0].y, hand[17].z - hand[0].z];
  const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  return (n[1] / (Math.hypot(n[0], n[1], n[2]) || 1)) * (right ? 1 : -1) * UPSIDE;
}

export type Camera = { id: string; label: string };

// current: the spread as it is now (the slider may have moved it), so the hands carry on from there
export function useHands(enabled: boolean, actions: HandActions, cameraId = "", current = 0) {
  const video = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<HandStatus>("off");
  const [view, setView] = useState<HandView>({ palms: [], pinching: [], spread: 0, mode: "" });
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

      let lastFrame = -1, lastView = 0, spread = 0;
      let shapes: Shape[] = [], way: "up" | "down" | null = null, since = 0, height: number | null = null;
      const loop = () => {
        if (stopped) return;
        frame = requestAnimationFrame(loop);
        if (v.currentTime === lastFrame) return; // no new camera frame yet
        lastFrame = v.currentTime;
        const t = performance.now();
        const found = landmarker!.detectForVideo(v, t);
        // Left to right in the mirrored picture: the person's left hand, then their right
        const order = found.landmarks.map((h, k) => ({ h, w: found.worldLandmarks[k], p: palm(h) })).sort((a, b) => a.p.x - b.p.x);
        const palms = order.map((o) => o.p);
        shapes = order.map((o, j) => shapeOf(o.h, shapes[j]));

        // The gesture: two hands, not fists (a few fingers stretched is enough), the palms up or down on average
        const open = order.length === 2 && shapes.every((s) => s !== "fist") && order.every((o) => stretched(o.h) && o.w?.length);
        const faces = open ? order.map((o, j) => palmUpDown(o.w, j === 1)) : [];
        const face = faces.length ? (faces[0] + faces[1]) / 2 : 0;
        const seen: typeof way = open && face < -UP ? "up" : open && face > UP ? "down" : null;
        if (seen !== way) { way = seen; since = t; height = null; spread = now.current; }
        let mode = order.length === 2 ? (open ? "두 손바닥을 위로, 또는 아래로" : "두 손을 펴 주세요") : order.length === 1 ? "두 손이 필요해요" : "";
        if (way && t - since > HOLD) {
          const y = (palms[0].y + palms[1].y) / 2; // picture height, 0 top … 1 bottom
          const was = height;
          height = was === null ? y : was + (y - was) * SMOOTH;
          const rise = was === null ? 0 : was - height; // > 0: the hands went up
          if (way === "up" && rise > 0) spread = Math.min(1, spread + rise * GAIN);
          if (way === "down" && rise < 0) spread = Math.max(0, spread + rise * GAIN);
          if (Math.abs(spread - now.current) > 0.003) { act.current.spread(spread); now.current = spread; }
          mode = way === "up" ? "손바닥 위로 · 올리면 솟아요" : "손바닥 아래로 · 내리면 내려가요";
        } else if (way) mode = "준비";
        if (t - lastView > 100) { setView({ palms, pinching: shapes.map((s) => s === "pinch"), spread: now.current, mode }); lastView = t; } // the preview, 10 times a second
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
