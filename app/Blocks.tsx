"use client";

import { Billboard, OrbitControls } from "@react-three/drei";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { GapControl } from "./Gap";
import { Ground, heightScale } from "./Ground";
import type { District } from "./modern";
import type { Palette } from "./palettes";
import type { PriceModel } from "./price";
import type { Terrain } from "./terrain";
import type { Pose, Route } from "./Touch";
import { sound } from "./sound";
import { tr, type Lang } from "./lang";

// 블록 (해결안): the price of every 동 as a stacked bar standing on the map.
//
//   hands together → the blocks lie flat on the ground: the three layers overlap
//   hands apart    → each 동 raises a 살기 block (below) and a 사기 block (above), a little apart.
//                    Block height = money, on one scale for the whole city, so fully open shows the real ratio.
//   a picked 동    → the view moves in on it and the rest of the map goes see-through. With the hands open its column
//                    comes apart where it stands, into a tower of its parts, each on the one before:
//                    기본 땅값 + the 살기 parts = 살기 값, then the 사기 parts + 보이지 않는 몫 = 사기 값.
//   a drawn line   → the same for every 동 it crosses, all at once: one view that holds them all, a tower on each
//                    (on one scale, so they compare), each with its name and 사기 값.
//
// Layer 1 is the ground (Ground.tsx). Each 동's blocks stand on its own ground (its average height), and grow out of it:
// with the hands together nothing but the ground is there.

const WIDTH = 30; // world units across the longer side of the city
const HEIGHT = 10; // world units for the highest real price
const GAP = 0.35; // world units between the 살기 block and the 사기 block, fully open
const SHRINK = 0.86; // each 동 a little smaller than its border, so neighbours read as separate bars
const PIECE = 2; // world units across the picked 동's tower of parts
const SHOW = 9; // world units for the picked 동's whole price, in its tower
const SPLIT = 0.4; // world units between two parts of the tower, fully apart
const FLOAT = 2.5; // world units the tower floats above its 동, fully apart: taken out of the map
const MANY = 0.3; // with a line's several 동 taken apart, the other pillars are this much fainter still, so the towers stand out
const DIM = 0.4; // how much of the rest of the map still shows while a 동 is taken apart
const TWIN_W = 0.9; // the twin's width: small beside the picked tower (PIECE)
// The tilt (from straight down) of the view the screen opens with, before an iPad says otherwise
const PHI0 = Math.acos(12 / Math.hypot(1, 12, 24));
const LABEL = 0.95; // world units high, one line of a tower label: big, the screen is low-resolution
const PILLAR = 7; // world units for the highest price, in the pillar styles (lower than the blocks: there are many more)

type Ring = [number, number][];
type Piece = { label: string; value: number; tone: "live" | "buy" | "other"; sum?: boolean };

// The blocks are built fully open. This bit of shader moves every point to base + height × open, so one number
// (the uniform "open") raises the whole city at once, each 동 from its own ground ("base").
function growFromBase(material: THREE.Material, open: { value: number }) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.open = open;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float base;\nuniform float open;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\ntransformed.y = base + transformed.y * open;");
  };
}

// The same for the finer styles, one pillar per grid point (an InstancedMesh). Each pillar's own matrix puts it on
// its ground; "h" is its height fully open and "lift" how far above that ground it starts (the 사기 part sits on the 살기 part).
function growPillar(material: THREE.Material, open: { value: number }) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.open = open;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float h;\nattribute float lift;\nuniform float open;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\ntransformed.y = (lift + transformed.y * h) * open;");
  };
}

// How the price stands on the map (a tweak). The first three are the finer ones: a pillar every 100 m (plates every
// 200 m), coloured like the ground under them, and with each spot's own price (cellValues in price.ts), not one per 동.
//   dense  촘촘 기둥 — a pillar on every 100 m, almost touching: the ground itself pushed up
//   hair   결      — the same, as thin needles: the ground shows between them
//   plates 적층 판  — thin plates stacked like a cut-layer terrain model: ground-coloured plates up to 살기, gold above
//   land   땅 기둥 — a pillar every 300 m; the price is its 동's, 살기 is that spot's own
//   grid   격자 기둥 — a pillar every 300 m, 살기 and 사기 both its 동's
//   pins   가는 핀 — like 땅 기둥, every 200 m, as thin needles
//   dong   동 블록 — one block per 동, its own shape
export type ColumnStyle = "dense" | "hair" | "plates" | "land" | "grid" | "pins" | "dong";
// 사기 as solid gold, or as glass (see-through, glowing a little): 살기 stays solid, part of the land.
export type BuyLook = "solid" | "glass";
export const COLUMN_STYLES: [ColumnStyle, string, string][] = [
  ["dense", "촘촘 기둥", "100m마다 기둥, 땅 색 그대로. 값도 그 자리 것: 동 실거래가를 그 자리 조건이 동 평균과 다른 만큼 조정."],
  ["hair", "결", "100m마다 가는 바늘. 촘촘 기둥과 같은 값, 사이로 땅이 보여요."],
  ["plates", "적층 판", "200m마다 얇은 판을 쌓은 지형 모형. 땅 색 판까지 살기, 금 판이 사기."],
  ["land", "땅 기둥", "300m마다 기둥. 값은 그 동의 실거래가, 살기는 그 자리 땅으로 계산해서 같은 동 안에서도 흰·금 경계가 달라요."],
  ["grid", "격자 기둥", "300m마다 기둥. 살기·사기 모두 그 동의 값."],
  ["pins", "가는 핀", "200m마다 가는 바늘. 땅 기둥과 같은 값."],
  ["dong", "동 블록", "동마다 그 동 모양의 블록 하나."],
];
// For each pillar style: grid cells (100 m) between pillars, width (share of that step), whose 살기 and price, ground colour
const FINE: Record<Exclude<ColumnStyle, "dong">, { step: number; width: number; cell: "live" | "both" | "none"; earth: boolean }> = {
  dense: { step: 1, width: 0.78, cell: "both", earth: true },
  hair: { step: 1, width: 0.28, cell: "both", earth: true },
  plates: { step: 2, width: 0.92, cell: "both", earth: true },
  land: { step: 3, width: 0.55, cell: "live", earth: false },
  grid: { step: 3, width: 0.55, cell: "none", earth: false },
  pins: { step: 2, width: 0.22, cell: "live", earth: false },
};
const PLATES = 16; // plates for the highest price, in 적층 판
const LOW = 4.5; // world units for the highest price in the 100 m styles: low, so the ground still reads as a relief
// In Seoul the highest price is 6.5 times the average 살기 값, so the ground-coloured part of the pillars stays low and
// the land reads as one smooth relief. Where prices are closer together (대전, Paris: the cities given `homes`) the pillars are scaled as if the
// highest were 6.5 times that average, so those cities read the same. Within one city every pillar is on one scale.
const SEOUL_LIVE = 6.5;
// A small city (Paris) is drawn larger, so its 100 m pillars would look twice as wide and tall as Seoul's: each is split
// into 2 × 2 thinner ones, their values blended between neighbouring cells, and all made as much lower, so they read as
// Seoul's do.
const SEOUL_CELL = 30 / 379; // world units across one 100 m cell in Seoul

