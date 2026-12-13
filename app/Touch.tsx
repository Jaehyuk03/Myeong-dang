"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Breakdown } from "./Layers";
import type { District } from "./modern";
import type { Palette } from "./palettes";
import type { PriceModel } from "./price";
import styles from "./page.module.css";

// The iPad as a map you touch (instead of reading panels): the city's areas from above, coloured by their 사기 share.
//   tap                 → one area (the screen takes it apart, as before)
//   drag a line         → every area the line crosses, in order: the screen draws the line on the ground and shows
//                         the price along it as a cross-section (Section)
//   two fingers apart   → open the layers, like the two hands
//   two fingers moving  → turn and tilt the screen's view
// Works for Seoul (동), New York (ZIP areas) and London (wards).

// A path: the areas it crosses in order (dong = −1 outside the city), how far it runs in each (km), and the line itself.
export type Route = { runs: { dong: number; km: number }[]; points: [number, number][] }; // points = [lon, lat]

type Ring = [number, number][];
// Rivers on the 100 m grid (the 풍수 grid's isWater), so the Han or the Thames can be seen on the touch map
export type Water = { mask: Uint8Array; cols: number; rows: number; bounds: { west: number; east: number; south: number; north: number } };
const TAP = 12; // px: a finger that moves less than this is a tap
const STEP = 4; // px between the points tested along a drawn line

export function TouchMap({ areas, model, palette, picked, route, spread, onPick, onRoute, onSpread, onOrbit, areaName, water }: {
  areas: District[];
  model: PriceModel | null;
  palette: Palette;
  picked: number | null;
  route: Route | null;
  spread: number;
  onPick: (area: number | null) => void;
  onRoute: (route: Route) => void;
  onSpread: (spread: number) => void;
  onOrbit: (turn: number, tilt: number) => void;
  areaName: (k: number) => string;
  water?: Water | null;
}) {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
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
    const kx = Math.cos((((south + north) / 2) * Math.PI) / 180), pad = 24;
    const scale = Math.min((size.w - 2 * pad) / ((east - west) * kx || 1), (size.h - 2 * pad) / (north - south || 1));
    const ox = (size.w - (east - west) * kx * scale) / 2, oy = (size.h - (north - south) * scale) / 2;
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
    return { toPx, toLonLat, km, shapes };
  }, [areas, size]);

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
  const waterPicture = useMemo(() => {
    if (!water || typeof document === "undefined") return null;
    const c = document.createElement("canvas");
    c.width = water.cols; c.height = water.rows;
    const ctx = c.getContext("2d")!, img = ctx.createImageData(water.cols, water.rows);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(palette.water.slice(i, i + 2), 16));
    for (let i = 0; i < water.mask.length; i++) if (water.mask[i]) { img.data[i * 4] = r; img.data[i * 4 + 1] = g; img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = 220; }
    ctx.putImageData(img, 0, 0);
    return c;
  }, [water, palette]);
  const outline = useMemo(() => { const all = new Path2D(); view.shapes.forEach((s) => all.addPath(s.path)); return all; }, [view]);
  const drawing = useRef<[number, number][]>([]); // the line under the finger, in px
  const draw = () => {
    const c = canvas.current, ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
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
      // 사기 share → from the ground's grey to gold. No sales: darker.
      const t = d ? (d.buy / d.actual - shareRange[0]) / (shareRange[1] - shareRange[0] || 1) : 0;
      let color = d ? mix(palette.ground, palette.buy, 0.15 + 0.85 * Math.min(1, Math.max(0, t))) : mix(palette.bg, palette.ground, 0.6);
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
  const gesture = useRef<{ start: [number, number]; moved: boolean; two: null | { d0: number; spread0: number; mid: [number, number] } }>({ start: [0, 0], moved: false, two: null });
  const spreadNow = useRef(spread);
  spreadNow.current = spread;
  const local = (e: React.PointerEvent): [number, number] => {
    const r = box.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const pair = () => {
    const [a, b] = [...fingers.current.values()];
    return { d: Math.hypot(b[0] - a[0], b[1] - a[1]), mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as [number, number] };
  };

  const down = (e: React.PointerEvent) => {
    try { (e.target as Element).setPointerCapture(e.pointerId); } catch {} // keep the finger even if it slides off
    fingers.current.set(e.pointerId, local(e));
    if (fingers.current.size === 1) {
      gesture.current = { start: local(e), moved: false, two: null };
      drawing.current = [];
    } else if (fingers.current.size === 2) {
      // A second finger: no line, this is a two-finger gesture
      drawing.current = [];
      const { d, mid } = pair();
      gesture.current.two = { d0: d, spread0: spreadNow.current, mid };
      draw();
    }
  };
  const move = (e: React.PointerEvent) => {
    if (!fingers.current.has(e.pointerId)) return;
    const p = local(e);
    fingers.current.set(e.pointerId, p);
    const g = gesture.current;
    if (g.two && fingers.current.size >= 2) {
      const { d, mid } = pair();
      // Apart = open: the whole way is about half the map's shorter side
      onSpread(Math.min(1, Math.max(0, g.two.spread0 + (d - g.two.d0) / (0.5 * Math.min(size.w, size.h)))));
      onOrbit((mid[0] - g.two.mid[0]) * 0.006, (mid[1] - g.two.mid[1]) * 0.004);
      g.two.mid = mid;
      return;
    }
    if (g.two) return; // one finger left after a two-finger gesture: nothing until all are lifted
    if (!g.moved && Math.hypot(p[0] - g.start[0], p[1] - g.start[1]) > TAP) { g.moved = true; drawing.current = [g.start]; }
    if (g.moved) {
      const last = drawing.current[drawing.current.length - 1];
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= 6) { drawing.current.push(p); draw(); }
    }
  };
  const up = (e: React.PointerEvent) => {
    if (!fingers.current.delete(e.pointerId)) return;
    if (fingers.current.size) return;
    const g = gesture.current;
    if (g.two) return;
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
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / STEP));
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
      <canvas ref={canvas} style={{ width: size.w, height: size.h }} />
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

