"use client";

import { OrbitControls } from "@react-three/drei";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import type { District } from "./modern";
import type { Palette } from "./palettes";
import { EXAGGERATE, Label } from "./Scene";
import type { Terrain } from "./terrain";

// 살기 · 사기 view. Three layers of Seoul, like an exploded drawing:
//   1 현실 서울  — the real ground (terrain). It never moves.
//   2 살기 값    — what each 동's land is worth to live on (from 풍수)
//   3 실거래가   — each 동's real price
// Opening the hands (`spread` 0–1) pulls the layers apart. With base "stack" (default) they stack on the ground:
//   layer 2 = ground + spread × 살기 값, layer 3 = layer 2 + spread × 사기 값
// so the space between 1 and 2 is always spread × 살기 값 (청) and between 2 and 3 always spread × 사기 값 (gold).
// With base "value" (the earlier version) layers 2 and 3 rise to the height of their values, whatever the ground:
//   layer 2 = ground + spread × (살기 height − ground), layer 3 = ground + spread × (real-price height − ground)
// The gold gap is spread × 사기 값 either way. At spread 0 the three lie on the ground and one line shows 정혈.
// 동 without sales have no value: all three layers stay on the ground there.

export type GapStyle = "volume" | "columns";
export type PostShape = "hex" | "circle" | "square";
export type LayerLook = "lines" | "surface" | "points";
export type PickMark = "fill" | "outline" | "beam";
export type LiveFill = "none" | "blue";
export type HyeolLine = "ring" | "levels" | "path" | "none";
export type LayerBase = "stack" | "value";

const STEP = 2; // every 2nd cell (200 m)
const HEIGHT = 8; // world units for the highest real price
const POST = 0.3; // columns: one every 300 m
const LINE = 2; // line layers: a white line every 2 samples (400 m)
const BEAM = 4; // how far the picked 동's beam of light reaches above the 실거래가 layer

type Ring = [number, number][]; // [lon, lat]

// Polygons drawn into a picture (white = inside), cut out by `cut`. Used to clip layers along a border.
function maskOf(fill: Ring[], cut: Ring[], b: Terrain["bounds"], aspect: number) {
  const canvas = document.createElement("canvas");
  canvas.width = 2048; canvas.height = Math.round(2048 / aspect);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const draw = (rings: Ring[], color: string) => {
    ctx.fillStyle = color;
    for (const ring of rings) {
      ctx.beginPath();
      ring.forEach(([lon, lat], j) => {
        const x = ((lon - b.west) / (b.east - b.west)) * canvas.width, y = ((b.north - lat) / (b.north - b.south)) * canvas.height;
        if (j) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      });
      ctx.fill();
    }
  };
  draw(fill, "#fff");
  draw(cut, "#000");
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const inside = (u: number, v: number) => // u: 0 west → 1 east, v: 0 north → 1 south
    pixels[(Math.min(canvas.height - 1, Math.floor(v * canvas.height)) * canvas.width + Math.min(canvas.width - 1, Math.floor(u * canvas.width))) * 4] > 127;
  return { texture: new THREE.CanvasTexture(canvas), inside };
}

// Seoul's outer border: the 구 edges that belong to only one 구.
function seoulBorder(districts: District[]) {
  const count = new Map<string, number>();
  const key = (a: number[], b: number[]) => (a.join() < b.join() ? a.join() + "|" + b.join() : b.join() + "|" + a.join());
  for (const g of districts) for (let j = 1; j < g.ring.length; j++) {
    const k = key(g.ring[j - 1], g.ring[j]);
    count.set(k, (count.get(k) ?? 0) + 1);
  }
  const edges: [number[], number[]][] = [];
  for (const g of districts) for (let j = 1; j < g.ring.length; j++) if (count.get(key(g.ring[j - 1], g.ring[j])) === 1) edges.push([g.ring[j - 1], g.ring[j]]);
  return edges;
}

// A grid mesh of the samples, keeping the squares where at least `need` of the four corners pass `keep`.
function gridMesh(nc: number, nr: number, w: number, d: number, keep: (k: number) => boolean, need = 1) {
  const g = new THREE.PlaneGeometry(w, d, nc - 1, nr - 1);
  g.rotateX(-Math.PI / 2);
  const index: number[] = [];
  for (let r = 0; r < nr - 1; r++) for (let c = 0; c < nc - 1; c++) {
    const a = r * nc + c, b = a + 1, e = a + nc, f = e + 1;
    if ([a, b, e, f].filter(keep).length >= need) index.push(a, e, b, e, f, b);
  }
  g.setIndex(index);
  g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(nc * nr * 3), 3));
  return g;
}

const positions = (n: number) => new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));

// A wall of n quads; quad j stands on edge j, from a low height to a high height at both ends.
function wall(n: number) {
  const g = positions(n * 4);
  const index: number[] = [];
  for (let j = 0; j < n; j++) index.push(j * 4, j * 4 + 1, j * 4 + 2, j * 4 + 1, j * 4 + 3, j * 4 + 2);
  g.setIndex(index);
  return g;
}
type Edge = { a: [number, number]; b: [number, number] }; // world x, z
function setWall(g: THREE.BufferGeometry, edges: Edge[], low: (x: number, z: number) => number, high: (x: number, z: number) => number) {
  const p = g.attributes.position as THREE.BufferAttribute;
  edges.forEach(({ a, b }, j) => {
    p.setXYZ(j * 4, a[0], low(...a), a[1]); p.setXYZ(j * 4 + 1, b[0], low(...b), b[1]);
    p.setXYZ(j * 4 + 2, a[0], high(...a), a[1]); p.setXYZ(j * 4 + 3, b[0], high(...b), b[1]);
  });
  p.needsUpdate = true; g.computeVertexNormals(); g.computeBoundingSphere();
}

