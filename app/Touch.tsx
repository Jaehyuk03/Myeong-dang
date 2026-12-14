"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Breakdown } from "./Layers";
import type { District } from "./modern";
import type { Palette } from "./palettes";
import type { PriceModel } from "./price";
import { tr, type Lang } from "./lang";
import { HelpMarks } from "./Help";
import styles from "./page.module.css";

// The iPad as a map you touch (instead of reading panels): the city's areas, coloured by their 사기 share,
// on a flat sheet that turns in space like the screen's map.
//   tap                     → one area (the screen takes it apart)
//   drag a line             → every area the line crosses, in order: the screen draws the line on the ground and shows
//                             the price along it as a cross-section (Section)
//   two fingers moving      → turn (left–right) and tilt (up–down) the sheet, and the screen's view with it
//   two fingers apart/close → bigger / smaller, here and on the screen
//   three fingers moving    → move the map, here and on the screen
// The sheet's whole pose (turn, tilt, size, place) goes to the screen as it moves, and again every second, and the
// screen sets its view from it (Blocks.tsx): the two never drift apart. A drawn line turns the sheet until the line
// lies across it, so the screen sees the line from the side, its towers in a row.
// The pillars rise only with the two hands in front of the camera (hands.ts), never with the fingers.
// Works for Seoul (동), New York (ZIP areas) and London (wards).

// The sheet's pose: radians turned and tilted back, times its size, and how far it is moved (x right, y down),
// as shares of the map's longer side
export type Pose = { turn: number; tilt: number; size: number; x: number; y: number };

// A path: the areas it crosses in order (dong = −1 outside the city), how far it runs in each (km), and the line itself.
export type Route = { runs: { dong: number; km: number }[]; points: [number, number][] }; // points = [lon, lat]

type Ring = [number, number][];
// Rivers on the 100 m grid (the 풍수 grid's isWater), so the Han or the Thames can be seen on the touch map
export type Water = { mask: Uint8Array; cols: number; rows: number; bounds: { west: number; east: number; south: number; north: number } };
const TAP = 12; // px: a finger that moves less than this is a tap
const STEP = 4; // px between the points tested along a drawn line
const DEPTH = 1400; // px: how far the eye is from the sheet (CSS perspective)
const MAX_TILT = 1.1; // radians the sheet can lean back (about 63°)