// The cross-section: along the path from left to right, each area as wide as the path runs in it,
// 살기 below and 사기 above, as tall as the money. Like a terrain profile, but of the price.
export function Section({ route, model, money, areaName, palette, big = false }: {
  route: Route; model: PriceModel; money: (x: number) => string; areaName: (k: number) => string; palette: Palette; big?: boolean;
}) {
  const byArea = new Map(model.dongs.map((d) => [d.dong, d]));
  const total = route.runs.reduce((t, r) => t + r.km, 0) || 1;
  const top = Math.max(1, ...route.runs.map((r) => byArea.get(r.dong)?.actual ?? 0));
  const W = 1000, H = big ? 460 : 380, base = H - 120, tall = base - 40;
  const sum = routeSummary(route, model);
  let x = 0;
  return (
    <div className={styles.section}>
      <p>
        <b>{sum.count}개 {sum.count ? "동네" : ""}</b> · {sum.km.toFixed(1)} km · 평균 실거래가 <b>{money(sum.actual)}</b> ={" "}
        <span style={{ color: palette.live }}>살기 {money(sum.live)}</span> + <span style={{ color: palette.buy }}>사기 {money(sum.buy)} ({Math.round((sum.buy / sum.actual) * 100)}%)</span>
      </p>
      {sum.jump && (
        <p>
          사기 값이 가장 크게 바뀌는 곳: {areaName(sum.jump.from)} → {areaName(sum.jump.to)}{" "}
          <b style={{ color: palette.buy }}>{sum.jump.by >= 0 ? "+" : "−"}{money(Math.abs(sum.jump.by))}</b>
        </p>
      )}
      {/* Room on the left for the first slanted names */}
      <svg viewBox={`-140 0 ${W + 140} ${H}`} preserveAspectRatio="none">
        {route.runs.map((r, j) => {
          const w = (r.km / total) * W, x0 = x;
          x += w;
          const d = byArea.get(r.dong);
          if (!d) return <rect key={j} x={x0} y={base - 2} width={Math.max(0.5, w - 1)} height={2} fill={palette.ground} />;
          const hl = (d.live / top) * tall, hb = (d.buy / top) * tall;
          // A long line crosses many areas: then only the wider ones get a name
          const named = (j === 0 || route.runs[j - 1].dong !== r.dong) && (route.runs.length <= 16 || w > 26);
          return (
            <g key={j}>
              <rect x={x0} y={base - hl} width={Math.max(0.5, w - 1)} height={hl} fill={palette.live} />
              <rect x={x0} y={base - hl - hb - 3} width={Math.max(0.5, w - 1)} height={hb} fill={palette.buy} />
              {w > 70 && <text x={x0 + w / 2} y={base - hl - hb - 10} fill={palette.ink} fontSize={24} textAnchor="middle">{money(d.actual)}</text>}
              {/* The name under the bar, slanted so neighbours do not overlap */}
              {named && <text transform={`translate(${x0 + w / 2} ${base + 14}) rotate(-40)`} fill={palette.ink} fontSize={22} textAnchor="end" dominantBaseline="middle">{areaName(r.dong)}</text>}
            </g>
          );
        })}
        <line x1={0} x2={W} y1={base + 0.5} y2={base + 0.5} stroke={palette.ink} strokeOpacity={0.4} />
      </svg>
    </div>
  );
}