// Marching squares: line segments where the grid value crosses `t`, in grid units [c0, r0, c1, r1].
function contour(v: Float32Array, nc: number, nr: number, t: number, ok: (k: number) => boolean) {
  const out: number[][] = [];
  const at = (k0: number, k1: number, p0: [number, number], p1: [number, number]): [number, number] => {
    const f = (t - v[k0]) / (v[k1] - v[k0] || 1e-6);
    return [p0[0] + (p1[0] - p0[0]) * f, p0[1] + (p1[1] - p0[1]) * f];
  };
  // Corner bits: top-left 8, top-right 4, bottom-right 2, bottom-left 1. Edges: 0 top, 1 right, 2 bottom, 3 left.
  const table: number[][][] = [[], [[3, 2]], [[2, 1]], [[3, 1]], [[0, 1]], [[3, 0], [2, 1]], [[0, 2]], [[3, 0]],
    [[3, 0]], [[0, 2]], [[3, 2], [0, 1]], [[0, 1]], [[3, 1]], [[2, 1]], [[3, 2]], []];
  for (let r = 0; r < nr - 1; r++) for (let c = 0; c < nc - 1; c++) {
    const tl = r * nc + c, tr = tl + 1, bl = tl + nc, br = bl + 1;
    if (!ok(tl) || !ok(tr) || !ok(bl) || !ok(br)) continue;
    const idx = (v[tl] > t ? 8 : 0) | (v[tr] > t ? 4 : 0) | (v[br] > t ? 2 : 0) | (v[bl] > t ? 1 : 0);
    const edge = (e: number) => e === 0 ? at(tl, tr, [c, r], [c + 1, r]) : e === 1 ? at(tr, br, [c + 1, r], [c + 1, r + 1])
      : e === 2 ? at(bl, br, [c, r + 1], [c + 1, r + 1]) : at(tl, bl, [c, r], [c, r + 1]);
    for (const [e0, e1] of table[idx]) out.push([...edge(e0), ...edge(e1)]);
  }
  return out;
}

type Picked = { dong: number; col: number; row: number; label: string } | null;
export type GapControl = {
  orbit: (turn: number, tilt: number) => void; // radians: around the map; view tilt (+ = towards the side)
  zoom: (factor: number) => void; // > 1 = closer
  dongAt: (x: number, y: number) => number | null; // x, y: 0–1 of the screen
  pickAt: (x: number, y: number) => void;
  pan?: (dx: number, dy: number) => void; // move the map, as fractions of the view (three fingers on the iPad)
};

