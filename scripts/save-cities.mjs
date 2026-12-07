// Saves the New York and London data for the demo, so those cities open at once instead of after a minute.
//   1. pnpm dev:mobile   (the app must be running: this asks its own /api/city for the live data)
//   2. pnpm save:cities
// The files go to public/data/<city>-<data>.json. The app reads them first; "실시간으로 다시 받기" in the panel asks the
// live APIs again. Run this again before a demo day to refresh them.

import { mkdir, writeFile } from "node:fs/promises";

const BASE = process.argv[2] ?? "https://localhost:3000";
// The local dev server uses its own (self-made) certificate for https; trust it, for this script only.
if (BASE.startsWith("https://localhost")) process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

await mkdir("public/data", { recursive: true });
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
