// Modern Seoul data, loaded in the browser:
//   - the 25 구 and 423 동 borders  → southkorea/seoul-maps (KOSTAT 2013, GeoJSON)
//   - a street map picture          → OpenStreetMap tiles (© OpenStreetMap contributors), darkened
// plus a hand-made list of modern landmarks with their real height.

import type { Terrain } from "./terrain";

// (saved in public/data by `pnpm save:cities`; if a saved file is missing, from GitHub)
const BASE = "https://raw.githubusercontent.com/southkorea/seoul-maps/master/kostat/2013/json/";

// One area (구 or 동). The first 5 digits of a 동 code are its 구 code.
export type District = { name: string; code: string; ring: [number, number][] }; // ring = [lon, lat] points

async function loadAreas(file: string, saved: string): Promise<District[]> {
  const res = await fetch(`/data/${saved}.json`);
  const json = await (res.ok ? res : await fetch(BASE + file)).json();
  return json.features.map(
    (f: { properties: { name: string; code: string }; geometry: { coordinates: [number, number][][] } }) => ({
      name: f.properties.name,
      code: f.properties.code,
      ring: f.geometry.coordinates[0],
    }),
  );
}
export const loadDistricts = () => loadAreas("seoul_municipalities_geo_simple.json", "seoul-gu"); // 25 구
export const loadDongs = () => loadAreas("seoul_submunicipalities_geo_simple.json", "seoul-dongs"); // 423 동

// Which area each grid cell belongs to (-1 = outside Seoul).
export function districtOfCells(t: Terrain, districts: District[]): Int16Array {
  const out = new Int16Array(t.cols * t.rows).fill(-1);
  const boxes = districts.map((d) => {
    const lons = d.ring.map((p) => p[0]), lats = d.ring.map((p) => p[1]);
    return [Math.min(...lons), Math.max(...lons), Math.min(...lats), Math.max(...lats)];
  });
  for (let r = 0; r < t.rows; r++) {
    const lat = t.bounds.north - ((r + 0.5) / t.rows) * (t.bounds.north - t.bounds.south);
    for (let c = 0; c < t.cols; c++) {
      const lon = t.bounds.west + ((c + 0.5) / t.cols) * (t.bounds.east - t.bounds.west);
      for (let d = 0; d < districts.length; d++) {
        const [w, e, s, n] = boxes[d];
        if (lon < w || lon > e || lat < s || lat > n) continue;
        if (insideRing(lon, lat, districts[d].ring)) { out[r * t.cols + c] = d; break; }
      }
    }
  }
  return out;
}

// Ray-casting point-in-polygon test.
function insideRing(x: number, y: number, ring: [number, number][]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// --- Street map and satellite pictures -------------------------------------------------
//   "streets":   OpenStreetMap tiles, darkened to suit the dark map
//   "satellite": 브이월드 satellite photos, through /api/satellite (the key stays on the server)
const ZOOM = 13;
const TILE = 256;
export type MapKind = "streets" | "satellite";
const tileUrl = (kind: MapKind, x: number, y: number) =>
  kind === "streets" ? `https://tile.openstreetmap.org/${ZOOM}/${x}/${y}.png` : `/api/satellite/${ZOOM}/${x}/${y}`;

function toPixel(lon: number, lat: number) {
  const size = TILE * 2 ** ZOOM;
  const s = Math.sin((lat * Math.PI) / 180);
  return { x: ((lon + 180) / 360) * size, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size };
}

// Returns the stitched map as a canvas, and one texture coordinate (u, v) per grid cell.
export async function loadStreetMap(t: Terrain, kind: MapKind = "streets") {
  const b = t.bounds;
  const tl = toPixel(b.west, b.north), br = toPixel(b.east, b.south);
  const tx0 = Math.floor(tl.x / TILE), ty0 = Math.floor(tl.y / TILE);
  const tx1 = Math.floor(br.x / TILE), ty1 = Math.floor(br.y / TILE);
  const canvas = document.createElement("canvas");
  canvas.width = (tx1 - tx0 + 1) * TILE;
  canvas.height = (ty1 - ty0 + 1) * TILE;
  const ctx = canvas.getContext("2d")!;
  if (kind === "streets") ctx.filter = "invert(1) hue-rotate(180deg) brightness(0.95) contrast(1.1)"; // light map → dark map
  const jobs: Promise<void>[] = [];
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
    jobs.push(
      new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => { ctx.drawImage(img, (tx - tx0) * TILE, (ty - ty0) * TILE); resolve(); };
        img.onerror = () => resolve(); // a missing tile just stays dark
        img.src = tileUrl(kind, tx, ty);
      }),
    );
  }
  await Promise.all(jobs);

  const uv = new Float32Array(t.cols * t.rows * 2);
  for (let r = 0; r < t.rows; r++) {
    const lat = b.north - (r / (t.rows - 1)) * (b.north - b.south);
    for (let c = 0; c < t.cols; c++) {
      const lon = b.west + (c / (t.cols - 1)) * (b.east - b.west);
      const p = toPixel(lon, lat);
      const i = r * t.cols + c;
      uv[i * 2] = (p.x - tx0 * TILE) / canvas.width;
      uv[i * 2 + 1] = 1 - (p.y - ty0 * TILE) / canvas.height;
    }
  }
  return { canvas, uv };
}

// --- Modern landmarks (real height in metres, footprint in metres) ------------------
export type Landmark = {
  name: string;
  lat: number;
  lon: number;
  kind: "tower" | "needle" | "box" | "twin" | "blob" | "stadium";
  height: number;
  size: number;
  color: string;
};

export const MODERN_LANDMARKS: Landmark[] = [
  { name: "롯데월드타워", lat: 37.5126, lon: 127.1025, kind: "tower", height: 555, size: 90, color: "#cfe3ff" },
  { name: "N서울타워", lat: 37.5512, lon: 126.9882, kind: "needle", height: 236, size: 30, color: "#ffffff" },
  { name: "63빌딩", lat: 37.5198, lon: 126.9402, kind: "box", height: 249, size: 60, color: "#ffcc55" },
  { name: "파크원", lat: 37.5262, lon: 126.9286, kind: "twin", height: 333, size: 55, color: "#ff7a59" },
  { name: "무역센터", lat: 37.5126, lon: 127.0588, kind: "box", height: 228, size: 55, color: "#9fd3ff" },
  { name: "DDP", lat: 37.5665, lon: 127.0095, kind: "blob", height: 29, size: 280, color: "#d8dde6" },
  { name: "서울월드컵경기장", lat: 37.5683, lon: 126.8972, kind: "stadium", height: 50, size: 240, color: "#e8e8e8" },
  { name: "잠실종합운동장", lat: 37.5159, lon: 127.0729, kind: "stadium", height: 40, size: 230, color: "#e8e8e8" },
  { name: "광화문", lat: 37.5759, lon: 126.9769, kind: "box", height: 20, size: 60, color: "#c0392b" },
];
