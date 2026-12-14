"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { District } from "./modern";
import type { Palette } from "./palettes";
import { EXAGGERATE } from "./Scene";
import { loadTerrain, type Bounds, type Terrain } from "./terrain";

// The city as a solid model: real terrain, cut along the city's own border, with a little thickness.
//
//   - Elevation: live Terrarium tiles again, but on a 40 m grid (the 풍수 scores use 100 m), heights drawn EXAGGERATE× taller.
//   - Colour: painted into a large picture (about 3000 px across, for the big screen): grey land, lighter as it rises,
//     and water where the ground is low and flat (the Han). Heights are blended between grid points, so the river
//     edge is a smooth curve rather than steps.
//   - Edge: the picture is see-through outside the city's areas, so the cut follows the real border.
//   - Thickness: a wall under every border edge, from the ground down to −THICK.

const CELL = 40; // metres per grid point (more for a bigger city: at most about 1000 points across)
const THICK = 0.9; // world units below sea level
const WATER_BELOW = 12; // metres: lower than this and flat = the Han (upstream of the Jamsil weir it sits higher). Other cities pass their own.
const FLAT = Math.tan((1.5 * Math.PI) / 180); // flatter than 1.5°

type Ring = [number, number][];

// Kept from one visit to the next, so coming back to a city does not load and paint its ground again:
const fineGround = new Map<string, Promise<Terrain>>(); // the 40 m ground of each place
const pictures = new WeakMap<Terrain, WeakMap<object, Map<string, HTMLCanvasElement>>>(); // its land-and-water picture
const NO_RIVERS = {};
const cuts = new WeakMap<object, { hi: Terrain; width: number; mask: HTMLCanvasElement; wall: Float32Array }>(); // its border and walls