export function TouchMap({ areas, model, palette, picked, route, onPick, onRoute, onPose, areaName, water, room = 0, spread = 1 }: {
  areas: District[];
  model: PriceModel | null;
  palette: Palette;
  picked: number | null;
  route: Route | null;
  onPick: (area: number | null) => void;
  onRoute: (route: Route) => void;
  onPose: (pose: Pose) => void; // to the screen
  areaName: (k: number) => string;
  water?: Water | null;
  room?: number; // 0–1: the share on the right kept free (for the floating panel), so the city first sits left of it
  spread?: number; // the pillars (0–1): the 사기 colour comes up as they rise, so the iPad shows it too
}) {
  const box = useRef<HTMLDivElement>(null), sheet = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  // lon/lat → px, fitted to the box (east–west shortened by cos(latitude), so shapes are true)
  const view = useMemo(() => {
    let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity;
    for (const a of areas) for (const [lon, lat] of a.ring as Ring) {
      west = Math.min(west, lon); east = Math.max(east, lon); south = Math.min(south, lat); north = Math.max(north, lat);
    }
    const kx = Math.cos((((south + north) / 2) * Math.PI) / 180), pad = 28, free = size.w * (1 - room);
    const scale = Math.min((free - 2 * pad) / ((east - west) * kx || 1), (size.h - 2 * pad) / (north - south || 1));
    const ox = (free - (east - west) * kx * scale) / 2, oy = (size.h - (north - south) * scale) / 2;
    const toPx = (lon: number, lat: number): [number, number] => [ox + (lon - west) * kx * scale, oy + (north - lat) * scale];
    const toLonLat = (x: number, y: number): [number, number] => [west + (x - ox) / (kx * scale), north - (y - oy) / scale];
    const km = (a: [number, number], b: [number, number]) => Math.hypot((b[0] - a[0]) * kx * 111.32, (b[1] - a[1]) * 110.57);
    // Each area as a path (for drawing and for "which area is under this finger"), its box and its middle
    const shapes = areas.map((a) => {
      const path = new Path2D();
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, cx = 0, cy = 0;
      (a.ring as Ring).forEach(([lon, lat], j) => {
        const [x, y] = toPx(lon, lat);
        if (j) path.lineTo(x, y); else path.moveTo(x, y);
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); cx += x; cy += y;
      });
      path.closePath();
      const n = a.ring.length || 1;
      return { path, x0, x1, y0, y1, cx: cx / n, cy: cy / n };
    });
    const across = Math.max((east - west) * kx * scale, (north - south) * scale) || 1; // px, the map's longer side
    return { toPx, toLonLat, km, shapes, across, centre: [free / 2, size.h / 2] as [number, number] };
  }, [areas, size, room]);

  // ---- The sheet in space: turned, tilted, sized and moved by the fingers --------------
  // One CSS 3D transform on the sheet. Fingers land on the box (which does not move); toSheet finds the point
  // of the sheet under a finger, so taps and lines still hit the right area however the sheet is turned.
  const pose = useRef({ turn: 0, tilt: 0, size: 1, x: 0, y: 0 });
  const matrix = () => {
    const { turn, tilt, size: k, x, y } = pose.current, [cx, cy] = view.centre;
    return new DOMMatrix().translate(cx, cy)
      .multiply(new DOMMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -1 / DEPTH, 0, 0, 0, 1])) // perspective
      .translate(x, y).rotate((tilt * 180) / Math.PI, 0, 0).rotate(0, 0, (turn * 180) / Math.PI).scale(k, k).translate(-cx, -cy);
  };
  const place = () => { if (sheet.current) sheet.current.style.transform = matrix().toString(); };
  useEffect(place); // eslint-disable-line react-hooks/exhaustive-deps
  // The pose, to the screen: on every move, and every second anyway (a screen that reloads or missed one catches up)
  const sendPose = () => { const v = pose.current; onPose({ turn: v.turn, tilt: v.tilt, size: v.size, x: v.x / view.across, y: v.y / view.across }); };
  const send = useRef(sendPose);
  send.current = sendPose;
  useEffect(() => { const t = setInterval(() => send.current(), 1000); return () => clearInterval(t); }, []);
  // A new line: turn the sheet (the shorter way) until the line lies across it, left to right
  const turning = useRef(0);
  useEffect(() => {
    if (!route || route.points.length < 2) return;
    const [ax, ay] = view.toPx(...route.points[0]), [bx, by] = view.toPx(...route.points[route.points.length - 1]);
    if (Math.hypot(bx - ax, by - ay) < 20) return;
    const v = pose.current, a = -Math.atan2(by - ay, bx - ax);
    const wrap = (r: number) => Math.atan2(Math.sin(r), Math.cos(r));
    const goal = v.turn + wrap(a - v.turn) + (Math.abs(wrap(a - v.turn)) > Math.PI / 2 ? -Math.sign(wrap(a - v.turn)) * Math.PI : 0);
    cancelAnimationFrame(turning.current);
    const step = () => {
      const left = goal - v.turn;
      v.turn = Math.abs(left) < 0.002 ? goal : v.turn + left * 0.12;
      place(); send.current();
      if (v.turn !== goal) turning.current = requestAnimationFrame(step);
    };
    step();
    return () => cancelAnimationFrame(turning.current);
  }, [route]); // eslint-disable-line react-hooks/exhaustive-deps
  const toSheet = ([sx, sy]: [number, number]): [number, number] => {
    // The sheet point (x, y, 0) that the matrix puts at (sx, sy): two equations, two unknowns
    const m = matrix();
    const a1 = m.m11 - sx * m.m14, b1 = m.m21 - sx * m.m24, c1 = sx * m.m44 - m.m41;
    const a2 = m.m12 - sy * m.m14, b2 = m.m22 - sy * m.m24, c2 = sy * m.m44 - m.m42;
    const det = a1 * b2 - a2 * b1 || 1e-9;
    return [(c1 * b2 - c2 * b1) / det, (a1 * c2 - a2 * c1) / det];
  };

  const hitCtx = useMemo(() => (typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d")), []);
  const areaAt = (x: number, y: number) => {
    if (!hitCtx) return -1;
    for (let k = 0; k < view.shapes.length; k++) {
      const s = view.shapes[k];
      if (x >= s.x0 && x <= s.x1 && y >= s.y0 && y <= s.y1 && hitCtx.isPointInPath(s.path, x, y)) return k;
    }
    return -1;
  };

  // ---- Drawing -------------------------------------------------------------------------
  const byArea = useMemo(() => new Map(model?.dongs.map((d) => [d.dong, d]) ?? []), [model]);
  // 사기 share → colour, stretched over the city's own range (the lowest share grey, the highest full gold)
  const shareRange = useMemo(() => {
    const shares = model?.dongs.map((d) => d.buy / d.actual) ?? [0, 1];
    return [Math.min(...shares), Math.max(...shares)];
  }, [model]);
  // The water as a picture. Its cells are 100 m, so a small city (Paris) drawn big shows them as blurry blocks:
  // the cells are blown up smoothly to a few times their size, then cut sharp again (soft edge → clean edge).
  const waterPicture = useMemo(() => {
    if (!water || typeof document === "undefined") return null;
    const small = document.createElement("canvas");
    small.width = water.cols; small.height = water.rows;
    const img = small.getContext("2d")!.createImageData(water.cols, water.rows);
    for (let i = 0; i < water.mask.length; i++) if (water.mask[i]) img.data[i * 4 + 3] = 255;
    small.getContext("2d")!.putImageData(img, 0, 0);
    const k = Math.max(1, Math.min(6, Math.ceil(1600 / water.cols))); // about 1600 px across
    const big = document.createElement("canvas");
    big.width = water.cols * k; big.height = water.rows * k;
    const ctx = big.getContext("2d")!;
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
    ctx.filter = `blur(${k * 0.6}px)`; // rounds off the cells' corners (where the browser can blur a canvas)
    ctx.drawImage(small, 0, 0, big.width, big.height);
    ctx.filter = "none";
    const px = ctx.getImageData(0, 0, big.width, big.height);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(palette.water.slice(i, i + 2), 16));
    for (let i = 0; i < px.data.length; i += 4) {
      const a = px.data[i + 3];
      px.data[i] = r; px.data[i + 1] = g; px.data[i + 2] = b;
      px.data[i + 3] = a < 105 ? 0 : a > 135 ? 220 : ((a - 105) / 30) * 220; // a thin soft rim, then solid
    }
    ctx.putImageData(px, 0, 0);
    return big;
  }, [water, palette]);
  const outline = useMemo(() => { const all = new Path2D(); view.shapes.forEach((s) => all.addPath(s.path)); return all; }, [view]);
  const drawing = useRef<[number, number][]>([]); // the line under the finger, in px of the sheet
  const [sharp, setSharp] = useState(1); // canvas resolution, raised after the sheet is made bigger
  const draw = () => {
    const c = canvas.current, ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    // Sharper when the sheet is made bigger (but not past about 12 million pixels, the iPad's limit for a canvas)
    const dpr = (window.devicePixelRatio || 1) * Math.max(1, Math.min(sharp, Math.sqrt(12e6 / Math.max(1, size.w * size.h * 4))));
    if (c.width !== Math.round(size.w * dpr)) { c.width = Math.round(size.w * dpr); c.height = Math.round(size.h * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    const focus = route ? new Set(route.runs.map((r) => r.dong)) : picked != null ? new Set([picked]) : null;
    const mix = (a: string, b: string, t: number) => {
      const p = (s: string, i: number) => parseInt(s.slice(1 + i * 2, 3 + i * 2), 16);
      return `#${[0, 1, 2].map((i) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * t).toString(16).padStart(2, "0")).join("")}`;
    };
    view.shapes.forEach((s, k) => {
      const d = byArea.get(k);
      // 사기 share → from the ground's grey to gold, as far as the pillars are up (down: all grey). No sales: darker.
      const t = d ? (d.buy / d.actual - shareRange[0]) / (shareRange[1] - shareRange[0] || 1) : 0;
      let color = d ? mix(palette.ground, palette.buy, (0.15 + 0.85 * Math.min(1, Math.max(0, t))) * Math.min(1, Math.max(0, spread))) : mix(palette.bg, palette.ground, 0.6);
      if (focus && !focus.has(k)) color = mix(color, palette.bg, 0.6);
      ctx.fillStyle = color;
      ctx.fill(s.path);
      ctx.strokeStyle = "rgba(255,255,255,0.18)"; ctx.lineWidth = 0.6;
      ctx.stroke(s.path);
    });
    // The rivers, inside the city only
    if (waterPicture && water) {
      const [x0, y0] = view.toPx(water.bounds.west, water.bounds.north), [x1, y1] = view.toPx(water.bounds.east, water.bounds.south);
      ctx.save(); ctx.clip(outline); ctx.globalAlpha = focus ? 0.45 : 0.9;
      ctx.drawImage(waterPicture, x0, y0, x1 - x0, y1 - y0);
      ctx.restore();
    }
    if (focus) for (const k of focus) {
      const s = view.shapes[k];
      if (!s) continue;
      ctx.strokeStyle = palette.mark; ctx.lineWidth = picked === k ? 3 : 1.6;
      ctx.stroke(s.path);
    }
    // The line: the one being drawn, or the one picked
    const line = drawing.current.length ? drawing.current : route ? route.points.map(([lon, lat]) => view.toPx(lon, lat)) : [];
    if (line.length > 1) {
      ctx.strokeStyle = palette.mark; ctx.lineWidth = 5; ctx.lineCap = "round"; ctx.lineJoin = "round";
      ctx.beginPath(); line.forEach(([x, y], j) => (j ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
      const [ex, ey] = line[line.length - 1];
      ctx.fillStyle = palette.mark; ctx.beginPath(); ctx.arc(ex, ey, 8, 0, Math.PI * 2); ctx.fill();
    }
    // Names: the picked area, or every area on the line that is wide enough to hold one
    ctx.font = "600 13px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const names = picked != null ? [picked] : route && !drawing.current.length ? [...new Set(route.runs.map((r) => r.dong))] : [];
    for (const k of names) {
      const s = view.shapes[k];
      if (!s || (names.length > 1 && s.x1 - s.x0 < 34)) continue;
      const text = areaName(k);
      ctx.fillStyle = "rgba(0,0,0,0.6)";
      const w = ctx.measureText(text).width + 10;
      ctx.fillRect(s.cx - w / 2, s.cy - 10, w, 20);
      ctx.fillStyle = "#fff"; ctx.fillText(text, s.cx, s.cy);
    }
  };
  useEffect(draw); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Fingers -------------------------------------------------------------------------
  const fingers = useRef(new Map<number, [number, number]>());
  // many: the most fingers down since the first touched (2 = turn and size, 3 = move); no tap or line after that
  const gesture = useRef<{ start: [number, number]; moved: boolean; many: number; d: number; mid: [number, number] }>({ start: [0, 0], moved: false, many: 1, d: 0, mid: [0, 0] });
  const local = (e: React.PointerEvent): [number, number] => {
    const r = box.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const spanOf = () => {
    const all = [...fingers.current.values()];
    const mid: [number, number] = [all.reduce((t, p) => t + p[0], 0) / all.length, all.reduce((t, p) => t + p[1], 0) / all.length];
    return { d: all.length > 1 ? Math.hypot(all[1][0] - all[0][0], all[1][1] - all[0][1]) : 0, mid };
  };

  const down = (e: React.PointerEvent) => {
    try { (e.target as Element).setPointerCapture(e.pointerId); } catch {} // keep the finger even if it slides off
    fingers.current.set(e.pointerId, local(e));
    const g = gesture.current;
    if (fingers.current.size === 1) {
      gesture.current = { start: toSheet(local(e)), moved: false, many: 1, d: 0, mid: local(e) };
      drawing.current = [];
    } else {
      // More fingers: no line. Start measuring from here.
      drawing.current = [];
      g.many = Math.max(g.many, fingers.current.size);
      Object.assign(g, spanOf());
      draw();
    }
  };
  const move = (e: React.PointerEvent) => {
    if (!fingers.current.has(e.pointerId)) return;
    const p = local(e);
    fingers.current.set(e.pointerId, p);
    const g = gesture.current, n = fingers.current.size;
    if (g.many > 1) {
      if (n < 2) return; // one finger left after a gesture: nothing until all are lifted
      const { d, mid } = spanOf(), dx = mid[0] - g.mid[0], dy = mid[1] - g.mid[1], v = pose.current;
      if (n >= 3) {
        // Three fingers: move the map
        v.x += dx; v.y += dy;
      } else {
        // Two fingers: turn and tilt by their movement, size by their distance. Like holding the near edge of
        // the map: fingers to the right turn its near side right; fingers up push its far side away.
        const turn = -dx * 0.006, tilt = -dy * 0.004, k = g.d > 0 && d > 0 ? d / g.d : 1;
        v.turn += turn; // the same way the screen's map turns
        v.tilt = Math.min(MAX_TILT, Math.max(0, v.tilt + tilt));
        v.size = Math.min(6, Math.max(0.5, v.size * k));
      }
      g.d = d; g.mid = mid;
      place(); sendPose();
      return;
    }
    const q = toSheet(p);
    if (!g.moved && Math.hypot(q[0] - g.start[0], q[1] - g.start[1]) * pose.current.size > TAP) { g.moved = true; drawing.current = [g.start]; }
    if (g.moved) {
      const last = drawing.current[drawing.current.length - 1];
      if (Math.hypot(q[0] - last[0], q[1] - last[1]) * pose.current.size >= 6) { drawing.current.push(q); draw(); }
    }
  };
  const up = (e: React.PointerEvent) => {
    if (!fingers.current.delete(e.pointerId)) return;
    if (fingers.current.size) return;
    const g = gesture.current;
    if (g.many > 1) { setSharp(Math.min(3, pose.current.size)); return; }
    if (!g.moved) {
      const k = areaAt(...g.start);
      onPick(k >= 0 && byArea.has(k) ? k : null);
      return;
    }
    // A line: test a point every few px along it, and keep the areas in the order it crosses them
    const line = drawing.current;
    drawing.current = [];
    const runs: { dong: number; km: number }[] = [];
    const samples: { x: number; y: number; inside: boolean }[] = [];
    for (let j = 1; j < line.length; j++) {
      const [ax, ay] = line[j - 1], [bx, by] = line[j];
      const steps = Math.max(1, Math.ceil((Math.hypot(bx - ax, by - ay) * pose.current.size) / STEP));
      for (let s = 0; s < steps; s++) {
        const x = ax + ((bx - ax) * s) / steps, y = ay + ((by - ay) * s) / steps;
        const x2 = ax + ((bx - ax) * (s + 1)) / steps, y2 = ay + ((by - ay) * (s + 1)) / steps;
        const k = areaAt(x, y), km = view.km(view.toLonLat(x, y), view.toLonLat(x2, y2));
        samples.push({ x, y, inside: k >= 0 });
        const last = runs[runs.length - 1];
        if (last && last.dong === k) last.km += km; else runs.push({ dong: k, km });
      }
    }
    while (runs.length && runs[0].dong < 0) runs.shift();
    while (runs.length && runs[runs.length - 1].dong < 0) runs.pop();
    const inside = new Set(runs.filter((r) => r.dong >= 0).map((r) => r.dong));
    if (inside.size <= 1) { onPick(inside.size && byArea.has([...inside][0]) ? [...inside][0] : null); return; }
    // The line itself, inside the city only, at most about 80 points, for the screen to draw on the ground
    const first = samples.findIndex((p) => p.inside), last = samples.findLastIndex((p) => p.inside);
    const kept = samples.slice(first, last + 1).map((p): [number, number] => [p.x, p.y]);
    const every = Math.max(1, Math.ceil(kept.length / 80));
    const points = kept.filter((_, j) => j % every === 0 || j === kept.length - 1).map(([x, y]) => view.toLonLat(x, y));
    onRoute({ runs, points });
  };

  return (
    <div ref={box} className={styles.touchMap} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <div ref={sheet} className={styles.touchSheet}>
        <canvas ref={canvas} style={{ width: size.w, height: size.h }} />
      </div>
    </div>
  );
}

// The price along a path, weighted by how far the path runs in each area. 사기 = 실거래가 − 살기, as everywhere.
export function routeSummary(route: Route, model: PriceModel) {
  const byArea = new Map(model.dongs.map((d) => [d.dong, d]));
  const rows = route.runs.flatMap((r) => { const d = byArea.get(r.dong); return d ? [{ ...r, d }] : []; });
  const km = rows.reduce((t, r) => t + r.km, 0) || 1;
  const avg = (f: (d: (typeof rows)[number]["d"]) => number) => rows.reduce((t, r) => t + f(r.d) * r.km, 0) / km;
  const actual = avg((d) => d.actual), live = avg((d) => d.live);
  // The biggest step in 사기 from one area to the next along the path
  let jump: { from: number; to: number; by: number } | null = null;
  for (let j = 1; j < rows.length; j++) {
    const by = rows[j].d.buy - rows[j - 1].d.buy;
    if (rows[j].dong !== rows[j - 1].dong && (!jump || Math.abs(by) > Math.abs(jump.by))) jump = { from: rows[j - 1].dong, to: rows[j].dong, by };
  }
  return { count: new Set(rows.map((r) => r.dong)).size, km: route.runs.reduce((t, r) => t + r.km, 0), actual, live, buy: actual - live, jump };
}

// The cross-section: the areas along the path from left to right, in the order it crosses them, each a slim bar
// (살기 below, 사기 above, as tall as the money), evenly spaced. Like a terrain profile, but of the price.
export function Section({ route, model, money, areaName, palette, big = false, lang = "ko" }: {
  route: Route; model: PriceModel; money: (x: number) => string; areaName: (k: number) => string; palette: Palette; big?: boolean; lang?: Lang;
}) {
  const en = lang === "en";
  const byArea = new Map(model.dongs.map((d) => [d.dong, d]));
  // Each area once, where the path first enters it (areas without a price are left out)
  const order = [...new Set(route.runs.map((r) => r.dong))].filter((k) => byArea.has(k));
  const top = Math.max(1, ...route.runs.map((r) => byArea.get(r.dong)?.actual ?? 0));
  // The screen (big) draws it wide and low; the iPad's panel is narrower, so there it is drawn narrower and taller,
  // which makes the bars and words larger in the same panel
  const W = big ? 1000 : 600, H = big ? 460 : 560, base = H - (big ? 120 : 150), tall = base - 40;
  const font = big ? 1 : 1.3, left = big ? 140 : 120;
  const sum = routeSummary(route, model);
  return (
    <div className={styles.section}>
      <p>
        <b>{en ? `${sum.count} places` : `${sum.count}개 ${sum.count ? "동네" : ""}`}</b> · {sum.km.toFixed(1)} km · {en ? "average sale price" : "평균 실거래가"} <b>{money(sum.actual)}</b> ={" "}
        <span style={{ color: palette.live }}>{tr(lang, "살기")} {money(sum.live)}</span> + <span style={{ color: palette.buy }}>{tr(lang, "사기")} {money(sum.buy)} ({Math.round((sum.buy / sum.actual) * 100)}%)</span>
      </p>
      {sum.jump && (
        <p>
          {en ? "Biggest change in buying value" : "사기 값이 가장 크게 바뀌는 곳"}: {areaName(sum.jump.from)} → {areaName(sum.jump.to)}{" "}
          <b style={{ color: palette.buy }}>{sum.jump.by >= 0 ? "+" : "−"}{money(Math.abs(sum.jump.by))}</b>
        </p>
      )}
      {/* Room on the left for the first slanted names */}
      <svg viewBox={`${-left} 0 ${W + left + 40} ${H}`} style={{ aspectRatio: `${W + left + 40} / ${H}` }}>
        {order.map((k, j) => {
          const d = byArea.get(k)!, slot = W / order.length, w = Math.min(big ? 44 : 64, slot * (big ? 0.4 : 0.5)), cx = slot * (j + 0.5);
          const hl = (d.live / top) * tall, hb = (d.buy / top) * tall;
          // A long line crosses many areas: then only every few get a name
          const named = order.length <= 16 || j % Math.ceil(order.length / 16) === 0;
          return (
            <g key={k}>
              <rect x={cx - w / 2} y={base - hl} width={w} height={hl} fill={palette.live} />
              <rect x={cx - w / 2} y={base - hl - hb - 3} width={w} height={hb} fill={palette.buy} />
              {slot > 60 && <text x={cx} y={base - hl - hb - 12} fill={palette.ink} fontSize={24 * font} textAnchor="middle">{money(d.actual)}</text>}
              {/* The name under the bar, slanted so neighbours do not overlap */}
              {named && <text transform={`translate(${cx} ${base + 14}) rotate(-40)`} fill={palette.ink} fontSize={22 * font} textAnchor="end" dominantBaseline="middle">{areaName(k)}</text>}
            </g>
          );
        })}
        <line x1={0} x2={W} y1={base + 0.5} y2={base + 0.5} stroke={palette.ink} strokeOpacity={0.4} />
      </svg>
    </div>
  );
}

// One picked area, as one thick bar: 살기 값 below, 사기 값 on top, each part named beside its own block.
// Like the cross-section of a line (Section), but for one place, so the bar is as tall and wide as the panel allows.
export function OneBar({ model, area, money, palette, mark, lang = "ko" }: {
  model: PriceModel; area: number; money: (x: number) => string; palette: Palette; mark?: React.ReactNode; lang?: Lang;
}) {
  const d = model.dongs.find((x) => x.dong === area);
  if (!d) return null;
  const sign = (x: number) => (x >= 0 ? `+${money(x)}` : `−${money(-x)}`);
  const lines = (side: "live" | "buy") => [
    ...(side === "live" ? [{ label: tr(lang, "기본 땅값"), text: money(model.base) }] : []),
    ...model.features.flatMap((f, j) => (f.side === side ? [{ label: tr(lang, f.label), text: sign(d.parts[j]) }] : [])),
    ...(side === "buy" ? [{ label: tr(lang, "보이지 않는 몫"), text: sign(d.other) }] : []),
  ];
  const W = 600, top = 70, bar = 470, x0 = 40, w = 150, gap = 6, row = 27;
  const hb = (d.buy / d.actual) * bar, hl = bar - hb;
  // Each block's words start at its top; the 살기 words never start before the 사기 words end
  const buyAt = top + 6, buyLines = lines("buy"), liveLines = lines("live");
  const liveAt = Math.max(top + hb + gap + 6, buyAt + (buyLines.length + 1) * row + 10);
  const H = Math.max(top + bar + gap + 20, liveAt + (liveLines.length + 1) * row + 10);
  const words = (at: number, title: string, color: string, list: { label: string; text: string }[]) => (
    <g>
      <text x={x0 + w + 28} y={at + 20} fill={color} fontSize={26} fontWeight={700}>{title}</text>
      {list.map((l, k) => (
        <g key={k} fontSize={21} fill={color} opacity={0.85}>
          <text x={x0 + w + 40} y={at + 20 + (k + 1) * row}>{l.label}</text>
          <text x={W - 10} y={at + 20 + (k + 1) * row} textAnchor="end">{l.text}</text>
        </g>
      ))}
    </g>
  );
  return (
    <div className={styles.section}>
      <p>
        {tr(lang, "실거래가")} <b>{money(d.actual)}</b> ={" "}
        <span style={{ color: palette.live }}>{tr(lang, "살기")} {money(d.live)}</span> + <span style={{ color: palette.buy }}>{tr(lang, "사기")} {money(d.buy)} ({Math.round((d.buy / d.actual) * 100)}%)</span>
        {mark}
      </p>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ aspectRatio: `${W} / ${H}` }}>
        <text x={x0 + w / 2} y={top - 16} fill={palette.ink} fontSize={30} fontWeight={700} textAnchor="middle">{money(d.actual)}</text>
        <rect x={x0} y={top} width={w} height={hb} fill={palette.buy} />
        <rect x={x0} y={top + hb + gap} width={w} height={hl} fill={palette.live} />
        {words(buyAt, `${tr(lang, "사기 값")} ${money(d.buy)}`, palette.buy, buyLines)}
        {words(liveAt, `${tr(lang, "살기 값")} ${money(d.live)}`, palette.live, liveLines)}
      </svg>
    </div>
  );
}

// The whole iPad in touch mode: the map fills it; what was picked floats over it on the right, see-through.
export function TouchPanel({ title, top, areas, model, palette, picked, route, spread, onSpread, hands, onPick, onRoute, onPose, areaName, label, money, link, water, marks, lang = "ko" }: {
  title: string;
  top: React.ReactNode; // the city switcher
  areas: District[];
  model: PriceModel | null;
  palette: Palette;
  picked: number | null;
  route: Route | null;
  spread: number; // the pillars: the slider at the bottom, or a pinch lifted in front of the camera
  onSpread: (spread: number) => void;
  hands?: React.ReactNode; // the ✋ button (hand tracking), at the end of the slider
  onPick: (area: number | null) => void;
  onRoute: (route: Route | null) => void;
  onPose: (pose: Pose) => void;
  areaName: (k: number) => string;
  label?: (k: number) => string; // a shorter name, on the map and in the cross-section
  money: (x: number) => string;
  link?: React.ReactNode;
  water?: Water | null;
  // Presentation mode (Help.tsx): the numbered circles, and the twin line under the bars
  marks?: Partial<Record<"actual" | "live" | "other" | "spread" | "hint" | "twin" | "title", React.ReactNode>>;
  lang?: Lang;
}) {
  const en = lang === "en";
  const short = label ?? areaName;
  const mine = model?.dongs.find((d) => d.dong === picked) ?? null;
  return (
    <main className={styles.touchView} style={{ background: palette.bg }}>
      {areas.length ? (
        <TouchMap areas={areas} model={model} palette={palette} picked={picked} route={route} room={0.3}
          onPick={(k) => { onRoute(null); onPick(k); }} onRoute={(r) => { onPick(null); onRoute(r); }}
          onPose={onPose} areaName={short} water={water} spread={spread} />
      ) : <p className={styles.touchLoading}>{tr(lang, "지도 불러오는 중…")}</p>}
      <div className={styles.touchTop}>{top}</div>
      <div className={styles.touchFoot}>
        <p className={styles.touchHint}>
          {marks && <HelpMarks side="before">{marks.hint}</HelpMarks>}{en ? (
            <><b>Tap</b> one place · <b>Draw</b> every place on the line · <b>Two fingers</b> turn · tilt · pinch to size · <b>Three fingers</b> move</>
          ) : (
            <><b>톡</b> 동네 하나 · <b>쓱 긋기</b> 지나간 동네 모두 · <b>두 손가락</b> 돌리기 · 기울이기 · 오므려 크기 · <b>세 손가락</b> 옮기기</>
          )}
        </p>
        {/* The pillars: anyone can slide them up and down (or pinch with one hand in front of the camera and lift) */}
        <div className={styles.touchSpread}>
          {marks && <HelpMarks side="before">{marks.spread}</HelpMarks>}<b>{en ? "Pillars" : "기둥"}</b>
          <input type="range" min={0} max={1} step={0.01} value={spread} onChange={(e) => onSpread(+e.target.value)} aria-label={en ? "Pillars" : "기둥"}
            style={{ accentColor: palette.buy, ["--fill" as string]: `${spread * 100}%`, ["--tone" as string]: palette.buy }} />
          <span>{en ? "or pinch with one hand and lift, lower to sink" : "또는 한 손으로 집어서 끌어올려요 · 내리면 내려가요"}</span>
          {hands}
        </div>
        {link}
      </div>
      <aside className={styles.touchSide}>
        <div className={styles.touchSideBody}>
        <h1>{title}{marks && <HelpMarks side="after">{marks.title}{route && marks.actual}</HelpMarks>}</h1>
        {!model ? (
          <p className={styles.small}>{tr(lang, "실거래 모델을 기다리는 중…")}</p>
        ) : route ? (
          <>
            <Section route={route} model={model} money={money} areaName={short} palette={palette} lang={lang} />
          </>
        ) : (
          <>
            <h2>{mine ? areaName(mine.dong) : tr(lang, "평균")}</h2>
            {mine ? (
              <OneBar model={model} area={mine.dong} money={money} palette={palette} mark={marks && <HelpMarks side="after">{marks.actual}{marks.live}{marks.other}</HelpMarks>} lang={lang} />
            ) : (
              <Breakdown model={model} area={picked} money={money} palette={palette} className={styles.partBars}
                marks={marks && { actual: marks.actual, live: marks.live, other: marks.other }} lang={lang} />
            )}
            {marks?.twin}
            {!mine && <p className={styles.small}>{en ? "Tap a place on the map, or draw a line with your finger. The darker the gold, the bigger the buying share of the price." : "지도에서 동네를 톡 누르거나, 손가락으로 쓱 그어 보세요. 진할수록 값에서 사기 몫이 커요."}</p>}
          </>
        )}
        </div>
        {/* Always at the very bottom of the panel */}
        {model && route && <button className={`${styles.explode} ${styles.touchClear}`} onClick={() => onRoute(null)}>{tr(lang, "선 지우기")}</button>}
        {model && !route && mine && <button className={`${styles.explode} ${styles.touchClear}`} onClick={() => onPick(null)}>{tr(lang, "선택 지우기")}</button>}
      </aside>
    </main>
  );
}
