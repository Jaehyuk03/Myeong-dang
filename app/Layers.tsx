"use client";

import { OrbitControls } from "@react-three/drei";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { GapControl } from "./Gap";
import type { District } from "./modern";
import type { Palette } from "./palettes";
import type { PriceModel } from "./price";
import { tr, type Lang } from "./lang";
import { HelpMarks } from "./Help";
import { Label } from "./Scene";
import type { Terrain } from "./terrain";

// 분해도 (exploded view): the price of every 동, taken apart into sheets stacked over the city.
//
//   top    실거래가        — one column per 동: blue part = 살기 값, gold part = 사기 값
//          기타            — what the model cannot explain (part of 사기 값)
//          사기 sheets     — 일자리, 역세권, 학군, 생활: what each adds to the price, in money (gold)
//          살기 sheets     — 한강·남향 and the five 풍수 criteria: what each adds or takes away (blue)
//          기본 땅값       — what a 동 of average land and plain 사기 costs (the same everywhere)
//   bottom 현실 땅         — the real terrain (satellite photo when it is on)
//
// The parts add up exactly: 기본 + 살기 sheets = 살기 값, 사기 sheets + 기타 = 사기 값, 살기 값 + 사기 값 = 실거래가.
// Closed (spread 0) the sheets lie hidden on the ground and the columns stand on the city. Opening the hands lifts
// the sheets one after another with a springy overshoot. A sheet's colour strength = how much money that part is,
// on one scale for all sheets, so a strong factor reads strong and a weak one fades.

const WIDTH = 30; // world units across the longer side of the city
const STACK = 48; // world units from the ground to the top sheet, fully open
const FAN = 84; // world units the stack slides sideways, bottom to top, fully open
const COLUMN = 7; // world units for the highest real price
const RELIEF = 2.2; // world units for the highest ground

type Ring = [number, number][];
type Sheet = { key: string; label: string; group: "ground" | "live" | "buy" | "top"; value: (k: number) => number };

const smooth = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