const smooth = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

export function Blocks({ terrain, isWater, cellArea, areas, model, money, spread, onSpread, palette, picked, onPick, groundMap, areaName, control, columns = "dense", buyLook = "solid", cells, homes, waterBelow, rivers, route, twin, lang = "ko", pose }: {
  terrain: Terrain;
  isWater: Uint8Array;
  cellArea: Int16Array;
  areas: District[];
  model: PriceModel;
  money: (x: number) => string; // model unit → text ("12.3억", "$1.2M")
  spread: number;
  onSpread: (delta: number) => void; // mouse wheel, standing in for the hands
  palette: Palette;
  picked: number | null;
  onPick: (area: number | null) => void;
  groundMap?: { canvas: HTMLCanvasElement; uv: Float32Array } | null; // satellite photo for the ground
  areaName: (k: number) => string;
  control?: React.RefObject<GapControl | null>;
  columns?: ColumnStyle;
  buyLook?: BuyLook;
  cells?: { live: Float32Array; price: Float32Array } | null; // each grid cell's own 살기 값 and price (cellValues in price.ts)
  homes?: Uint8Array | null; // pillars only on these cells, near homes that were sold (대전, Paris); mountains and parks stay bare ground
  waterBelow?: number; // for the ground's water (see Ground.tsx)
  rivers?: { mask: Uint8Array; cols: number; rows: number } | null; // more water for the ground (see Ground.tsx)
  route?: Route | null; // a line drawn on the iPad: drawn on the ground, its areas lit, the rest faded back
  pose?: React.MutableRefObject<Pose | null>; // the screen: the iPad's touch map pose, which sets the view (Touch.tsx)
  twin?: number | null; // the picked 동's twin (price.ts twinOf): a small tower beside its tower, on the same scale
  lang?: Lang;
}) {
  const { cols, rows, bounds } = terrain;
  const scale = WIDTH / Math.max(cols, rows);
  const W = cols * scale, D = rows * scale;
  const { camera, gl } = useThree();
  const orbit = useThree((s) => s.controls) as unknown as { target: THREE.Vector3; update: () => void } | null;

  // The wheel opens and closes. A trackpad pinch (ctrl + wheel) still zooms.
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
  // Low and close: the screen is a wide band (1920 × 602), so the city fills its height.
  useEffect(() => { camera.position.set(-1, 14, 24); camera.lookAt(0, 2, 0); }, [camera]);

  const toWorld = (lon: number, lat: number): [number, number] =>
    [((lon - bounds.west) / (bounds.east - bounds.west) - 0.5) * W, ((bounds.north - lat) / (bounds.north - bounds.south) - 0.5) * D];
  const top = useMemo(() => Math.max(...model.dongs.map((d) => d.actual)), [model]);
  const byArea = useMemo(() => new Map(model.dongs.map((d) => [d.dong, d])), [model]);

  // A 동's border as a flat shape, shrunk about its middle. Shape y = −world z (it is turned flat below).
  const shapeOf = (k: number, size?: number) => {
    const pts = (areas[k].ring as Ring).map(([lon, lat]) => toWorld(lon, lat));
    let cx = 0, cz = 0, minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of pts) { cx += x; cz += z; minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); }
    cx /= pts.length; cz /= pts.length;
    const across = Math.max(maxX - minX, maxZ - minZ) || 1;
    // With `size`: centred on 0 and `size` across (for the waterfall). Without: in place, shrunk.
    const f = size ? size / across : SHRINK;
    const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(size ? (x - cx) * f : cx + (x - cx) * f, -(size ? (z - cz) * f : cz + (z - cz) * f))));
    return { shape, centre: [cx, cz] as [number, number], across: across * SHRINK };
  };
  // A prism 0 → 1 high, standing up.
  const prism = (shape: THREE.Shape) => {
    const g = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    return g;
  };

  // Where each 동 stands: its average ground height, on the ground's scale
  const up = heightScale(terrain, WIDTH);
  const baseOf = useMemo(() => {
    const sum = new Float64Array(areas.length), count = new Float64Array(areas.length);
    for (let i = 0; i < cellArea.length; i++) if (cellArea[i] >= 0) { sum[cellArea[i]] += Math.max(0, terrain.height[i]); count[cellArea[i]]++; }
    return Array.from(sum, (v, k) => (count[k] ? (v / count[k]) * up : 0));
  }, [areas, cellArea, terrain, up]);

  // ---- A line drawn on the iPad: the areas it crosses, and the line itself as a tube lying on the ground ----
  const onRoute = useMemo(() => (route ? new Set(route.runs.map((r) => r.dong)) : null), [route]);
  const routeTube = useMemo(() => {
    if (!route || route.points.length < 2) return null;
    const points = route.points.map(([lon, lat]) => {
      const [x, z] = toWorld(lon, lat);
      const c = Math.min(cols - 1, Math.max(0, Math.floor((x / W + 0.5) * cols))), r = Math.min(rows - 1, Math.max(0, Math.floor((z / D + 0.5) * rows)));
      return new THREE.Vector3(x, Math.max(0, terrain.height[r * cols + c]) * up + 0.15, z);
    });
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), points.length * 4, 0.1, 6, false);
  }, [route, W, D, cols, rows, terrain, up]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => routeTube?.dispose(), [routeTube]);

  // ---- All blocks as one mesh, built fully open; the shader above raises them with the spread. ----
  const blocks = useMemo(() => {
    const parts: THREE.BufferGeometry[][] = [[], []]; // [살기 blocks, 사기 blocks]
    const outline: number[] = [], outlineBase: number[] = [];
    for (const d of model.dongs) {
      if (!areas[d.dong]) continue;
      const { shape } = shapeOf(d.dong);
      const hl = (d.live / top) * HEIGHT, hb = (d.buy / top) * HEIGHT;
      const add = (h: number, y0: number, side: number) => {
        const g = prism(shape);
        g.scale(1, Math.max(0.001, h), 1); g.translate(0, y0, 0);
        const n = g.attributes.position.count;
        g.setAttribute("dong", new THREE.BufferAttribute(new Float32Array(n).fill(d.dong), 1));
        g.setAttribute("side", new THREE.BufferAttribute(new Float32Array(n).fill(side), 1));
        g.setAttribute("base", new THREE.BufferAttribute(new Float32Array(n).fill(baseOf[d.dong]), 1));
        g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
        parts[side].push(g);
        // The top edge of the block, as lines
        const ring = shape.getPoints();
        for (let j = 0; j < ring.length; j++) {
          const a = ring[j], b = ring[(j + 1) % ring.length];
          outline.push(a.x, y0 + h, -a.y, b.x, y0 + h, -b.y);
          outlineBase.push(baseOf[d.dong], baseOf[d.dong]);
        }
      };
      add(hl, 0, 0);
      if (hb > 0.01) add(hb, hl + GAP, 1);
    }
    const [live, buy] = parts.map((list) => (list.length ? mergeGeometries(list) : null) ?? new THREE.BufferGeometry()); // none yet: an empty mesh
    parts.flat().forEach((g) => g.dispose());
    const lines = new THREE.BufferGeometry();
    lines.setAttribute("position", new THREE.BufferAttribute(new Float32Array(outline), 3));
    lines.setAttribute("base", new THREE.BufferAttribute(new Float32Array(outlineBase), 1));
    return { live, buy, lines };
  }, [model, areas, top, W, D, baseOf]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { blocks.live.dispose(); blocks.buy.dispose(); blocks.lines.dispose(); }, [blocks]);

  // Colours: 살기 = palette.live, 사기 = palette.buy. With a 동 picked, the others fade back.
  useEffect(() => {
    const bg = new THREE.Color(palette.bg), c = new THREE.Color();
    for (const [g, tone] of [[blocks.live, palette.live], [blocks.buy, palette.buy]] as const) {
      const dong = g.attributes.dong as THREE.BufferAttribute, color = g.attributes.color as THREE.BufferAttribute;
      if (!color) continue;
      for (let i = 0; i < color.count; i++) {
        c.set(tone);
        if (picked != null) c.lerp(bg, dong.getX(i) === picked ? 0.85 : 0.6);
        else if (onRoute && !onRoute.has(dong.getX(i))) c.lerp(bg, 0.75);
        color.setXYZ(i, c.r, c.g, c.b);
      }
      color.needsUpdate = true;
    }
  }, [blocks, palette, picked, onRoute]);

  // ---- Finer styles: one pillar per grid point ---------------------------------------------
  // Each pillar (or plate) is one instance: where it stands, its height fully open (h), how far up it starts (lift), its colour.
  const fine = useMemo(() => {
    if (columns === "dong") return null;
    const { step, width, cell, earth } = FINE[columns];
    let peak = 1;
    for (const h of terrain.height) peak = Math.max(peak, h);
    // The ground's own colour at this height (the same mix as Ground.tsx), so 살기 reads as the land raised up
    const low = new THREE.Color(palette.ground), high = new THREE.Color(palette.ink);
    const tone = (height: number) => low.clone().lerp(high, 0.3 + 0.5 * Math.pow(Math.max(0, height) / peak, 0.6));
    // 사기 a little toward the ground's grey: still gold, but of the same model
    const brass = new THREE.Color(palette.buy).lerp(tone(peak * 0.3), 0.3);
    type Item = { x: number; z: number; base: number; h: number; lift: number; dong: number; cell: number; color: THREE.Color | null };
    const live: Item[] = [], buy: Item[] = [];
    const meanLive = model.dongs.reduce((sum, d) => sum + d.live, 0) / Math.max(1, model.dongs.length);
    const scaleTop = homes ? Math.max(top, SEOUL_LIVE * meanLive) : top; // 대전 and Paris (the cities given homes)
    const gap = columns === "pins" || columns === "hair" ? 0.06 : 0.12;
    // One cell's 살기 and price, or null where no pillar stands
    const valueAt = (i: number) => {
      const k = cellArea[i], d = k >= 0 ? byArea.get(k) : undefined;
      if (!d || isWater[i] || (homes && !homes[i])) return null;
      const price = cell === "both" && cells?.price[i] ? cells.price[i] : d.actual;
      const own = cell !== "none" && cells ? cells.live[i] : d.live;
      return { price, lv: Math.min(Math.max(0, own), price) }; // 살기 can't be more than the price (as in price.ts)
    };
    const split = step === 1 ? Math.max(1, Math.round(scale / SEOUL_CELL)) : 1;
    // Blended between the four nearest cell centres (those with a pillar): fc, fr in cells, a centre at c + 0.5
    const blend = (fc: number, fr: number) => {
      const c0 = Math.floor(fc - 0.5), r0 = Math.floor(fr - 0.5), tx = fc - 0.5 - c0, ty = fr - 0.5 - r0;
      let w = 0, price = 0, lv = 0, ground = 0, wg = 0;
      for (const [dc, dr, wt] of [[0, 0, (1 - tx) * (1 - ty)], [1, 0, tx * (1 - ty)], [0, 1, (1 - tx) * ty], [1, 1, tx * ty]]) {
        const c = c0 + dc, r = r0 + dr;
        if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
        const i = r * cols + c, v = valueAt(i);
        ground += Math.max(0, terrain.height[i]) * wt; wg += wt;
        if (v) { price += v.price * wt; lv += v.lv * wt; w += wt; }
      }
      return w > 0 ? { price: price / w, lv: lv / w, ground: ground / wg } : null;
    };
    for (let r = step >> 1; r < rows; r += step) for (let c = step >> 1; c < cols; c += step) {
      const i = r * cols + c, k = cellArea[i], v = valueAt(i);
      if (!v) continue;
      for (let sr = 0; sr < split; sr++) for (let sc = 0; sc < split; sc++) {
        const fc = c + (sc + 0.5) / split, fr = r + (sr + 0.5) / split;
        const { price, lv, ground } = split > 1 ? blend(fc, fr)! : { ...v, ground: Math.max(0, terrain.height[i]) };
        const at = { x: (fc / cols - 0.5) * W, z: (fr / rows - 0.5) * D, base: ground * up, dong: k, cell: i };
        const color = earth ? tone(ground) : null;
        const tall = (earth ? LOW : PILLAR) * (split > 1 ? SEOUL_CELL / scale : 1);
        const hl = (lv / scaleTop) * tall, hb = ((price - lv) / scaleTop) * tall;
        if (columns === "plates") {
          // A plate every PILLAR / PLATES, a third as thick as that: ground-coloured up to 살기, gold above
          const every = tall / PLATES;
          for (let n = 0; n * every < hl + hb; n++) {
            const mine = (n + 0.5) * every <= hl;
            (mine ? live : buy).push({ ...at, h: every * 0.35, lift: n * every, color: mine ? color : brass });
          }
        } else {
          live.push({ ...at, h: hl, lift: 0, color });
          if (hb > 0.001) buy.push({ ...at, h: hb, lift: hl + gap, color: earth ? brass : null });
        }
      }
    }
    const geometry = (items: Item[]) => {
      const g = new THREE.BoxGeometry(1, 1, 1);
      g.translate(0, 0.5, 0);
      g.setAttribute("h", new THREE.InstancedBufferAttribute(Float32Array.from(items.map((p) => p.h)), 1));
      g.setAttribute("lift", new THREE.InstancedBufferAttribute(Float32Array.from(items.map((p) => p.lift)), 1));
      return g;
    };
    return { live, buy, width: (width * step * scale) / split, liveGeo: geometry(live), buyGeo: geometry(buy) };
  }, [columns, cols, rows, cellArea, byArea, isWater, cells, homes, top, model, W, D, scale, terrain, up, palette]);
  useEffect(() => () => { fine?.liveGeo.dispose(); fine?.buyGeo.dispose(); }, [fine]);
  // For clicks: how high the pillar on each grid point reaches, fully open (0 = none)
  const pillarTop = useMemo(() => {
    if (!fine) return null;
    const top = new Float32Array(cols * rows), base = new Float32Array(cols * rows);
    for (const p of [...fine.live, ...fine.buy]) { top[p.cell] = Math.max(top[p.cell], p.lift + p.h); base[p.cell] = p.base; }
    return { top, base };
  }, [fine, cols, rows]);
  // Place the pillars (once per style), and colour them: with a 동 picked, the others fade back.
  useEffect(() => {
    if (!fine) return;
    const dummy = new THREE.Object3D(), bg = new THREE.Color(palette.bg), c = new THREE.Color();
    const put = (mesh: THREE.InstancedMesh | null, items: typeof fine.live, color: THREE.Color) => {
      if (!mesh) return;
      items.forEach((p, n) => {
        dummy.position.set(p.x, p.base, p.z); dummy.scale.set(fine.width, 1, fine.width); dummy.updateMatrix();
        mesh.setMatrixAt(n, dummy.matrix);
        // A picked 동: its own pillars step back (its tower of parts stands there), the rest fade. A line: what it misses fades.
        const fade = picked == null && onRoute && !onRoute.has(p.dong) ? 0.75 : 0; // (a picked 동: the whole map goes see-through, below)
        mesh.setColorAt(n, c.copy(p.color ?? color).lerp(bg, fade));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };
    put(liveInst.current, fine.live, new THREE.Color(palette.live));
    put(buyInst.current, fine.buy, new THREE.Color(palette.buy));
  }, [fine, palette, picked, onRoute]);

  // ---- The ground: Ground.tsx; the satellite photo, when it is on, needs the grid it was made for ----
  const photo = useMemo(() => (groundMap ? { ...groundMap, cols, rows } : null), [groundMap, cols, rows]);

  // ---- The 동 taken apart where they stand: the picked one, or every 동 on a drawn line ----------
  const chosen = useMemo(() => {
    if (picked != null) return byArea.has(picked) ? [picked] : [];
    return route ? [...new Set(route.runs.map((r) => r.dong))].filter((k) => byArea.has(k) && areas[k]) : [];
  }, [picked, route, byArea, areas]);
  const mine = chosen.length === 1 ? byArea.get(chosen[0]) ?? null : null; // one 동: the full labels
  const towers = useMemo(() => {
    if (!chosen.length) return null;
    const one = chosen.length === 1;
    const list = chosen.map((k) => {
      const d = byArea.get(k)!;
      const parts: Piece[] = [{ label: "기본 땅값", value: model.base, tone: "live" }];
      model.features.forEach((f, j) => { if (f.side === "live") parts.push({ label: f.label, value: d.parts[j], tone: "live" }); });
      model.features.forEach((f, j) => { if (f.side === "buy") parts.push({ label: f.label, value: d.parts[j], tone: "buy" }); });
      parts.push({ label: "보이지 않는 몫", value: d.other, tone: "other" });
      // Each part starts where the one before ended (a part below 0 steps back down). 사기 parts sit one GAP higher.
      let sum = 0, high = d.actual;
      const laid = parts.map((p) => {
        const from = Math.min(sum, sum + p.value), to = Math.max(sum, sum + p.value);
        sum += p.value; high = Math.max(high, sum);
        return { ...p, from, to, lift: p.tone === "live" ? 0 : 1 };
      });
      const { across, centre } = shapeOf(k);
      // One 동: PIECE across. Several: no wider than their own 동, so neighbours do not run into each other.
      const width = one ? PIECE : Math.min(PIECE, across * 0.8);
      return { dong: k, d, laid, high, base: baseOf[k], across, centre, width, piece: prism(shapeOf(k, PIECE).shape) };
    });
    // The box they stand in, for the view, and the way the line runs (first 동 to last)
    const xs = list.map((t) => t.centre[0]), zs = list.map((t) => t.centre[1]);
    const first = list[0].centre, last = list[list.length - 1].centre;
    const run = Math.hypot(last[0] - first[0], last[1] - first[1]);
    const dx = Math.max(...xs) - Math.min(...xs), dz = Math.max(...zs) - Math.min(...zs);
    const dir: [number, number] = run > 0.5 ? [(last[0] - first[0]) / run, (last[1] - first[1]) / run] : dx > dz ? [1, 0] : [0, 1];
    const width = Math.max(...list.map((t) => t.across));
    const box = {
      x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2,
      span: Math.max(dx, dz) + width,
      long: Math.max(...list.map((t) => Math.abs((t.centre[0] - first[0]) * dir[0] + (t.centre[1] - first[1]) * dir[1]))) + width, // along the line
      dir,
      base: Math.max(...list.map((t) => t.base)),
      parts: Math.max(...list.map((t) => t.laid.length)),
    };
    // All on one scale, so the towers compare. Several: the towers made smaller as a whole (height, float, gaps),
    // to about half the row's length, so the row fills the wide screen and every tower fits.
    const f = one ? 1 : Math.min(1, (box.long * 0.55) / (FLOAT + SHOW + GAP + box.parts * SPLIT));
    const show = SHOW * f, float = FLOAT * f, split = SPLIT * f;
    const unit = show / Math.max(...list.map((t) => t.high));
    // Every part of every tower in one list (one mesh each)
    const all = list.flatMap((t, j) => t.laid.map((p, i) => ({ t, j, p, i })));
    return { list, unit, show, float, split, box, all };
  }, [chosen, model, areas, W, D, baseOf]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => towers?.list.forEach((t) => t.piece.dispose()), [towers]);
  // Their borders, lying on the ground: still there when the rest of the map goes see-through
  const outline = useMemo(() => {
    if (!chosen.length) return null;
    const rings = chosen.map((k) => {
      const points = (areas[k].ring as [number, number][]).map(([lon, lat]) => {
        const [x, z] = toWorld(lon, lat);
        const c = Math.min(cols - 1, Math.max(0, Math.floor((x / W + 0.5) * cols))), r = Math.min(rows - 1, Math.max(0, Math.floor((z / D + 0.5) * rows)));
        return new THREE.Vector3(x, Math.max(0, terrain.height[r * cols + c]) * up + 0.08, z);
      });
      return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, true, "centripetal"), points.length * 2, chosen.length === 1 ? 0.07 : 0.04, 5, true);
    });
    const merged = mergeGeometries(rings);
    rings.forEach((g) => g.dispose());
    return merged;
  }, [chosen, areas, W, D, cols, rows, terrain, up]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => outline?.dispose(), [outline]);

  // ---- Motion -------------------------------------------------------------------------
  const open = useRef(0); // eased spread: no overshoot, so fully open is the real ratio
  const apart = useRef(0); // 0 = the pieces sit in their 동, 1 = they stand in the waterfall
  const glide = useRef(0); // frames left to move the view after a pick (after that, the hands and mouse own the view)
  const rang = useRef<boolean[]>([]); // which parts of the tower have made their sound
  // The iPad's pose when the pick or line came: from then on, its fingers move, size and tilt the view from there
  const focusFrom = useRef<Pose | null>(null);
  const many = useRef(1);
  const lastPose = useRef<Pose | null>(null);
  // Only a new pick or line counts (not the prices being worked out again, which also makes new towers)
  const chosenKey = towers ? towers.list.map((t) => t.dong).join(",") : "";
  useEffect(() => { apart.current = 0; glide.current = 150; rang.current = []; focusFrom.current = pose?.current ? { ...pose.current } : null; }, [chosenKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const wide = useRef(false); // is the waterfall out? (a 동 picked and the hands open)
  const blockMesh = useRef<THREE.Mesh>(null), buyBlockMesh = useRef<THREE.Mesh>(null), blockLines = useRef<THREE.LineSegments>(null);
  const openUniform = useMemo(() => ({ value: 0 }), []);
  // Matte, like the ground, so the price reads as part of the same model
  const blockMaterial = useMemo(() => { const m = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, roughness: 0.8 }); growFromBase(m, openUniform); return m; }, [openUniform]);
  // 사기 as glass: see-through, so the solid 살기 and the ground show through what the price adds on top
  const buyBlockMaterial = useMemo(() => { const m = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, roughness: 0.3 }); growFromBase(m, openUniform); return m; }, [openUniform]);
  const buyPillarMaterial = useMemo(() => { const m = new THREE.MeshStandardMaterial({ transparent: true, roughness: 0.3 }); growPillar(m, openUniform); return m; }, [openUniform]);
  useEffect(() => {
    for (const m of [buyBlockMaterial, buyPillarMaterial]) {
      m.depthWrite = buyLook === "solid";
      m.roughness = buyLook === "solid" ? 0.9 : 0.3; // solid: matte, like the ground
      m.emissive.set(buyLook === "glass" ? palette.buy : "#000"); m.emissiveIntensity = 0.35;
      m.needsUpdate = true;
    }
  }, [buyLook, buyBlockMaterial, buyPillarMaterial, palette]);
  useEffect(() => () => { buyBlockMaterial.dispose(); buyPillarMaterial.dispose(); }, [buyBlockMaterial, buyPillarMaterial]);
  const lineMaterial = useMemo(() => { const m = new THREE.LineBasicMaterial({ transparent: true }); growFromBase(m, openUniform); return m; }, [openUniform]);
  const pillarMaterial = useMemo(() => { const m = new THREE.MeshStandardMaterial({ transparent: true, roughness: 0.95 }); growPillar(m, openUniform); return m; }, [openUniform]);
  useEffect(() => () => pillarMaterial.dispose(), [pillarMaterial]);
  const liveInst = useRef<THREE.InstancedMesh>(null), buyInst = useRef<THREE.InstancedMesh>(null);
  useEffect(() => () => { blockMaterial.dispose(); lineMaterial.dispose(); }, [blockMaterial, lineMaterial]);
  useEffect(() => { lineMaterial.color.set(palette.ink); }, [lineMaterial, palette]);
  const pieceMeshes = useRef<(THREE.Mesh | null)[]>([]);
  const [labelsOn, setLabelsOn] = useState(false);
  const wantTarget = useMemo(() => new THREE.Vector3(), []);

  const dim = useMemo(() => ({ value: 1 }), []); // 1 = the map as it is, DIM = see-through while a 동 is taken apart
  // A thin line from each 동 up to its tower: where the parts were taken from
  const stem = useMemo(() => new THREE.BufferGeometry().setFromPoints((towers?.list ?? []).flatMap(() => [new THREE.Vector3(), new THREE.Vector3()])), [towers]);
  useEffect(() => () => stem.dispose(), [stem]);

  useFrame(({ clock }) => {
    open.current += (spread - open.current) * 0.08;
    apart.current += ((towers ? 1 : 0) - apart.current) * 0.05;
    const e = Math.max(0.002, open.current);
    // Closed: no blocks at all, only the ground. Opening: they fade in as they rise.
    const shown = open.current > 0.01, fade = smooth(open.current / 0.12);
    openUniform.value = e;
    // 동 taken apart: the rest of the map (pillars and ground) goes see-through, so only they stand out
    // (hands closed: no towers yet, so the ground stays half there, to see where they are)
    dim.value += ((towers ? (open.current > 0.1 ? DIM : 0.6) : 1) - dim.value) * 0.06;
    many.current += ((towers && towers.list.length > 1 ? MANY : 1) - many.current) * 0.06;
    const d = dim.value * many.current, see = (buyLook === "glass" ? 0.4 : 1) * d; // the ground keeps dim.value
    blockMaterial.opacity = fade * d; lineMaterial.opacity = 0.2 * fade * d; pillarMaterial.opacity = fade * d;
    buyBlockMaterial.opacity = see * fade; buyPillarMaterial.opacity = see * fade;
    const solid = d > 0.97; // see-through pillars must not hide the tower behind them
    pillarMaterial.depthWrite = blockMaterial.depthWrite = solid;
    buyPillarMaterial.depthWrite = buyBlockMaterial.depthWrite = solid && buyLook === "solid";
    for (const m of [liveInst.current, buyInst.current]) if (m) m.visible = shown;
    for (const m of [blockMesh.current, buyBlockMesh.current]) if (m) {
      m.visible = shown;
      m.raycast = shown ? THREE.Mesh.prototype.raycast : () => {}; // closed: clicks go to the ground
    }
    if (blockLines.current) blockLines.current.visible = shown;

    if (towers) {
      const inMap = HEIGHT / top, inShow = towers.unit, pos = stem.attributes.position as THREE.BufferAttribute;
      towers.all.forEach(({ t, j, p, i }, k) => {
        const m = pieceMeshes.current[k];
        if (!m) return;
        const go = smooth(apart.current * 1.6 - i * 0.04 - j * 0.03); // one after another, tower after tower
        // From the 동's own block to a slim tower floating above the same spot: taller, each part apart from the next
        const unit = inMap + (inShow - inMap) * go, wide = (t.across + (t.width - t.across) * go) / PIECE;
        m.position.set(t.centre[0], t.base + (towers.float * go + p.from * unit + p.lift * GAP + i * towers.split * go) * e, t.centre[1]);
        m.scale.set(wide, Math.max(0.002, (p.to - p.from) * unit * e), wide);
        m.visible = shown;
        // 보이지 않는 몫 is only drawn in lines, as if the counting could not fill it, and it flickers faintly
        if (p.tone === "other" && p.value >= 0) (m.material as THREE.Material).opacity = 0.55 + 0.4 * (0.5 + 0.5 * Math.sin(clock.elapsedTime * 2.2));
        // Each part of the first tower, as it lifts off, one note higher than the last (sound.ts)
        if (j === 0 && shown && go > 0.5 && !rang.current[i]) {
          rang.current[i] = true;
          sound.part(p.tone, i);
        }
      });
      towers.list.forEach((t, j) => {
        pos.setXYZ(j * 2, t.centre[0], t.base, t.centre[1]);
        pos.setXYZ(j * 2 + 1, t.centre[0], t.base + towers.float * smooth(apart.current * 1.6) * e, t.centre[1]);
      });
      pos.needsUpdate = true;
    }
    const on = !!towers && apart.current > 0.85 && spread > 0.3 && Math.abs(spread - open.current) < 0.05; // once the towers stand
    if (on !== labelsOn) setLabelsOn(on);

    const near = !!towers && open.current > 0.15;
    if (near !== wide.current) { wide.current = near; glide.current = 150; }
    // After a pick or a line, the view moves in until what was chosen fills the screen. Hands closed: from above,
    // onto their borders on the ground. Hands open: a little from the side, so the towers stand up. Nothing: back out.
    // With an iPad (pose): every frame, the view eases to the iPad's pose, so the two always match; a pick or a line
    // moves in on it, still turned the way the iPad is. Without one (on a computer): a glide after each change only.
    const p = pose?.current ?? null;
    if (orbit && (p || glide.current > 0)) {
      if (!p) glide.current--;
      const cam = camera as THREE.PerspectiveCamera;
      const half = Math.tan((cam.fov * Math.PI) / 360), aspect = cam.aspect; // the screen's own shape: 3.2 times wider than high, less when made taller
      const view = new THREE.Spherical().setFromVector3(camera.position.clone().sub(orbit.target));
      let dist = 27, phi = 0.95, theta = p ? p.turn : view.theta;
      const right = () => new THREE.Vector3(Math.cos(theta), 0, -Math.sin(theta)), ahead = () => new THREE.Vector3(-Math.sin(theta), 0, -Math.cos(theta));
      if (towers) {
        const b = towers.box, one = towers.list.length === 1;
        const tall = near ? (towers.float + towers.show + GAP + b.parts * towers.split) * Math.max(0.4, spread) : 0;
        if (one) {
          // the tower and its words above it (the sums and the name), a little above the middle: the formula line covers the top
          const all = tall + (near ? 4 * Math.max(0.4, spread) : 0);
          wantTarget.set(b.x, b.base + all * 0.6, b.z);
          dist = near ? Math.max(5, b.span * 1.1, (all * 0.45) / half) : Math.max(3.5, b.span * 1.5);
          phi = near ? 1.2 : 0.75;
        } else {
          // Several: look at the line from the side, so the towers stand in a row across the screen, left of the
          // section panel (the row fills about 60% of the width). With an iPad, the iPad turns its map that way.
          if (!p) {
            const a = Math.atan2(-b.dir[1], b.dir[0]), wrap = (r: number) => Math.atan2(Math.sin(r), Math.cos(r));
            theta = Math.abs(wrap(a - view.theta)) < Math.PI / 2 ? a : a + Math.PI;
          }
          // (hands closed: from higher up, which sees less across, so further back)
          dist = Math.max(4, (b.long / (2 * half * aspect * 0.6)) * (near ? 1 : 1.7), near ? (tall * 1.05) / half : 0);
          phi = near ? 1.15 : 0.8;
          wantTarget.set(b.x, b.base + tall * 0.62, b.z).add(right().multiplyScalar(0.17 * 2 * dist * half * aspect));
        }
        // The iPad's fingers still work: since the pick, pinching brings it closer, three fingers slide it, two tilt it
        if (p) {
          // a sudden jump (the iPad reloaded, so its map starts over): start again from where it is now
          const was = lastPose.current;
          if (!focusFrom.current || (was && (Math.abs(Math.log(p.size / was.size)) > 0.4 || Math.abs(p.turn - was.turn) > 0.8))) focusFrom.current = { ...p };
          const from = focusFrom.current;
          const size = Math.max(0.2, p.size);
          dist /= Math.max(0.2, size / Math.max(0.2, from.size));
          phi = Math.min(1.45, Math.max(0.3, phi + ((p.tilt - from.tilt) * (1.42 - PHI0)) / 1.1));
          wantTarget.add(right().multiplyScalar((-(p.x - from.x) * WIDTH) / size)).add(ahead().multiplyScalar(((p.y - from.y) * WIDTH) / size));
        }
      } else if (p) {
        // The iPad's pose, as it is: flat on the iPad = straight from above (a hair off, so north stays up), leaning
        // back = from the side by the same angle, turned and sized the same. At size 1 all of the city fits the screen,
        // as it fits the iPad. Its move slides the map the same way (as shares of the map's longer side, WIDTH here).
        const size = Math.max(0.2, p.size);
        dist = (Math.max(D / (2 * half), W / (2 * half * aspect)) * 1.08) / size;
        phi = Math.min(1.45, Math.max(0.02, p.tilt));
        wantTarget.set(0, 2, 0).add(right().multiplyScalar((-p.x * WIDTH) / size)).add(ahead().multiplyScalar((p.y * WIDTH) / size));
      } else wantTarget.set(0, 2, 0);
      lastPose.current = p ? { ...p } : null;
      const k = p ? 0.1 : 0.06;
      const step = wantTarget.clone().sub(orbit.target).multiplyScalar(k);
      orbit.target.add(step);
      view.radius += (dist - view.radius) * k;
      view.phi += (phi - view.phi) * k;
      view.theta += Math.atan2(Math.sin(theta - view.theta), Math.cos(theta - view.theta)) * k;
      camera.position.copy(orbit.target).add(new THREE.Vector3().setFromSpherical(view));
      orbit.update();
    }

    // Sound (sound.ts): the height of the pillars, and how the view moves (how far, which way it is turned)
    sound.height(open.current);
    if (orbit) { const v = camera.position.clone().sub(orbit.target); sound.view(v.length(), Math.atan2(v.x, v.z)); }
  });

  // ---- Picking: a click on a block or on the ground picks that 동 ------------------------
  const areaAt = (point: THREE.Vector3) => {
    const col = Math.floor((point.x / W + 0.5) * cols), row = Math.floor((point.z / D + 0.5) * rows);
    if (col < 0 || row < 0 || col >= cols || row >= rows) return null;
    const k = cellArea[row * cols + col];
    return k >= 0 && byArea.has(k) ? k : null;
  };
  const hitArea = (hit: THREE.Intersection) => {
    if (hit.object === blockMesh.current && hit.face) return (blocks.live.attributes.dong as THREE.BufferAttribute).getX(hit.face.a);
    if (hit.object === buyBlockMesh.current && hit.face) return (blocks.buy.attributes.dong as THREE.BufferAttribute).getX(hit.face.a);
    return areaAt(hit.point);
  };
  // The pillars are drawn by the shader (not where three.js thinks they are), so a click walks along its ray
  // until it is inside a pillar (that pillar's 동) or under the ground (then the ground's 동).
  const along = (ray: THREE.Ray) => {
    if (!pillarTop || open.current < 0.02) return null;
    const e = open.current, p = new THREE.Vector3();
    for (let s = 0; s < 300; s += 0.05) {
      ray.at(s, p);
      if (p.y < -1) break;
      const c = Math.floor((p.x / W + 0.5) * cols), r = Math.floor((p.z / D + 0.5) * rows);
      if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
      const i = r * cols + c;
      if (pillarTop.top[i] > 0 && p.y >= pillarTop.base[i] && p.y <= pillarTop.base[i] + pillarTop.top[i] * e) return byArea.has(cellArea[i]) ? cellArea[i] : null;
      if (p.y < Math.max(0, terrain.height[i]) * up) return null;
    }
    return null;
  };
  const click = (e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onPick(along(e.ray) ?? hitArea(e)); };
  const groundMesh = useRef<THREE.Mesh>(null);
  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  useEffect(() => {
    if (!control) return;
    const under = (x: number, y: number) => {
      raycaster.setFromCamera(new THREE.Vector2(x * 2 - 1, 1 - y * 2), camera);
      const inPillar = along(raycaster.ray);
      if (inPillar != null) return inPillar;
      const hit = raycaster.intersectObjects([blockMesh.current, buyBlockMesh.current, groundMesh.current].filter((m): m is THREE.Mesh => !!m), false)[0];
      return hit ? hitArea(hit) : null;
    };
    const target = () => orbit?.target ?? new THREE.Vector3();
    control.current = {
      orbit: (turn, tilt) => {
        const t = target(), view = new THREE.Spherical().setFromVector3(camera.position.clone().sub(t));
        view.theta += turn;
        view.phi = Math.min(1.45, Math.max(0.12, view.phi + tilt));
        camera.position.copy(new THREE.Vector3().setFromSpherical(view).add(t));
        orbit?.update();
      },
      zoom: (factor) => {
        const t = target(), offset = camera.position.clone().sub(t);
        camera.position.copy(offset.setLength(Math.min(160, Math.max(8, offset.length() / factor))).add(t));
        orbit?.update();
      },
      dongAt: under,
      pickAt: (x, y) => onPick(under(x, y)),
      // Move the map with the fingers: the point looked at slides along the ground, against the camera's right and forward
      pan: (dx, dy) => {
        const t = target(), far = camera.position.distanceTo(t);
        const right = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0).setY(0).normalize();
        const forward = new THREE.Vector3(0, 1, 0).cross(right).normalize();
        const step = right.multiplyScalar(-dx * far).add(forward.multiplyScalar(dy * far));
        t.add(step); camera.position.add(step);
        orbit?.update();
      },
    };
  });

  // Like the formula line, the amounts fill up as the hands open: at half open, every block and number is half.
  const fill = Math.min(1, Math.max(0, spread));
  const sign = (v: number) => (v >= 0 ? `+${money(v * fill)}` : `−${money(-v * fill)}`);
  const amount = (v: number) => money(v * fill);
  const toneColor = (p: Piece) => (p.tone === "live" ? palette.live : palette.buy);
  // One tower: each part's name and amount to its right (pushed up when they would overlap),
  // 살기 값 and 사기 값 to its left, the 동's name on top. Several: each its name and 사기 값 on top.
  const o = Math.max(0.002, spread);
  const topOf = (t: NonNullable<typeof towers>["list"][number]) => t.base + (towers!.float + t.high * towers!.unit + GAP + t.laid.length * towers!.split) * o;
  const small = towers ? Math.min(0.75, Math.max(0.25, towers.box.long * 0.045)) : 0; // several: tags sized to the row
  // One tower: the 살기 parts' names to its left, the 사기 parts' to its right, each beside its part (pushed up only
  // when two would overlap), so the words stay as tall as the tower; 살기 값 and 사기 값 on top of their column,
  // the 동's name above everything.
  const towerLabels = (() => {
    if (!towers || !mine) return null;
    const t = towers.list[0], unit = towers.unit, n = t.laid.length; // where the tower ends up
    const at = (p: (typeof t.laid)[number], i: number, h: number) => t.base + (FLOAT + h * unit + p.lift * GAP + i * SPLIT) * o;
    const column = (left: boolean) => {
      let last = -Infinity;
      return t.laid.flatMap((p, i) => {
        if ((p.tone === "live") !== left) return [];
        const y = Math.max(at(p, i, (p.from + p.to) / 2), last + LABEL * 1.15);
        last = y;
        return [{ p, i, y, left }];
      });
    };
    const live = column(true), buy = column(false);
    const end = (c: typeof live) => (c.length ? c[c.length - 1].y : -Infinity);
    const sumAt = Math.max(end(live), end(buy)) + LABEL * 1.15 + 1.4; // both sums on one line, above both columns
    const side = Math.max(PIECE * 0.75, areaName(t.dong).length * 0.85 + 0.8); // half the name's width, and a gap
    return { parts: [...live, ...buy], live: sumAt, buy: sumAt, side };
  })();
  const [cx, cz] = towers?.list[0].centre ?? [0, 0];
  // The twin's tower: on its own 동, where that 동 really is, on the same scale as the picked tower, as the hands open
  const twinTower = (() => {
    const d = twin != null && mine && towers ? byArea.get(twin) : undefined;
    if (!d || !towers) return null;
    const base = baseOf[d.dong] + FLOAT * o, live = d.live * towers.unit * o, buy = d.buy * towers.unit * o, gap = buy > 0.01 ? GAP * o : 0;
    const [x, z] = shapeOf(d.dong).centre;
    return { dong: d.dong, actual: d.actual, x, z, base, live, buy, gap, top: base + live + gap + buy };
  })();

  return (
    <>
      <ambientLight intensity={0.8} />
      {/* Low light from the north-west, like on a relief map: the mountains read by their shadows */}
      <directionalLight position={[-20, 14, -8]} intensity={1.8} />
      <directionalLight position={[10, 25, 20]} intensity={0.5} />

      {/* 1. The real ground */}
      <Ground bounds={terrain.bounds} areas={areas} width={WIDTH} palette={palette} groundMap={photo} onClick={click} meshRef={groundMesh} waterBelow={waterBelow} rivers={rivers} dim={dim} />

      {/* The drawn line, always on top so the pillars do not hide it */}
      {routeTube && (
        <mesh geometry={routeTube} renderOrder={8} raycast={() => null}>
          <meshBasicMaterial color={palette.mark} depthTest={false} transparent opacity={0.95} />
        </mesh>
      )}

      {/* 2 + 3. 살기 blocks and 사기 blocks */}
      {fine ? (
        <>
          <instancedMesh key={`l-${columns}`} ref={liveInst} args={[fine.liveGeo, pillarMaterial, fine.live.length]} raycast={() => null} visible={false} />
          <instancedMesh key={`b-${columns}`} ref={buyInst} args={[fine.buyGeo, buyPillarMaterial, fine.buy.length]} raycast={() => null} visible={false} />
        </>
      ) : (
        <>
          <mesh ref={blockMesh} geometry={blocks.live} material={blockMaterial} onClick={click} visible={false} />
          <mesh ref={buyBlockMesh} geometry={blocks.buy} material={buyBlockMaterial} onClick={click} visible={false} />
          <lineSegments ref={blockLines} geometry={blocks.lines} material={lineMaterial} raycast={() => null} visible={false} />
        </>
      )}

      {/* The picked 동 (or every 동 on the line), in pieces */}
      {towers && towers.all.map(({ t, p, i }, k) => (
        // drawn after the see-through map (renderOrder), so nothing faint is laid over the towers: they stay solid
        <mesh key={`${t.dong}-${i}`} ref={(m) => { pieceMeshes.current[k] = m; }} geometry={t.piece} renderOrder={9} onClick={(e) => e.stopPropagation()}>
          {p.value < 0 ? (
            // A part that makes this 동 cheaper: an empty box going down
            <meshBasicMaterial color={palette.ink} wireframe transparent opacity={0.5} />
          ) : p.tone === "other" ? (
            // 보이지 않는 몫: a box of lines only, in the 사기 colour, never filled in
            <meshBasicMaterial color={palette.buy} wireframe transparent opacity={0.9} />
          ) : (
            <meshLambertMaterial color={toneColor(p)} transparent />
          )}
        </mesh>
      ))}
      {towers && <lineSegments geometry={stem} raycast={() => null}><lineBasicMaterial color={palette.mark} /></lineSegments>}
      {towers && outline && (
        <mesh geometry={outline} renderOrder={8} raycast={() => null}>
          <meshBasicMaterial color={palette.mark} depthTest={false} transparent opacity={0.9} />
        </mesh>
      )}
      {/* The labels turn with the view, so they always stand beside the tower: parts on the right, sums on the left */}
      {labelsOn && towerLabels && mine && (
        <Billboard position={[cx, 0, cz]} lockX lockZ>
          {towerLabels.parts.map(({ p, i, y, left }) => (
            <Tag key={i} lines={[`${tr(lang, p.label)} ${i === 0 ? amount(p.value) : sign(p.value)}`]} position={[left ? -PIECE * 0.75 : PIECE * 0.75, y, 0]} size={LABEL}
              color={toneColor(p)} anchor={left ? [1, 0.5] : [0, 0.5]} />
          ))}
          {/* One line above both columns: 살기 값 · the 동's name · 사기 값 (the sums move out to leave the name room) */}
          <Tag lines={[areaName(mine.dong)]} position={[0, towerLabels.live, 0]} size={1.6} color={palette.mark} />
          <Tag lines={[`${tr(lang, "살기 값")} ${amount(mine.live)}`]} position={[-towerLabels.side, towerLabels.live, 0]} size={1.3} color={palette.live} anchor={[1, 0.5]} />
          <Tag lines={[`${tr(lang, "사기 값")} ${amount(mine.buy)}`]} position={[towerLabels.side, towerLabels.buy, 0]} size={1.3} color={palette.buy} anchor={[0, 0.5]} />
        </Billboard>
      )}
      {/* The twin: a slim tower standing on its own 동, a little see-through, so the picked tower stays the main one */}
      {labelsOn && twinTower && (
        <group position={[twinTower.x, 0, twinTower.z]}>
          <mesh position={[0, twinTower.base + twinTower.live / 2, 0]} scale={[TWIN_W, Math.max(0.002, twinTower.live), TWIN_W]} renderOrder={9}>
            <boxGeometry />
            <meshLambertMaterial color={palette.live} transparent opacity={0.7} />
          </mesh>
          {twinTower.buy > 0.01 && (
            <mesh position={[0, twinTower.base + twinTower.live + twinTower.gap + twinTower.buy / 2, 0]} scale={[TWIN_W, twinTower.buy, TWIN_W]} renderOrder={9}>
              <boxGeometry />
              <meshLambertMaterial color={palette.buy} transparent opacity={0.7} />
            </mesh>
          )}
          <Tag lines={[`${tr(lang, "쌍둥이")} · ${areaName(twinTower.dong)}`, `${tr(lang, "실거래가")} ${amount(twinTower.actual)}`]}
            position={[0, twinTower.top + 1.2, 0]} size={0.72} color={palette.mark} />
        </group>
      )}
      {/* Several towers: each its name and 사기 값 on top */}
      {/* (every other one a little higher, so neighbours' tags do not cover each other) */}
      {labelsOn && towers && !mine && towers.list.map((t, j) => (
        <Tag key={t.dong} lines={[areaName(t.dong), `${tr(lang, "사기")} ${amount(t.d.buy)}`]} position={[t.centre[0], topOf(t) + small * (1.4 + (j % 2) * 2.3), t.centre[1]]}
          size={small} color={palette.buy} />
      ))}

      <OrbitControls makeDefault target={[0, 2, 0]} />
    </>
  );
}

