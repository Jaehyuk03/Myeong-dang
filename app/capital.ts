import type { Scores } from "./fengshui";
import { latLonToCell, type Terrain } from "./terrain";

// The five modern (capital) criteria of a 명당, each 0–1 per grid cell.
// Data: live from /api/myeongdang (subway, 상가 정보) and schools.json (전국초중등학교위치표준데이터, CSV only).
//
//   일자리   — straight-line distance to the three business centres (강남, 광화문·시청, 여의도)
//   역세권   — walking distance to the nearest subway station, more for transfer stations
//   학군     — 입시·교과 학원 and middle/high schools within ~1 km
//   한강·조망 — distance to the Han River, and facing south
//   생활     — clinics, hospitals, supermarkets and convenience stores within ~800 m

export const MODERN = [
  { key: "jobs", label: "일자리 · 업무지구" },
  { key: "station", label: "역세권 · 지하철" },
  { key: "school", label: "학군 · 학원·학교" },
  { key: "view", label: "한강 · 남향" },
  { key: "life", label: "생활 · 병원·마트" },
] as const;

export type ModernKey = (typeof MODERN)[number]["key"];
export type ModernScores = Record<ModernKey, Float32Array>;

export type ModernData = {
  fetchedAt: string;
  stations: [number, number, number, string][]; // lat, lon, number of lines, name
  academies: [number, number][];
  hospitals: [number, number][];
  clinics: [number, number][];
  marts: [number, number][];
};

// One apartment sale from /api/myeongdang?data=deals (서울시 부동산 실거래가 정보, live).
export type Deal = { id: string; gu: string; dong: string; name: string; day: string; amount: number; area: number; floor: number; year: number };
export type School = { name: string; level: string; lat: number; lon: number };

const CENTRES = [
  { name: "강남", lat: 37.4979, lon: 127.0276, weight: 1 },
  { name: "광화문·시청", lat: 37.5663, lon: 126.9779, weight: 0.9 },
  { name: "여의도", lat: 37.5216, lon: 126.9243, weight: 0.85 },
];

const smooth = (x: number, a: number, b: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Count points per cell, then spread them over a square of (2r+1) cells: "how many within ~r cells".
function density(t: Terrain, points: [number, number][], r: number) {
  const { cols, rows } = t;
  const grid = new Float32Array(cols * rows);
  for (const [lat, lon] of points) {
    const { col, row } = latLonToCell(t, lat, lon);
    if (col >= 0 && row >= 0 && col < cols && row < rows) grid[row * cols + col]++;
  }
  const tmp = new Float32Array(cols * rows);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < cols) s += grid[y * cols + xx]; }
    tmp[y * cols + x] = s;
  }
  const out = new Float32Array(cols * rows);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < rows) s += tmp[yy * cols + x]; }
    out[y * cols + x] = s;
  }
  return out;
}

// Scale so the busiest land cell reads as 1 (log, so a few huge clusters don't flatten the rest).
function normalizeLog(v: Float32Array, isWater: Uint8Array) {
  let max = 0;
  for (let i = 0; i < v.length; i++) if (!isWater[i]) max = Math.max(max, v[i]);
  const top = Math.log1p(max) || 1;
  return v.map((x) => Math.log1p(x) / top);
}

export function computeModern(t: Terrain, f: Scores, data: ModernData, schools: School[]): ModernScores {
  const { cols, rows, cellMeters: cs } = t;
  const n = cols * rows;
  const midLat = (t.bounds.north + t.bounds.south) / 2;
  const kmPerLon = 111.32 * Math.cos((midLat * Math.PI) / 180), kmPerLat = 110.54;
  const cellLatLon = (i: number) => ({
    lat: t.bounds.north - (((i / cols) | 0) + 0.5) / rows * (t.bounds.north - t.bounds.south),
    lon: t.bounds.west + ((i % cols) + 0.5) / cols * (t.bounds.east - t.bounds.west),
  });
  const km = (a: { lat: number; lon: number }, lat: number, lon: number) =>
    Math.hypot((a.lon - lon) * kmPerLon, (a.lat - lat) * kmPerLat);

  // 일자리: best of the three centres, full score within 2 km, gone by ~15 km.
  const jobs = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = cellLatLon(i);
    let best = 0;
    for (const c of CENTRES) best = Math.max(best, c.weight * (1 - smooth(km(p, c.lat, c.lon), 2, 15)));
    jobs[i] = best;
  }

  // 역세권: 1 within 300 m of a station, 0 beyond 1.2 km. Transfer stations (2+ lines) reach further.
  const station = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = cellLatLon(i);
    let best = 0;
    for (const [lat, lon, lines] of data.stations) {
      const d = km(p, lat, lon) * 1000;
      const reach = lines >= 2 ? 1.25 : 1;
      best = Math.max(best, (1 - smooth(d / reach, 300, 1200)) * (lines >= 2 ? 1 : 0.85));
    }
    station[i] = best;
  }

  // 학군: academies count 70%, middle and high schools 30%, within ~1 km.
  const academy = normalizeLog(density(t, data.academies, Math.round(1000 / cs)), f.isWater);
  const upperSchools = schools.filter((s) => s.level !== "초등학교").map((s) => [s.lat, s.lon] as [number, number]);
  const schoolD = normalizeLog(density(t, upperSchools, Math.round(1000 / cs)), f.isWater);
  const school = academy.map((a, i) => 0.7 * a + 0.3 * schoolD[i]);

  // 한강·남향: Han River = the low, wide water (height under 9 m). Distance 70%, facing south 30%.
  const han = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (f.isWater[i] && t.height[i] < 9) han[i] = 1;
  const dist = new Float32Array(n).fill(1e9);
  for (let i = 0; i < n; i++) if (han[i]) dist[i] = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (let k = 0; k < n; k++) {
      const i = pass === 0 ? k : n - 1 - k, s = pass === 0 ? -1 : 1;
      const c = i % cols, r = (i / cols) | 0;
      const look = (cc: number, rr: number, d: number) => {
        if (cc >= 0 && rr >= 0 && cc < cols && rr < rows) dist[i] = Math.min(dist[i], dist[rr * cols + cc] + d);
      };
      look(c + s, r, cs); look(c, r + s, cs); look(c + s, r + s, cs * Math.SQRT2); look(c - s, r + s, cs * Math.SQRT2);
    }
  }
  const view = new Float32Array(n);
  for (let i = 0; i < n; i++) view[i] = 0.7 * (1 - smooth(dist[i], 200, 2500)) + 0.3 * f.facing[i];

  // 생활: clinics, hospitals (counted ×3), supermarkets and convenience stores within ~800 m.
  const r8 = Math.round(800 / cs);
  const clinics = density(t, data.clinics, r8), hospitals = density(t, data.hospitals, r8), marts = density(t, data.marts, r8);
  const life = normalizeLog(clinics.map((c, i) => c + 3 * hospitals[i] + marts[i]), f.isWater);

  for (const v of [jobs, station, school, view, life]) for (let i = 0; i < n; i++) if (f.isWater[i]) v[i] = 0;
  return { jobs, station, school, view, life };
}

export function modernTotal(s: ModernScores, w: Record<ModernKey, number>) {
  const sum = w.jobs + w.station + w.school + w.view + w.life || 1;
  return s.jobs.map(
    (_, i) => (w.jobs * s.jobs[i] + w.station * s.station[i] + w.school * s.school[i] + w.view * s.view[i] + w.life * s.life[i]) / sum,
  );
}