export function Layers({ terrain, isWater, cellArea, areas, model, money, spread, onSpread, palette, picked, onPick, groundMap, place, areaName, control }: {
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
  place: string; // "현실 서울"
  areaName: (k: number) => string;
  control?: React.RefObject<GapControl | null>;
}) {
  const { cols, rows, bounds, height } = terrain;
  const scale = WIDTH / Math.max(cols, rows); // world units per cell
  const W = cols * scale, D = rows * scale;
  const { camera, gl } = useThree();
  // The wheel opens and closes the stack. A trackpad pinch (ctrl + wheel) still zooms.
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
  // From high up and to the side, like an axonometric drawing: every sheet shows its face.
  useEffect(() => { camera.position.set(-3, 92, 56); camera.lookAt(0, STACK * 0.5, 0); }, [camera]);

  // ---- The sheets, bottom to top ---------------------------------------------------
  const byArea = useMemo(() => new Map(model.dongs.map((d) => [d.dong, d])), [model]);
  const sheets: Sheet[] = useMemo(() => {
    const part = (j: number) => (k: number) => byArea.get(k)?.parts[j] ?? NaN;
    const list: Sheet[] = [{ key: "ground", label: place, group: "ground", value: () => NaN }];
    list.push({ key: "base", label: "기본 땅값", group: "live", value: (k) => (byArea.has(k) ? model.base : NaN) });
    model.features.forEach((f, j) => { if (f.side === "live") list.push({ key: f.key, label: f.label, group: "live", value: part(j) }); });
    model.features.forEach((f, j) => { if (f.side === "buy") list.push({ key: f.key, label: f.label, group: "buy", value: part(j) }); });
    list.push({ key: "other", label: "보이지 않는 몫", group: "buy", value: (k) => byArea.get(k)?.other ?? NaN });
    list.push({ key: "top", label: "실거래가", group: "top", value: (k) => byArea.get(k)?.actual ?? NaN });
    return list;
  }, [model, byArea, place]);
  const n = sheets.length;

  // One colour scale for every part sheet: the biggest part of any 동 is full strength.
  const strongest = useMemo(() => {
    let m = 0;
    for (const s of sheets) if (s.group === "live" || s.group === "buy") if (s.key !== "base") for (const d of model.dongs) m = Math.max(m, Math.abs(s.value(d.dong)) || 0);
    return m || 1;
  }, [sheets, model]);

  // ---- Sheet pictures: each 동 filled by its money on that sheet -------------------------
  const project = (lon: number, lat: number, cw: number, ch: number): [number, number] =>
    [((lon - bounds.west) / (bounds.east - bounds.west)) * cw, ((bounds.north - lat) / (bounds.north - bounds.south)) * ch];
  // The city's outer edge: the area edges that belong to only one area.
  const edge = useMemo(() => {
    const count = new Map<string, number>();
    const key = (p: number[], q: number[]) => (p.join() < q.join() ? p.join() + "|" + q.join() : q.join() + "|" + p.join());
    for (const a of areas) for (let j = 1; j < a.ring.length; j++) { const k = key(a.ring[j - 1], a.ring[j]); count.set(k, (count.get(k) ?? 0) + 1); }
    const out: [number[], number[]][] = [];
    for (const a of areas) for (let j = 1; j < a.ring.length; j++) if (count.get(key(a.ring[j - 1], a.ring[j])) === 1) out.push([a.ring[j - 1], a.ring[j]]);
    return out;
  }, [areas]);
  const textures = useMemo(() => {
    const cw = 1024, ch = Math.round((1024 * D) / W);
    const trace = (ctx: CanvasRenderingContext2D, ring: Ring) => {
      ctx.beginPath();
      ring.forEach(([lon, lat], j) => { const [x, y] = project(lon, lat, cw, ch); if (j) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      ctx.closePath();
    };
    return sheets.map((s) => {
      if (s.group === "ground") return null;
      const canvas = document.createElement("canvas");
      canvas.width = cw; canvas.height = ch;
      const ctx = canvas.getContext("2d")!;
      const tone = s.group === "live" ? palette.blue : s.group === "buy" ? palette.buy : palette.live;
      let topMax = 0;
      if (s.group === "top") for (const d of model.dongs) topMax = Math.max(topMax, d.actual);
      // Like a line drawing: no paper, so the sheets below show through. Only the 동 with money on this sheet are filled.
      for (const [k, a] of areas.entries()) {
        trace(ctx, a.ring as Ring);
        const v = s.value(k);
        if (Number.isFinite(v) && v !== 0) {
          const t = s.group === "top" ? v / topMax : s.key === "base" ? 0.4 : Math.abs(v) / strongest;
          ctx.globalAlpha = (v < 0 ? 0.55 : 1) * Math.pow(Math.min(1, t), 0.75);
          ctx.fillStyle = v < 0 ? "#8a8f99" : tone; // below 0 = this part makes the 동 cheaper: grey
          ctx.fill();
        }
        ctx.globalAlpha = 0.18; ctx.strokeStyle = tone; ctx.lineWidth = 1; ctx.stroke();
      }
      // The city's edge, strong, so each sheet reads as one sheet.
      ctx.globalAlpha = 0.9; ctx.strokeStyle = tone; ctx.lineWidth = 3;
      for (const r of edge) { ctx.beginPath(); const [x0, y0] = project(r[0][0], r[0][1], cw, ch), [x1, y1] = project(r[1][0], r[1][1], cw, ch); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;
      return tex;
    });
  }, [sheets, areas, edge, palette, strongest, model, W, D]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => textures.forEach((t) => t?.dispose()), [textures]);

  // ---- The ground: real terrain, satellite photo or a grey relief, cut to the city ---------
  const ground = useMemo(() => groundGeometry(terrain, cellArea, isWater, W, D, RELIEF, palette, groundMap), [terrain, cellArea, isWater, W, D, palette, groundMap]);
  const groundTexture = useMemo(() => {
    if (!groundMap) return null;
    const t = new THREE.CanvasTexture(groundMap.canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }, [groundMap]);
  useEffect(() => () => { ground.dispose(); groundTexture?.dispose(); }, [ground, groundTexture]);

  // ---- Columns of the top sheet: blue 살기, gold 사기 -------------------------------------
  const centres = useMemo(() => {
    const sx = new Float64Array(areas.length), sz = new Float64Array(areas.length), count = new Float64Array(areas.length);
    for (let i = 0; i < cellArea.length; i++) {
      const k = cellArea[i];
      if (k < 0 || isWater[i]) continue;
      sx[k] += i % cols; sz[k] += (i / cols) | 0; count[k]++;
    }
    return areas.map((_, k) => (count[k] ? [(sx[k] / count[k] / cols - 0.5) * W, (sz[k] / count[k] / rows - 0.5) * D] : null));
  }, [areas, cellArea, isWater, cols, rows, W, D]);
  const topPrice = useMemo(() => Math.max(...model.dongs.map((d) => d.actual)), [model]);
  const posts = useMemo(() => model.dongs.filter((d) => centres[d.dong]), [model, centres]);
  const liveCols = useRef<THREE.InstancedMesh>(null), buyCols = useRef<THREE.InstancedMesh>(null);
  const hex = useMemo(() => { const g = new THREE.CylinderGeometry(0.26, 0.26, 1, 6); g.translate(0, 0.5, 0); return g; }, []);

  // ---- City outline (for the leader lines) and the picked 동's outline -----------------------
  const toWorld = (lon: number, lat: number): [number, number] =>
    [((lon - bounds.west) / (bounds.east - bounds.west) - 0.5) * W, ((bounds.north - lat) / (bounds.north - bounds.south) - 0.5) * D];
  const corners = useMemo(() => {
    const pts = areas.flatMap((a) => (a.ring as Ring).map(([lon, lat]) => toWorld(lon, lat)));
    if (!pts.length) return [];
    const by = (f: (p: [number, number]) => number) => pts.reduce((a, b) => (f(b) < f(a) ? b : a));
    return [by((p) => p[0]), by((p) => -p[0]), by((p) => p[1]), by((p) => -p[1])]; // west, east, north, south ends
  }, [areas, W, D]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickedRing = useMemo(() => {
    if (picked == null || !areas[picked]) return null;
    const pts = (areas[picked].ring as Ring).map(([lon, lat]) => { const [x, z] = toWorld(lon, lat); return new THREE.Vector3(x, 0, z); });
    return new THREE.BufferGeometry().setFromPoints(pts);
  }, [picked, areas, W, D]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Motion: every sheet on its own spring, the higher ones a little later -----------------
  // Each sheet k rises to k × gap and slides sideways to its place in the fan, like a deck of cards spread open.
  const progress = useRef(new Float32Array(n)), vel = useRef(new Float32Array(n));
  const groups = useRef<(THREE.Group | null)[]>([]);
  const sheetMats = useRef<(THREE.MeshBasicMaterial | null)[]>([]);
  const gap = STACK / (n - 1);
  const place3 = (k: number, p: number): [number, number] => [(k / (n - 1) - 0.5) * FAN * p, RELIEF * 0.55 * Math.min(1, k) + k * gap * p];
  const leaders = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(corners.length * (n - 1) * 2 * 3), 3));
    return g;
  }, [corners, n]);
  const beamLine = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array((n - 1) * 2 * 3), 3));
    return g;
  }, [n]);
  const leaderLines = useRef<THREE.LineSegments>(null), beam = useRef<THREE.LineSegments>(null);
  const orbit = useThree((s) => s.controls) as unknown as { target: THREE.Vector3; update: () => void } | null;

  useFrame(() => {
    const at: [number, number][] = [];
    for (let k = 0; k < n; k++) {
      // Lower sheets answer first; the top ones follow later and overshoot a little: the stack "breathes" open.
      const stiff = 0.07 - 0.035 * (k / n), damp = 0.8;
      vel.current[k] = vel.current[k] * damp + (spread - progress.current[k]) * stiff;
      progress.current[k] += vel.current[k];
      at.push(place3(k, progress.current[k]));
      const g = groups.current[k];
      if (g) { g.position.x = at[k][0]; g.position.y = at[k][1]; }
      const m = sheetMats.current[k];
      if (m) m.opacity = (sheets[k].group === "top" ? 0.6 : 0.95) * smooth((progress.current[k] * k * gap) / (gap * 0.6));
    }
    // Leader lines: from each of the city's four ends on one sheet to the same end on the next.
    const p = leaders.attributes.position as THREE.BufferAttribute;
    corners.forEach(([x, z], j) => {
      for (let k = 0; k < n - 1; k++) {
        const v = (j * (n - 1) + k) * 2;
        p.setXYZ(v, x + at[k][0], at[k][1], z); p.setXYZ(v + 1, x + at[k + 1][0], at[k + 1][1], z);
      }
    });
    p.needsUpdate = true;
    leaderLines.current?.computeLineDistances();
    // The picked 동: a line through its centre on every sheet.
    const c = picked != null ? centres[picked] : null;
    if (beam.current) beam.current.visible = !!c;
    if (c) {
      const b = beamLine.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < n - 1; k++) { b.setXYZ(k * 2, c[0] + at[k][0], at[k][1], c[1]); b.setXYZ(k * 2 + 1, c[0] + at[k + 1][0], at[k + 1][1], c[1]); }
      b.needsUpdate = true;
    }
    // The view follows the middle of the stack as it opens.
    if (orbit) { orbit.target.y += (at[n - 1][1] * 0.5 + 3 - orbit.target.y) * 0.08; orbit.update(); }
  });

  // Columns stand on the top sheet (on the city when closed): set once per model.
  useEffect(() => {
    const dummy = new THREE.Object3D();
    posts.forEach((d, j) => {
      const [x, z] = centres[d.dong]!;
      const hl = Math.max(0.001, (d.live / topPrice) * COLUMN), hb = Math.max(0.001, (d.buy / topPrice) * COLUMN);
      dummy.position.set(x, 0, z); dummy.scale.set(1, hl, 1); dummy.updateMatrix();
      liveCols.current?.setMatrixAt(j, dummy.matrix);
      dummy.position.set(x, hl, z); dummy.scale.set(1, hb, 1); dummy.updateMatrix();
      buyCols.current?.setMatrixAt(j, dummy.matrix);
    });
    if (liveCols.current) liveCols.current.instanceMatrix.needsUpdate = true;
    if (buyCols.current) buyCols.current.instanceMatrix.needsUpdate = true;
  }, [posts, centres, topPrice]);

  // ---- Picking: a click (or a pinch) on any sheet picks the 동 under it ------------------------
  // `point` is in world space; the sheet's group has slid sideways by `slide`.
  const areaAt = (point: THREE.Vector3, slide: number) => {
    const col = Math.floor(((point.x - slide) / W + 0.5) * cols), row = Math.floor((point.z / D + 0.5) * rows);
    if (col < 0 || row < 0 || col >= cols || row >= rows) return null;
    const k = cellArea[row * cols + col];
    return k >= 0 && byArea.has(k) ? k : null;
  };
  const click = (e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onPick(areaAt(e.point, e.object.parent?.position.x ?? 0)); };
  const meshes = useRef<(THREE.Object3D | null)[]>([]);
  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  useEffect(() => {
    if (!control) return;
    const under = (x: number, y: number) => {
      raycaster.setFromCamera(new THREE.Vector2(x * 2 - 1, 1 - y * 2), camera);
      const hit = raycaster.intersectObjects(meshes.current.filter((m): m is THREE.Object3D => !!m && m.visible), false)[0];
      return hit ? areaAt(hit.point, hit.object.parent?.position.x ?? 0) : null;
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
        camera.position.copy(offset.setLength(Math.min(220, Math.max(8, offset.length() / factor))).add(t));
        orbit?.update();
      },
      dongAt: under,
      pickAt: (x, y) => onPick(under(x, y)),
    };
  });

  // ---- Names beside each sheet: number, name and money (the picked 동, or the average) ----------
  const mine = picked != null ? byArea.get(picked) ?? null : null;
  const average = (f: (k: number) => number) => {
    const v = model.dongs.map((d) => f(d.dong)).filter(Number.isFinite);
    return v.reduce((t, x) => t + x, 0) / (v.length || 1);
  };
  const sign = (v: number) => (v >= 0 ? `+${money(v)}` : `−${money(-v)}`);
  // A part sheet's text: the picked 동's amount, or with none picked, how much it moves a price on average (±).
  const partText = (s: Sheet) => {
    if (mine) return sign(s.value(mine.dong));
    const v = model.dongs.map((d) => s.value(d.dong)).filter(Number.isFinite);
    return `±${money(v.reduce((t, x) => t + Math.abs(x), 0) / (v.length || 1))}`;
  };
  const east = corners[1] ?? [W / 2, 0];
  const west = corners[0] ?? [-W / 2, 0];
  const liveSum = mine ? mine.live : average((k) => byArea.get(k)!.live);
  const buySum = mine ? mine.buy : average((k) => byArea.get(k)!.buy);
  const midLive = Math.round((sheets.findIndex((s) => s.group === "live") + sheets.map((s) => s.group).lastIndexOf("live")) / 2);
  const midBuy = Math.round((sheets.findIndex((s) => s.group === "buy") + sheets.map((s) => s.group).lastIndexOf("buy")) / 2);
  const tone = (s: Sheet) => (s.group === "live" ? palette.blue : s.group === "buy" ? palette.buy : palette.ink);
  const open = spread > 0.25;

  return (
    <>
      <ambientLight intensity={0.8} />
      <directionalLight position={[-10, 30, 10]} intensity={1.2} />

      {sheets.map((s, k) => (
        <group key={s.key} ref={(g) => { groups.current[k] = g; }}>
          {k === 0 ? (
            // 1. The real ground
            <mesh ref={(m) => { meshes.current[0] = m; }} geometry={ground} onClick={click}>
              {groundTexture ? <meshBasicMaterial map={groundTexture} /> : <meshLambertMaterial vertexColors />}
            </mesh>
          ) : (
            <mesh ref={(m) => { meshes.current[k] = m; }} rotation-x={-Math.PI / 2} onClick={click}>
              <planeGeometry args={[W, D]} />
              <meshBasicMaterial ref={(m) => { sheetMats.current[k] = m; }} map={textures[k] ?? undefined} transparent opacity={0} depthWrite={false} side={THREE.DoubleSide} />
            </mesh>
          )}
          {pickedRing && <lineLoop geometry={pickedRing} position-y={k === 0 ? RELIEF : 0.02}><lineBasicMaterial color={palette.mark} /></lineLoop>}
          {(open || k === 0) && (
            <Label
              text={`${String(k + 1).padStart(2, "0")}  ${s.label}${k === 0 ? "" : `   ${s.group === "top" ? money(mine ? mine.actual : average(s.value))
                : s.key === "base" ? money(model.base) : partText(s)}`}`}
              position={[east[0] + 1.5, k === 0 ? RELIEF * 0.6 : 0, east[1]]} size={2.2} color={tone(s)} bg="rgba(0,0,0,0.45)" />
          )}
          {/* What the blue sheets add up to, what the gold ones add up to, and the whole price */}
          {open && k === midLive && <Label text={`살기 값 = 기본 + 풍수   ${money(liveSum)}`} position={[west[0] - 3, 0, west[1]]} size={2.8} color={palette.blue} bg="rgba(0,0,0,0.55)" />}
          {open && k === midBuy && <Label text={`사기 값   ${money(buySum)}`} position={[west[0] - 3, 0, west[1]]} size={2.8} color={palette.buy} bg="rgba(0,0,0,0.55)" />}
          {s.group === "top" && <>
            {open && <Label text={`${mine ? areaName(mine.dong) + " " : ""}실거래가 ${money(liveSum + buySum)} = 살기 + 사기`} position={[west[0] - 3, COLUMN * 0.7, west[1]]} size={2.8} color={palette.ink} bg="rgba(0,0,0,0.55)" />}
            {/* Columns: 살기 (blue) under 사기 (gold) */}
            <instancedMesh ref={liveCols} args={[hex, undefined, posts.length]} raycast={() => null}>
              <meshLambertMaterial color={palette.blue} />
            </instancedMesh>
            <instancedMesh ref={buyCols} args={[hex, undefined, posts.length]} raycast={() => null}>
              <meshLambertMaterial color={palette.buy} emissive={palette.buy} emissiveIntensity={0.25} />
            </instancedMesh>
          </>}
        </group>
      ))}

      <lineSegments ref={leaderLines} geometry={leaders}>
        <lineDashedMaterial color={palette.ink} dashSize={0.4} gapSize={0.3} transparent opacity={0.55} />
      </lineSegments>
      <lineSegments ref={beam} geometry={beamLine}>
        <lineBasicMaterial color={palette.mark} />
      </lineSegments>
      <OrbitControls makeDefault target={[0, STACK * 0.5, 0]} />
    </>
  );
}

