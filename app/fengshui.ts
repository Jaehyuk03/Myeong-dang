import type { Terrain } from "./terrain";

// The five traditional criteria of 풍수 (feng shui), each turned into a number 0–1
// for every grid cell. Every rule here is a simple reading of the classic texts:
//
//   간룡 (dragon)   — a mountain ridge rises *behind* the site, without breaks.
//   장풍 (wind)     — high ground behind (현무), on both sides (청룡·백호), open and low in front (주작).
//   득수 (water)    — water is close, and in front of the site, wrapping around it.
//   정혈 (spot)     — gentle slope at the foot of the mountain, dry, slightly raised.
//   좌향 (facing)   — the site faces south (남향).

export const CRITERIA = [
  { key: "dragon", label: "간룡 · 산줄기" },
  { key: "wind", label: "장풍 · 둘러싼 산" },
  { key: "water", label: "득수 · 물" },
  { key: "spot", label: "정혈 · 혈" },
  { key: "facing", label: "좌향 · 방향" },
] as const;

export type CriterionKey = (typeof CRITERIA)[number]["key"];
export type Weights = Record<CriterionKey, number>;

export type Scores = Record<CriterionKey, Float32Array> & {
  isWater: Uint8Array; // river / Han River cells
  facingDeg: Float32Array; // compass direction the slope faces (180 = south)
  slopeDeg: Float32Array;
};

const RAY_COUNT = 16; // look in 16 compass directions
const ENCLOSE_STEPS = 15; // how far the 장풍 rays look (cells)
const DRAGON_STEPS = 30; // how far the 간룡 ray looks behind (cells)
const WATER_STEPS = 20; // how far the 득수 rays look in front (cells)

