// Saves the data for Paris, the same three files as the other cities (public/data/paris-*.json):
//   areas    → the 80 quartiers administratifs (Ville de Paris, opendata.paris.fr)
//   stations → métro and RER stops, each with the number of lines that stop there (Île-de-France Mobilités)
//   deals    → every flat sold in Paris in the last full year (DVF géolocalisées, data.gouv.fr: the French state
//              publishes every sale with its price, floor area and place; it comes out twice a year)
//   river    → the Seine as lines (OpenStreetMap, Overpass): the elevation tiles alone miss it in the centre,
//              where it is narrow between high quais
// Prices are turned into an 84㎡ price (price × 84 / floor area), as Seoul shows them. No key needed.
//   node scripts/save-paris.mjs   (about half a minute)

import { writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";

const YEAR = 2025; // the newest full year in DVF (files.data.gouv.fr/geo-dvf/latest/csv/)
const BOX = { south: 48.81, north: 48.91, west: 2.21, east: 2.48 };
const round = (x) => Math.round(x * 1e5) / 1e5;
const save = (data, list) => writeFile(`public/data/paris-${data}.json`, JSON.stringify({ savedAt: new Date().toISOString(), [data]: list }));

// The biggest outer ring of a Polygon / MultiPolygon, without points closer than ~20 m
function biggestRing(geometry) {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  const size = (r) => { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]); return Math.abs(s); };
  const ring = polygons.map((p) => p[0]).reduce((a, b) => (size(b) > size(a) ? b : a));
  const kept = [];
  for (const [x, y] of ring) {
    const last = kept[kept.length - 1];
    if (!last || Math.abs(x - last[0]) + Math.abs(y - last[1]) > 0.0002) kept.push([round(x), round(y)]);
  }
  return kept;
}

// 1. Quartiers: "Odéon", in the 6th arrondissement
process.stdout.write("areas … ");
const geo = await (await fetch("https://opendata.paris.fr/api/explore/v2.1/catalog/datasets/quartier_paris/exports/geojson")).json();
const areas = geo.features.map((f) => ({
  name: f.properties.l_qu,
  gu: `${f.properties.c_ar}e`,
  code: f.properties.c_quinsee,
  ring: biggestRing(f.geometry),
}));
await save("areas", areas);
console.log(`${areas.length} saved`);

// 2. Stations: métro and RER stops; one station = one name, its lines = the routes that stop there
process.stdout.write("stations … ");
const stops = await (await fetch("https://data.iledefrance-mobilites.fr/api/explore/v2.1/catalog/datasets/arrets-lignes/exports/json?where=" + encodeURIComponent('mode="Metro" or mode="RER"'))).json();
const byName = new Map();
for (const s of stops) {
  const lat = Number(s.stop_lat), lon = Number(s.stop_lon);
  if (!(lat > BOX.south && lat < BOX.north && lon > BOX.west && lon < BOX.east)) continue;
  const name = s.stop_name.trim();
  const st = byName.get(name) ?? { lat: 0, lon: 0, n: 0, lines: new Set() };
  st.lat += lat; st.lon += lon; st.n++;
  st.lines.add(`${s.mode} ${s.route_long_name}`);
  byName.set(name, st);
}
const stations = [...byName].map(([name, s]) => [round(s.lat / s.n), round(s.lon / s.n), s.lines.size, name]);
await save("stations", stations);
console.log(`${stations.length} saved`);

// 3. The Seine: its centre lines, [lon, lat] points
process.stdout.write("river … ");
const q = `[out:json][timeout:60];way["waterway"="river"]["name"="La Seine"](${BOX.south},${BOX.west},${BOX.north},${BOX.east});out geom;`;
let osm;
for (let tries = 0; tries < 3 && !osm; tries++) { // Overpass is sometimes busy: wait and ask again
  const res = await fetch("https://overpass-api.de/api/interpreter", { method: "POST", headers: { "User-Agent": "myeongdang-map/1.0 (student exhibition)" }, body: new URLSearchParams({ data: q }) });
  if (res.ok && res.headers.get("content-type")?.includes("json")) osm = await res.json();
  else await new Promise((r) => setTimeout(r, 10000));
}
if (!osm) throw new Error("Overpass is busy: try again in a minute");
const river = osm.elements.map((w) => w.geometry.map((p) => [round(p.lon), round(p.lat)]));
await save("river", river);
console.log(`${river.length} lines saved`);

// 4. Sales of flats. One sale (id_mutation) can have several rows: a flat with its cellar or parking space is
// kept (the price is for the whole), a sale of several flats at once is left out (no single floor area).
process.stdout.write("deals … ");
const gz = await (await fetch(`https://files.data.gouv.fr/geo-dvf/latest/csv/${YEAR}/departements/75.csv.gz`)).arrayBuffer();
const lines = gunzipSync(Buffer.from(gz)).toString("utf8").trim().split("\n");
const head = lines[0].split(",");
const col = Object.fromEntries(head.map((h, i) => [h, i]));
const sales = new Map();
for (const line of lines.slice(1)) {
  const r = line.split(",");
  if (r.length !== head.length || r[col.nature_mutation] !== "Vente") continue;
  const id = r[col.id_mutation];
  const s = sales.get(id) ?? { flats: 0, others: 0, area: 0, row: r };
  if (r[col.type_local] === "Appartement") { s.flats++; s.area = Number(r[col.surface_reelle_bati]); s.row = r; }
  else if (r[col.type_local] && r[col.type_local] !== "Dépendance") s.others++;
  sales.set(id, s);
}
const deals = [];
for (const [id, s] of sales) {
  if (s.flats !== 1 || s.others || s.area < 9) continue;
  const r = s.row;
  const euro = Number(r[col.valeur_fonciere]), lat = Number(r[col.latitude]), lon = Number(r[col.longitude]);
  const perM2 = euro / s.area;
  if (!lat || !lon || perM2 < 3000 || perM2 > 40000) continue; // not a market sale, or a mistyped area
  deals.push({
    id,
    name: `${r[col.adresse_numero]} ${r[col.adresse_nom_voie]} · ${r[col.code_postal]}`.trim(),
    lat: round(lat), lon: round(lon),
    day: r[col.date_mutation].replaceAll("-", ""),
    price: Math.round(perM2 * 84), // as if 84㎡
    year: 0,
  });
}
await save("deals", deals);
console.log(`${deals.length} flats saved (of ${sales.size} sales)`);
