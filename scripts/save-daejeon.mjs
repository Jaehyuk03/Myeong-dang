// Saves the data for 대전 (Daejeon), the same three files as the other cities (public/data/daejeon-*.json):
//   areas    → 행정동 borders (vuski/admdongkor, from 통계청, ver20261001)
//   stations → 대전 도시철도 1호선 and the two big train stations (OpenStreetMap, Overpass)
//   deals    → apartment sales of the last 6 months (국토교통부 아파트 매매 실거래가, data.go.kr, DATA_GO_KR_KEY)
// A sale only names its 법정동, so each 법정동 is looked up once on OpenStreetMap (Nominatim, one a second) and
// the sale is placed there; the app then finds the 행정동 that point is in (like Seoul: sales at their 법정동 centre).
// Prices are turned into an 84㎡ price (price × 84 / floor area), as Seoul shows them.
//   node scripts/save-daejeon.mjs   (about 4 minutes; no dev server needed)

import { readFile, writeFile } from "node:fs/promises";

const env = Object.fromEntries((await readFile(".env.local", "utf8")).split("\n").filter((l) => l.includes("=")).map((l) => {
  const k = l.indexOf("=");
  return [l.slice(0, k).trim(), l.slice(k + 1).trim().replace(/^"|"$/g, "")];
}));
const KEY = env.DATA_GO_KR_KEY;
if (!KEY) throw new Error("DATA_GO_KR_KEY is missing in .env.local");

const BOX = { south: 36.18, north: 36.5, west: 127.24, east: 127.56 };
const GU = { 30110: "동구", 30140: "중구", 30170: "서구", 30200: "유성구", 30230: "대덕구" };
const round = (x) => Math.round(x * 1e5) / 1e5;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const UA = { "User-Agent": "myeongdang-map/1.0 (student exhibition)" };
const save = (data, list) => writeFile(`public/data/daejeon-${data}.json`, JSON.stringify({ savedAt: new Date().toISOString(), [data]: list }));

// The biggest outer ring of a Polygon / MultiPolygon, without points closer than ~30 m
function biggestRing(geometry) {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  const size = (r) => { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]); return Math.abs(s); };
  const ring = polygons.map((p) => p[0]).reduce((a, b) => (size(b) > size(a) ? b : a));
  const kept = [];
  for (const [x, y] of ring) {
    const last = kept[kept.length - 1];
    if (!last || Math.abs(x - last[0]) + Math.abs(y - last[1]) > 0.0003) kept.push([round(x), round(y)]);
  }
  return kept;
}
const inside = (lon, lat, ring) => {
  let yes = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) yes = !yes;
  }
  return yes;
};

// 1. 행정동 borders
process.stdout.write("areas … ");
const geo = await (await fetch("https://raw.githubusercontent.com/vuski/admdongkor/master/ver20261001/HangJeongDong_ver20261001.geojson")).json();
const areas = geo.features
  .filter((f) => f.properties.sidonm === "대전광역시")
  .map((f) => ({ name: f.properties.adm_nm.split(" ").at(-1), gu: f.properties.sggnm, code: f.properties.adm_cd2, ring: biggestRing(f.geometry) }));
await save("areas", areas);
console.log(`${areas.length} saved`);

// 2. Stations: the metro line, and 대전역 · 서대전역 (KTX), which count as two lines
process.stdout.write("stations … ");
const q = `[out:json][timeout:60];(node["railway"="station"]["station"="subway"](${BOX.south},${BOX.west},${BOX.north},${BOX.east});node["railway"="station"]["name"~"^(대전|서대전)$"](${BOX.south},${BOX.west},${BOX.north},${BOX.east}););out;`;
const osm = await (await fetch("https://overpass-api.de/api/interpreter", { method: "POST", headers: UA, body: new URLSearchParams({ data: q }) })).json();
const byName = new Map();
for (const n of osm.elements) {
  const name = (n.tags.name ?? "").replace(/역$/, "");
  const train = n.tags.station !== "subway";
  const s = byName.get(name) ?? { lat: n.lat, lon: n.lon, lines: 0 };
  s.lines = Math.max(s.lines, train ? 2 : 1);
  byName.set(name, s);
}
const stations = [...byName].map(([name, s]) => [round(s.lat), round(s.lon), s.lines, name]);
await save("stations", stations);
console.log(`${stations.length} saved`);

