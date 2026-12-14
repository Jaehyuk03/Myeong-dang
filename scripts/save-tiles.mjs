// Saves the elevation tiles of every city (AWS Terrarium, zoom 12) into public/tiles, so the ground opens from
// the site itself, without waiting for AWS (app/terrain.ts asks for the saved tile first, AWS only if it is missing).
// The ground does not change: run once, and again only when a city is added or its box changes.
//   node scripts/save-tiles.mjs

import { mkdir, writeFile, access } from "node:fs/promises";
import { CITIES } from "../app/cities.ts";

const ZOOM = 12;
const SEOUL = { west: 126.76, east: 127.19, south: 37.41, north: 37.72 }; // as in app/MyeongdangMap.tsx
const boxes = [SEOUL, ...Object.values(CITIES).map((c) => c.bounds)];

// Web Mercator: lon/lat → tile number at ZOOM (as toPixel in app/terrain.ts)
const tile = (lon, lat) => {
  const n = 2 ** ZOOM, s = Math.sin((lat * Math.PI) / 180);
  return [Math.floor(((lon + 180) / 360) * n), Math.floor((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n)];
};

let saved = 0, kept = 0;
for (const b of boxes) {
  const [x0, y0] = tile(b.west, b.north), [x1, y1] = tile(b.east, b.south);
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      const file = `public/tiles/terrarium/${ZOOM}/${x}/${y}.png`;
      if (await access(file).then(() => true, () => false)) { kept++; continue; }
      const res = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${ZOOM}/${x}/${y}.png`);
      if (!res.ok) throw new Error(`tile ${x}/${y}: ${res.status}`);
      await mkdir(`public/tiles/terrarium/${ZOOM}/${x}`, { recursive: true });
      await writeFile(file, Buffer.from(await res.arrayBuffer()));
      saved++;
    }
  }
}
console.log(`tiles: ${saved} saved, ${kept} already there`);
