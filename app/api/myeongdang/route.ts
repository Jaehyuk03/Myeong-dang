// Live data for 명당 Myeong-dang (app/page.tsx). Runs on the server, keys from .env.local (Vercel: project env vars).
//   GET /api/myeongdang?data=places → subway stations, academies, hospitals, clinics, marts (live APIs)
//   GET /api/myeongdang?data=deals  → the newest apartment sales in Seoul (live, no cache)
import type { NextRequest } from "next/server";

const DATA_KEY = process.env.DATA_GO_KR_KEY;
const SEOUL_KEY = process.env.SEOUL_OPEN_DATA_KEY;

const SEOUL_BOX = { south: 37.41, north: 37.72, west: 126.76, east: 127.19 };
const inSeoul = (lat: number, lon: number) =>
  lat > SEOUL_BOX.south && lat < SEOUL_BOX.north && lon > SEOUL_BOX.west && lon < SEOUL_BOX.east;
const round = (x: number) => Math.round(x * 1e5) / 1e5;

// Every upstream call is live (no fetch cache). Places change slowly, so a full, successful
// set of places is kept in server memory for an hour; deals are never kept.
const LIVE = { cache: "no-store" } as const;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const maxDuration = 300; // the first load of places takes about a minute
let placesMemo: { at: number; data: unknown } | null = null;

// 서울 열린데이터광장 subwayStationMaster. Same name = one station; count its lines.
async function stations() {
  const res = await fetch(`http://openapi.seoul.go.kr:8088/${SEOUL_KEY}/json/subwayStationMaster/1/1000/`, LIVE);
  const rows: { BLDN_NM: string; ROUTE: string; LAT: string; LOT: string }[] = (await res.json()).subwayStationMaster.row;
  const byName = new Map<string, { lat: number; lon: number; lines: Set<string> }>();
  for (const r of rows) {
    const lat = Number(r.LAT), lon = Number(r.LOT);
    if (!inSeoul(lat, lon)) continue;
    const s = byName.get(r.BLDN_NM) ?? { lat, lon, lines: new Set<string>() };
    s.lines.add(r.ROUTE);
    byName.set(r.BLDN_NM, s);
  }
  return [...byName].map(([name, s]) => [round(s.lat), round(s.lon), s.lines.size, name]);
}

// 소상공인시장진흥공단 상가(상권)정보 for all of Seoul, one business category.
// data.go.kr allows only a few calls per second, so pages go one after another;
// a page that is refused is tried again (up to 4 times, waiting a bit longer each time).
type ShopPage = { totalCount: number; items?: { lat: number; lon: number }[] };
async function shops(category: string) {
  const page = async (pageNo: number): Promise<ShopPage> => {
    const q = new URLSearchParams({
      serviceKey: DATA_KEY!, divId: "ctprvnCd", key: "11", indsMclsCd: category, type: "json", numOfRows: "1000", pageNo: String(pageNo),
    });
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(`https://apis.data.go.kr/B553077/api/open/sdsc2/storeListInDong?${q}`, LIVE);
      const text = await res.text();
      try {
        const body = JSON.parse(text).body;
        if (body) return body;
      } catch {}
      if (attempt === 5) throw new Error(`상가 ${category} page ${pageNo}: ${text.slice(0, 120)}`);
      await wait(2000 * attempt);
    }
  };
  const first = await page(1);
  const pages = [first];
  for (let p = 2; p <= Math.ceil(first.totalCount / 1000); p++) {
    await wait(150);
    pages.push(await page(p));
  }
  return pages
    .flatMap((b) => b.items ?? [])
    .filter((it) => inSeoul(it.lat, it.lon))
    .map((it) => [round(it.lat), round(it.lon)]);
}

// 서울 열린데이터광장 tbLnOpendataRtmsV (서울시 부동산 실거래가 정보), newest first.
// The 국토교통부 data.go.kr API answers "HTTP 에러 (04)": its origin server address is gone.
async function deals() {
  const PAGES = 10; // 10 × 1000 newest reports of every kind (about two months); apartments are kept
  const rows = (
    await Promise.all(
      Array.from({ length: PAGES }, async (_, k) => {
        const url = `http://openapi.seoul.go.kr:8088/${SEOUL_KEY}/json/tbLnOpendataRtmsV/${k * 1000 + 1}/${(k + 1) * 1000}/`;
        const res = await fetch(url, { cache: "no-store" });
        return (await res.json()).tbLnOpendataRtmsV.row as Record<string, string | number>[];
      }),
    )
  ).flat();
  return rows
    .filter((r) => r.BLDG_USG === "아파트" && !r.RTRCN_DAY && Number(r.ARCH_AREA) > 0)
    .map((r) => ({
      id: `${r.CGG_CD}-${r.STDG_CD}-${r.MNO}-${r.SNO}-${r.CTRT_DAY}-${r.FLR}-${r.THING_AMT}`,
      gu: String(r.CGG_NM),
      dong: String(r.STDG_NM),
      name: String(r.BLDG_NM),
      day: String(r.CTRT_DAY), // yyyymmdd
      amount: Number(r.THING_AMT), // 만원
      area: Number(r.ARCH_AREA), // m²
      floor: Number(r.FLR),
      year: Number(r.ARCH_YR) || 0, // 건축년도
    }));
}

export async function GET(request: NextRequest) {
  if (!DATA_KEY || !SEOUL_KEY) {
    return Response.json({ error: "DATA_GO_KR_KEY and SEOUL_OPEN_DATA_KEY are missing on the server." }, { status: 500 });
  }
  try {
    if (request.nextUrl.searchParams.get("data") === "deals") {
      return Response.json({ fetchedAt: new Date().toISOString(), deals: await deals() });
    }
    if (placesMemo && Date.now() - placesMemo.at < 3600_000) return Response.json(placesMemo.data);
    const st = await stations();
    const academies = await shops("P105"); // 입시·교과 학원
    const hospitals = await shops("Q101"); // 병원
    const clinics = await shops("Q102"); // 의원
    const marts = await shops("G204"); // 슈퍼마켓·편의점
    const data = { fetchedAt: new Date().toISOString(), stations: st, academies, hospitals, clinics, marts };
    placesMemo = { at: Date.now(), data };
    return Response.json(data);
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 502 });
  }
}