// 3. Sales: every 구, the last 6 months
process.stdout.write("deals … ");
const months = [];
for (let k = 0; k < 6; k++) {
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - k);
  months.push(`${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}`);
}
const rows = [];
for (const code of Object.keys(GU)) {
  for (const ym of months) {
    for (let page = 1; ; page++) {
      const url = `https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade?serviceKey=${KEY}&LAWD_CD=${code}&DEAL_YMD=${ym}&numOfRows=1000&pageNo=${page}&_type=json`;
      const body = (await (await fetch(url)).json()).response.body;
      const items = body.items?.item ?? [];
      rows.push(...(Array.isArray(items) ? items : [items]));
      if (page * 1000 >= body.totalCount) break;
    }
    await wait(150);
  }
}
const sales = rows.filter((r) => !String(r.cdealType ?? "").trim() && Number(r.excluUseAr) > 0); // cancelled sales left out
console.log(`${sales.length} sales`);

// 4. Each 법정동 once: where is it?
const places = new Map();
for (const r of sales) places.set(`${GU[r.sggCd]} ${r.umdNm.trim()}`, null);
process.stdout.write(`법정동 ${places.size} … `);
for (const name of places.keys()) {
  const url = `https://nominatim.openstreetmap.org/search?${new URLSearchParams({ q: `대전광역시 ${name}`, format: "json", limit: "1", countrycodes: "kr" })}`;
  const [hit] = await (await fetch(url, { headers: UA })).json();
  if (hit) places.set(name, [round(Number(hit.lat)), round(Number(hit.lon))]);
  await wait(1100); // Nominatim: at most one a second
}
// Not found, or found outside 대전: the 행정동 of the same name stem in the same 구 ("관평동" → "관평동", "월평동" → "월평1동")
const stem = (s) => s.replace(/[0-9·.,]+/g, "").replace(/(동|가)$/, "");
const centre = (ring) => [round(ring.reduce((t, p) => t + p[1], 0) / ring.length), round(ring.reduce((t, p) => t + p[0], 0) / ring.length)];
let byStem = 0, lost = 0;
for (const [name, at] of places) {
  const [gu, dong] = name.split(" ");
  const ok = at && areas.some((a) => inside(at[1], at[0], a.ring));
  if (ok) continue;
  const a = areas.find((x) => x.gu === gu && stem(x.name) === stem(dong));
  if (a) { places.set(name, centre(a.ring)); byStem++; } else { places.set(name, null); lost++; }
}
console.log(`found ${places.size - byStem - lost}, by name ${byStem}, not placed ${lost}`);

const deals = sales.flatMap((r) => {
  const at = places.get(`${GU[r.sggCd]} ${r.umdNm.trim()}`);
  if (!at) return [];
  const won = Number(String(r.dealAmount).replaceAll(",", "")) * 10000;
  return [{
    id: `${r.sggCd}-${r.umdNm.trim()}-${r.jibun}-${r.dealYear}${r.dealMonth}${r.dealDay}-${r.floor}-${r.dealAmount}`,
    name: `${String(r.aptNm).trim()} · ${r.umdNm.trim()}`,
    lat: at[0], lon: at[1],
    day: `${r.dealYear}${String(r.dealMonth).padStart(2, "0")}${String(r.dealDay).padStart(2, "0")}`,
    price: Math.round((won * 84) / Number(r.excluUseAr)), // as if 84㎡
    year: Number(r.buildYear) || 0,
  }];
});
await save("deals", deals);
console.log(`deals ${deals.length} saved`);
