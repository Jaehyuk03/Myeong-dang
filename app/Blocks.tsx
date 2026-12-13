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
import type { Route } from "./Touch";
import { sound } from "./sound";

// 블록 (해결안): the price of every 동 as a stacked bar standing on the map.
//
//   hands together → the blocks lie flat on the ground: the three layers overlap
//   hands apart    → each 동 raises a 살기 block (below) and a 사기 block (above), a little apart.
//                    Block height = money, on one scale for the whole city, so fully open shows the real ratio.
//   a picked 동    → its column comes apart where it stands, into a tower of its parts, each on the one before:
//                    기본 땅값 + the 살기 parts = 살기 값, then the 사기 parts + 설명 안 되는 몫 = 사기 값. The map stays in place.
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
const DIM = 0.1; // how much of the rest of the map still shows while a 동 is taken apart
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

const smooth = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

export function Blocks({ terrain, isWater, cellArea, areas, model, money, spread, onSpread, palette, picked, onPick, groundMap, areaName, control, columns = "dense", buyLook = "solid", cells, waterBelow, rivers, route }: {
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
  waterBelow?: number; // for the ground's water (see Ground.tsx)
  rivers?: { mask: Uint8Array; cols: number; rows: number } | null; // more water for the ground (see Ground.tsx)
  route?: Route | null; // a line drawn on the iPad: drawn on the ground, its areas lit, the rest faded back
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
    const [live, buy] = parts.map((list) => mergeGeometries(list) ?? new THREE.BufferGeometry());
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
    const gap = columns === "pins" || columns === "hair" ? 0.06 : 0.12;
    for (let r = step >> 1; r < rows; r += step) for (let c = step >> 1; c < cols; c += step) {
      const i = r * cols + c, k = cellArea[i], d = k >= 0 ? byArea.get(k) : undefined;
      if (!d || isWater[i]) continue;
      const price = cell === "both" && cells?.price[i] ? cells.price[i] : d.actual;
      const own = cell !== "none" && cells ? cells.live[i] : d.live;
      const lv = Math.min(Math.max(0, own), price); // 살기 can't be more than the price (as in price.ts)
      const at = { x: ((c + 0.5) / cols - 0.5) * W, z: ((r + 0.5) / rows - 0.5) * D, base: Math.max(0, terrain.height[i]) * up, dong: k, cell: i };
      const color = earth ? tone(terrain.height[i]) : null;
      const tall = earth ? LOW : PILLAR;
      const hl = (lv / top) * tall, hb = ((price - lv) / top) * tall;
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
    const geometry = (items: Item[]) => {
      const g = new THREE.BoxGeometry(1, 1, 1);
      g.translate(0, 0.5, 0);
      g.setAttribute("h", new THREE.InstancedBufferAttribute(Float32Array.from(items.map((p) => p.h)), 1));
      g.setAttribute("lift", new THREE.InstancedBufferAttribute(Float32Array.from(items.map((p) => p.lift)), 1));
      return g;
    };
    return { live, buy, width: width * step * scale, liveGeo: geometry(live), buyGeo: geometry(buy) };
  }, [columns, cols, rows, cellArea, byArea, isWater, cells, top, W, D, scale, terrain, up, palette]);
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

  // ---- The picked 동, taken apart where it stands -------------------------------------------
  const mine = picked != null ? byArea.get(picked) ?? null : null;
  const pieces = useMemo(() => {
    if (!mine) return null;
    const list: Piece[] = [{ label: "기본 땅값", value: model.base, tone: "live" }];
    model.features.forEach((f, j) => { if (f.side === "live") list.push({ label: f.label, value: mine.parts[j], tone: "live" }); });
    model.features.forEach((f, j) => { if (f.side === "buy") list.push({ label: f.label, value: mine.parts[j], tone: "buy" }); });
    list.push({ label: "설명 안 되는 몫", value: mine.other, tone: "other" });
    // Each part starts where the one before ended (a part below 0 steps back down). 사기 parts sit one GAP higher.
    let sum = 0, high = mine.actual;
    const laid = list.map((p) => {
      const from = Math.min(sum, sum + p.value), to = Math.max(sum, sum + p.value);
      sum += p.value; high = Math.max(high, sum);
      return { ...p, from, to, lift: p.tone === "live" ? 0 : 1 };
    });
    return { laid, high, base: baseOf[mine.dong], ...shapeOf(mine.dong), piece: prism(shapeOf(mine.dong, PIECE).shape) };
  }, [mine, model, areas, W, D, baseOf]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => pieces?.piece.dispose(), [pieces]);
  // The picked 동's border, lying on the ground: still there when the rest of the map goes see-through
  const outline = useMemo(() => {
    if (picked == null || !areas[picked]) return null;
    const points = (areas[picked].ring as [number, number][]).map(([lon, lat]) => {
      const [x, z] = toWorld(lon, lat);
      const c = Math.min(cols - 1, Math.max(0, Math.floor((x / W + 0.5) * cols))), r = Math.min(rows - 1, Math.max(0, Math.floor((z / D + 0.5) * rows)));
      return new THREE.Vector3(x, Math.max(0, terrain.height[r * cols + c]) * up + 0.08, z);
    });
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, true, "centripetal"), points.length * 2, 0.07, 5, true);
  }, [picked, areas, W, D, cols, rows, terrain, up]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => outline?.dispose(), [outline]);

  // ---- Motion -------------------------------------------------------------------------
  const open = useRef(0); // eased spread: no overshoot, so fully open is the real ratio
  const apart = useRef(0); // 0 = the pieces sit in their 동, 1 = they stand in the waterfall
  const glide = useRef(0); // frames left to move the view after a pick (after that, the hands and mouse own the view)
  const rang = useRef<boolean[]>([]); // which parts of the tower have made their sound
  useEffect(() => { apart.current = 0; if (open.current > 0.15) glide.current = 150; rang.current = []; }, [picked]); // closed: the view stays where the fingers left it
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
  const stem = useMemo(() => new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), []);
  useEffect(() => () => stem.dispose(), [stem]);

  useFrame(() => {
    open.current += (spread - open.current) * 0.08;
    apart.current += ((mine ? 1 : 0) - apart.current) * 0.05;
    const e = Math.max(0.002, open.current);
    // Closed: no blocks at all, only the ground. Opening: they fade in as they rise.
    const shown = open.current > 0.01, fade = smooth(open.current / 0.12);
    openUniform.value = e;
    // A 동 taken apart: the rest of the map (pillars and ground) goes see-through, so only it stands out
    dim.value += ((mine && open.current > 0.1 ? DIM : 1) - dim.value) * 0.06;
    const see = (buyLook === "glass" ? 0.4 : 1) * dim.value, d = dim.value;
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

    if (pieces) {
      const inMap = HEIGHT / top, inShow = SHOW / pieces.high;
      pieces.laid.forEach((p, i) => {
        const m = pieceMeshes.current[i];
        if (!m) return;
        const t = smooth(apart.current * 1.6 - i * 0.04); // one after another
        // From the 동's own block to a slim tower floating above the same spot: taller, each part apart from the next
        const unit = inMap + (inShow - inMap) * t, wide = pieces.across / PIECE + (1 - pieces.across / PIECE) * t;
        m.position.set(pieces.centre[0], pieces.base + (FLOAT * t + p.from * unit + p.lift * GAP + i * SPLIT * t) * e, pieces.centre[1]);
        m.scale.set(wide, Math.max(0.002, (p.to - p.from) * unit * e), wide);
        m.visible = shown;
        // Each part, as it lifts off: wood for 살기, a coin for 사기, a little higher each time (lower for a part below 0)
        if (shown && t > 0.5 && !rang.current[i]) {
          rang.current[i] = true;
          if (p.tone === "live") sound.play("wood", { rate: p.value < 0 ? 0.7 : 0.85 + i * 0.05 });
          else sound.play("coin", { rate: p.value < 0 ? 0.75 : 0.9 + (i % 6) * 0.06 });
        }
      });
      // A thin line from the 동 up to its tower: where the parts were taken from
      const pos = stem.attributes.position as THREE.BufferAttribute, [x, z] = pieces.centre;
      pos.setXYZ(0, x, pieces.base, z); pos.setXYZ(1, x, pieces.base + FLOAT * smooth(apart.current * 1.6) * e, z);
      pos.needsUpdate = true;
    }
    const on = !!pieces && apart.current > 0.85 && spread > 0.3 && Math.abs(spread - open.current) < 0.05; // once the tower stands
    if (on !== labelsOn) setLabelsOn(on);

    const near = !!pieces && open.current > 0.15;
    if (near !== wide.current) { wide.current = near; glide.current = 150; }
    // After a pick the view moves in until the tower fills the screen, a little from the side so it stands up. And back again.
    if (orbit && glide.current > 0) {
      glide.current--;
      let dist = 27, phi = 0.95;
      if (near && pieces) {
        const tall = (FLOAT + SHOW + GAP + pieces.laid.length * SPLIT) * Math.max(0.4, spread);
        wantTarget.set(pieces.centre[0], pieces.base + tall * 0.68, pieces.centre[1]); // above its middle: the formula line covers the top of the screen
        dist = Math.max(8, (tall * 0.78) / Math.tan(((camera as THREE.PerspectiveCamera).fov * Math.PI) / 360));
        phi = 1.2;
      } else wantTarget.set(0, 2, 0);
      const step = wantTarget.clone().sub(orbit.target).multiplyScalar(0.06);
      orbit.target.add(step); camera.position.add(step);
      const view = new THREE.Spherical().setFromVector3(camera.position.clone().sub(orbit.target));
      view.radius += (dist - view.radius) * 0.06;
      view.phi += (phi - view.phi) * 0.06;
      camera.position.copy(orbit.target).add(new THREE.Vector3().setFromSpherical(view));
      orbit.update();
    }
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
  // The tower's labels: each part's name and amount to its right (pushed up when they would overlap),
  // 살기 값 and 사기 값 to its left, the 동's name on top.
  const towerLabels = (() => {
    if (!pieces || !mine) return null;
    const o = Math.max(0.002, spread), unit = SHOW / pieces.high, n = pieces.laid.length; // where the tower ends up
    const at = (p: (typeof pieces.laid)[number], i: number, h: number) => pieces.base + (FLOAT + h * unit + p.lift * GAP + i * SPLIT) * o;
    let last = -Infinity;
    const parts = pieces.laid.map((p, i) => {
      const y = Math.max(at(p, i, (p.from + p.to) / 2), last + LABEL * 1.15);
      last = y;
      return { p, i, y };
    });
    const middle = (tone: "live" | "buy") => {
      const ys = parts.filter(({ p }) => (tone === "live" ? p.tone === "live" : p.tone !== "live")).map(({ p, i }) => at(p, i, (p.from + p.to) / 2));
      return (Math.min(...ys) + Math.max(...ys)) / 2;
    };
    const live = middle("live");
    return { parts, live, buy: Math.max(middle("buy"), live + 3), top: Math.max(last, at(pieces.laid[n - 1], n - 1, pieces.high)) + 1.6 };
  })();
  const [cx, cz] = pieces?.centre ?? [0, 0];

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

      {/* The picked 동, in pieces */}
      {pieces && pieces.laid.map((p, i) => (
        <mesh key={`${picked}-${i}`} ref={(m) => { pieceMeshes.current[i] = m; }} geometry={pieces.piece} onClick={(e) => e.stopPropagation()}>
          {p.value < 0 ? (
            // A part that makes this 동 cheaper: an empty box going down
            <meshBasicMaterial color={palette.ink} wireframe transparent opacity={0.5} />
          ) : (
            <meshLambertMaterial color={toneColor(p)} transparent opacity={p.tone === "other" ? 0.55 : 1} />
          )}
        </mesh>
      ))}
      {pieces && <lineSegments geometry={stem} raycast={() => null}><lineBasicMaterial color={palette.mark} /></lineSegments>}
      {pieces && outline && (
        <mesh geometry={outline} renderOrder={8} raycast={() => null}>
          <meshBasicMaterial color={palette.mark} depthTest={false} transparent opacity={0.9} />
        </mesh>
      )}
      {/* The labels turn with the view, so they always stand beside the tower: parts on the right, sums on the left */}
      {pieces && labelsOn && towerLabels && (
        <Billboard position={[cx, 0, cz]} lockX lockZ>
          {towerLabels.parts.map(({ p, i, y }) => (
            <Tag key={i} lines={[`${p.label} ${i === 0 ? amount(p.value) : sign(p.value)}`]} position={[PIECE * 0.75, y, 0]} size={LABEL}
              color={toneColor(p)} anchor={[0, 0.5]} />
          ))}
          <Tag lines={[areaName(mine!.dong)]} position={[0, towerLabels.top, 0]} size={1.7} color={palette.mark} />
          <Tag lines={["살기 값", amount(mine!.live)]} position={[-PIECE * 0.75, towerLabels.live, 0]} size={1.3} color={palette.live} anchor={[1, 0.5]} />
          <Tag lines={["사기 값", amount(mine!.buy)]} position={[-PIECE * 0.75, towerLabels.buy, 0]} size={1.3} color={palette.buy} anchor={[1, 0.5]} />
        </Billboard>
      )}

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