// A small name tag of one or more lines, always facing the camera.
// anchor: which point of the tag sits at `position` ([0, 0.5] = its left edge, [1, 0.5] = its right edge)
function Tag({ lines, position, size = 0.6, color = "#fff", anchor = [0.5, 0.5] }: { lines: string[]; position: [number, number, number]; size?: number; color?: string; anchor?: [number, number] }) {
  const { texture, aspect } = useMemo(() => {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d")!;
    const font = "600 44px system-ui, sans-serif";
    ctx.font = font;
    canvas.width = Math.ceil(Math.max(...lines.map((l) => ctx.measureText(l).width))) + 36;
    canvas.height = 56 * lines.length + 16;
    ctx.font = font;
    ctx.fillStyle = "rgba(0,0,0,0.6)";
    ctx.beginPath(); ctx.roundRect(0, 0, canvas.width, canvas.height, 14); ctx.fill();
    ctx.fillStyle = color; ctx.textBaseline = "middle";
    lines.forEach((l, j) => ctx.fillText(l, 18, 8 + 56 * j + 30));
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return { texture: tex, aspect: canvas.width / canvas.height };
  }, [lines.join("\n"), color]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => texture.dispose(), [texture]);
  const h = size * lines.length;
  return (
    <sprite position={position} scale={[h * aspect, h, 1]} center={anchor} renderOrder={10}>
      <spriteMaterial map={texture} depthTest={false} transparent />
    </sprite>
  );
}