export function Ground({ bounds, areas, width, palette, groundMap, onClick, meshRef, waterBelow = WATER_BELOW, rivers, dim }: {
  bounds: Bounds;
  areas: District[];
  width: number; // world units across the longer side
  palette: Palette;
  groundMap?: { canvas: HTMLCanvasElement; uv: Float32Array; cols: number; rows: number } | null; // satellite photo (optional)
  onClick?: (e: import("@react-three/fiber").ThreeEvent<MouseEvent>) => void;
  meshRef?: React.Ref<THREE.Mesh>;
  waterBelow?: number;
  // Water found another way (the 풍수 grid's rivers, found by their flow), added to the low and flat ground.
  // London needs it: the Thames is tidal and sits at about sea level, like much of the land beside it.
  rivers?: { mask: Uint8Array; cols: number; rows: number } | null;
  dim?: { value: number }; // 1 = solid, less = see-through (Blocks.tsx, while a 동 is taken apart)
}) {
  const surfaceMat = useRef<THREE.MeshStandardMaterial>(null), wallMat = useRef<THREE.MeshStandardMaterial>(null);
  useFrame(() => {
    const o = dim?.value ?? 1;
    for (const m of [surfaceMat.current, wallMat.current]) if (m) { m.opacity = o; m.transparent = o < 0.999; m.depthWrite = o > 0.5; }
  });
  const midLat = (bounds.north + bounds.south) / 2;
  const across = Math.max((bounds.east - bounds.west) * 111320 * Math.cos((midLat * Math.PI) / 180), (bounds.north - bounds.south) * 110540);
  const cell = Math.max(CELL, Math.ceil(across / 1000));
  // The fine ground of this place only: the last city's is never built with this city's areas
  const place = `${bounds.west},${bounds.south},${bounds.east},${bounds.north},${cell}`;
  const [loaded, setLoaded] = useState<{ place: string; t: Terrain } | null>(null);
  const hi = loaded?.place === place ? loaded.t : null;
  useEffect(() => {
    let gone = false;
    if (!fineGround.has(place)) fineGround.set(place, loadTerrain(bounds, cell).catch((e) => { fineGround.delete(place); throw e; }));
    fineGround.get(place)!.then((t) => { if (!gone) setLoaded({ place, t }); }).catch(() => {});
    return () => { gone = true; };
  }, [place]); // eslint-disable-line react-hooks/exhaustive-deps

  const built = useMemo(() => {
    if (!hi) return null;
    const { cols, rows, height } = hi;
    const metres = Math.max(cols, rows) * cell;
    const W = (cols * cell * width) / metres, D = (rows * cell * width) / metres;
    const up = (EXAGGERATE * width) / metres; // world units per metre of height
    const h = (c: number, r: number) => Math.max(0, height[Math.min(rows - 1, Math.max(0, r)) * cols + Math.min(cols - 1, Math.max(0, c))]);
    // Height between grid points (gx, gy in grid units)
    const hAt = (gx: number, gy: number) => {
      const c = Math.floor(gx), r = Math.floor(gy), fx = gx - c, fy = gy - r;
      return (h(c, r) * (1 - fx) + h(c + 1, r) * fx) * (1 - fy) + (h(c, r + 1) * (1 - fx) + h(c + 1, r + 1) * fx) * fy;
    };
    const toWorld = (lon: number, lat: number): [number, number] =>
      [((lon - bounds.west) / (bounds.east - bounds.west) - 0.5) * W, ((bounds.north - lat) / (bounds.north - bounds.south) - 0.5) * D];
    const toGrid = (x: number, z: number): [number, number] => [(x / W + 0.5) * cols - 0.5, (z / D + 0.5) * rows - 0.5];

    // 1. The surface: one vertex per grid point
    const surface = new THREE.PlaneGeometry(W, D, cols - 1, rows - 1);
    surface.rotateX(-Math.PI / 2);
    const pos = surface.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < cols * rows; i++) pos.setY(i, Math.max(0, height[i]) * up);
    surface.computeVertexNormals();
    if (groundMap) {
      // The satellite photo's own texture coordinates (made for its grid), blended onto this finer grid
      const uv1 = new Float32Array(cols * rows * 2);
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const sc = Math.min(groundMap.cols - 1, Math.round((c / (cols - 1)) * (groundMap.cols - 1)));
        const sr = Math.min(groundMap.rows - 1, Math.round((r / (rows - 1)) * (groundMap.rows - 1)));
        const j = sr * groundMap.cols + sc, i = r * cols + c;
        uv1[i * 2] = groundMap.uv[j * 2]; uv1[i * 2 + 1] = groundMap.uv[j * 2 + 1];
      }
      surface.setAttribute("uv1", new THREE.BufferAttribute(uv1, 2));
    }

    // 2. The picture: land and water, cut to the city (painted once per ground, rivers and colours)
    const s = Math.max(1, Math.floor(3072 / cols));
    const byRivers = pictures.get(hi) ?? new WeakMap<object, Map<string, HTMLCanvasElement>>();
    pictures.set(hi, byRivers);
    const byLook = byRivers.get(rivers?.mask ?? NO_RIVERS) ?? new Map<string, HTMLCanvasElement>();
    byRivers.set(rivers?.mask ?? NO_RIVERS, byLook);
    const look = `${palette.ground} ${palette.ink} ${palette.water} ${waterBelow}`;
    const canvas = byLook.get(look) ?? paint();
    byLook.set(look, canvas);
    function paint() {
      const canvas = document.createElement("canvas");
      canvas.width = cols * s; canvas.height = rows * s;
      const ctx = canvas.getContext("2d")!;
      const img = ctx.createImageData(canvas.width, canvas.height);
      let top = 1;
      for (let i = 0; i < height.length; i++) top = Math.max(top, height[i]);
      // Water on the grid: low and flat. Then blended between grid points and cut at one half: a smooth river edge.
      const raw = new Float32Array(cols * rows);
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const slope = Math.hypot(h(c + 1, r) - h(c - 1, r), h(c, r + 1) - h(c, r - 1)) / (2 * cell);
        raw[r * cols + c] = h(c, r) < waterBelow && slope < FLAT ? 1 : 0;
        // The same place on the other grid (both cover the same bounds)
        if (rivers && rivers.mask[Math.floor(((r + 0.5) / rows) * rivers.rows) * rivers.cols + Math.floor(((c + 0.5) / cols) * rivers.cols)]) raw[r * cols + c] = 1;
      }
      // Averaged over 200 m around each point: lone specks (a flat field, a bridge) vanish, small holes fill in.
      const R = 2, wet = new Float32Array(cols * rows);
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        let sum = 0, n = 0;
        for (let dr = -R; dr <= R; dr++) for (let dc = -R; dc <= R; dc++) {
          const rr = r + dr, cc = c + dc;
          if (rr >= 0 && cc >= 0 && rr < rows && cc < cols) { sum += raw[rr * cols + cc]; n++; }
        }
        wet[r * cols + c] = sum / n;
      }
      const w = (c: number, r: number) => wet[Math.min(rows - 1, Math.max(0, r)) * cols + Math.min(cols - 1, Math.max(0, c))];
      const low = new THREE.Color(palette.ground), high = new THREE.Color(palette.ink), water = new THREE.Color(palette.water).multiplyScalar(0.7);
      low.convertLinearToSRGB(); high.convertLinearToSRGB(); water.convertLinearToSRGB();
      const land = new THREE.Color();
      for (let y = 0; y < canvas.height; y++) {
        const gy = (y + 0.5) / s - 0.5;
        for (let x = 0; x < canvas.width; x++) {
          const gx = (x + 0.5) / s - 0.5;
          const c = Math.floor(gx), r = Math.floor(gy), fx = gx - c, fy = gy - r;
          const wf = (w(c, r) * (1 - fx) + w(c + 1, r) * fx) * (1 - fy) + (w(c, r + 1) * (1 - fx) + w(c + 1, r + 1) * fx) * fy;
          const k = (y * canvas.width + x) * 4;
          if (wf > 0.5) { img.data[k] = water.r * 255; img.data[k + 1] = water.g * 255; img.data[k + 2] = water.b * 255; }
          else {
            land.copy(low).lerp(high, 0.3 + 0.5 * Math.pow(hAt(gx, gy) / top, 0.6));
            img.data[k] = land.r * 255; img.data[k + 1] = land.g * 255; img.data[k + 2] = land.b * 255;
          }
          img.data[k + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      return canvas;
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;

    // The cut and the walls (made once per city's areas)
    const before = cuts.get(areas);
    const { mask, wall } = before && before.hi === hi && before.width === width ? before : cut();
    cuts.set(areas, { hi, width, mask, wall });
    function cut() {
      // The cut: a mask picture, white inside the city's areas
      const mask = document.createElement("canvas");
      mask.width = 4096; mask.height = Math.round((4096 * D) / W);
      const m = mask.getContext("2d")!;
      m.fillStyle = "#000"; m.fillRect(0, 0, mask.width, mask.height);
      m.fillStyle = "#fff"; m.strokeStyle = "#fff"; m.lineWidth = 1.5;
      for (const a of areas) {
        m.beginPath();
        (a.ring as Ring).forEach(([lon, lat], j) => {
          const px = ((lon - bounds.west) / (bounds.east - bounds.west)) * mask.width, py = ((bounds.north - lat) / (bounds.north - bounds.south)) * mask.height;
          if (j) m.lineTo(px, py); else m.moveTo(px, py);
        });
        m.closePath(); m.fill(); m.stroke(); // the stroke closes hairline gaps between neighbours
      }

      // 3. The walls: under every border edge (an edge that belongs to one area only)
      const count = new Map<string, number>();
      const key = (p: number[], q: number[]) => (p.join() < q.join() ? p.join() + "|" + q.join() : q.join() + "|" + p.join());
      for (const a of areas) for (let j = 1; j < a.ring.length; j++) { const k = key(a.ring[j - 1], a.ring[j]); count.set(k, (count.get(k) ?? 0) + 1); }
      const wall: number[] = [];
      for (const a of areas) for (let j = 1; j < a.ring.length; j++) {
        if (count.get(key(a.ring[j - 1], a.ring[j])) !== 1) continue;
        const [x0, z0] = toWorld(a.ring[j - 1][0], a.ring[j - 1][1]), [x1, z1] = toWorld(a.ring[j][0], a.ring[j][1]);
        const y0 = hAt(...toGrid(x0, z0)) * up, y1 = hAt(...toGrid(x1, z1)) * up;
        wall.push(x0, y0, z0, x1, y1, z1, x1, -THICK, z1, x0, y0, z0, x1, -THICK, z1, x0, -THICK, z0);
      }
      return { mask, wall: new Float32Array(wall) };
    }
    const alpha = new THREE.CanvasTexture(mask);
    const walls = new THREE.BufferGeometry();
    walls.setAttribute("position", new THREE.BufferAttribute(wall, 3));
    walls.computeVertexNormals();
    return { surface, texture, alpha, walls };
  }, [hi, areas, bounds, width, palette, groundMap, cell, waterBelow, rivers]);
  useEffect(() => () => { if (built) { built.surface.dispose(); built.texture.dispose(); built.alpha.dispose(); built.walls.dispose(); } }, [built]);

  const photo = useMemo(() => {
    if (!groundMap) return null;
    const t = new THREE.CanvasTexture(groundMap.canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    t.channel = 1; // uses the "uv1" coordinates
    return t;
  }, [groundMap]);
  useEffect(() => () => photo?.dispose(), [photo]);

  if (!built) return null;
  return (
    <>
      <mesh ref={meshRef} geometry={built.surface} onClick={onClick}>
        <meshStandardMaterial ref={surfaceMat} map={photo ?? built.texture} alphaMap={built.alpha} alphaTest={0.5} roughness={0.95} metalness={0} />
      </mesh>
      <mesh geometry={built.walls} raycast={() => null}>
        <meshStandardMaterial ref={wallMat} color={palette.ground} roughness={1} side={THREE.DoubleSide} />
      </mesh>
    </>
  );
}

// The ground's scale, so things can stand on it: world units per metre of height, for a city `width` units across.
export function heightScale(terrain: Terrain, width: number) {
  return (EXAGGERATE * width) / (Math.max(terrain.cols, terrain.rows) * terrain.cellMeters);
}
