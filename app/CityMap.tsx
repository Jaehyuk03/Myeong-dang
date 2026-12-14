"use client";

import { Canvas } from "@react-three/fiber";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CITIES, type City, type CityKey } from "./cities";
import { computeScores, type Scores } from "./fengshui";
import { Breakdown } from "./Layers";
import { Blocks, type BuyLook, type ColumnStyle } from "./Blocks";
import { Section, TouchPanel, routeSummary, type Pose, type Route } from "./Touch";
import type { GapControl } from "./Gap";
import { districtOfCells, type District } from "./modern";
import { PALETTES, type Palette } from "./palettes";
import type { Role } from "./sync";
import { cellValues, priceModel, type Feature } from "./price";
import { latLonToCell, loadTerrain, riverCells, type Terrain } from "./terrain";
import { tr, type Lang } from "./lang";
import styles from "./page.module.css";

// 명당 for New York and London, at a moderate level: the 살기 · 사기 view only, mouse instead of hands.
// Same recipe as Seoul (MyeongdangMap.tsx): 풍수 from the real terrain, a hedonic model on live sales,
// 살기 값 = the price with 일자리 and 역세권 as plain as a plain area of the city, 사기 값 = the rest.

const CELL_METERS = 100;

type Station = [number, number, number, string]; // lat, lon, lines, name
type CityDeal = { id: string; name: string; day: string; price: number; year: number; zip?: string; lat?: number; lon?: number; condo?: number; elevator?: number };
type Area = District & { zips?: string[] };

// One city's data, loaded and worked out together. Kept after the first visit, so going back to a city is quick.
type CityData = { key: CityKey; terrain: Terrain; fs: Scores; areas: Area[]; cellArea: Int16Array; stations: Station[]; deals: CityDeal[] };
const loaded = new Map<CityKey, CityData>();
const NO_AREAS: Area[] = [], NO_DEALS: CityDeal[] = [];

const smooth = (x: number, a: number, b: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// The modern features of each cell: 일자리 and 역세권 (사기), 물가·남향 (살기, like Seoul's 한강·남향).
const fitSaved = new WeakMap<CityDeal[], { model: ReturnType<typeof priceModel>; r2Flat: number; r2Live: number }>();
const modernSaved = new WeakMap<Scores, ReturnType<typeof modernOf>>(); // per city, kept like its data
function modernOf(t: Terrain, fs: Scores, city: City, stations: Station[]) {
  const { cols, rows, cellMeters: cs } = t;
  const n = cols * rows;
  const midLat = (t.bounds.north + t.bounds.south) / 2;
  const kmPerLon = 111.32 * Math.cos((midLat * Math.PI) / 180), kmPerLat = 110.54;
  const jobs = new Float32Array(n), station = new Float32Array(n), view = new Float32Array(n);

  // Distance to the nearest water in metres (two passes over the grid).
  const dist = new Float32Array(n).fill(1e9);
  for (let i = 0; i < n; i++) if (fs.isWater[i]) dist[i] = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (let k = 0; k < n; k++) {
      const i = pass === 0 ? k : n - 1 - k, s = pass === 0 ? -1 : 1;
      const c = i % cols, r = (i / cols) | 0;
      const look = (cc: number, rr: number, d: number) => {
        if (cc >= 0 && rr >= 0 && cc < cols && rr < rows) dist[i] = Math.min(dist[i], dist[rr * cols + cc] + d);
      };
      look(c + s, r, cs); look(c, r + s, cs); look(c + s, r + s, cs * Math.SQRT2); look(c - s, r + s, cs * Math.SQRT2);
    }
  }

  for (let i = 0; i < n; i++) {
    if (fs.isWater[i]) continue;
    const lat = t.bounds.north - (((i / cols) | 0) + 0.5) / rows * (t.bounds.north - t.bounds.south);
    const lon = t.bounds.west + ((i % cols) + 0.5) / cols * (t.bounds.east - t.bounds.west);
    const km = (la: number, lo: number) => Math.hypot((lo - lon) * kmPerLon, (la - lat) * kmPerLat);
    // 일자리: the best business district, full within 2 km, gone by 15 km.
    for (const c of city.centres) jobs[i] = Math.max(jobs[i], c.weight * (1 - smooth(km(c.lat, c.lon), 2, 15)));
    // 역세권: 1 within 300 m of a station, 0 beyond 1.2 km. Stations with 2+ lines reach further.
    for (const [la, lo, lines] of stations) {
      const m = km(la, lo) * 1000, reach = lines >= 2 ? 1.25 : 1;
      station[i] = Math.max(station[i], (1 - smooth(m / reach, 300, 1200)) * (lines >= 2 ? 1 : 0.85));
    }
    // 물가·남향: close to water (70%) and facing south (30%).
    view[i] = 0.7 * (1 - smooth(dist[i], 200, 2500)) + 0.3 * fs.facing[i];
  }
  return { jobs, station, view };
}

