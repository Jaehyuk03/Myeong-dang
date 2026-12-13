"use client";

import { FilesetResolver, HandLandmarker, type NormalizedLandmark } from "@mediapipe/tasks-vision";
import { useEffect, useRef, useState } from "react";

// Webcam hands → the map. MediaPipe Hand Landmarker runs in the browser, no server. It reacts to one gesture only,
// so people walking past, waving or pointing do nothing:
//   two open hands, palms facing each other, held for a moment
//                       → the distance between the palms sets the spread (closed 0 … open 1), up–down or side to side
//   anything else       → nothing changes (the pillars stay where they are, so the iPad's slider still works)
//   the hands go away   → if they were raising the pillars, after IDLE_MS the layers snap back together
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
      });
    } catch (e) {
      if (k === SOURCES.length - 1) throw e;
    }
  }
  throw new Error("no hand model");
}
const IDLE_MS = 700; // no hands this long → the layers snap back together (the screen's spring makes them bounce)
const FOLLOW = 0.25; // how fast spread follows the hands (0–1 per frame); lower = smoother, slower
const CLOSE = 0.2; // how fast the layers close once you let go
const PULL = 1.4; // > 1: the first part of opening takes more effort, like pulling apart something that holds together
const PINCH_ON = 0.22, PINCH_OFF = 0.38; // thumb–index gap as a share of the hand's size: closes below ON, opens above OFF
const OPEN_HOLD = 250; // both hands must be open and facing each other this long (ms) before the pillars follow
const FACING = 0.45; // how squarely each palm must face the other (1 = straight at it)
const SAVED = "myeongdang-hands";

export type HandStatus = "off" | "loading" | "running" | "no-camera" | "error";
export type SpreadAxis = "any" | "vertical"; // which distance between the palms opens the layers
export type Calibration = { closed: number; open: number }; // palm distance, as a share of the camera width
export type Point = { x: number; y: number }; // 0–1, mirrored
export type HandView = { palms: Point[]; pinching: boolean[]; distance: number | null; spread: number; mode: string };
export type HandActions = {
  spread: (spread: number) => void;
  orbit: (turn: number, tilt: number) => void; // radians: turn around the map, tilt the view (+ = towards the side)
  zoom: (factor: number) => void; // > 1 = closer
  cursor: (at: Point | null, pinching: boolean) => void; // at: 0–1 of the screen
  pick: (at: Point) => void;
};

const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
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

// Open, strictly: at least 3 of the 4 fingers stretched out (the tip well past the middle joint, from the wrist)
const stretched = (hand: NormalizedLandmark[]) =>
  [[8, 6], [12, 10], [16, 14], [20, 18]].filter(([tip, joint]) => gap3(hand[tip], hand[0]) > gap3(hand[joint], hand[0]) * 1.12).length >= 3;
// Which way the palm faces: across the palm (wrist → index knuckle × wrist → little-finger knuckle), as a unit vector
function facing(hand: NormalizedLandmark[]) {
  const a = [hand[5].x - hand[0].x, hand[5].y - hand[0].y, hand[5].z - hand[0].z];
  const b = [hand[17].x - hand[0].x, hand[17].y - hand[0].y, hand[17].z - hand[0].z];
  const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const l = Math.hypot(n[0], n[1], n[2]) || 1;
  return n.map((v) => v / l);
}
// Two palms face each other: they face opposite ways, and each along the line from one palm to the other
// (a palm shown to the camera faces the camera, not the other hand, so it does not count)
function palmsFace(a: NormalizedLandmark[], b: NormalizedLandmark[]) {
  const na = facing(a), nb = facing(b);
  const ca = palm(a), cb = palm(b);
  const ux = (1 - cb.x) - (1 - ca.x), uy = cb.y - ca.y, ul = Math.hypot(ux, uy) || 1; // palm() is mirrored: back to the camera's x
  const along = (n: number[]) => Math.abs((n[0] * ux + n[1] * uy) / ul);
  const opposite = na[0] * nb[0] + na[1] * nb[1] + na[2] * nb[2];
  return opposite < -0.2 && along(na) > FACING && along(nb) > FACING;
}

