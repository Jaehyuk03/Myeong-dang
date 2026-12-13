// Saves the data of every city for the demo, so each opens at once instead of after a minute:
//   Seoul: places (subway, academies, hospitals, marts), apartment sales, and the 구 · 동 borders
//   New York and London: areas, stations, sales
// (대전 has its own script, scripts/save-daejeon.mjs, which needs no dev server.)
//   1. pnpm dev:mobile   (the app must be running: this asks its own /api/city for the live data)
//   2. pnpm save:cities
// The files go to public/data/<city>-<data>.json. The app reads them first; "실시간으로 다시 받기" in the panel asks the
// live APIs again. Run this again before a demo day to refresh them.

import { mkdir, writeFile } from "node:fs/promises";

const BASE = process.argv[2] ?? "https://localhost:3000";
// The local dev server uses its own (self-made) certificate for https; trust it, for this script only.
if (BASE.startsWith("https://localhost")) process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

await mkdir("public/data", { recursive: true });

// Seoul: the app's own /api/myeongdang (places take about a minute), and the borders from southkorea/seoul-maps
for (const data of ["places", "deals"]) {
  process.stdout.write(`seoul ${data} … `);
  const json = await (await fetch(`${BASE}/api/myeongdang?data=${data}`)).json();
  if (json.error) { console.log("failed:", json.error); process.exitCode = 1; continue; }
  await writeFile(`public/data/seoul-${data}.json`, JSON.stringify({ ...json, savedAt: new Date().toISOString() }));
  console.log("saved");
}
const MAPS = "https://raw.githubusercontent.com/southkorea/seoul-maps/master/kostat/2013/json/";
for (const [file, as] of [["seoul_municipalities_geo_simple.json", "seoul-gu"], ["seoul_submunicipalities_geo_simple.json", "seoul-dongs"]]) {
  await writeFile(`public/data/${as}.json`, await (await fetch(MAPS + file)).text());
  console.log(`${as} saved`);
}
for (const city of ["nyc", "london"]) {
  for (const data of ["areas", "stations", "deals"]) {
    process.stdout.write(`${city} ${data} … `);
    const res = await fetch(`${BASE}/api/city?city=${city}&data=${data}`);
    const json = await res.json();
    if (json.error || !json[data]) { console.log("failed:", json.error ?? res.status); process.exitCode = 1; continue; }
    await writeFile(`public/data/${city}-${data}.json`, JSON.stringify({ savedAt: new Date().toISOString(), [data]: json[data] }));
    console.log(`${json[data].length} saved`);
  }
}