const smooth = (x: number, a: number, b: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const angleDiff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

// waterBelow: flat ground lower than this (metres) is a big river or the sea. Seoul: the Han at about 5 m.
// river: cells known to be a river (Paris: the Seine from OpenStreetMap, riverCells in terrain.ts), 1 = water.
export function computeScores(t: Terrain, waterBelow = 9, river?: Uint8Array): Scores {
  const { cols, rows, cellMeters: cs, height: h } = t;
  const n = cols * rows;
  const at = (c: number, r: number) =>
    h[Math.min(rows - 1, Math.max(0, r)) * cols + Math.min(cols - 1, Math.max(0, c))];

  // --- Slope and facing direction ------------------------------------------------
  const slopeDeg = new Float32Array(n);
  const facingDeg = new Float32Array(n);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const dzdx = (at(c + 1, r) - at(c - 1, r)) / (2 * cs); // rise towards east
      const dzdy = (at(c, r - 1) - at(c, r + 1)) / (2 * cs); // rise towards north
      const i = r * cols + c;
      slopeDeg[i] = (Math.atan(Math.hypot(dzdx, dzdy)) * 180) / Math.PI;
      // Downhill direction as a compass angle. On flat ground, assume the classic south.
      facingDeg[i] = slopeDeg[i] < 1 ? 180 : ((Math.atan2(-dzdx, -dzdy) * 180) / Math.PI + 360) % 360;
    }
  }

  // --- Water: streams from flow accumulation + the flat, low Han River ------------
  // Every cell sends its rain to its lowest neighbour; cells that collect a lot are streams.
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => h[b] - h[a]);
  const flow = new Float32Array(n).fill(1);
  for (const i of order) {
    const c = i % cols, r = (i / cols) | 0;
    let best = -1, bestH = h[i];
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const cc = c + dc, rr = r + dr;
      if ((dc || dr) && cc >= 0 && rr >= 0 && cc < cols && rr < rows && h[rr * cols + cc] < bestH) {
        bestH = h[rr * cols + cc];
        best = rr * cols + cc;
      }
    }
    if (best >= 0) flow[best] += flow[i];
  }
  const streamCells = (3_000_000 / (cs * cs)) | 0; // catchment of ~3 km² makes a stream
  const isWater = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (flow[i] > streamCells || (h[i] < waterBelow && slopeDeg[i] < 1.2) || river?.[i]) isWater[i] = 1;
  }

  // Distance to the nearest water (metres), two-pass chamfer.
  const dist = new Float32Array(n).fill(1e9);
  for (let i = 0; i < n; i++) if (isWater[i]) dist[i] = 0;
  const diag = cs * Math.SQRT2;
  for (let pass = 0; pass < 2; pass++) {
    const fwd = pass === 0;
    for (let k = 0; k < n; k++) {
      const i = fwd ? k : n - 1 - k;
      const c = i % cols, r = (i / cols) | 0;
      const s = fwd ? -1 : 1;
      const look = (cc: number, rr: number, d: number) => {
        if (cc >= 0 && rr >= 0 && cc < cols && rr < rows) dist[i] = Math.min(dist[i], dist[rr * cols + cc] + d);
      };
      look(c + s, r, cs); look(c, r + s, cs); look(c + s, r + s, diag); look(c - s, r + s, diag);
    }
  }

  // --- Per-cell rays for 간룡, 장풍, 득수 -----------------------------------------
  const dragon = new Float32Array(n);
  const wind = new Float32Array(n);
  const water = new Float32Array(n);
  const spot = new Float32Array(n);
  const facing = new Float32Array(n);
  const rayAngle = new Float32Array(RAY_COUNT); // highest angle seen along each ray (degrees)
  const rayWater = new Uint8Array(RAY_COUNT);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (isWater[i]) continue; // water cells score 0 everywhere
      const h0 = h[i];
      const front = facingDeg[i];

      for (let k = 0; k < RAY_COUNT; k++) {
        const a = (k / RAY_COUNT) * 2 * Math.PI;
        const dx = Math.sin(a), dy = -Math.cos(a); // compass → grid
        let maxAngle = -90;
        let hitWater = 0;
        for (let s = 1; s <= Math.max(ENCLOSE_STEPS, WATER_STEPS); s++) {
          const cc = Math.round(c + dx * s), rr = Math.round(r + dy * s);
          if (cc < 0 || rr < 0 || cc >= cols || rr >= rows) break;
          if (s <= ENCLOSE_STEPS) {
            maxAngle = Math.max(maxAngle, (Math.atan((h[rr * cols + cc] - h0) / (s * cs)) * 180) / Math.PI);
          }
          if (s <= WATER_STEPS && isWater[rr * cols + cc]) hitWater = 1;
        }
        rayAngle[k] = maxAngle;
        rayWater[k] = hitWater;
      }

      // 장풍: average the ray angles that fall into each of the four sectors.
      let back = 0, nb = 0, left = 0, nl = 0, right = 0, nr = 0, fr = 0, nf = 0, frontWater = 0, nfw = 0;
      for (let k = 0; k < RAY_COUNT; k++) {
        const dir = (k / RAY_COUNT) * 360;
        if (angleDiff(dir, front + 180) <= 22.5) { back += rayAngle[k]; nb++; }
        if (angleDiff(dir, front - 90) <= 45) { left += rayAngle[k]; nl++; } // 청룡
        if (angleDiff(dir, front + 90) <= 45) { right += rayAngle[k]; nr++; } // 백호
        if (angleDiff(dir, front) <= 45) { fr += rayAngle[k]; nf++; } // 주작 / 명당 앞
        if (angleDiff(dir, front) <= 90) { frontWater += rayWater[k]; nfw++; }
      }
      back /= nb; left /= nl; right /= nr; fr /= nf;
      wind[i] =
        0.4 * smooth(back, 4, 20) +
        0.35 * smooth(Math.min(left, right), 1, 10) +
        0.25 * (1 - smooth(fr, 3, 12));

      // 간룡: walk straight back (uphill). Count how steadily the ground keeps rising.
      const ba = ((front + 180) * Math.PI) / 180;
      let prev = h0, top = h0, steady = 0, steps = 0;
      for (let s = 1; s <= DRAGON_STEPS; s++) {
        const cc = Math.round(c + Math.sin(ba) * s), rr = Math.round(r - Math.cos(ba) * s);
        if (cc < 0 || rr < 0 || cc >= cols || rr >= rows) break;
        const hs = h[rr * cols + cc];
        steps++;
        if (hs >= prev - 5) steady++; // a drop of more than 5 m is a "break" in the dragon
        prev = hs;
        top = Math.max(top, hs);
      }
      dragon[i] = steps ? smooth(top - h0, 20, 180) * (steady / steps) : 0;

      // 득수: near water (best around 300 m) and water lying in front of the site.
      const near = Math.exp(-(((dist[i] - 300) / 700) ** 2));
      water[i] = 0.55 * near + 0.45 * (frontWater / nfw);

      // 정혈: gentle slope, not a wet hollow, slightly raised (convex) ground.
      const sl = slopeDeg[i];
      const slopeFit = smooth(sl, 1, 3) * (1 - smooth(sl, 12, 25));
      const wet = smooth(Math.log(flow[i]), Math.log(10), Math.log(200));
      const mean = (at(c - 1, r) + at(c + 1, r) + at(c, r - 1) + at(c, r + 1)) / 4;
      const convex = 0.6 + 0.4 * smooth(h0 - mean, -1, 2);
      spot[i] = slopeFit * (1 - wet) * convex;

      // 좌향: 1 when facing south, 0 when facing north.
      facing[i] = (1 + Math.cos(((front - 180) * Math.PI) / 180)) / 2;
    }
  }

  return { dragon, wind, water, spot, facing, isWater, facingDeg, slopeDeg };
}

// Weighted average of the five criteria → the 명당 score.
export function totalScore(s: Scores, w: Weights): Float32Array {
  const n = s.isWater.length;
  const out = new Float32Array(n);
  const sum = w.dragon + w.wind + w.water + w.spot + w.facing || 1;
  for (let i = 0; i < n; i++) {
    out[i] =
      (w.dragon * s.dragon[i] + w.wind * s.wind[i] + w.water * s.water[i] + w.spot * s.spot[i] + w.facing * s.facing[i]) /
      sum;
  }
  return out;
}
