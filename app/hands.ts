"use client";

import { FilesetResolver, HandLandmarker, type NormalizedLandmark } from "@mediapipe/tasks-vision";
import { useEffect, useRef, useState } from "react";

// Webcam hands → the map. MediaPipe Hand Landmarker runs in the browser, no server. Each camera frame:
//   two open hands      → the distance between the palms sets the spread (closed 0 … open 1)
//   two pinching hands  → the change in distance zooms (apart = closer); the spread holds still
//   two hands, up/down  → raising both hands tilts the view to the side (to see the relief), lowering looks down
//   two hands, tilted   → turning them like a steering wheel turns the map a little
//   (turning and tilting follow the change in the hands, so hands held still keep the map still)
//   one hand            → a cursor at the base of the index finger; pinching picks the 동 under it
//   no hands            → after IDLE_MS the layers close (spread eases back to 0)
// Pictures are mirrored, so moving your right hand moves things to the right.

const WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm";
const MODEL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
const IDLE_MS = 2000; // no hands this long → close the layers
const FOLLOW = 0.25; // how fast spread follows the hands (0–1 per frame); lower = smoother, slower
const CLOSE = 0.04; // how fast the layers close when nobody is there
const TURN = 0.5; // map turn per degree the hands are turned (left/right, kept small)
const LIFT = 3; // view tilt in radians per camera height the hands move up or down
const STILL_TURN = 0.15, STILL_LIFT = 0.0015; // smaller changes per frame (degrees; share of the camera height) are hand shake
const SETTLE = 0.3; // how much each new frame counts in the smoothed hand position (lower = steadier)
const PINCH_ON = 0.22, PINCH_OFF = 0.38; // thumb–index gap as a share of the hand's size: closes below ON, opens above OFF
const PINCH_HOLD = 200; // both hands must pinch this long (ms) before zooming, so spreading never zooms by accident
const REACH = 0.7; // the cursor crosses the whole screen when the hand crosses this share of the camera
const SAVED = "myeongdang-hands";

export type HandStatus = "off" | "loading" | "running" | "no-camera" | "error";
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
// How open the pinch is: thumb tip to index tip, as a share of the hand's size (wrist to middle knuckle),
// in 3D so a hand seen from the side does not look pinched.
const pinchGap = (hand: NormalizedLandmark[]) => gap3(hand[4], hand[8]) / (gap3(hand[0], hand[9]) || 1);

function loadCalibration(): Calibration {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVED) ?? "");
    if (saved.open > saved.closed) return saved;
  } catch {}
  return { closed: 0.15, open: 0.75 };
}

export function useHands(enabled: boolean, actions: HandActions) {
  const video = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<HandStatus>("off");
  const [view, setView] = useState<HandView>({ palms: [], pinching: [], distance: null, spread: 0, mode: "" });
  const [calibration, setCalibration] = useState<Calibration>({ closed: 0.15, open: 0.75 });
  const cal = useRef(calibration), distance = useRef<number | null>(null), act = useRef(actions);
  useEffect(() => { act.current = actions; }, [actions]);
  useEffect(() => { const c = loadCalibration(); cal.current = c; setCalibration(c); }, []);

  useEffect(() => {
    if (!enabled) { setStatus("off"); return; }
    let stopped = false, frame = 0, stream: MediaStream | null = null, landmarker: HandLandmarker | null = null;
    (async () => {
      setStatus("loading");
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
      } catch {
        setStatus("no-camera");
        return;
      }
      const v = video.current;
      if (stopped || !v) return;
      v.srcObject = stream;
      await v.play();
      const files = await FilesetResolver.forVisionTasks(WASM);
      landmarker = await HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: MODEL, delegate: "GPU" },
        runningMode: "VIDEO",
        numHands: 2,
      });
      if (stopped) return;
      setStatus("running");

      let spread = 0, sent = -1, lastSeen = performance.now(), lastFrame = -1, lastView = 0;
      let pinched: boolean[] = [], zoomFrom: number | null = null, onePinched = false, oneSince = 0, bothSince = 0;
      let steady: { turn: number; y: number } | null = null; // smoothed angle and height of the two hands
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
        pinched = order.map((o, j) => {
          const g = pinchGap(o.h), was = pinched[j] ?? false;
          return was ? g < PINCH_OFF : g < PINCH_ON; // a little stickiness so it does not flicker
        });
        let d: number | null = null, mode = "";

        if (palms.length === 2) {
          d = gap(palms[0], palms[1]);
          lastSeen = now;
          // Turn and tilt the view by how much the hands' angle and height changed since the last frame (smoothed),
          // so hands held still keep the map still.
          const turn = (Math.atan2(palms[1].y - palms[0].y, palms[1].x - palms[0].x) * 180) / Math.PI, y = (palms[0].y + palms[1].y) / 2;
          if (steady) {
            const next = { turn: steady.turn + (turn - steady.turn) * SETTLE, y: steady.y + (y - steady.y) * SETTLE };
            const dTurn = Math.abs(next.turn - steady.turn) < STILL_TURN ? 0 : next.turn - steady.turn;
            const dLift = Math.abs(next.y - steady.y) < STILL_LIFT ? 0 : next.y - steady.y;
            if (dTurn || dLift) act.current.orbit((dTurn * TURN * Math.PI) / 180, -dLift * LIFT); // hands up (y smaller) = towards the side
            steady = next;
          } else steady = { turn, y };
          const both = pinched[0] && pinched[1];
          if (!both) bothSince = 0;
          else if (!bothSince) bothSince = now;
          if (both && now - bothSince > PINCH_HOLD) {
            // Both pinching (held): zoom by how much the distance changed since the last frame.
            if (zoomFrom !== null) act.current.zoom(d / zoomFrom);
            zoomFrom = d;
            mode = "확대·축소";
          } else if (both) {
            zoomFrom = null; // pinching, not yet held long enough: the spread holds
            mode = "집는 중";
          } else {
            zoomFrom = null;
            const { closed, open } = cal.current;
            spread += (Math.min(1, Math.max(0, (d - closed) / (open - closed))) - spread) * FOLLOW;
            mode = "벌리기";
          }
          act.current.cursor(null, false);
          onePinched = false;
          oneSince = now;
        } else if (palms.length === 1) {
          lastSeen = now;
          zoomFrom = null;
          steady = null;
          bothSince = 0;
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
          bothSince = 0;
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
  }, [enabled]);

  // Hold the hands where "closed" or "open" should be, then call this.
  const calibrate = (which: keyof Calibration) => {
    if (distance.current === null) return false;
    const next = { ...cal.current, [which]: distance.current };
    if (next.open - next.closed < 0.05) return false; // too close together to tell apart
    cal.current = next;
    setCalibration(next);
    localStorage.setItem(SAVED, JSON.stringify(next));
    return true;
  };

  return { video, status, view, calibration, calibrate };
}