// The whole iPad in touch mode: the map on the left, what was picked on the right.
export function TouchPanel({ title, top, onPanels, areas, model, palette, picked, route, spread, onPick, onRoute, onSpread, onOrbit, areaName, label, money, link, water }: {
  title: string;
  top: React.ReactNode; // the city buttons
  onPanels: () => void; // back to the panels (tweaks)
  areas: District[];
  model: PriceModel | null;
  palette: Palette;
  picked: number | null;
  route: Route | null;
  spread: number;
  onPick: (area: number | null) => void;
  onRoute: (route: Route | null) => void;
  onSpread: (spread: number) => void;
  onOrbit: (turn: number, tilt: number) => void;
  areaName: (k: number) => string;
  label?: (k: number) => string; // a shorter name, on the map and in the cross-section
  money: (x: number) => string;
  link?: React.ReactNode;
  water?: Water | null;
}) {
  const short = label ?? areaName;
  const mine = model?.dongs.find((d) => d.dong === picked) ?? null;
  return (
    <main className={styles.touchView}>
      <section className={styles.touchLeft}>
        <div className={styles.touchBar}>
          <div className={styles.tabs}>{top}</div>
          <button className={styles.explode} onClick={onPanels}>패널 · 설정</button>
        </div>
        {areas.length ? (
          <TouchMap areas={areas} model={model} palette={palette} picked={picked} route={route} spread={spread}
            onPick={(k) => { onRoute(null); onPick(k); }} onRoute={(r) => { onPick(null); onRoute(r); }}
            onSpread={onSpread} onOrbit={onOrbit} areaName={short} water={water} />
        ) : <p className={styles.small}>지도 불러오는 중…</p>}
        <p className={styles.touchHint}>
          <b>톡</b> 동네 하나 · <b>쓱 긋기</b> 지나간 동네 모두 · <b>두 손가락 벌리기</b> 가격 올리기 · <b>두 손가락 끌기</b> 돌리기
        </p>
        <div className={styles.touchSpread}><i style={{ width: `${spread * 100}%`, background: palette.buy }} /></div>
        {link}
      </section>
      <aside className={styles.touchSide}>
        <h1>{title}</h1>
        {!model ? (
          <p className={styles.small}>실거래 모델을 기다리는 중…</p>
        ) : route ? (
          <>
            <Section route={route} model={model} money={money} areaName={short} palette={palette} />
            <button className={styles.explode} onClick={() => onRoute(null)}>선 지우기</button>
          </>
        ) : (
          <>
            <h2>{mine ? areaName(mine.dong) : "평균"}</h2>
            <Breakdown model={model} area={picked} money={money} palette={palette} className={styles.partBars} />
            {mine && <button className={styles.explode} onClick={() => onPick(null)}>선택 지우기</button>}
            {!mine && <p className={styles.small}>지도에서 동네를 톡 누르거나, 손가락으로 쓱 그어 보세요. 금색이 진할수록 값에서 사기 몫이 커요.</p>}
          </>
        )}
      </aside>
    </main>
  );
}
