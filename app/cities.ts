import type { Bounds } from "./terrain";

// The other cities of 명당: the same three layers as Seoul (real ground, 살기 값 from 풍수, real price),
// with each city's own live data (app/api/city/route.ts).
//   area    = the unit that gets one 살기 값 and one 사기 값 (Seoul: 동)
//   centres = the business districts, for 일자리 (jobs)
//   waterBelow = flat ground lower than this (m) counts as river or sea (see fengshui.ts)

export type CityKey = "nyc" | "london";

export type City = {
  key: CityKey;
  name: string;
  place: string; // name of layer 1 in the 3D view
  area: string; // what one area is called
  bounds: Bounds;
  waterBelow: number;
  far: number; // camera distance, Seoul = 1
  money: (x: number) => string;
  centres: { name: string; lat: number; lon: number; weight: number }[];
  sources: string;
};

const usd = (x: number) => (x >= 1e6 ? `$${(x / 1e6).toFixed(2)}M` : `$${Math.round(x / 1000)}K`);
const gbp = (x: number) => (x >= 1e6 ? `£${(x / 1e6).toFixed(2)}M` : `£${Math.round(x / 1000)}K`);

export const CITIES: Record<CityKey, City> = {
  nyc: {
    key: "nyc",
    name: "뉴욕",
    place: "현실 뉴욕",
    area: "ZIP 구역",
    bounds: { west: -74.26, east: -73.69, south: 40.49, north: 40.92 },
    waterBelow: 1, // the harbour and the sea lie at 0 m or below; most land is higher
    far: 1.55,
    money: usd,
    centres: [
      { name: "Midtown", lat: 40.7549, lon: -73.984, weight: 1 },
      { name: "Lower Manhattan", lat: 40.7075, lon: -74.0113, weight: 0.9 },
      { name: "Downtown Brooklyn", lat: 40.6928, lon: -73.9903, weight: 0.6 },
    ],
    sources: "NYC Open Data: DOF Rolling Sales (최근 12개월, 매달 갱신), ZIP 구역 경계 · data.ny.gov: MTA 지하철역 · 지형: AWS Terrarium",
  },
  london: {
    key: "london",
    name: "런던",
    place: "현실 런던",
    area: "ward",
    bounds: { west: -0.52, east: 0.34, south: 51.28, north: 51.7 },
    waterBelow: 1, // the Thames is found by its flow (streams), not by height
    far: 1.7,
    money: gbp,
    centres: [
      { name: "City of London", lat: 51.5155, lon: -0.0922, weight: 1 },
      { name: "West End", lat: 51.5136, lon: -0.1365, weight: 0.9 },
      { name: "Canary Wharf", lat: 51.5054, lon: -0.0235, weight: 0.85 },
    ],
    sources: "HM Land Registry Price Paid (최근 6개월, 매달 갱신) · postcodes.io · ONS ward 경계 · TfL 지하철·엘리자베스선 · 지형: AWS Terrarium",
  },
};