// The real ground of a city as one mesh, W × D world units, `relief` units for the highest ground, cut to the city's areas.
// With a map picture (satellite photo) it gets texture coordinates; without, grey colours by height and blue water.
export function groundGeometry(terrain: Terrain, cellArea: Int16Array, isWater: Uint8Array, W: number, D: number, relief: number,
  palette: Palette, groundMap?: { canvas: HTMLCanvasElement; uv: Float32Array } | null) {
  const { cols, rows, height } = terrain;
  const STEP = 3, nc = Math.floor((cols - 1) / STEP) + 1, nr = Math.floor((rows - 1) / STEP) + 1;
  const g = new THREE.PlaneGeometry(W, D, nc - 1, nr - 1);
  g.rotateX(-Math.PI / 2);
  let top = 1;
  for (let i = 0; i < height.length; i++) top = Math.max(top, height[i]);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const uv = new Float32Array(nc * nr * 2), color = new Float32Array(nc * nr * 3);
  const keep: boolean[] = [];
  const low = new THREE.Color(palette.ground), high = new THREE.Color(palette.ink), water = new THREE.Color(palette.water);
  for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) {
    const v = r * nc + c, i = Math.min(rows - 1, r * STEP) * cols + Math.min(cols - 1, c * STEP);
    pos.setY(v, (Math.max(0, height[i]) / top) * relief);
    keep.push(cellArea[i] >= 0);
    if (groundMap) { uv[v * 2] = groundMap.uv[i * 2]; uv[v * 2 + 1] = groundMap.uv[i * 2 + 1]; }
    const col = isWater[i] ? water : low.clone().lerp(high, 0.15 + 0.6 * (Math.max(0, height[i]) / top));
    color.set([col.r, col.g, col.b], v * 3);
  }
  if (groundMap) g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.setAttribute("color", new THREE.BufferAttribute(color, 3));
  const index: number[] = [];
  for (let r = 0; r < nr - 1; r++) for (let c = 0; c < nc - 1; c++) {
    const a = r * nc + c, b = a + 1, d2 = a + nc, e = d2 + 1;
    if (keep[a] || keep[b] || keep[d2] || keep[e]) index.push(a, d2, b, b, d2, e);
  }
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// The same breakdown as a list with bars, for the panel: 실거래가 = 기본 + 살기 parts + 사기 parts + 기타.
// Every bar is on one scale (the whole price = full width), so the parts compare with each other and with the total.
export function Breakdown({ model, area, money, palette, className, marks, lang = "ko" }: {
  model: PriceModel; area: number | null; money: (x: number) => string; palette: Palette; className?: string;
  marks?: Partial<Record<"actual" | "live" | "buy" | "other", React.ReactNode>>; // presentation mode: a numbered circle after the name, over the row (it takes no room)
  lang?: Lang;
}) {
  const d = model.dongs.find((x) => x.dong === area);
  const all = model.dongs;
  const avg = (f: (x: (typeof all)[number]) => number) => all.reduce((t, x) => t + f(x), 0) / (all.length || 1);
  const v = (f: (x: (typeof all)[number]) => number) => (d ? f(d) : avg(f));
  const total = v((x) => x.actual);
  const sign = (x: number) => (x >= 0 ? `+${money(x)}` : `−${money(-x)}`);
  const row = (key: string, label: string, value: number, color: string, text: string, part = false) => (
    <li key={key} style={{ color, opacity: part ? 0.85 : 1, gridTemplateColumns: lang === "en" ? "7.5em 1fr 5.6em" : undefined }}>
      <span style={{ whiteSpace: "nowrap" }}>{part ? "　" : ""}{tr(lang, label)}{marks?.[key as keyof typeof marks] && <HelpMarks side="after">{marks[key as keyof typeof marks]}</HelpMarks>}</span>
      <i><i style={{ width: `${Math.min(100, (Math.abs(value) / total) * 100)}%`, background: value < 0 ? "transparent" : color, outline: value < 0 ? `1px solid ${color}` : "none" }} /></i>
      <b style={{ whiteSpace: "nowrap" }}>{text}</b>
    </li>
  );
  return (
    <ul className={className}>
      {row("actual", "실거래가", total, palette.ink, money(total))}
      {row("live", "살기 값", v((x) => x.live), palette.live, money(v((x) => x.live)))}
      {row("base", "기본 땅값", model.base, palette.live, money(model.base), true)}
      {model.features.map((f, j) => f.side === "live" && row(f.key, f.label, v((x) => x.parts[j]), palette.live, sign(v((x) => x.parts[j])), true))}
      {row("buy", "사기 값", v((x) => x.buy), palette.buy, money(v((x) => x.buy)))}
      {model.features.map((f, j) => f.side === "buy" && row(f.key, f.label, v((x) => x.parts[j]), palette.buy, sign(v((x) => x.parts[j])), true))}
      {row("other", "보이지 않는 몫", v((x) => x.other), palette.buy, sign(v((x) => x.other)), true)}
    </ul>
  );
}
