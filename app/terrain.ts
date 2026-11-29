// Loads real elevation for a lat/lon box from public "Terrarium" tiles
// (AWS Open Data, SRTM-based, ~30 m per pixel at zoom 12) and resamples it
// into a regular grid of `cellMeters` cells. Row 0 is north, column 0 is west.

export type Bounds = { west: number; east: number; south: number; north: number };

export type Terrain = {
  bounds: Bounds;
  cols: number;
  rows: number;
  cellMeters: number;
  height: Float32Array; // metres, index = row * cols + col
};

const ZOOM = 12;
const TILE = 256;
const TILE_URL = (x: number, y: number) =>
  `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${ZOOM}/${x}/${y}.png`;

// Web Mercator: lon/lat → global pixel position at ZOOM.
function toPixel(lon: number, lat: number) {
  const size = TILE * 2 ** ZOOM;
  const x = ((lon + 180) / 360) * size;
  const s = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size;
  return { x, y };
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("tile failed: " + url));
    img.src = url;
  });
}

export async function loadTerrain(bounds: Bounds, cellMeters: number): Promise<Terrain> {
  const topLeft = toPixel(bounds.west, bounds.north);
  const bottomRight = toPixel(bounds.east, bounds.south);
  const tx0 = Math.floor(topLeft.x / TILE);
  const ty0 = Math.floor(topLeft.y / TILE);
  const tx1 = Math.floor(bottomRight.x / TILE);
  const ty1 = Math.floor(bottomRight.y / TILE);

  // 1. Draw every tile into one big canvas.
  const canvas = document.createElement("canvas");
  canvas.width = (tx1 - tx0 + 1) * TILE;
  canvas.height = (ty1 - ty0 + 1) * TILE;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const jobs: Promise<void>[] = [];
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      jobs.push(loadImage(TILE_URL(tx, ty)).then((img) => ctx.drawImage(img, (tx - tx0) * TILE, (ty - ty0) * TILE)));
    }
  }
  await Promise.all(jobs);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;

  // Terrarium encoding: height = R * 256 + G + B / 256 - 32768
  const heightAt = (px: number, py: number) => {
    const x = Math.min(canvas.width - 1, Math.max(0, Math.round(px - tx0 * TILE)));
    const y = Math.min(canvas.height - 1, Math.max(0, Math.round(py - ty0 * TILE)));
    const i = (y * canvas.width + x) * 4;
    return pixels[i] * 256 + pixels[i + 1] + pixels[i + 2] / 256 - 32768;
  };

  // 2. Resample into the grid. Each cell averages a 3×3 patch of pixels.
  const midLat = (bounds.north + bounds.south) / 2;
  const widthM = (bounds.east - bounds.west) * 111320 * Math.cos((midLat * Math.PI) / 180);
  const heightM = (bounds.north - bounds.south) * 110540;
  const cols = Math.round(widthM / cellMeters);
  const rows = Math.round(heightM / cellMeters);
  const height = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    const lat = bounds.north - ((r + 0.5) / rows) * (bounds.north - bounds.south);
    for (let c = 0; c < cols; c++) {
      const lon = bounds.west + ((c + 0.5) / cols) * (bounds.east - bounds.west);
      const p = toPixel(lon, lat);
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) sum += heightAt(p.x + dx, p.y + dy);
      height[r * cols + c] = sum / 9;
    }
  }
  return { bounds, cols, rows, cellMeters, height };
}

// Grid cell → lat/lon (cell centre), and back.
export function cellToLatLon(t: Terrain, col: number, row: number) {
  const { bounds: b } = t;
  return {
    lat: b.north - ((row + 0.5) / t.rows) * (b.north - b.south),
    lon: b.west + ((col + 0.5) / t.cols) * (b.east - b.west),
  };
}

export function latLonToCell(t: Terrain, lat: number, lon: number) {
  const { bounds: b } = t;
  return {
    col: Math.floor(((lon - b.west) / (b.east - b.west)) * t.cols),
    row: Math.floor(((b.north - lat) / (b.north - b.south)) * t.rows),
  };
}
