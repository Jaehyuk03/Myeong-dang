import type { Bounds } from "./terrain";

// The other cities of 명당: the same three layers as Seoul (real ground, 살기 값 from 풍수, real price),
// with each city's own live data (app/api/city/route.ts).
//   area    = the unit that gets one 살기 값 and one 사기 값 (Seoul: 동)
//   centres = the business districts, for 일자리 (jobs)
//   waterBelow = flat ground lower than this (m) counts as river or sea (see fengshui.ts)

export type CityKey = "nyc" | "london" | "daejeon" | "paris";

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
  unit?: string; // what one price is (default: one home); 대전: an 84㎡ flat, as in Seoul
  river?: number; // a river drawn from public/data/<city>-river.json, this many metres wide (Paris: the Seine)
  savedOnly?: boolean; // only the saved files (made by a script, not by /api/city): no "실시간으로 다시 받기"
  homesOnly?: boolean; // pillars only within 500 m of a flat that was sold (each sale has its own place), so mountains and parks stay smooth ground, as in Seoul
};

const usd = (x: number) => (x >= 1e6 ? `$${(x / 1e6).toFixed(2)}M` : `$${Math.round(x / 1000)}K`);
const eok = (x: number) => `${(x / 1e8).toFixed(1)}억`; // won → 억, like Seoul
const eur = (x: number) => (x >= 1e6 ? `€${(x / 1e6).toFixed(2)}M` : `€${Math.round(x / 1000)}K`);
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
  daejeon: {
    key: "daejeon",
    name: "대전",
    place: "현실 대전",
    area: "행정동",
    bounds: { west: 127.24, east: 127.56, south: 36.18, north: 36.5 },
    waterBelow: 1, // 갑천 · 유등천 · 대전천 lie well above the sea: found by their flow, as in London
    far: 1.05,
    money: eok, // an 84㎡ price, as in Seoul
    centres: [
      { name: "둔산 (정부대전청사 · 시청)", lat: 36.3504, lon: 127.3845, weight: 1 },
      { name: "대덕연구단지", lat: 36.3746, lon: 127.3653, weight: 0.85 },
      { name: "원도심 (대전역 · 중앙로)", lat: 36.3289, lon: 127.4275, weight: 0.7 },
    ],
    sources: "국토교통부 아파트 매매 실거래가 (data.go.kr, 최근 6개월, 84㎡로 환산) · 행정동 경계 (통계청, vuski/admdongkor) · 도시철도·대전역 (OpenStreetMap) · 지형: AWS Terrarium",
    unit: "84㎡",
    savedOnly: true,
    homesOnly: true,
  },
  paris: {
    key: "paris",
    name: "파리",
    place: "현실 파리",
    area: "quartier",
    bounds: { west: 2.21, east: 2.48, south: 48.81, north: 48.91 },
    waterBelow: 1, // the Seine is drawn from OpenStreetMap (river below): the elevation tiles miss it in the centre
    river: 150,
    far: 0.65,
    money: eur, // an 84㎡ price, as in Seoul
    centres: [
      { name: "Triangle d'Or (8e)", lat: 48.8698, lon: 2.3075, weight: 1 },
      { name: "Opéra · Grands Boulevards", lat: 48.8719, lon: 2.3316, weight: 0.9 },
      { name: "La Défense", lat: 48.8919, lon: 2.2385, weight: 0.8 },
    ],
    sources: "DVF géolocalisées (data.gouv.fr, 2025년 아파트 매매 전부, 84㎡로 환산, 반년마다 갱신) · quartier 경계 (Ville de Paris) · 지하철 · RER (Île-de-France Mobilités) · 지형: AWS Terrarium",
    unit: "84㎡",
    savedOnly: true,
    homesOnly: true,
  },
};