export function Gap({ terrain, isWater, cellDong, districts, dongs, hyeol, live, actual, base, style, shape, look, mark, liveFill, hyeolLine, volumeOpacity, spread, palette, picked, twin, onPickCell, onSpread, control, place: placeName = "현실 서울", far = 1 }: {
  terrain: Terrain;
  isWater: Uint8Array;
  cellDong: Int16Array;
  districts: District[];
  dongs: District[];
  hyeol: Float32Array; // 정혈 score per cell
  live: Map<number, number>; // 동 → 살기 값 (만원/m²)
  actual: Map<number, number>; // 동 → real price (만원/m²)
  base: LayerBase;
  style: GapStyle;
  shape: PostShape;
  look: LayerLook;
  mark: PickMark;
  liveFill: LiveFill;
  hyeolLine: HyeolLine;
  volumeOpacity: number;
  spread: number;
  palette: Palette;
  picked: Picked;
  twin: Picked;
  onPickCell: (col: number, row: number) => void;
  onSpread: (delta: number) => void; // mouse wheel, standing in for the hands
  control?: React.RefObject<GapControl | null>; // filled in here, used by the hands
  place?: string; // name of layer 1 (the other cities: "현실 뉴욕", "현실 런던")
  far?: number; // camera distance, 1 = Seoul; a bigger city stands further back
}) {
  const { cols, rows, cellMeters, height, bounds } = terrain;
  const nc = Math.floor((cols - 1) / STEP) + 1, nr = Math.floor((rows - 1) / STEP) + 1;
  const w = (cols * cellMeters) / 1000, d = (rows * cellMeters) / 1000;
  const { camera, gl, size } = useThree();
  // From the side and a little above, so the space between the layers reads as height.
  useEffect(() => { camera.position.set(-11 * far, 16 * far, 33 * far); camera.lookAt(0, 2, 0); }, [camera, far]);

  // The wheel opens and closes the layers. A trackpad pinch (ctrl + wheel) still zooms.
  useEffect(() => {
    const el = gl.domElement.parentElement;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey) return;
      e.preventDefault(); e.stopPropagation();
      onSpread(e.deltaY);
    };
    el.addEventListener("wheel", wheel, { capture: true, passive: false });
    return () => el.removeEventListener("wheel", wheel, { capture: true });
  }, [gl, onSpread]);

  const seoulRings = useMemo(() => districts.map((g) => g.ring as Ring), [districts]);
  const mask = useMemo(() => maskOf(seoulRings, [], bounds, w / d), [seoulRings, bounds, w, d]);
  useEffect(() => () => mask.texture.dispose(), [mask]);

  // Per sample: ground, 살기 값 and real price (0–1 of the highest real price; −1 = no sales), 정혈 score.
  // Samples just outside Seoul copy the nearest sample inside, so the cut edge is clean.
  const samples = useMemo(() => {
    let max = 0;
    for (const v of actual.values()) max = Math.max(max, v);
    const n = nc * nr;
    const ground = new Float32Array(n), lo = new Float32Array(n).fill(-1), hi = new Float32Array(n).fill(-1), hy = new Float32Array(n);
    const dong = new Int16Array(n).fill(-1), water = new Uint8Array(n), inside = new Uint8Array(n);
    for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) {
      const i = (r * STEP) * cols + c * STEP, k = r * nc + c, dn = cellDong[i];
      inside[k] = mask.inside(c / (nc - 1), r / (nr - 1)) ? 1 : 0;
      ground[k] = (Math.max(0, height[i]) / 1000) * EXAGGERATE;
      water[k] = isWater[i];
      hy[k] = isWater[i] ? 0 : hyeol[i];
      dong[k] = dn;
      if (dn >= 0 && !isWater[i] && actual.has(dn)) { lo[k] = live.get(dn)! / max; hi[k] = actual.get(dn)! / max; }
    }
    const queue: number[] = [], seen = inside.slice();
    for (let k = 0; k < n; k++) if (inside[k]) queue.push(k);
    for (let q = 0; q < queue.length; q++) {
      const k = queue[q], c = k % nc, r = Math.floor(k / nc);
      for (const m of [c > 0 ? k - 1 : -1, c < nc - 1 ? k + 1 : -1, r > 0 ? k - nc : -1, r < nr - 1 ? k + nc : -1]) {
        if (m < 0 || seen[m]) continue;
        seen[m] = 1; ground[m] = ground[k]; lo[m] = lo[k]; hi[m] = hi[k]; dong[m] = dong[k]; water[m] = 0;
        queue.push(m);
      }
    }
    let loMax = 0;
    for (let k = 0; k < n; k++) loMax = Math.max(loMax, lo[k]);
    return { ground, lo, hi, hy, loMax, dong, water, inside };
  }, [nc, nr, cols, height, cellDong, isWater, hyeol, live, actual, mask]);

  // The three layers' heights at sample k for spread s.
  const groundY = (k: number) => samples.ground[k];
  const stack = base === "stack";
  const liveY = (k: number, s: number) => samples.hi[k] < 0 ? samples.ground[k] + 0.01
    : samples.ground[k] + 0.01 + s * (samples.lo[k] * HEIGHT - (stack ? 0 : samples.ground[k]));
  const realY = (k: number, s: number) => samples.hi[k] < 0 ? samples.ground[k] + 0.02
    : samples.ground[k] + 0.02 + s * (samples.hi[k] * HEIGHT - (stack ? 0 : samples.ground[k]));

  const sampleAt = (x: number, z: number) =>
    Math.min(nr - 1, Math.max(0, Math.round((z / d + 0.5) * (nr - 1)))) * nc + Math.min(nc - 1, Math.max(0, Math.round((x / w + 0.5) * (nc - 1))));
  const world = (lon: number, lat: number): [number, number] =>
    [((lon - bounds.west) / (bounds.east - bounds.west) - 0.5) * w, ((bounds.north - lat) / (bounds.north - bounds.south) - 0.5) * d];
  const xz = (k: number): [number, number] => [((k % nc) / (nc - 1) - 0.5) * w, (Math.floor(k / nc) / (nr - 1) - 0.5) * d];
  // A layer's height at any point, read off its triangles exactly as they are drawn (so lines sit on the surface).
  const surfaceAt = (y: (k: number) => number, x: number, z: number) => {
    const u = Math.min(nc - 1.001, Math.max(0, (x / w + 0.5) * (nc - 1))), v = Math.min(nr - 1.001, Math.max(0, (z / d + 0.5) * (nr - 1)));
    const c = Math.floor(u), r = Math.floor(v), fx = u - c, fz = v - r;
    const a = r * nc + c, b = a + 1, e = a + nc, f = e + 1;
    return fx + fz <= 1 ? y(a) + fx * (y(b) - y(a)) + fz * (y(e) - y(a)) : y(f) + (1 - fx) * (y(e) - y(f)) + (1 - fz) * (y(b) - y(f));
  };

  // Layer geometry: layer 1 as a shaded surface; layers 2 and 3 as surfaces, points or white lines.
  const groundMesh = useMemo(() => {
    const g = gridMesh(nc, nr, w, d, () => true, 4);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < nc * nr; k++) p.setY(k, samples.ground[k]);
    g.computeVertexNormals();
    return g;
  }, [samples, nc, nr, w, d]);
  const surfaces = useMemo(() => ({ live: gridMesh(nc, nr, w, d, () => true, 4), real: gridMesh(nc, nr, w, d, () => true, 4) }), [nc, nr, w, d]);
  const dots = useMemo(() => {
    const ks: number[] = [];
    for (let k = 0; k < nc * nr; k++) if (samples.inside[k]) ks.push(k);
    const make = () => positions(ks.length).setAttribute("color", new THREE.BufferAttribute(new Float32Array(ks.length * 3), 3));
    return { ks, live: make(), real: make() };
  }, [samples, nc, nr]);
  const wires = useMemo(() => {
    const pairs: number[] = [];
    for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) {
      const k = r * nc + c;
      if (r % LINE === 0 && c < nc - 1 && samples.inside[k] && samples.inside[k + 1]) pairs.push(k, k + 1);
      if (c % LINE === 0 && r < nr - 1 && samples.inside[k] && samples.inside[k + nc]) pairs.push(k, k + nc);
    }
    const make = () => positions(pairs.length).setAttribute("color", new THREE.BufferAttribute(new Float32Array(pairs.length * 3), 3));
    return { pairs, live: make(), real: make() };
  }, [samples, nc, nr]);
  const water = useMemo(() => {
    const g = gridMesh(nc, nr, w, d, (k) => samples.water[k] === 1, 2);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < nc * nr; k++) p.setY(k, samples.ground[k] + 0.03);
    return g;
  }, [samples, nc, nr, w, d]);
  const border = useMemo<Edge[]>(() => seoulBorder(districts).map(([a, b]) => ({ a: world(a[0], a[1]), b: world(b[0], b[1]) })),
    [districts, nc, nr, w, d]); // eslint-disable-line react-hooks/exhaustive-deps
  const borderLines = useMemo(() => ({ ground: positions(border.length * 2), live: positions(border.length * 2), real: positions(border.length * 2) }), [border]);
  const setLine = (g: THREE.BufferGeometry, edges: Edge[], y: (x: number, z: number) => number) => {
    const p = g.attributes.position as THREE.BufferAttribute;
    edges.forEach(({ a, b }, j) => { p.setXYZ(j * 2, a[0], y(...a), a[1]); p.setXYZ(j * 2 + 1, b[0], y(...b), b[1]); });
    p.needsUpdate = true; g.computeBoundingSphere();
  };
  useEffect(() => { setLine(borderLines.ground, border, (x, z) => surfaceAt(groundY, x, z) + 0.03); }, [borderLines, border, samples]); // eslint-disable-line react-hooks/exhaustive-deps

  // Volumes. Gold: roof = layer 3, floor = layer 2. 청: roof = layer 2, floor = the ground. Each closes where the
  // two meet (no value) and with a wall along Seoul's border. The picked 동 and its twin are cut out of the gold
  // and drawn again in red.
  const has = (k: number) => samples.hi[k] >= 0;
  const gold = useMemo(() => ({ roof: gridMesh(nc, nr, w, d, has, 1), floor: gridMesh(nc, nr, w, d, has, 1), side: wall(border.length) }),
    [samples, border, nc, nr, w, d]); // eslint-disable-line react-hooks/exhaustive-deps
  const blue = useMemo(() => ({ roof: gridMesh(nc, nr, w, d, has, 1), side: wall(border.length) }),
    [samples, border, nc, nr, w, d]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickedRings = [picked, twin].map((p) => (p && dongs[p.dong] ? (dongs[p.dong].ring as Ring) : null));
  const goldMask = useMemo(() => maskOf(seoulRings, pickedRings.filter((r): r is Ring => !!r), bounds, w / d),
    [seoulRings, picked?.dong, twin?.dong, dongs, bounds, w, d]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => goldMask.texture.dispose(), [goldMask]);

  // The picked 동 and its twin: a red volume (or a red patch on layer 3), a thick outline on layers 2 and 3, a beam.
  const marks = useMemo(() => [picked, twin].map((p, j) => {
    const ring = pickedRings[j];
    if (!p || !ring) return null;
    const edges: Edge[] = ring.slice(1).map((pt, i) => ({ a: world(ring[i][0], ring[i][1]), b: world(pt[0], pt[1]) }));
    const own = maskOf([ring], [], bounds, w / d);
    const near = (k: number) => samples.dong[k] === p.dong;
    const outline = (width: number) => new Line2(new LineGeometry(), new LineMaterial({ color: palette.mark, linewidth: width }));
    return { dong: p.dong, k: sampleAt((p.col / (cols - 1) - 0.5) * w, (p.row / (rows - 1) - 0.5) * d), edges, mask: own,
      roof: gridMesh(nc, nr, w, d, near, 1), floor: gridMesh(nc, nr, w, d, near, 1), side: wall(edges.length),
      base: gridMesh(nc, nr, w, d, near, 1), liveSide: wall(edges.length), // its 살기 piece: ground → layer 2
      upper: outline(j === 0 ? 4 : 3), lower: outline(j === 0 ? 3 : 2), strong: j === 0 };
  }), [picked?.dong, twin?.dong, dongs, samples, palette.mark, nc, nr, w, d]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => marks.forEach((m) => {
    if (!m) return;
    m.mask.texture.dispose(); m.roof.dispose(); m.floor.dispose(); m.side.dispose(); m.base.dispose(); m.liveSide.dispose();
    for (const l of [m.upper, m.lower]) { l.geometry.dispose(); l.material.dispose(); }
  }), [marks]);
  const beams = useRef<(THREE.Mesh | null)[]>([]);

  // 정혈: one line on the ground at rest, from the 정혈 score (lightly smoothed).
  const hyeolLines = useMemo(() => {
    const v = new Float32Array(nc * nr);
    for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) {
      let sum = 0, n = 0;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const rr = r + dr, cc = c + dc;
        if (rr >= 0 && rr < nr && cc >= 0 && cc < nc) { sum += samples.hy[rr * nc + cc]; n++; }
      }
      v[r * nc + c] = sum / n;
    }
    const sorted = Array.from(v.filter((_, k) => samples.inside[k])).sort((a, b) => a - b);
    const top = (share: number) => sorted[Math.floor(sorted.length * (1 - share))];
    const toWorld = (c: number, r: number) => [(c / (nc - 1) - 0.5) * w, (r / (nr - 1) - 0.5) * d];
    const ok = (k: number) => samples.inside[k] === 1;
    const segs: { pts: number[]; strength: number }[] = [];
    if (hyeolLine === "ring") for (const s of contour(v, nc, nr, top(0.08), ok)) segs.push({ pts: [...toWorld(s[0], s[1]), ...toWorld(s[2], s[3])], strength: 1 });
    if (hyeolLine === "levels") for (const [share, strength] of [[0.25, 0.35], [0.12, 0.65], [0.05, 1]]) {
      for (const s of contour(v, nc, nr, top(share), ok)) segs.push({ pts: [...toWorld(s[0], s[1]), ...toWorld(s[2], s[3])], strength });
    }
    if (hyeolLine === "path") {
      // The 12 strongest 혈, at least 2 km apart, joined west to east into one smooth line.
      const order = Array.from(v.keys()).filter(ok).sort((a, b) => v[b] - v[a]);
      const spots: number[] = [];
      for (const k of order) {
        if (spots.length >= 12) break;
        if (spots.every((m) => (m % nc - k % nc) ** 2 + (Math.floor(m / nc) - Math.floor(k / nc)) ** 2 > 100)) spots.push(k);
      }
      const path = [spots.reduce((m, k) => (k % nc < m % nc ? k : m), spots[0])];
      while (path.length < spots.length) {
        const last = path[path.length - 1];
        const next = spots.filter((k) => !path.includes(k)).reduce((m, k) =>
          (k % nc - last % nc) ** 2 + (Math.floor(k / nc) - Math.floor(last / nc)) ** 2 < (m % nc - last % nc) ** 2 + (Math.floor(m / nc) - Math.floor(last / nc)) ** 2 ? k : m);
        path.push(next);
      }
      const curve = new THREE.CatmullRomCurve3(path.map((k) => new THREE.Vector3(xz(k)[0], 0, xz(k)[1])));
      const pts = curve.getPoints(path.length * 16);
      for (let i = 1; i < pts.length; i++) segs.push({ pts: [pts[i - 1].x, pts[i - 1].z, pts[i].x, pts[i].z], strength: 1 });
    }
    const base = new THREE.Color(palette.blue).lerp(new THREE.Color("#ffffff"), 0.12), bg = new THREE.Color(palette.bg), c = new THREE.Color();
    const pos: number[] = [], col: number[] = [];
    for (const s of segs) {
      pos.push(s.pts[0], surfaceAt(groundY, s.pts[0], s.pts[1]) + 0.06, s.pts[1], s.pts[2], surfaceAt(groundY, s.pts[2], s.pts[3]) + 0.06, s.pts[3]);
      c.copy(bg).lerp(base, s.strength);
      col.push(c.r, c.g, c.b, c.r, c.g, c.b);
    }
    if (!pos.length) return null;
    const g = new LineSegmentsGeometry().setPositions(pos).setColors(col);
    return new LineSegments2(g, new LineMaterial({ vertexColors: true, linewidth: 3.5 }));
  }, [samples, hyeolLine, palette.blue, palette.bg, nc, nr, w, d]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { hyeolLines?.geometry.dispose(); hyeolLines?.material.dispose(); }, [hyeolLines]);
  useEffect(() => {
    hyeolLines?.material.resolution.set(size.width, size.height);
    marks.forEach((m) => m && [m.upper, m.lower].forEach((l) => l.material.resolution.set(size.width, size.height)));
  }, [marks, hyeolLines, size]);

  // Columns: one every 300 m over every 동 with sales.
  const posts = useMemo(() => {
    const list: { x: number; z: number; k: number }[] = [];
    for (let j = 0, z = -d / 2; z < d / 2; j++, z += POST * 0.866) for (let x = -w / 2 + (j % 2) * POST / 2; x < w / 2; x += POST) {
      const k = sampleAt(x, z);
      if (samples.inside[k] && samples.hi[k] > samples.lo[k]) list.push({ x, z, k });
    }
    return list;
  }, [samples, w, d]); // eslint-disable-line react-hooks/exhaustive-deps
  const columns = useRef<THREE.InstancedMesh>(null);

  // Colours. Layer 2: dark → 살기 colour by its 살기 값. Layer 3: brighter where the real price is higher.
  // No sales: soft grey. Water: water colour. The picked 동 and its twin lean to the mark colour.
  useEffect(() => {
    const groundC = new THREE.Color(palette.ground), liveC = new THREE.Color(palette.live), buyC = new THREE.Color(palette.buy);
    const markC = new THREE.Color(palette.mark), waterC = new THREE.Color(palette.water), inkC = new THREE.Color(palette.ink), c = new THREE.Color();
    const tint = (k: number) => {
      if (picked && samples.dong[k] === picked.dong) c.lerp(markC, 0.85);
      else if (twin && samples.dong[k] === twin.dong) c.lerp(markC, 0.55);
    };
    const paint = (k: number, layer: "live" | "real", bright = 0) => { // bright: lines start lighter than surfaces
      const { lo, hi } = samples;
      if (samples.water[k]) c.copy(waterC);
      else if (hi[k] < 0) c.copy(groundC).lerp(layer === "live" ? liveC : inkC, 0.2 + bright);
      else if (layer === "live") c.copy(groundC).lerp(liveC, Math.min(1, 0.35 + bright + 0.65 * Math.sqrt(lo[k] / (samples.loMax || 1))));
      else c.copy(groundC).lerp(inkC, Math.min(1, 0.3 + bright + 0.7 * Math.sqrt(hi[k])));
      tint(k);
      return c;
    };
    const gc = groundMesh.attributes.color as THREE.BufferAttribute;
    for (let k = 0; k < nc * nr; k++) { c.copy(groundC).lerp(inkC, 0.12); gc.setXYZ(k, c.r, c.g, c.b); }
    gc.needsUpdate = true;
    for (const layer of ["live", "real"] as const) {
      const mc = surfaces[layer].attributes.color as THREE.BufferAttribute;
      for (let k = 0; k < nc * nr; k++) { paint(k, layer); mc.setXYZ(k, c.r, c.g, c.b); }
      mc.needsUpdate = true;
      const pc = dots[layer].attributes.color as THREE.BufferAttribute;
      dots.ks.forEach((k, j) => { paint(k, layer); pc.setXYZ(j, c.r, c.g, c.b); });
      pc.needsUpdate = true;
      const wc = wires[layer].attributes.color as THREE.BufferAttribute;
      wires.pairs.forEach((k, j) => { paint(k, layer, 0.25); wc.setXYZ(j, c.r, c.g, c.b); });
      wc.needsUpdate = true;
    }
    if (columns.current) {
      posts.forEach((p, j) => { c.copy(buyC); tint(p.k); columns.current!.setColorAt(j, c); });
      if (columns.current.instanceColor) columns.current.instanceColor.needsUpdate = true;
    }
  }, [groundMesh, surfaces, dots, wires, posts, samples, palette, picked, twin, style, shape, spread > 0.01]); // eslint-disable-line react-hooks/exhaustive-deps

  // Everything that follows `spread`.
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const place = (s: number) => {
    const ly = (k: number) => liveY(k, s), ry = (k: number) => realY(k, s);
    for (const [layer, y] of [["live", ly], ["real", ry]] as const) {
      const g = surfaces[layer];
      const mp = g.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < nc * nr; k++) mp.setY(k, y(k));
      mp.needsUpdate = true; g.computeVertexNormals(); g.computeBoundingSphere();
      const dp = dots[layer].attributes.position as THREE.BufferAttribute;
      dots.ks.forEach((k, j) => { const [x, z] = xz(k); dp.setXYZ(j, x, y(k) + 0.02, z); });
      dp.needsUpdate = true; dots[layer].computeBoundingSphere();
      const wp = wires[layer].attributes.position as THREE.BufferAttribute;
      wires.pairs.forEach((k, j) => { const [x, z] = xz(k); wp.setXYZ(j, x, y(k) + 0.02, z); });
      wp.needsUpdate = true; wires[layer].computeBoundingSphere();
      setLine(borderLines[layer], border, (x, z) => surfaceAt(y, x, z) + 0.03);
    }
    // Volume surfaces sit a hair inside their layers.
    const fill = (g: THREE.BufferGeometry, y: (k: number) => number) => {
      const p = g.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < nc * nr; k++) p.setY(k, y(k));
      p.needsUpdate = true; g.computeVertexNormals(); g.computeBoundingSphere();
    };
    fill(gold.roof, (k) => ry(k) - 0.01); fill(gold.floor, (k) => ly(k) + 0.01);
    setWall(gold.side, border, (x, z) => surfaceAt(ly, x, z), (x, z) => surfaceAt(ry, x, z));
    fill(blue.roof, (k) => ly(k) - 0.01);
    setWall(blue.side, border, (x, z) => surfaceAt(groundY, x, z), (x, z) => surfaceAt(ly, x, z));
    marks.forEach((m, j) => {
      if (!m) return;
      fill(m.roof, (k) => ry(k) + 0.005); fill(m.floor, (k) => ly(k) + 0.015);
      setWall(m.side, m.edges, (x, z) => surfaceAt(ly, x, z), (x, z) => surfaceAt(ry, x, z));
      fill(m.base, (k) => groundY(k) + 0.02);
      setWall(m.liveSide, m.edges, (x, z) => surfaceAt(groundY, x, z), (x, z) => surfaceAt(ly, x, z));
      m.upper.geometry.setPositions(m.edges.flatMap((e, i) => i ? [e.b[0], surfaceAt(ry, ...e.b) + 0.04, e.b[1]]
        : [e.a[0], surfaceAt(ry, ...e.a) + 0.04, e.a[1], e.b[0], surfaceAt(ry, ...e.b) + 0.04, e.b[1]]));
      m.lower.geometry.setPositions(m.edges.flatMap((e, i) => i ? [e.b[0], surfaceAt(ly, ...e.b) + 0.03, e.b[1]]
        : [e.a[0], surfaceAt(ly, ...e.a) + 0.03, e.a[1], e.b[0], surfaceAt(ly, ...e.b) + 0.03, e.b[1]]));
      const beam = beams.current[j];
      if (beam) {
        const y0 = groundY(m.k) - 0.3, y1 = ry(m.k) + BEAM;
        beam.position.y = (y0 + y1) / 2; beam.scale.y = y1 - y0;
      }
    });
    // Leader lines of the exploded drawing: from the ground to layer 3 at Seoul's four far points.
    const lp = leaders.attributes.position as THREE.BufferAttribute;
    ends.forEach(([x, z], j) => { lp.setXYZ(j * 2, x, surfaceAt(groundY, x, z), z); lp.setXYZ(j * 2 + 1, x, surfaceAt(ry, x, z) + 0.6, z); });
    lp.needsUpdate = true; leaders.computeBoundingSphere();
    leaderLines.current?.computeLineDistances();
    if (columns.current) {
      const r = POST * 0.36;
      posts.forEach((p, j) => {
        const y0 = ly(p.k), y1 = ry(p.k);
        dummy.position.set(p.x, (y0 + y1) / 2, p.z);
        dummy.rotation.y = Math.PI / 6;
        dummy.scale.set(r, Math.max(0.001, y1 - y0), r);
        dummy.updateMatrix();
        columns.current!.setMatrixAt(j, dummy.matrix);
      });
      columns.current.instanceMatrix.needsUpdate = true;
      columns.current.computeBoundingSphere();
    }
  };

  // Seoul's far west, east, north and south points: where the leader lines stand. Layer names sit at the west one.
  const ends = useMemo<[number, number][]>(() => {
    const pts = border.map((e) => e.a);
    const pick = (f: (p: [number, number]) => number) => pts.reduce((m, p) => (f(p) < f(m) ? p : m), pts[0]);
    return [pick((p) => p[0]), pick((p) => -p[0]), pick((p) => p[1]), pick((p) => -p[1])];
  }, [border]);
  const leaders = useMemo(() => positions(8), []);
  const leaderLines = useRef<THREE.LineSegments>(null);

  // A little spring, so the layers swing open and settle instead of sliding.
  const cur = useRef(-1), vel = useRef(0);
  const showGap = spread > 0.01;
  useEffect(() => { cur.current = -1; }, [samples, style, shape, look, mark, marks, liveFill, gold, showGap, base]); // re-place after new data, a tweak or a pick
  useFrame(() => {
    if (cur.current < 0) { cur.current = spread; vel.current = 0; place(spread); return; }
    if (Math.abs(spread - cur.current) < 0.0005 && Math.abs(vel.current) < 0.0005) return;
    const closing = spread < cur.current; // letting go: a quicker, bouncier spring pulls the layers back together
    vel.current = vel.current * (closing ? 0.74 : 0.8) + (spread - cur.current) * (closing ? 0.1 : 0.06);
    cur.current += vel.current;
    place(Math.max(0, cur.current));
  });

  // Clicking picks the 동 you see: on layer 3, the highest corner of the triangle hit (the volume you clicked,
  // not the 동 behind it); on a column, that column's 동.
  const pickSample = (k: number) => onPickCell((k % nc) * STEP, Math.floor(k / nc) * STEP);
  const highest = (face: { a: number; b: number; c: number }) => {
    const p = surfaces.real.attributes.position as THREE.BufferAttribute;
    return [face.a, face.b, face.c].reduce((m, i) => (p.getY(i) > p.getY(m) ? i : m));
  };
  const pickSurface = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (e.face) pickSample(highest(e.face));
  };
  const pickColumn = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (e.instanceId !== undefined && posts[e.instanceId]) pickSample(posts[e.instanceId].k);
  };

  // What the hands can do (see hands.ts): turn and zoom the camera around its target, and find or pick the
  // 동 under a point of the screen (x, y: 0–1), by the same rule as a click.
  const orbit = useThree((s) => s.controls) as unknown as { target: THREE.Vector3; update: () => void } | null;
  const realMesh = useRef<THREE.Mesh>(null);
  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  useEffect(() => {
    if (!control) return;
    const target = () => orbit?.target ?? new THREE.Vector3();
    const sampleUnder = (x: number, y: number) => {
      raycaster.setFromCamera(new THREE.Vector2(x * 2 - 1, 1 - y * 2), camera);
      const hit = raycaster.intersectObjects([realMesh.current, columns.current].filter((o) => !!o) as THREE.Object3D[], false)[0];
      if (!hit) return null;
      if (hit.object === columns.current) return hit.instanceId !== undefined ? posts[hit.instanceId]?.k ?? null : null;
      return hit.face ? highest(hit.face) : null;
    };
    control.current = {
      orbit: (turn, tilt) => {
        const t = target(), view = new THREE.Spherical().setFromVector3(camera.position.clone().sub(t));
        view.theta += turn;
        view.phi = Math.min(1.45, Math.max(0.12, view.phi + tilt)); // from almost straight down to almost level
        camera.position.copy(new THREE.Vector3().setFromSpherical(view).add(t));
        orbit?.update();
      },
      zoom: (factor) => {
        const t = target(), offset = camera.position.clone().sub(t);
        camera.position.copy(offset.setLength(Math.min(80, Math.max(6, offset.length() / factor))).add(t));
        orbit?.update();
      },
      dongAt: (x, y) => {
        const k = sampleUnder(x, y);
        return k !== null && samples.inside[k] && samples.dong[k] >= 0 ? samples.dong[k] : null;
      },
      pickAt: (x, y) => {
        const k = sampleUnder(x, y);
        if (k !== null) pickSample(k);
      },
    };
  }); // every render, so it always sees the current layers

  // Points on layer 3 (at the target spread) for labels and the arc to the twin.
  const onReal = (p: { col: number; row: number }, lift: number) => {
    const x = (p.col / (cols - 1) - 0.5) * w, z = (p.row / (rows - 1) - 0.5) * d;
    return new THREE.Vector3(x, surfaceAt((k) => realY(k, spread), x, z) + lift, z);
  };
  const arc = useMemo(() => {
    if (!picked || !twin) return null;
    const a = onReal(picked, 0.1), b = onReal(twin, 0.1);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    mid.y = Math.max(a.y, b.y) + a.distanceTo(b) * 0.35;
    const pts = new THREE.QuadraticBezierCurve3(a, mid, b).getPoints(48);
    return new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: palette.mark }));
  }, [picked, twin, palette, spread, samples]); // eslint-disable-line react-hooks/exhaustive-deps

  // Layer names beside Seoul's west end, each at its own layer's height (at the spread the hands ask for).
  const west = ends[0];
  const name = (text: string, y: number, color: string) => (
    <Label text={text} position={[west[0] - 2.4, y, west[1]]} size={0.7} color={color} bg="rgba(0,0,0,0)" />
  );
  const westY = (y: (k: number, s: number) => number) => surfaceAt((k) => y(k, spread), west[0], west[1]);
  const postGeometry = shape === "hex" ? <cylinderGeometry args={[1, 1, 1, 6]} />
    : shape === "circle" ? <cylinderGeometry args={[1, 1, 1, 24]} /> : <boxGeometry args={[1.6, 1, 1.6]} />;
  // 금 (사기) glows a little; 청 (살기) is matte and denser, so the two read as different stuff.
  const volume = (color: string, opacity: number, cut?: THREE.Texture, glow = 0) => (
    <meshLambertMaterial color={color} emissive={color} emissiveIntensity={glow} transparent opacity={opacity} side={THREE.DoubleSide} depthWrite={false}
      alphaMap={cut ?? null} alphaTest={cut ? 0.5 * opacity : 0} />
  );
  const focus = mark === "fill" && style === "volume" && !!picked; // the picked 동 stands out, the rest steps back
  const goldCut = focus ? goldMask.texture : mask.texture;
  const dim = focus && showGap ? 0.35 : 1;
  const blueOpacity = Math.min(0.85, volumeOpacity * 1.5) * dim, goldOpacity = volumeOpacity * dim;
  return (
    <>
      <color attach="background" args={[palette.bg]} />
      <ambientLight intensity={0.75} />
      <directionalLight position={[-10, 30, 15]} intensity={1.1} />

      {/* Layer 1: the real ground, and 정혈 on it */}
      <mesh geometry={groundMesh}>
        <meshLambertMaterial vertexColors alphaMap={mask.texture} alphaTest={0.5} />
      </mesh>
      <mesh geometry={water}><meshBasicMaterial color={palette.water} alphaMap={mask.texture} alphaTest={0.5} side={THREE.DoubleSide} /></mesh>
      <lineSegments geometry={borderLines.ground}><lineBasicMaterial color={palette.ink} transparent opacity={0.5} /></lineSegments>
      {hyeolLines && <primitive object={hyeolLines} />}

      {/* Layer 2: 살기 값 */}
      {look === "lines" && <lineSegments geometry={wires.live}><lineBasicMaterial vertexColors /></lineSegments>}
      {look === "surface" && (
        <mesh geometry={surfaces.live}>
          <meshLambertMaterial vertexColors transparent opacity={0.6} alphaMap={mask.texture} alphaTest={0.2} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
      )}
      {look === "points" && <points geometry={dots.live}><pointsMaterial vertexColors size={0.09} /></points>}
      <lineSegments geometry={borderLines.live}><lineBasicMaterial color={palette.ink} transparent opacity={0.7} /></lineSegments>

      {/* Between 1 and 2: the 살기 volume (청), if shown */}
      {showGap && liveFill === "blue" && (
        <>
          <mesh geometry={blue.roof}>{volume(palette.blue, blueOpacity, goldCut)}</mesh>
          <mesh geometry={blue.side}>{volume(palette.blue, blueOpacity)}</mesh>
        </>
      )}

      {/* Between 2 and 3: the gold volume, 사기 값 */}
      {showGap && style === "volume" && (
        <>
          <mesh geometry={gold.roof}>{volume(palette.buy, goldOpacity, goldCut, 0.35)}</mesh>
          <mesh geometry={gold.floor}>{volume(palette.buy, goldOpacity, goldCut, 0.35)}</mesh>
          <mesh geometry={gold.side}>{volume(palette.buy, goldOpacity, undefined, 0.35)}</mesh>
        </>
      )}
      {showGap && style === "columns" && (
        <instancedMesh key={`${shape}-${posts.length}`} ref={columns} args={[undefined, undefined, posts.length]} onClick={pickColumn}>
          {postGeometry}
          <meshLambertMaterial />
        </instancedMesh>
      )}

      {/* Layer 3: 실거래가. Its surface also takes the clicks (invisible unless shown as a surface). */}
      {look === "lines" && <lineSegments geometry={wires.real}><lineBasicMaterial vertexColors /></lineSegments>}
      {look === "points" && <points geometry={dots.real}><pointsMaterial vertexColors size={0.09} /></points>}
      <mesh ref={realMesh} geometry={surfaces.real} onClick={pickSurface}>
        <meshLambertMaterial vertexColors transparent opacity={look === "surface" ? 0.3 : 0} alphaMap={mask.texture} alphaTest={look === "surface" ? 0.1 : 0}
          depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <lineSegments geometry={borderLines.real}><lineBasicMaterial color={palette.ink} /></lineSegments>

      {/* The picked 동 and its twin */}
      {marks.map((m, j) => m && (
        <group key={`${j}-${m.dong}`}>
          {mark === "fill" && !(focus && showGap) && (
            <mesh geometry={m.roof}>{volume(palette.mark, Math.min(0.9, volumeOpacity + (m.strong ? 0.25 : 0.05)), m.mask.texture)}</mesh>
          )}
          {focus && showGap && (
            // The picked 동 on its own: 청 from the ground to layer 2 (살기), gold from layer 2 to layer 3 (사기).
            <>
              <mesh geometry={m.base}>{volume(palette.blue, m.strong ? 0.9 : 0.7, m.mask.texture)}</mesh>
              <mesh geometry={m.floor}>{volume(palette.blue, m.strong ? 0.9 : 0.7, m.mask.texture)}</mesh>
              <mesh geometry={m.liveSide}>{volume(palette.blue, m.strong ? 0.9 : 0.7)}</mesh>
              <mesh geometry={m.roof}>{volume(palette.buy, m.strong ? 0.8 : 0.6, m.mask.texture, 0.5)}</mesh>
              <mesh geometry={m.side}>{volume(palette.buy, m.strong ? 0.8 : 0.6, undefined, 0.5)}</mesh>
            </>
          )}
          <primitive object={m.upper} />
          <primitive object={m.lower} />
          {mark === "beam" && (
            <mesh ref={(el) => { beams.current[j] = el; }} position={[xz(m.k)[0], 0, xz(m.k)[1]]}>
              <cylinderGeometry args={[m.strong ? 0.09 : 0.06, m.strong ? 0.09 : 0.06, 1, 16, 1, true]} />
              <meshBasicMaterial color={palette.mark} transparent opacity={0.85} blending={THREE.AdditiveBlending} depthWrite={false} />
            </mesh>
          )}
        </group>
      ))}

      {/* The exploded drawing: dashed leader lines and a name beside each layer */}
      <lineSegments ref={leaderLines} geometry={leaders}>
        <lineDashedMaterial color={palette.ink} dashSize={0.2} gapSize={0.14} transparent opacity={0.8} />
      </lineSegments>
      {(() => {
        // Each name at its layer's height, but never closer than SPACE to the one below, so they don't overlap.
        const SPACE = 1.1 * spread;
        const y1 = surfaceAt(groundY, west[0], west[1]) + 0.2;
        const y2 = Math.max(westY(liveY) + 0.2, y1 + SPACE), y3 = Math.max(westY(realY) + 0.45, y2 + SPACE);
        return <>
          {name(placeName, y1, palette.ink)}
          {showGap && name("살기 값 · 풍수로 계산", y2, palette.blue)}
          {showGap && name("실거래가 = 살기 + 사기", y3, palette.buy)}
        </>;
      })()}

      {arc && <primitive object={arc} />}
      {picked && <Label text={picked.label} position={onReal(picked, mark === "beam" ? BEAM + 0.5 : 0.9)} size={0.5} color={palette.bg} bg={palette.mark} />}
      {twin && <Label text={twin.label} position={onReal(twin, mark === "beam" ? BEAM + 0.3 : 0.7)} size={0.42} color={palette.bg} bg={palette.mark} />}
      <OrbitControls makeDefault target={[0, 2, 0]} />
    </>
  );
}