const FEATURES: Feature[] = [
  { key: "dragon", label: "간룡", side: "live" },
  { key: "wind", label: "장풍", side: "live" },
  { key: "water", label: "득수", side: "live" },
  { key: "spot", label: "정혈", side: "live" },
  { key: "facing", label: "좌향", side: "live" },
  { key: "view", label: "물가·남향", side: "live" },
  { key: "jobs", label: "일자리", side: "buy" },
  { key: "station", label: "역세권", side: "buy" },
];

// role: "solo" = /nyc, /london, /daejeon or /paris alone; "screen" = the map only; "ipad" = the panel only.
// On the screen and the iPad, MyeongdangMap hands in the shared spread, pick and city (so they follow the relay and the hands).
type Shared<T> = React.Dispatch<React.SetStateAction<T>>;
// The screen of the show: the left wall, 1920 × 602. The map keeps that shape, as large as the window allows, black around it.
// On the screen, ScreenPlace.tsx sets how far down the window it sits (--frame-top), so it ends where the wall meets the
// floor, and how much taller than 1920 × 602 it is (--frame-stretch, 1 = that shape).
export const SCREEN_FRAME: React.CSSProperties = {
  position: "absolute", left: "50%", top: "var(--frame-top, 0px)", transform: "translateX(-50%)",
  width: "min(100vw, calc(100vh * 1920 / 602))", height: "calc(min(100vh, 100vw * 602 / 1920) * var(--frame-stretch, 1))",
};

