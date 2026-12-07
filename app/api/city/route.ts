// Live data for the New York and London versions (app/CityMap.tsx). No keys needed.
//   GET /api/city?city=nyc|london&data=areas    → neighbourhood borders (NYC: ZIP code areas, London: wards)
//   GET /api/city?city=nyc|london&data=stations → subway / tube stations
//   GET /api/city?city=nyc|london&data=deals    → the newest apartment (flat) sales, live
//
// New York: NYC Open Data — Modified ZIP Code Tabulation Areas (pri4-ifjk), DOF Rolling Sales (usep-8jbt,
//           the last 12 months, updated monthly); data.ny.gov — MTA Subway Stations (39hk-dx4f).
// London:   ONS Open Geography — Wards (December 2024, generalised); TfL Unified API — tube and Elizabeth line;
//           HM Land Registry Price Paid (SPARQL, updated monthly); postcodes.io — postcode → lat/lon.
import type { NextRequest } from "next/server";

export const maxDuration = 120;
const LIVE = { cache: "no-store" } as const;
const round = (x: number) => Math.round(x * 1e5) / 1e5;

// NYC Open Data sometimes answers "Service unavailable" for a moment: try again, up to 4 times.
async function getJson(url: string, init: RequestInit = LIVE) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, init);
    if (res.ok) return res.json();
    if (attempt === 4) throw new Error(`${res.status} ${url.split("?")[0]}`);
    await new Promise((r) => setTimeout(r, 1500 * attempt));
  }
}

type Ring = [number, number][];
type Area = { name: string; code: string; ring: Ring; zips?: string[] };

// GeoJSON Polygon / MultiPolygon → its biggest outer ring (enough for borders and "which area is this cell in").
function biggestRing(geometry: { type: string; coordinates: unknown }): Ring {
  const polygons = (geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates) as Ring[][];
  const size = (r: Ring) => {
    let s = 0;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]);
    return Math.abs(s);
  };
  const ring = polygons.map((p) => p[0]).reduce((a, b) => (size(b) > size(a) ? b : a));
  // Skip points closer than ~30 m to the last one kept: the borders stay the same, the download gets small.
  const kept: Ring = [];
  for (const [x, y] of ring) {
    const last = kept[kept.length - 1];
    if (!last || Math.abs(x - last[0]) + Math.abs(y - last[1]) > 0.0003) kept.push([round(x), round(y)]);
  }
  return kept;
}

// Borders and stations change slowly: kept in server memory for a day. Deals are never kept.
const memo = new Map<string, { at: number; data: unknown }>();
async function kept(key: string, load: () => Promise<unknown>) {
  const m = memo.get(key);
  if (m && Date.now() - m.at < 86_400_000) return m.data;
  const data = await load();
  memo.set(key, { at: Date.now(), data });
  return data;
}

// ---- New York ----------------------------------------------------------------------
async function nycAreas(): Promise<Area[]> {
  const json = await getJson("https://data.cityofnewyork.us/resource/pri4-ifjk.geojson?$limit=500");
  return json.features
    .filter((f: { properties: { modzcta: string } }) => f.properties.modzcta !== "99999")
    .map((f: { properties: { modzcta: string; zcta: string }; geometry: { type: string; coordinates: unknown } }) => ({
      name: f.properties.modzcta,
      code: f.properties.modzcta,
      zips: f.properties.zcta.split(",").map((z) => z.trim()),
      ring: biggestRing(f.geometry),
    }));
}

// One station = one complex; its lines = the routes that stop there.
async function nycStations() {
  const rows: { complex_id: string; stop_name: string; daytime_routes: string; gtfs_latitude: string; gtfs_longitude: string }[] =
    await getJson("https://data.ny.gov/resource/39hk-dx4f.json?$limit=1000");
  const byComplex = new Map<string, { lat: number; lon: number; lines: Set<string>; name: string }>();
  for (const r of rows) {
    const s = byComplex.get(r.complex_id) ?? { lat: Number(r.gtfs_latitude), lon: Number(r.gtfs_longitude), lines: new Set<string>(), name: r.stop_name };
    for (const line of r.daytime_routes.split(" ")) if (line) s.lines.add(line);
    byComplex.set(r.complex_id, s);
  }
  return [...byComplex.values()].map((s) => [round(s.lat), round(s.lon), s.lines.size, s.name]);
}

// Co-op and condo apartments (the closest to a Seoul 아파트). Sales under $100,000 are transfers, not sales.
// Rolling Sales has no floor area, so the price is per flat; the kind of building is a control instead.
const NYC_KINDS = ["09 COOPS - WALKUP APARTMENTS", "10 COOPS - ELEVATOR APARTMENTS", "12 CONDOS - WALKUP APARTMENTS", "13 CONDOS - ELEVATOR APARTMENTS"];
async function nycDeals() {
  const q = new URLSearchParams({
    $select: "neighborhood,building_class_category,address,zip_code,year_built,sale_price,sale_date",
    $where: `building_class_category in (${NYC_KINDS.map((k) => `'${k}'`).join(",")}) and sale_price > 100000`,
    $order: "sale_date DESC",
    $limit: "50000",
  });
  const rows: Record<string, string>[] = await getJson(`https://data.cityofnewyork.us/resource/usep-8jbt.json?${q}`);
  return rows.map((r) => ({
    id: `${r.zip_code}-${r.address}-${r.sale_date}-${r.sale_price}`,
    name: `${r.address} · ${r.neighborhood}`,
    zip: r.zip_code,
    day: r.sale_date.slice(0, 10).replaceAll("-", ""),
    price: Number(r.sale_price),
    year: Number(r.year_built) || 0,
    condo: r.building_class_category.includes("CONDO") ? 1 : 0,
    elevator: r.building_class_category.includes("ELEVATOR") ? 1 : 0,
  }));
}