// Each way of spreading keeps its own calibration: side by side the palms travel further than one over the other.
const savedKey = (axis: SpreadAxis) => (axis === "vertical" ? SAVED + "-vertical" : SAVED);
const startCalibration = (axis: SpreadAxis): Calibration => (axis === "vertical" ? { closed: 0.08, open: 0.6 } : { closed: 0.12, open: 0.62 });
function loadCalibration(axis: SpreadAxis): Calibration {
  try {
    const saved = JSON.parse(localStorage.getItem(savedKey(axis)) ?? "");
    if (saved.open > saved.closed) return saved;
  } catch {}
  return startCalibration(axis);
}

export type Camera = { id: string; label: string };

export function useHands(enabled: boolean, actions: HandActions, cameraId = "", axis: SpreadAxis = "any") {
  const video = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<HandStatus>("off");
  const [view, setView] = useState<HandView>({ palms: [], pinching: [], distance: null, spread: 0, mode: "" });
  const [calibration, setCalibration] = useState<Calibration>({ closed: 0.15, open: 0.75 });
  const [cameras, setCameras] = useState<Camera[]>([]);
  const cal = useRef(calibration), distance = useRef<number | null>(null), act = useRef(actions);
  useEffect(() => { act.current = actions; }, [actions]);
  const axisRef = useRef(axis);
  useEffect(() => { axisRef.current = axis; }, [axis]);
  useEffect(() => { const c = loadCalibration(axis); cal.current = c; setCalibration(c); }, [axis]);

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

      let spread = 0, sent = -1, lastSeen = performance.now(), lastFrame = -1, lastView = 0;
      let shapes: Shape[] = [], since = 0, raising = false; // since: when the right gesture started; raising: the hands are moving the pillars
      const loop = () => {
        if (stopped) return;
        frame = requestAnimationFrame(loop);
        if (v.currentTime === lastFrame) return; // no new camera frame yet
        lastFrame = v.currentTime;
        const now = performance.now();
        const hands = landmarker!.detectForVideo(v, now).landmarks;
        const order = hands.map((h) => ({ h, p: palm(h) })).sort((a, b) => a.p.x - b.p.x);
        const palms = order.map((o) => o.p);
        shapes = order.map((o, j) => shapeOf(o.h, shapes[j]));
        let d: number | null = null, mode = "";

        // The one gesture: two hands, both open (not a fist, not pinching, fingers stretched), palms facing each other
        const right = palms.length === 2 && shapes.every((s) => s === "open") && order.every((o) => stretched(o.h)) && palmsFace(order[0].h, order[1].h);
        if (palms.length === 2) d = axisRef.current === "vertical" ? Math.abs(palms[0].y - palms[1].y) : gap(palms[0], palms[1]);
        if (right) {
          if (!since) since = now;
          lastSeen = now;
          if (now - since > OPEN_HOLD) {
            const { closed, open } = cal.current;
            spread += (Math.min(1, Math.max(0, (d! - closed) / (open - closed))) ** PULL - spread) * FOLLOW;
            raising = true;
            mode = "벌리기";
          } else mode = "준비";
        } else {
          since = 0;
          mode = palms.length === 2 ? "손바닥을 마주 보게 펴 주세요" : palms.length === 1 ? "두 손이 필요해요" : "";
          // The hands that were raising the pillars went away: close, then leave the pillars to the slider
          if (raising && now - lastSeen > IDLE_MS) {
            spread += (0 - spread) * CLOSE;
            if (spread < 0.003) { spread = 0; raising = false; }
          }
        }
        distance.current = d;
        if ((raising || right) && Math.abs(spread - sent) > 0.003) { act.current.spread(spread); sent = spread; }
        if (!raising) sent = -1;
        if (now - lastView > 100) { setView({ palms, pinching: shapes.map((s) => s === "pinch"), distance: d, spread, mode }); lastView = now; } // the preview, 10 times a second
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

  // Hold the hands where "closed" or "open" should be, then call this.
  const calibrate = (which: keyof Calibration) => {
    if (distance.current === null) return false;
    const next = { ...cal.current, [which]: distance.current };
    if (next.open - next.closed < 0.05) return false; // too close together to tell apart
    cal.current = next;
    setCalibration(next);
    localStorage.setItem(savedKey(axisRef.current), JSON.stringify(next));
    return true;
  };

  return { video, status, view, calibration, calibrate, cameras };
}