export function CityMap({ city: cityKey, role = "solo", spread: sharedSpread, onSpread, pick: sharedPick, onPick, onCity, control, link, columns, buyLook, palette = PALETTES[1], route = null, onRoute, touch = false, onTouch, onPose, pose, cityButtons, cityPicker, handsButton, lang = "ko" }: {
  city: CityKey;
  role?: Role;
  spread?: number;
  onSpread?: Shared<number>;
  pick?: number | null;
  onPick?: Shared<number | null>;
  onCity?: (city: "seoul" | CityKey) => void;
  control?: React.RefObject<GapControl | null>;
  link?: { text: string; connected: boolean };
  columns?: ColumnStyle; // the Seoul tweaks (Blocks.tsx), so all three cities look alike
  buyLook?: BuyLook;
  palette?: Palette; // the colour theme chosen on the iPad
  route?: Route | null; // a line drawn on the iPad's touch map (Touch.tsx)
  onRoute?: (route: Route | null) => void;
  touch?: boolean; // the iPad: the map to touch instead of the panels
  onTouch?: (touch: boolean) => void;
  onPose?: (pose: Pose) => void; // iPad: the touch map's pose, to the screen
  handsButton?: React.ReactNode; // iPad: the ✋ button, beside the pillar slider
  pose?: React.MutableRefObject<Pose | null>; // screen: the iPad's last pose, which sets the view
  cityButtons?: React.ReactNode;
  cityPicker?: React.ReactNode; // the iPad's city switcher (CityPicker.tsx)
  lang?: Lang; // Korean or English, on the screen and the touch view (lang.ts)
}) {
  const city = CITIES[cityKey];
  const en = lang === "en", cityName = tr(lang, city.name);
  const router = useRouter();
  // The city on the map. While the next one loads, the last one's map stays (its 3D view is not rebuilt), without pillars.
  const [shown, setShown] = useState<CityData | null>(null);
  const data = shown?.key === city.key ? shown : null;
  const terrain = data?.terrain ?? null, fs = data?.fs ?? null, cellArea = data?.cellArea ?? null, stations = data?.stations ?? null;
  const areas = data?.areas ?? NO_AREAS, deals = data?.deals ?? NO_DEALS;
  const [status, setStatus] = useState("");
  // The demo opens with the data saved by `pnpm save:cities` (public/data); "실시간으로 다시 받기" asks the live APIs.
  const [live, setLive] = useState(false);
  const [savedAt, setSavedAt] = useState("");
  const [error, setError] = useState("");
  const [ownSpread, setOwnSpread] = useState(0.6);
  const [ownPick, setOwnPick] = useState<number | null>(null);
  const spread = sharedSpread ?? ownSpread, setSpread = onSpread ?? setOwnSpread;
  const pick = sharedPick !== undefined ? sharedPick : ownPick, setPick = onPick ?? setOwnPick;
  const goTo = (c: "seoul" | CityKey) => (onCity ? onCity(c) : router.push(c === "seoul" ? "/" : `/${c}`));
  const [panelOpen, setPanelOpen] = useState(true);
  const wheelSpread = useCallback((dy: number) => setSpread((s) => Math.min(1, Math.max(0, s + dy * 0.0015))), [setSpread]);

  useEffect(() => {
    const api = (data: string) => fetch(live ? `/api/city?city=${city.key}&data=${data}` : `/data/${city.key}-${data}.json`)
      .then((r) => r.json()).then((j) => {
        if (j.error) throw new Error(j.error);
        if (j.savedAt) setSavedAt(j.savedAt.slice(0, 10));
        return j[data];
      });
    setError("");
    const before = !live && loaded.get(city.key);
    if (before) { setShown(before); setStatus(""); return; } // seen before: at once
    let gone = false; // switched on before this one was ready: stop, so a quick swipe past it costs nothing
    setStatus(`${city.name} 지형 불러오는 중…`);
    const lists = Promise.all([api("areas"), api("stations"), api("deals"), city.river ? api("river") : null]);
    loadTerrain(city.bounds, CELL_METERS)
      .then(async (terrain) => {
        if (gone) return;
        setStatus("풍수 다섯 기준 계산 중…");
        await new Promise((r) => setTimeout(r, 30)); // let the status show before the long calculation
        const [areas, stations, deals, river] = await lists;
        if (gone) return;
        const fs = computeScores(terrain, city.waterBelow, river ? riverCells(terrain, river, city.river!) : undefined);
        const one: CityData = { key: city.key, terrain, fs, areas, cellArea: districtOfCells(terrain, areas), stations, deals };
        if (!live) loaded.set(city.key, one);
        setShown(one); // all at once: nothing is worked out from one city's ground and another's sales
        setStatus("");
      })
      .catch((e) => { if (!gone) setError(String(e)); });
    return () => { gone = true; };
  }, [city, live]);

  const mo = useMemo(() => {
    if (!terrain || !fs || !stations) return null;
    if (!modernSaved.has(fs)) modernSaved.set(fs, modernOf(terrain, fs, city, stations));
    return modernSaved.get(fs)!;
  }, [terrain, fs, stations, city]);

  // Per area: the average of each feature over its land, and its centre cell.
  const perArea = useMemo(() => {
    if (!terrain || !fs || !mo || !cellArea) return null;
    const n = areas.length;
    const sums = FEATURES.map(() => new Float64Array(n)), count = new Float64Array(n);
    const col = new Float64Array(n), row = new Float64Array(n);
    const value = (key: string, i: number) => (key in mo ? mo[key as keyof typeof mo][i] : fs[key as "dragon"][i]);
    for (let i = 0; i < cellArea.length; i++) {
      const k = cellArea[i];
      if (k < 0 || fs.isWater[i]) continue;
      count[k]++; col[k] += i % terrain.cols; row[k] += (i / terrain.cols) | 0;
      FEATURES.forEach((f, j) => (sums[j][k] += value(f.key, i)));
    }
    return {
      features: areas.map((_, k) => FEATURES.map((_, j) => (count[k] ? sums[j][k] / count[k] : 0))),
      centre: areas.map((_, k) => ({ col: Math.round(col[k] / (count[k] || 1)), row: Math.round(row[k] / (count[k] || 1)) })),
    };
  }, [terrain, fs, mo, cellArea, areas]);

  // Which area each sale is in: New York by ZIP code, London by its postcode's place on the grid.
  const dealArea = useMemo(() => {
    const byZip = new Map<string, number>();
    areas.forEach((a, k) => a.zips?.forEach((z) => byZip.set(z, k)));
    return deals.map((d) => {
      if (d.zip) return byZip.get(d.zip) ?? -1;
      if (!terrain || !cellArea || d.lat == null || d.lon == null) return -1;
      const { col, row } = latLonToCell(terrain, d.lat, d.lon);
      return col >= 0 && row >= 0 && col < terrain.cols && row < terrain.rows ? cellArea[row * terrain.cols + col] : -1;
    });
  }, [deals, areas, terrain, cellArea]);

  // Area names: London wards have names; a New York ZIP area takes the neighbourhood most of its sales name.
  const areaName = useMemo(() => {
    const counts = areas.map(() => new Map<string, number>());
    deals.forEach((d, n) => {
      const k = dealArea[n], hood = d.zip ? d.name.split(" · ")[1] : "";
      if (k >= 0 && hood) counts[k].set(hood, (counts[k].get(hood) ?? 0) + 1);
    });
    return areas.map((a, k) => {
      const top = [...counts[k]].sort((x, y) => y[1] - x[1])[0]?.[0];
      return top ? `${a.name} ${top.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())}` : a.name;
    });
  }, [areas, deals, dealArea]);

  // The hedonic model. No floor area in either city's register, so the price is per flat; the kind of flat is the control
  // (New York: condo or co-op, elevator or walk-up; London: new build or not).
  const fit = useMemo(() => {
    if (!perArea || !deals.length) return null;
    if (fitSaved.has(deals)) return fitSaved.get(deals)!; // the same city's sales: the same model as last time
    const sales = deals.map((d, n) => ({ dong: dealArea[n], perM2: d.price, area: d.elevator ?? 0, floor: d.condo ?? 0, year: d.year }));
    const only = (keep: (f: Feature) => boolean) => {
      const js = FEATURES.map((f, j) => (keep(f) ? j : -1)).filter((j) => j >= 0);
      return priceModel(js.map((j) => FEATURES[j]), perArea.features.map((row) => js.map((j) => row[j])), sales)?.r2 ?? 0;
    };
    const made = { model: priceModel(FEATURES, perArea.features, sales), r2Flat: only(() => false), r2Live: only((f) => f.side === "live") };
    fitSaved.set(deals, made);
    return made;
  }, [perArea, deals, dealArea]);
  const model = fit?.model ?? null;
  // Each 100 m cell's own 살기 값 and price, for the finer pillars (as in Seoul)
  const cells = useMemo(() => {
    if (!model || !fs || !mo || !cellArea || role === "ipad") return null;
    const column = (key: string) => (key in mo ? mo[key as keyof typeof mo] : fs[key as "dragon"]);
    return cellValues(model, FEATURES.map((f) => column(f.key)), cellArea, areas.length, fs.isWater);
  }, [model, fs, mo, cellArea, areas, role]);
  // 대전 and Paris: the grid cells within 500 m of a flat that was sold. Only these get pillars, so the land where
  // nobody lives (mountains, parks) stays smooth ground, as in Seoul, where only the 동 with sales have pillars.
  const homes = useMemo(() => {
    if (!city.homesOnly || !terrain) return null;
    const { cols, rows } = terrain, mask = new Uint8Array(cols * rows), R = 5;
    for (const d of deals) {
      if (d.lat == null || d.lon == null) continue;
      const { col, row } = latLonToCell(terrain, d.lat, d.lon);
      for (let r = row - R; r <= row + R; r++) for (let c = col - R; c <= col + R; c++)
        if (r >= 0 && c >= 0 && r < rows && c < cols && (r - row) ** 2 + (c - col) ** 2 <= R * R) mask[r * cols + c] = 1;
    }
    return mask;
  }, [city, terrain, deals]);
  const rivers = useMemo(() => (terrain && fs ? { mask: fs.isWater, cols: terrain.cols, rows: terrain.rows } : null), [terrain, fs]);

  const mine = model?.dongs.find((d) => d.dong === pick) ?? null;
  const ranking = useMemo(() => [...(model?.dongs ?? [])].sort((a, b) => b.buy / b.actual - a.buy / a.actual), [model]);
  const percent = (side: string, sign: 1 | -1) => model?.coefficients
    .filter((c) => c.side === side && Math.sign(c.percent) === sign)
    .sort((a, b) => sign * (b.percent - a.percent))
    .map((c) => `${c.label} ${c.percent > 0 ? "+" : ""}${c.percent.toFixed(1)}%`).join(", ") || "없음";

  const pickOne = (k: number | null) => { onRoute?.(null); setPick(k); };
  if (role === "ipad" && touch) {
    return (
      <TouchPanel title={`${en ? "Myeong-dang" : "명당"} · ${cityName}`} top={cityPicker} lang={lang} areas={areas} model={model} palette={palette}
        picked={pick} route={route} spread={spread} onSpread={setSpread} hands={handsButton} onPick={setPick} onRoute={(r) => onRoute?.(r)}
        onPose={(p) => onPose?.(p)} areaName={(k) => areaName[k] ?? ""} money={city.money}
        water={terrain && fs ? { mask: fs.isWater, cols: terrain.cols, rows: terrain.rows, bounds: terrain.bounds } : null}
        link={link && <p className={`${styles.link} ${link.connected ? styles.linked : ""}`}>{link.text}</p>} />
    );
  }

  return (
    <main className={`${styles.container} ${role === "ipad" ? styles.ipad : ""} ${role === "screen" ? styles.onScreen : ""}`}>
      {link && <p className={`${styles.link} ${link.connected ? styles.linked : ""}`}>{link.text}</p>}
      {role === "ipad" ? (
        <p className={styles.loading}>{error || status || `지도는 스크린에 보여요 (${city.name}).`}</p>
      ) : shown ? (
        <Canvas dpr={[1, 2]} camera={{ position: [0, 22, 28], fov: 45 }} style={role === "screen" ? SCREEN_FRAME : undefined}>
          <color attach="background" args={[palette.bg]} />
          {model && terrain && fs && cellArea && (
            <Blocks terrain={terrain} isWater={fs.isWater} cellArea={cellArea} areas={areas} model={model} money={city.money}
              spread={spread} onSpread={wheelSpread} palette={palette} picked={pick} onPick={pickOne} control={control}
              areaName={(k) => areaName[k]} columns={columns} buyLook={buyLook} cells={cells} homes={homes} waterBelow={city.waterBelow} rivers={rivers} route={route} lang={lang} pose={pose} />
          )}
        </Canvas>
      ) : null}
      {role !== "ipad" && !data && <p className={styles.loading}>{error || status}</p>}

      {/* The formula, always on the map: the numbers fill up as the hands open (as in Seoul). */}
      {model && role !== "ipad" && terrain && ((m) => {
        const avg = (f: (d: (typeof m.dongs)[number]) => number) => m.dongs.reduce((t, d) => t + f(d), 0) / (m.dongs.length || 1);
        const along = route ? routeSummary(route, m) : null; // a drawn line: the average along it
        const actual = along ? along.actual : mine ? mine.actual : avg((d) => d.actual);
        const lv = along ? along.live : mine ? mine.live : avg((d) => d.live);
        const buy = actual - lv, s = Math.min(1, Math.max(0, spread));
        return (
          <div style={{ ...(role === "screen" ? SCREEN_FRAME : { position: "absolute", inset: 0 }), pointerEvents: "none" }}>
            {route && (
              <div className={styles.sectionScreen}>
                <Section route={route} model={m} money={city.money} areaName={(k) => areaName[k] ?? ""} palette={palette} big lang={lang} />
              </div>
            )}
            <p className={styles.formula}>
              <span>{along ? (en ? `Drawn line · ${along.count} places average` : `그은 선 · ${along.count}곳 평균`) : mine ? areaName[mine.dong] : en ? `${cityName} average` : `${city.name} 평균`} · {city.unit ?? (en ? "one home" : "한 채")}</span>
              {tr(lang, "실거래가")} <b>{city.money(actual * s)}</b> − <span style={{ color: palette.live }}>{tr(lang, "살기 값")} <b>{city.money(lv * s)}</b></span>
              {" = "}<span style={{ color: palette.buy }}>{tr(lang, "사기 값")} <b>{city.money(buy * s)}</b> ({Math.round((buy / actual) * 100 * s)}%)</span>
            </p>
          </div>
        );
      })(model)}

      {role !== "screen" && <aside className={styles.panel} style={panelOpen ? undefined : { width: "auto" }}>
        <h1 style={{ display: "flex", justifyContent: "space-between" }}>
          {panelOpen && <span>명당 · {city.name}</span>}
          {role === "solo" && (
            <button className={styles.explode} style={{ width: "auto", marginTop: 0 }} onClick={() => setPanelOpen(!panelOpen)}>
              {panelOpen ? "접기" : "펴기"}
            </button>
          )}
        </h1>
        {panelOpen && (
          <>
            {role === "ipad" && <button className={styles.explode} onClick={() => onTouch?.(true)}>✋ 터치 지도로</button>}
            <div className={styles.tabs}>
              <button onClick={() => goTo("seoul")}>서울</button>
              <button className={city.key === "nyc" ? styles.active : ""} onClick={() => goTo("nyc")}>뉴욕</button>
              <button className={city.key === "london" ? styles.active : ""} onClick={() => goTo("london")}>런던</button>
              <button className={city.key === "daejeon" ? styles.active : ""} onClick={() => goTo("daejeon")}>대전</button>
              <button className={city.key === "paris" ? styles.active : ""} onClick={() => goTo("paris")}>파리</button>
            </div>
            <p className={styles.small}>
              서울과 같은 지도예요. 현실 땅 위에 실거래가가 기둥으로 솟아요. 땅 색 부분이 살기 값(풍수로 계산), 금색이 사기 값이에요.
              손 집게 동작이나 마우스 휠, 아래 막대로 기둥을 올리고, {city.area}을(를) 고르면 그곳의 살기 값과 사기 값이 보여요.
            </p>
            <label className={styles.slider}>
              레이어 벌리기
              <input type="range" min={0} max={1} step={0.01} value={spread} onChange={(e) => setSpread(Number(e.target.value))} />
              <b>{Math.round(spread * 100)}</b>
            </label>
            {(status || error) && <p className={styles.small}>{error || status}</p>}
            {!error && !deals.length && <p className={styles.small}>실거래 불러오는 중…{live && " (런던은 40초쯤)"}</p>}

            {model && (
              <div className={styles.card}>
                <h2>살기 값은 어떻게?</h2>
                <ol>
                  <li>{city.name} 실거래 {model.deals.toLocaleString()}건으로, 집값을 그 집이 가진 조건들의 값으로 나눠요 (헤도닉 가격 모델).</li>
                  <li>살기 값 = 땅(풍수 다섯 기준·물가·남향)은 그대로, 역세권·일자리만 {city.name}의 평범한 곳 수준으로 낮춘 값.</li>
                  <li>사기 값 = 실거래가 − 살기 값.</li>
                </ol>
                <h2>{mine ? `${areaName[mine.dong]} · 거래 ${mine.deals}건` : `${city.name} 평균`} · {city.unit ?? "한 채"}</h2>
                <Breakdown model={model} area={pick} money={city.money} palette={palette} className={styles.partBars} />
              </div>
            )}

            {model && fit && (
              <>
                <h2>{city.name}의 시장도 풍수에 값을 매길까?</h2>
                <ul className={styles.list}>
                  <li>집의 종류만으로 <b>{Math.round(fit.r2Flat * 100)}%</b></li>
                  <li>+ 풍수 땅 조건(다섯 기준, 물가·남향) <b>{Math.round(fit.r2Live * 100)}%</b></li>
                  <li>+ 역세권·일자리 <b>{Math.round(model.r2 * 100)}%</b></li>
                </ul>
                <p className={styles.small}>
                  값을 더 쳐주는 풍수: {percent("살기", 1)}. 깎는 풍수: {percent("살기", -1)}. 사기 조건: {percent("사기", 1)}.
                  {city.unit ? "실거래가를 84㎡ 값으로 바꿔 계산했어요." : "등기 자료에 면적이 없어서 ㎡당이 아니라 한 채 값으로 계산했어요."} 학군·생활 조건은 아직 없어요.
                </p>
              </>
            )}
            <p className={styles.small}>
              데이터: {live ? "실시간 API" : `저장본 (${savedAt || "…"} 받음)`} · {city.sources}
            </p>
            {!city.savedOnly && (
              <div className={styles.tabs}>
                <button className={live ? "" : styles.active} onClick={() => setLive(false)}>저장된 데이터</button>
                <button className={live ? styles.active : ""} onClick={() => setLive(true)}>실시간으로 다시 받기</button>
              </div>
            )}
          </>
        )}
      </aside>}

      {/* Right: every area, most 사기 first, with its 살기 | 사기 bar. Click to pick. */}
      {role !== "screen" && panelOpen && model && (
        <aside className={`${styles.panel} ${styles.right}`}>
          <h2>사기 비율이 높은 곳 → 낮은 곳</h2>
          <p className={styles.small}>{city.unit ?? "한 채"} 실거래가 · 막대 = 살기 | 사기</p>
          <ul className={styles.gapList}>
            {ranking.map((d) => (
              <li key={d.dong} className={pick === d.dong ? styles.active : ""} onClick={() => pickOne(d.dong)}>
                <span>{areaName[d.dong]}</span>
                <i><b style={{ width: `${(d.live / d.actual) * 100}%`, background: palette.live }} /><b style={{ flex: 1, background: palette.buy }} /></i>
                <em>{city.money(d.actual)}</em>
              </li>
            ))}
          </ul>
        </aside>
      )}
    </main>
  );
}