// ---- London ------------------------------------------------------------------------
async function londonAreas(): Promise<Area[]> {
  const q = new URLSearchParams({
    where: "LAD24CD LIKE 'E09%'", // the 33 London boroughs
    outFields: "WD24CD,WD24NM,LAD24NM", outSR: "4326", geometryPrecision: "5", f: "geojson",
  });
  const url = `https://services1.arcgis.com/ESMARspQHYMw9BZ9/arcgis/rest/services/Wards_December_2024_Boundaries_UK_BGC/FeatureServer/0/query?${q}`;
  const json = await getJson(url);
  return json.features.map((f: { properties: { WD24CD: string; WD24NM: string }; geometry: { type: string; coordinates: unknown } }) => ({
    name: f.properties.WD24NM,
    code: f.properties.WD24CD,
    ring: biggestRing(f.geometry),
  }));
}

async function londonStations() {
  const load = async (mode: string, type: string) => {
    const json = await getJson(`https://api.tfl.gov.uk/StopPoint/Mode/${mode}`);
    return (json.stopPoints as { stopType: string; commonName: string; lat: number; lon: number; lines: unknown[] }[])
      .filter((s) => s.stopType === type)
      .map((s) => [round(s.lat), round(s.lon), Math.max(1, s.lines.length), s.commonName]);
  };
  return [...(await load("tube", "NaptanMetroStation")), ...(await load("elizabeth-line", "NaptanRailStation"))];
}

// Postcodes do not move: their lat/lon are kept in server memory once looked up.
const postcodeAt = new Map<string, [number, number] | null>();
async function locate(postcodes: string[]) {
  const todo = [...new Set(postcodes)].filter((p) => !postcodeAt.has(p));
  const batches = Array.from({ length: Math.ceil(todo.length / 100) }, (_, k) => todo.slice(k * 100, k * 100 + 100));
  for (let k = 0; k < batches.length; k += 6) { // 6 requests at a time, 100 postcodes each
    await Promise.all(batches.slice(k, k + 6).map(async (batch) => {
      const res = await fetch("https://api.postcodes.io/postcodes", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ postcodes: batch }), ...LIVE,
      });
      const json = await res.json();
      for (const r of json.result as { query: string; result: { latitude: number; longitude: number } | null }[]) {
        postcodeAt.set(r.query, r.result ? [round(r.result.latitude), round(r.result.longitude)] : null);
      }
    }));
  }
}

// Flats (and maisonettes) sold in Greater London in the last 6 months. No floor area here either.
async function londonDeals() {
  const since = new Date(Date.now() - 180 * 86_400_000).toISOString().slice(0, 10);
  const query = `
    PREFIX lrppi: <http://landregistry.data.gov.uk/def/ppi/>
    PREFIX lrcommon: <http://landregistry.data.gov.uk/def/common/>
    PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
    SELECT ?id ?price ?date ?postcode ?street ?town ?newBuild WHERE {
      ?id lrppi:pricePaid ?price ; lrppi:transactionDate ?date ; lrppi:propertyAddress ?a ;
          lrppi:propertyType lrcommon:flat-maisonette ; lrppi:newBuild ?newBuild .
      ?a lrcommon:county "GREATER LONDON"^^xsd:string ; lrcommon:postcode ?postcode .
      OPTIONAL { ?a lrcommon:street ?street } OPTIONAL { ?a lrcommon:town ?town }
      FILTER (?date >= "${since}"^^xsd:date)
    }`;
  const res = await fetch(`https://landregistry.data.gov.uk/landregistry/query?${new URLSearchParams({ query })}`, {
    headers: { Accept: "application/sparql-results+json" }, ...LIVE,
  });
  type Cell = { value: string };
  const rows: Record<string, Cell>[] = (await res.json()).results.bindings;
  await locate(rows.map((r) => r.postcode.value));
  return rows.flatMap((r) => {
    const at = postcodeAt.get(r.postcode.value);
    if (!at) return [];
    return [{
      id: r.id.value.split("/").at(-2)!, // …/transaction/<id>/current
      name: `${r.street?.value ?? r.postcode.value} · ${r.town?.value ?? "London"}`,
      lat: at[0], lon: at[1],
      day: r.date.value.replaceAll("-", ""),
      price: Number(r.price.value),
      year: r.newBuild.value === "true" ? new Date().getFullYear() : 0,
    }];
  });
}

const SOURCES = {
  nyc: { areas: nycAreas, stations: nycStations, deals: nycDeals },
  london: { areas: londonAreas, stations: londonStations, deals: londonDeals },
} as const;

export async function GET(request: NextRequest) {
  const city = request.nextUrl.searchParams.get("city") as keyof typeof SOURCES;
  const data = request.nextUrl.searchParams.get("data") as "areas" | "stations" | "deals";
  const source = SOURCES[city]?.[data];
  if (!source) return Response.json({ error: "city = nyc | london, data = areas | stations | deals" }, { status: 400 });
  try {
    const result = data === "deals" ? await source() : await kept(`${city}:${data}`, source);
    return Response.json({ fetchedAt: new Date().toISOString(), [data]: result });
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 502 });
  }
}
