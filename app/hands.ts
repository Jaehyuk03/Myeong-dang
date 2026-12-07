"use client";

import { FilesetResolver, HandLandmarker, type NormalizedLandmark } from "@mediapipe/tasks-vision";
import { useEffect, useRef, useState } from "react";

// Webcam hands → the map. MediaPipe Hand Landmarker runs in the browser, no server. Each camera frame:
//   two open hands      → the distance between the palms sets the spread (closed 0 … open 1); nothing else moves.
//                         axis "vertical": only the up–down distance counts (one hand over the other, pulled apart)
//   two fists           → grab the map: raising both tilts the view to the side (the relief), lowering looks down;
//                         turning them like a steering wheel turns the map a little (both follow the change, so
//                         still fists keep the map still)
//   two pinching hands  → the change in distance zooms (apart = closer)
//   one hand            → a cursor at the base of the index finger; pinching picks the 동 under it
// Each hand is read as open, fist or pinch; the two hands act only when they show the same shape.
//   no hands            → after IDLE_MS the layers snap back together (spread goes back to 0)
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
const TURN = 0.5; // map turn per degree the hands are turned (left/right, kept small)
const LIFT = 3; // view tilt in radians per camera height the hands move up or down
const STILL_TURN = 0.15, STILL_LIFT = 0.0015; // smaller changes per frame (degrees; share of the camera height) are hand shake
const SETTLE = 0.3; // how much each new frame counts in the smoothed hand position (lower = steadier)
const PINCH_ON = 0.22, PINCH_OFF = 0.38; // thumb–index gap as a share of the hand's size: closes below ON, opens above OFF
const PINCH_HOLD = 200; // both hands must pinch this long (ms) before zooming, so spreading never zooms by accident
const FIST_HOLD = 150; // both hands must be fists this long (ms) before the map turns
const REACH = 0.7; // the cursor crosses the whole screen when the hand crosses this share of the camera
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

const mirror = (p: NormalizedLandmark): Point => ({ x: 1 - p.x, y: p.y });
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

// Each way of spreading keeps its own calibration: side by side the palms travel further than one over the other.
const savedKey = (axis: SpreadAxis) => (axis === "vertical" ? SAVED + "-vertical" : SAVED);
const startCalibration = (axis: SpreadAxis): Calibration => (axis === "vertical" ? { closed: 0.08, open: 0.6 } : { closed: 0.15, open: 0.75 });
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
      let shapes: Shape[] = [], pair: Shape | "" = "", pairSince = 0; // the shape both hands share, and since when
      let zoomFrom: number | null = null, onePinched = false, oneSince = 0;
      let steady: { turn: number; y: number } | null = null; // smoothed angle and height of the two fists
      const loop = () => {
        if (stopped) return;
        frame = requestAnimationFrame(loop);
        if (v.currentTime === lastFrame) return; // no new camera frame yet
        lastFrame = v.currentTime;
        const now = performance.now();
        const hands = landmarker!.detectForVideo(v, now).landmarks;
        // Left hand on screen first, so tilt and pinch states keep their order.
        const order = hands.map((h, i) => ({ h, i, p: palm(h) })).sort((a, b) => a.p.x - b.p.x);
        const palms = order.map((o) => o.p);
        shapes = order.map((o, j) => shapeOf(o.h, shapes[j]));
        const pinched = shapes.map((s) => s === "pinch");
        let d: number | null = null, mode = "";

        if (palms.length === 2) {
          d = axisRef.current === "vertical" ? Math.abs(palms[0].y - palms[1].y) : gap(palms[0], palms[1]);
          lastSeen = now;
          const same = shapes[0] === shapes[1] ? shapes[0] : "";
          if (same !== pair) { pair = same; pairSince = now; steady = null; zoomFrom = null; } // a new gesture starts fresh
          if (same === "open") {
            // Open hands: the spread, and only the spread.
            const { closed, open } = cal.current;
            spread += (Math.min(1, Math.max(0, (d - closed) / (open - closed))) ** PULL - spread) * FOLLOW;
            mode = "벌리기";
          } else if (same === "fist" && now - pairSince > FIST_HOLD) {
            // Fists: turn and tilt the view by how much the fists' angle and height changed since the last frame
            // (smoothed), so fists held still keep the map still.
            const turn = (Math.atan2(palms[1].y - palms[0].y, palms[1].x - palms[0].x) * 180) / Math.PI, y = (palms[0].y + palms[1].y) / 2;
            if (steady) {
              const next = { turn: steady.turn + (turn - steady.turn) * SETTLE, y: steady.y + (y - steady.y) * SETTLE };
              const dTurn = Math.abs(next.turn - steady.turn) < STILL_TURN ? 0 : next.turn - steady.turn;
              const dLift = Math.abs(next.y - steady.y) < STILL_LIFT ? 0 : next.y - steady.y;
              if (dTurn || dLift) act.current.orbit((dTurn * TURN * Math.PI) / 180, -dLift * LIFT); // fists up (y smaller) = towards the side
              steady = next;
            } else steady = { turn, y };
            mode = "회전 (주먹)";
          } else if (same === "pinch" && now - pairSince > PINCH_HOLD) {
            // Pinches: zoom by how much the distance changed since the last frame.
            if (zoomFrom !== null) act.current.zoom(d / zoomFrom);
            zoomFrom = d;
            mode = "확대·축소 (집기)";
          } else {
            mode = same ? "잡는 중" : "두 손 모양이 달라요"; // everything holds still
          }
          act.current.cursor(null, false);
          onePinched = false;
          oneSince = now;
        } else if (palms.length === 1) {
          lastSeen = now;
          zoomFrom = null;
          steady = null;
          pair = "";
          // Cursor at the base of the index finger: it stays put while the fingertips pinch.
          const base = mirror(order[0].h[5]);
          const at = { x: Math.min(1, Math.max(0, (base.x - 0.5) / REACH + 0.5)), y: Math.min(1, Math.max(0, (base.y - 0.5) / REACH + 0.5)) };
          act.current.cursor(at, pinched[0]);
          // Pick on the moment of pinching, once the hand has been alone for a moment (not mid-way to two hands).
          if (pinched[0] && !onePinched && now - oneSince > 300) act.current.pick(at);
          onePinched = pinched[0];
          mode = pinched[0] ? "집기" : "가리키기";
        } else {
          zoomFrom = null;
          steady = null;
          pair = "";
          onePinched = false;
          oneSince = now;
          act.current.cursor(null, false);
          if (now - lastSeen > IDLE_MS) spread += (0 - spread) * CLOSE;
        }
        distance.current = d;
        if (Math.abs(spread - sent) > 0.003) { act.current.spread(spread); sent = spread; }
        if (now - lastView > 100) { setView({ palms, pinching: pinched, distance: d, spread, mode }); lastView = now; } // the preview, 10 times a second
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
