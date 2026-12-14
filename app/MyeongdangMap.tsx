"use client";

import { Canvas } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MODERN, computeModern, modernTotal, type Deal, type ModernData, type ModernKey, type ModernScores, type School } from "./capital";
import { CityMap, SCREEN_FRAME } from "./CityMap";
import type { CityKey } from "./cities";
import { Exploded, type Sheet } from "./Exploded";
import { Blocks, type BuyLook, type ColumnStyle } from "./Blocks";
import { Breakdown } from "./Layers";
import { Section, TouchPanel, routeSummary, type Pose, type Route } from "./Touch";
import { CityPicker } from "./CityPicker";
import { sound } from "./sound";
import { music, LAYERS, type Layer as MusicLayer } from "./music";
import { cityMusic, CITY_SONGS } from "./cityMusic";
import { musicVolume } from "./musicVolume";
import type { GapControl } from "./Gap";
import { useHands, type HandActions, type HandStatus, type Point } from "./hands";
import { useShared, useSync, type Role } from "./sync";
import { PALETTES, SEOUL_PALETTES } from "./palettes";
import { romanize, withRoman } from "./roman";
import { cellValues, eok84, priceModel, twinOf, type Feature, type TwinMethod } from "./price";
import { CRITERIA, computeScores, totalScore, type CriterionKey, type Scores, type Weights } from "./fengshui";
import { districtOfCells, loadDistricts, loadDongs, loadStreetMap, type District } from "./modern";
import { COLOR_STOPS, COMPARE_KEY, paint, paintCompare, Scene, type Show, type Spot } from "./Scene";
import { cellToLatLon, latLonToCell, loadTerrain, type Terrain } from "./terrain";
import { HelpCard, HelpDot, HelpMarks, HelpNote, HelpToggle, type Facts, type HelpId } from "./Help";
import helpStyles from "./help.module.css";
import { krw, tr, type Lang } from "./lang";
import styles from "./page.module.css";

// 명당 지도: Seoul scored twice — by the five 풍수 criteria (terrain) and by five modern, capital
// criteria (live open data) — and checked against live apartment sales.

const SEOUL = { west: 126.76, east: 127.19, south: 37.41, north: 37.72 };
const CELL_METERS = 100;
const TOP_COUNT = 10;
const TOP_SPACING = 15; // cells (1.5 km) between two top spots
const DONG_COUNT = 20;
const DEALS_EVERY = 60_000; // ask for new apartment sales every minute

const TRADITIONAL = [
  { name: "경복궁", lat: 37.5796, lon: 126.977 },
  { name: "창덕궁", lat: 37.5794, lon: 126.991 },
  { name: "종묘", lat: 37.5745, lon: 126.9941 },
  { name: "선릉", lat: 37.5085, lon: 127.0488 },
  { name: "헌릉", lat: 37.4642, lon: 127.082 },
];

// Layers: "fs:<key>" = 풍수, "mo:<key>" = 현대, "compare" = both in one colour.
type Layer = string;
const LAYER_HELP: Record<string, string> = {
  "fs:total": "풍수 다섯 기준의 가중 평균. 붉을수록 명당.",
  "fs:dragon": "간룡: 등 뒤로 산줄기가 끊김 없이 높아질수록 붉음.",
  "fs:wind": "장풍: 뒤·양옆은 높고 앞은 트였을수록 붉음.",
  "fs:water": "득수: 물이 300 m 안팎, 앞쪽에 있을수록 붉음.",
  "fs:spot": "정혈: 완만하고(3–12°) 마르고 살짝 솟은 곳일수록 붉음.",
  "fs:facing": "좌향: 남향일수록 붉음.",
  "mo:total": "현대 다섯 기준의 가중 평균. 붉을수록 명당.",
  "mo:jobs": "일자리: 강남·광화문·여의도에 가까울수록 붉음 (직선거리).",
  "mo:station": "역세권: 지하철역 300 m 안이면 최고, 1.2 km 밖이면 0. 환승역은 더 멀리까지.",
  "mo:school": "학군: 반경 1 km 안의 입시·교과 학원(70%)과 중·고등학교(30%).",
  "mo:view": "한강·남향: 한강에 가까울수록(70%), 남향일수록(30%) 붉음.",
  "mo:life": "생활: 반경 800 m 안의 병원·의원·슈퍼마켓·편의점.",
  compare: "풍수 순위와 현대 순위를 한 색으로. 노랑 = 둘 다, 초록 = 풍수만, 자홍 = 현대만.",
};

// 살기 · 사기: the land (풍수, 한강·남향) and 생활 are 살기; 일자리, 역세권 and 학군 are 사기. Drawn by Blocks.tsx.
const eokText = (perM2: number) => `${eok84(perM2).toFixed(1)}억`;
const HAND_STATUS: Record<HandStatus, string> = {
  off: "",
  loading: "카메라와 손 인식 모델을 켜는 중… (처음엔 몇 초)",
  running: "손 인식 중.",
  "no-camera": "카메라를 쓸 수 없어요. 브라우저 주소창의 카메라 권한을 허용해 주세요.",
  error: "손 인식 모델을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.",
};

const SHOW_ITEMS: { key: keyof Show; label: string; swatch: string; group: string }[] = [
  { key: "water", label: "물 (하천·한강)", swatch: "#336bb3", group: "지도" },
  { key: "top", label: "TOP 10 빛기둥", swatch: "#ffd54a", group: "지도" },
  { key: "traditional", label: "전통 명당 (궁궐·왕릉)", swatch: "#ffffff", group: "지도" },
  { key: "deals", label: "실거래 (실시간, ㎡당 가격 높이)", swatch: "#e040a0", group: "지도" },
  { key: "guBorders", label: "구 경계·이름", swatch: "#7fe8ff", group: "현대 서울" },
  { key: "dongBorders", label: "동 경계", swatch: "rgba(255,255,255,0.4)", group: "현대 서울" },
  { key: "streets", label: "도로 지도", swatch: "#8a8f99", group: "현대 서울" },
  { key: "satellite", label: "위성 사진 (브이월드)", swatch: "#5d6b4f", group: "현대 서울" },
  { key: "landmarks", label: "랜드마크 건물", swatch: "#cfe3ff", group: "현대 서울" },
];

const FACING_NAMES = ["북", "북동", "동", "남동", "남", "남서", "서", "북서"];
const LEGEND = `linear-gradient(to right, ${COLOR_STOPS.map(
  ([t, r, g, b]) => `rgb(${r * 255},${g * 255},${b * 255}) ${t * 100}%`,
).join(", ")})`;

// Decided after the tweak rounds (the tweaks are gone from the iPad):
const COLUMNS: ColumnStyle = "dense"; // 촘촘 기둥 (Blocks.tsx)
const BUY_LOOK: BuyLook = "solid"; // 사기 as solid gold
const TWIN: TwinMethod = "price"; // the twin: a 동 you could buy with this 동's 살기 값
const LIFE_IS_LIVE = true; // 생활 (병원·마트) counts as 살기

// "상계3·4동" → "상계", "종로1가" → "종로", "쌍문동" → "쌍문": lets 법정동 (sales) meet 행정동 (borders).
const baseName = (n: string) => n.replace(/[\d·,.]+가?동$/, "").replace(/\d+가$/, "").replace(/동$/, "");

// Spearman rank correlation of two lists (−1 … 1).
function spearman(a: number[], b: number[]) {
  const rank = (v: number[]) => {
    const order = v.map((x, i) => [x, i]).sort((p, q) => p[0] - q[0]);
    const r = new Array(v.length);
    order.forEach(([, i], k) => (r[i] = k));
    return r;
  };
  const ra = rank(a), rb = rank(b), n = a.length;
  const d2 = ra.reduce((s, x, i) => s + (x - rb[i]) ** 2, 0);
  return 1 - (6 * d2) / (n * (n * n - 1));
}

// The cities, in the order of the city switcher (Seoul in the middle), and each one's colours (palettes.ts)
// [city, name, a line about it]
const CITY_NAMES: ["seoul" | CityKey, string, string][] = [["nyc", "뉴욕", "NEW YORK · 미국"], ["seoul", "서울", "SEOUL · 한국"], ["daejeon", "대전", "DAEJEON · 한국"], ["london", "런던", "LONDON · 영국"], ["paris", "파리", "PARIS · 프랑스"]];
const CITY_NAMES_EN: ["seoul" | CityKey, string, string][] = [["nyc", "New York", "NEW YORK · USA"], ["seoul", "Seoul", "SEOUL · KOREA"], ["daejeon", "Daejeon", "DAEJEON · KOREA"], ["london", "London", "LONDON · UK"], ["paris", "Paris", "PARIS · FRANCE"]];
const CITY_PALETTE: Record<"seoul" | CityKey, number> = { seoul: 0, nyc: 5, london: 6, daejeon: 7, paris: 8 }; // Seoul: one of SEOUL_PALETTES; the others fixed

const money = (manwon: number) => (manwon >= 10000 ? `${(manwon / 10000).toFixed(1)}억` : `${manwon.toLocaleString()}만`);

// role: "solo" = the laptop alone (/), "screen" = the map only (/screen), "ipad" = the panels and the camera (/ipad).
export function MyeongdangMap({ role = "solo" }: { role?: Role }) {
  const sync = useSync(role);
  const [terrain, setTerrain] = useState<Terrain | null>(null);
  const [fs, setFs] = useState<Scores | null>(null);
  const [districts, setDistricts] = useState<District[]>([]);
  const [cellDistrict, setCellDistrict] = useState<Int16Array | null>(null);
  const [dongs, setDongs] = useState<District[]>([]);
  const [cellDong, setCellDong] = useState<Int16Array | null>(null);
  const [streetMap, setStreetMap] = useState<{ canvas: HTMLCanvasElement; uv: Float32Array } | null>(null);
  const [satelliteMap, setSatelliteMap] = useState<{ canvas: HTMLCanvasElement; uv: Float32Array } | null>(null);
  const [places, setPlaces] = useState<ModernData | null>(null);
  const [schools, setSchools] = useState<School[] | null>(null);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [dealsAt, setDealsAt] = useState("");
  const [newIds, setNewIds] = useState<Set<string>>(new Set());
  const seenIds = useRef<Set<string> | null>(null);
  const newestDay = useRef("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  const [layer, setLayer] = useShared<Layer>(sync, "layer", "gap"); // opens on 살기 · 사기: the iPad goes straight to the touch map
  const [fsWeights, setFsWeights] = useShared<Weights>(sync, "fsWeights", { dragon: 1, wind: 1, water: 1, spot: 1, facing: 1 });
  const [moWeights, setMoWeights] = useShared<Record<ModernKey, number>>(sync, "moWeights", { jobs: 1, station: 1, school: 1, view: 1, life: 1 });
  const [picked, setPicked] = useShared<{ col: number; row: number; name?: string; deal?: Deal } | null>(sync, "picked", null);
  const [show, setShow] = useShared<Show>(sync, "show", {
    water: true, top: true, traditional: true, deals: true, guBorders: true, dongBorders: false, streets: false, satellite: false, landmarks: true,
  });
  const [mapOpacity, setMapOpacity] = useShared(sync, "mapOpacity", 0.45);
  const [exploded, setExploded] = useShared(sync, "exploded", false);
  const [hoverSheet, setHoverSheet] = useState<string | null>(null);
  const [spread, setSpread] = useShared(sync, "spread", 0); // 0 = layers together (hands closed), 1 = fully apart
  const wheelSpread = useCallback((dy: number) => setSpread((s) => Math.min(1, Math.max(0, s + dy * 0.0015))), []);
  const [framePreview, setFramePreview] = useState(false); // solo: show the map in the screen's 1920 × 602 shape
  const [handsOn, setHandsOn] = useState(false); // webcam hands: spread, turn, zoom, pick (hands.ts)
  const gapControl = useRef<GapControl | null>(null);
  const cursorEl = useRef<HTMLDivElement>(null), cursorName = useRef<HTMLSpanElement>(null);
  const nameOf = useRef<(dong: number) => string>(() => ""), hoverTime = useRef(0);
  // The hand cursor moves every camera frame, so it is moved directly, without re-rendering the page.
  const handActions = useMemo<HandActions>(() => ({
    spread: setSpread,
    orbit: (turn, tilt) => gapControl.current?.orbit(turn, tilt),
    zoom: (factor) => gapControl.current?.zoom(factor),
    cursor: (at, pinching) => {
      const el = cursorEl.current;
      if (!el) return;
      el.style.display = at ? "block" : "none";
      if (!at) return;
      // 0–1 of the map, which may be the 1920 × 602 frame rather than the whole window
      const box = el.parentElement?.querySelector("canvas")?.getBoundingClientRect() ?? { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
      el.style.transform = `translate(${box.left + at.x * box.width}px, ${box.top + at.y * box.height}px)`;
      el.dataset.pinch = pinching ? "1" : "";
      const now = performance.now();
      if (now - hoverTime.current > 120 && cursorName.current) { // which 동 is under it, 8 times a second
        hoverTime.current = now;
        const dong = gapControl.current?.dongAt(at.x, at.y);
        cursorName.current.textContent = dong != null ? nameOf.current(dong) : "";
      }
    },
    pick: (at) => gapControl.current?.pickAt(at.x, at.y),
  }), []);
  // On the iPad the gestures go to the screen (the iPad shows no map); the screen turns them into the same actions.
  const cursorShown = useRef(false);
  const remoteActions = useMemo<HandActions>(() => ({
    spread: setSpread, // shared: reaches the screen by itself
    orbit: (turn, tilt) => sync.send("orbit", [turn, tilt]),
    zoom: (factor) => sync.send("zoom", factor),
    cursor: (at, pinching) => {
      if (!at && !cursorShown.current) return; // "no cursor" is sent once, not every frame
      cursorShown.current = !!at;
      sync.send("cursor", { at, pinching });
    },
    pick: (at) => sync.send("pick", at),
  }), [sync.send, setSpread]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (role !== "screen") return;
    sync.on("orbit", (d) => { const [turn, tilt] = d as [number, number]; handActions.orbit(turn, tilt); });
    sync.on("zoom", (d) => handActions.zoom(d as number));
    sync.on("cursor", (d) => { const { at, pinching } = d as { at: Point | null; pinching: boolean }; handActions.cursor(at, pinching); });
    sync.on("pick", (d) => handActions.pick(d as Point));
    sync.on("pan", (d) => { const [dx, dy] = d as [number, number]; gapControl.current?.pan?.(dx, dy); });
  }, [role, sync, handActions]);
  const [cameraId, setCameraId] = useState(""); // which camera (e.g. the RealSense RGB camera), remembered
  useEffect(() => { setCameraId(localStorage.getItem("myeongdang-camera") ?? ""); }, []);
  const hands = useHands(handsOn, role === "ipad" ? remoteActions : handActions, cameraId, spread);
  const [panelOpen, setPanelOpen] = useState(true); // the left panel can be folded away
  // Which city the screen shows. New York and London are CityMap.tsx; spread, pick and the hands carry over.
  const [city, setCity] = useShared<"seoul" | CityKey>(sync, "city", "seoul");
  const [cityPick, setCityPick] = useShared<number | null>(sync, "cityPick", null);
  // Each city its own colours (palettes.ts): Seoul 백자 · 금, New York dollar green, London bus red. The round theme button changes the shown city's.
  const [cityPalette, setCityPalette] = useShared<Record<"seoul" | CityKey, number>>(sync, "cityPalette", CITY_PALETTE);
  const seoulNo = cityPalette.seoul ?? CITY_PALETTE.seoul;
  const paletteNo = city === "seoul" && SEOUL_PALETTES.includes(seoulNo) ? seoulNo : CITY_PALETTE[city];
  const setPaletteNo = (k: number) => setCityPalette({ ...cityPalette, [city]: k });
  const [gapPick, setGapPick] = useShared<number | null>(sync, "gapPick", null); // picked 동 in the 살기 · 사기 view
  // A line drawn on the iPad's touch map: every area it crosses (Touch.tsx). One pick or one line, never both.
  const [route, setRoute] = useShared<Route | null>(sync, "route", null);
  // Presentation mode (Help.tsx): on/off, and which item is open. The iPad drives it; the screen follows.
  const [help, setHelp] = useShared(sync, "help", false);
  const [helpOpen, setHelpOpen] = useShared<HelpId | null>(sync, "helpOpen", null);
  // Korean or English on the screen and the iPad's touch view (lang.ts): the round "EN/한" button
  const [lang, setLang] = useShared<Lang>(sync, "lang", "ko");
  const en = lang === "en";
  const money = en ? (perM2: number) => krw(eok84(perM2)) : eokText;
  const chooseCity = (c: "seoul" | CityKey) => { setCity(c); setCityPick(null); setRoute(null); };
  const pickOne = (k: number | null) => { setRoute(null); setGapPick(k); };
  const [touch, setTouch] = useState(true); // the iPad: the map to touch (true) or the panels and tweaks (false)
  const cityButtons = (
    <>
      {CITY_NAMES.map(([c, label]) => (
        <button key={c} className={city === c ? styles.active : ""} onClick={() => chooseCity(c)}>{label}</button>
      ))}
    </>
  );
  const cityPicker = <CityPicker cities={en ? CITY_NAMES_EN : CITY_NAMES} value={city} onChange={chooseCity} />;
  // The iPad's touch map sends its whole pose (Touch.tsx); the screen keeps the last one and sets its view from it
  const posePhone = (p: Pose) => sync.send("pose", p);
  const pose = useRef<Pose | null>(null);
  useEffect(() => { if (role === "screen") sync.on("pose", (d) => { pose.current = d as Pose; }); }, [role, sync]);

  // ---- Sound effects (sound.ts): on the screen and the laptop, never the iPad ----
  const [soundReady, setSoundReady] = useState(true);
  useEffect(() => {
    if (role === "ipad") return;
    sound.start();
    const t = setTimeout(() => setSoundReady(sound.ready()), 800); // allowed without a click? (kiosk Chrome)
    const any = () => sound.unlock()?.then(() => setSoundReady(true));
    window.addEventListener("pointerdown", any);
    return () => { clearTimeout(t); window.removeEventListener("pointerdown", any); };
  }, [role]);
  // The height of the pillars and the moving view sound from the 3D view itself (Blocks.tsx); picks and lines here
  // Background music (music.ts): layers turned on and off with the ♪ button, on any device, several at once;
  // played on the screen (and the laptop alone). The other cities have one melody each instead (cityMusic.ts).
  const [bgm, setBgm] = useShared<MusicLayer[]>(sync, "bgmLayers", []);
  const [cityBgm, setCityBgm] = useShared<boolean>(sync, "bgmCity", false);
  const [bgmOpen, setBgmOpen] = useState(false);
  // How loud the music is (musicVolume.ts), from the slider in the ♪ list: 1 = as made, up to 1.5
  const [bgmVolume, setBgmVolume] = useShared<number>(sync, "bgmVolume", 1);
  useEffect(() => { if (role !== "ipad") musicVolume.set(bgmVolume); }, [bgmVolume, role]);
  useEffect(() => {
    if (role === "ipad") return;
    music.set(city === "seoul" ? bgm : []);
    cityMusic.set(city !== "seoul" && cityBgm ? city : null);
  }, [bgm, cityBgm, city, role]);
  useEffect(() => () => { music.set([]); cityMusic.set(null); }, []);

  // The satellite photo is loaded the first time it is turned on (about 100 tiles through /api/satellite).
  const wantSatellite = !!show.satellite;
  useEffect(() => {
    if (wantSatellite && terrain && !satelliteMap) loadStreetMap(terrain, "satellite").then(setSatelliteMap);
  }, [wantSatellite, terrain, satelliteMap]);

  // 1. Terrain → 풍수 scores → borders → street map. 2. Live places + schools. 3. Live sales, every minute.
  useEffect(() => {
    loadTerrain(SEOUL, CELL_METERS)
      .then(async (t) => {
        setTerrain(t);
        setFs(computeScores(t));
        const ds = await loadDistricts();
        setDistricts(ds);
        setCellDistrict(districtOfCells(t, ds));
        const dn = await loadDongs();
        setDongs(dn);
        setCellDong(districtOfCells(t, dn));
        setStreetMap(await loadStreetMap(t));
      })
      .catch((e) => setError(String(e)));
    fetch("/schools.json").then((r) => r.json()).then(setSchools);
    // Places and sales: first the files saved by `pnpm save:cities` (public/data), so the map is ready in seconds.
    // The screen and the iPad keep them for the whole demo (the numbers do not change); the laptop alone then also
    // asks for new sales every minute. Without saved files, the live APIs (places take about a minute).
    const saved = (name: string, live: string) => fetch(`/data/seoul-${name}.json`).then((r) => (r.ok ? r : fetch(live)));
    setStatus("지하철·상가 정보를 불러오는 중…");
    saved("places", "/api/myeongdang?data=places")
      .then((r) => r.json())
      .then((d) => (d.error ? setStatus("현대 데이터 오류: " + d.error) : (setPlaces(d), setStatus(""))))
      .catch((e) => setStatus("현대 데이터 오류: " + String(e)));

    const loadDeals = (first = false) =>
      (first ? saved("deals", "/api/myeongdang?data=deals") : fetch("/api/myeongdang?data=deals"))
        .then((r) => r.json())
        .then((d: { fetchedAt: string; deals: Deal[]; error?: string }) => {
          if (d.error) return;
          // "New" = never seen before and contracted no earlier than the newest day already seen.
          // (Reports of the same day come back in a different order each call, so the window shifts.)
          const seen = seenIds.current;
          if (seen) {
            const fresh = d.deals.filter((x) => !seen.has(x.id) && x.day >= newestDay.current);
            setNewIds(new Set(fresh.map((x) => x.id)));
          }
          seenIds.current = new Set([...(seen ?? []), ...d.deals.map((x) => x.id)]);
          newestDay.current = d.deals.reduce((m, x) => (x.day > m ? x.day : m), newestDay.current);
          setDeals(d.deals);
          setDealsAt(d.fetchedAt);
        })
        .catch(() => {});
    loadDeals(true);
    if (role !== "solo") return;
    const timer = setInterval(() => loadDeals(), DEALS_EVERY);
    return () => clearInterval(timer);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const mo: ModernScores | null = useMemo(
    () => (terrain && fs && places && schools ? computeModern(terrain, fs, places, schools) : null),
    [terrain, fs, places, schools],
  );
  const fsTotal = useMemo(() => (fs ? totalScore(fs, fsWeights) : null), [fs, fsWeights]);
  const moTotal = useMemo(() => (mo ? modernTotal(mo, moWeights) : null), [mo, moWeights]);

  const valuesFor = (key: Layer): Float32Array | null => {
    if (key === "fs:total") return fsTotal;
    if (key === "mo:total" || key === "compare") return moTotal;
    if (key.startsWith("fs:")) return fs?.[key.slice(3) as CriterionKey] ?? null;
    if (key.startsWith("mo:")) return mo?.[key.slice(3) as ModernKey] ?? null;
    return null;
  };
  const values = valuesFor(layer) ?? fsTotal;
  const system = layer.startsWith("fs:") ? "풍수" : "현대";

  const colors = useMemo(() => {
    if (!fs || !values) return null;
    if (layer === "compare" && fsTotal && moTotal) return paintCompare(fsTotal, moTotal, fs.isWater, show.water);
    return paint(values, fs.isWater, show.water);
  }, [fs, values, layer, fsTotal, moTotal, show.water]);

  // Ranking helper: "top x %" of all land cells.
  const sortedOf = (v: Float32Array | null) => (v && fs ? v.filter((_, i) => !fs.isWater[i]).sort() : null);
  const fsSorted = useMemo(() => sortedOf(fsTotal), [fsTotal, fs]); // eslint-disable-line react-hooks/exhaustive-deps
  const moSorted = useMemo(() => sortedOf(moTotal), [moTotal, fs]); // eslint-disable-line react-hooks/exhaustive-deps
  const valSorted = useMemo(() => sortedOf(values), [values, fs]); // eslint-disable-line react-hooks/exhaustive-deps
  const topPercent = (sorted: Float32Array | null, v: number) => {
    if (!sorted) return 0;
    let lo = 0, hi = sorted.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] < v) lo = m + 1; else hi = m; }
    return Math.max(1, Math.round(100 - (lo / sorted.length) * 100));
  };

  const placeName = (i: number) => {
    if (!cellDong || cellDong[i] < 0) return cellDistrict && cellDistrict[i] >= 0 ? districts[cellDistrict[i]].name : "";
    const dong = dongs[cellDong[i]];
    const gu = districts.find((d) => d.code === dong.code.slice(0, 5));
    return `${gu ? gu.name + " " : ""}${dong.name}`;
  };

  // Centre cell of every 동 and 구, used for labels and to place sales.
  const centres = useMemo(() => {
    if (!terrain || !cellDong || !cellDistrict) return null;
    const make = (cells: Int16Array, n: number) => {
      const sc = new Float64Array(n), sr = new Float64Array(n), cnt = new Int32Array(n);
      for (let i = 0; i < cells.length; i++) {
        const k = cells[i];
        if (k < 0) continue;
        sc[k] += i % terrain.cols; sr[k] += Math.floor(i / terrain.cols); cnt[k]++;
      }
      return Array.from({ length: n }, (_, k) => ({ col: Math.round(sc[k] / (cnt[k] || 1)), row: Math.round(sr[k] / (cnt[k] || 1)) }));
    };
    return { dong: make(cellDong, dongs.length), gu: make(cellDistrict, districts.length) };
  }, [terrain, cellDong, cellDistrict, dongs, districts]);

  // Each sale's 행정동: its 법정동 matched by name inside the same 구 (−1 = not found).
  const dealDong = useMemo(() => deals.map((d) => {
    const gu = districts.find((g) => g.name === d.gu);
    if (!gu) return -1;
    const base = baseName(d.dong);
    const k = dongs.findIndex((x) => x.code.startsWith(gu.code) && baseName(x.name) === base);
    return k >= 0 ? k : dongs.findIndex((x) => x.code.startsWith(gu.code) && baseName(x.name).startsWith(base));
  }), [deals, districts, dongs]);

  // Where each sale goes: its 행정동 centre, else the 구 centre. Small jitter.
  const dealPoints = useMemo(() => {
    if (!centres) return [];
    return deals.map((d, n) => {
      const gu = districts.find((g) => g.name === d.gu);
      const k = dealDong[n];
      const c = k >= 0 ? centres.dong[k] : gu ? centres.gu[districts.indexOf(gu)] : { col: -1, row: -1 };
      let h = 0;
      for (const ch of d.id) h = (h * 31 + ch.charCodeAt(0)) | 0;
      return { col: c.col + ((h & 7) - 3), row: c.row + (((h >> 3) & 7) - 3), perM2: d.amount / d.area, label: d.name };
    });
  }, [deals, centres, districts, dealDong]);
  const latestDay = deals.reduce((m, d) => (d.day > m ? d.day : m), "");
  const newDealIndexes = useMemo(() => new Set(deals.flatMap((d, k) => (newIds.has(d.id) ? [k] : []))), [deals, newIds]);

  const topSpots: Spot[] = useMemo(() => {
    if (!terrain || !fs || !values) return [];
    const order = Array.from(values.keys())
      .filter((i) => !fs.isWater[i] && (!cellDistrict || cellDistrict[i] >= 0))
      .sort((a, b) => values[b] - values[a]);
    const spots: Spot[] = [];
    for (const i of order) {
      const col = i % terrain.cols, row = Math.floor(i / terrain.cols);
      if (spots.some((s) => Math.hypot(s.col - col, s.row - row) < TOP_SPACING)) continue;
      spots.push({ name: placeName(i), col, row, score: values[i] });
      if (spots.length === TOP_COUNT) break;
    }
    return spots;
  }, [terrain, fs, values, cellDistrict, districts, cellDong, dongs]); // eslint-disable-line react-hooks/exhaustive-deps

  // Average score per area (구 labels, 동 ranking, market check).
  const average = (cells: Int16Array | null, n: number, v: Float32Array | null) => {
    if (!cells || !v || !fs) return [];
    const sum = new Float64Array(n), cnt = new Int32Array(n);
    for (let i = 0; i < v.length; i++) if (cells[i] >= 0 && !fs.isWater[i]) { sum[cells[i]] += v[i]; cnt[cells[i]]++; }
    return Array.from({ length: n }, (_, k) => ({ score: cnt[k] ? sum[k] / cnt[k] : 0, cells: cnt[k] }));
  };
  const districtLabels: Spot[] = useMemo(() => {
    if (!centres) return [];
    return average(cellDistrict, districts.length, values).map((a, k) => ({ name: districts[k].name, ...centres.gu[k], score: a.score }));
  }, [centres, cellDistrict, districts, values]); // eslint-disable-line react-hooks/exhaustive-deps
  const dongRanking = useMemo(() => {
    if (!centres) return [];
    return average(cellDong, dongs.length, values)
      .map((a, k) => ({ ...a, name: dongs[k].name, gu: districts.find((g) => g.code === dongs[k].code.slice(0, 5))?.name ?? "", ...centres.dong[k] }))
      .filter((d) => d.cells >= 5)
      .sort((a, b) => b.score - a.score)
      .slice(0, DONG_COUNT);
  }, [centres, cellDong, dongs, districts, values]); // eslint-disable-line react-hooks/exhaustive-deps

  // Check against the market: per 구, average 만원/m² of the live sales vs average 풍수 and 현대 score.
  const market = useMemo(() => {
    if (!deals.length || !cellDistrict) return null;
    const fsAvg = average(cellDistrict, districts.length, fsTotal);
    const moAvg = average(cellDistrict, districts.length, moTotal);
    const rows = districts
      .map((g, k) => {
        const ds = deals.filter((d) => d.gu === g.name);
        return { name: g.name, perM2: ds.reduce((s, d) => s + d.amount / d.area, 0) / (ds.length || 1), n: ds.length, fs: fsAvg[k]?.score ?? 0, mo: moAvg[k]?.score ?? 0 };
      })
      .filter((r) => r.n > 0)
      .sort((a, b) => b.perM2 - a.perM2);
    return {
      rows,
      fsR: spearman(rows.map((r) => r.fs), rows.map((r) => r.perM2)),
      moR: moTotal ? spearman(rows.map((r) => r.mo), rows.map((r) => r.perM2)) : null,
    };
  }, [deals, cellDistrict, districts, fsTotal, moTotal]); // eslint-disable-line react-hooks/exhaustive-deps

  const traditional = useMemo(() => {
    if (!terrain || !values) return [];
    return TRADITIONAL.map((l) => {
      const { col, row } = latLonToCell(terrain, l.lat, l.lon);
      const v = values[row * terrain.cols + col];
      return { name: l.name, col, row, score: v, top: topPercent(valSorted, v) };
    });
  }, [terrain, values, valSorted]); // eslint-disable-line react-hooks/exhaustive-deps

  // 살기 · 사기: hedonic price model over the 동 that have sales (see price.ts).
  const gapFeatures: Feature[] = useMemo(() => [
    ...CRITERIA.map((c) => ({ key: `fs:${c.key}`, label: c.label.split(" · ")[0], side: "live" as const })),
    { key: "mo:view", label: "한강·남향", side: "live" },
    { key: "mo:jobs", label: "일자리", side: "buy" },
    { key: "mo:station", label: "역세권", side: "buy" },
    { key: "mo:school", label: "학군", side: "buy" },
    { key: "mo:life", label: "생활", side: LIFE_IS_LIVE ? "live" : "buy" },
  ], []);
  const ownFit = useMemo(() => {
    if (!fs || !mo || !cellDong || !deals.length) return null;
    const columns = gapFeatures.map((f) => average(cellDong, dongs.length, valuesFor(f.key)).map((a) => a.score));
    const dongFeatures = dongs.map((_, k) => columns.map((col) => col[k]));
    const sales = deals.map((d, n) => ({ dong: dealDong[n], perM2: d.amount / d.area, area: d.area, floor: d.floor, year: d.year }));
    // The same model with fewer features, to show what each step explains: the flat alone, then + the 살기 (풍수) features.
    const only = (keep: (f: Feature) => boolean) => {
      const js = gapFeatures.map((f, j) => (keep(f) ? j : -1)).filter((j) => j >= 0);
      return priceModel(js.map((j) => gapFeatures[j]), dongFeatures.map((row) => js.map((j) => row[j])), sales)?.r2 ?? 0;
    };
    return { model: priceModel(gapFeatures, dongFeatures, sales), r2Flat: only(() => false), r2Live: only((f) => f.side === "live") };
  }, [fs, mo, cellDong, dongs, deals, dealDong, gapFeatures]); // eslint-disable-line react-hooks/exhaustive-deps
  // One model for the show: the screen computes it and sends it to the iPad, so the iPad's card and the screen's
  // formula always show the same numbers (each device fetches the live data at a different moment).
  const [screenFit, setScreenFit] = useState<typeof ownFit>(null);
  const fitRef = useRef(ownFit);
  fitRef.current = ownFit;
  useEffect(() => {
    if (role === "screen") sync.on("needFit", () => { if (fitRef.current) sync.send("fit", fitRef.current); });
    if (role === "ipad") sync.on("fit", (d) => setScreenFit(d as typeof ownFit));
  }, [role, sync]);
  useEffect(() => { if (role === "screen" && ownFit && sync.connected) sync.send("fit", ownFit); }, [role, ownFit, sync]);
  useEffect(() => { if (role === "ipad" && sync.connected) sync.send("needFit"); }, [role, sync]);
  const fit = role === "ipad" ? screenFit ?? ownFit : ownFit;
  const model = fit?.model ?? null;
  // Sound for a pick and for a line (sound.ts): each 동 as high as it is dear among Seoul's 동 (0 cheapest … 1 dearest)
  const dearness = useMemo(() => {
    const sorted = [...(model?.dongs ?? [])].sort((a, b) => a.actual - b.actual);
    return new Map(sorted.map((d, k) => [d.dong, sorted.length > 1 ? k / (sorted.length - 1) : 0.5]));
  }, [model]);
  const dear = (dong: number) => (city === "seoul" ? dearness.get(dong) ?? 0.5 : 0.5);
  useEffect(() => { if (role !== "ipad" && gapPick != null) sound.pick(dear(gapPick)); }, [gapPick, role]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (role !== "ipad" && cityPick != null) sound.pick(0.5); }, [cityPick, role]);
  // Another city: a short flight (not when the page opens)
  const firstCity = useRef(true);
  useEffect(() => { if (firstCity.current) { firstCity.current = false; return; } if (role !== "ipad") sound.fly(); }, [city]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (role !== "ipad" && route) sound.line(route.runs.map((r) => dear(r.dong))); }, [route, role]); // eslint-disable-line react-hooks/exhaustive-deps
  // Each 100 m cell's own 살기 값 and price (cellValues in price.ts), for the finer pillar styles
  const cells = useMemo(() => {
    if (!model || !terrain || !cellDong || role === "ipad") return null;
    return cellValues(model, gapFeatures.map((f) => valuesFor(f.key)), cellDong, dongs.length, fs?.isWater);
  }, [model, terrain, cellDong, dongs, role, gapFeatures, fs, mo]); // eslint-disable-line react-hooks/exhaustive-deps
  const gapMaps = useMemo(() => ({
    live: new Map(model?.dongs.map((d) => [d.dong, d.live]) ?? []),
    actual: new Map(model?.dongs.map((d) => [d.dong, d.actual]) ?? []),
  }), [model]);
  const dongName = (k: number) => (dongs[k] ? `${districts.find((g) => g.code === dongs[k].code.slice(0, 5))?.name ?? ""} ${dongs[k].name}` : ""); // "" until the 동 have loaded
  // In English the Korean name stays, with the 동 in Latin letters beside it (roman.ts): "강남구 압구정동 (Apgujeong-dong)"
  const shownName = (k: number) => (en ? withRoman(dongName(k)) : dongName(k));
  const shortName = (k: number) => (dongs[k] ? (en ? `${dongs[k].name} ${romanize(dongs[k].name)}` : dongs[k].name) : "");
  nameOf.current = city !== "seoul" ? () => "" : (k) => (gapMaps.actual.has(k) ? `${dongName(k)} · 집으면 선택` : `${dongName(k)} · 거래 부족`);
  const gapMine = model?.dongs.find((d) => d.dong === gapPick) ?? null;
  const gapTwin = model && gapMine ? twinOf(model, gapMine.dong, TWIN) : null; // a 동 this 동's 살기 값 could buy
  // The share of the price that is 살기: of the picked 동, or the Seoul average. The band between the hands shows it.
  const liveShare = gapMine ? gapMine.live / gapMine.actual
    : model?.dongs.length ? model.dongs.reduce((t, d) => t + d.live / d.actual, 0) / model.dongs.length : 0.5;
  const gapList = useMemo(() => [...(model?.dongs ?? [])].sort((a, b) => b.buy / b.actual - a.buy / a.actual), [model]);
  const palette = PALETTES[paletteNo];

  // Exploded view sheets, bottom to top.
  const sheets: Sheet[] = useMemo(() => {
    if (!fs || !fsTotal) return [];
    const list: Sheet[] = CRITERIA.map((c) => ({ key: `fs:${c.key}`, label: c.label, group: "풍수", colors: paint(fs[c.key], fs.isWater) }));
    list.push({ key: "fs:total", label: "풍수 명당 (종합)", group: "풍수", colors: paint(fsTotal, fs.isWater) });
    if (mo && moTotal) {
      for (const m of MODERN) list.push({ key: `mo:${m.key}`, label: m.label, group: "현대", colors: paint(mo[m.key], fs.isWater) });
      list.push({ key: "mo:total", label: "현대 명당 (종합)", group: "현대", colors: paint(moTotal, fs.isWater) });
      list.push({ key: "compare", label: "비교: 풍수 vs 현대", group: "비교", colors: paintCompare(fsTotal, moTotal, fs.isWater) });
    }
    return list;
  }, [fs, fsTotal, mo, moTotal]);

  const info = (() => {
    if (!terrain || !fs || !fsTotal || !picked) return null;
    const row = Math.min(terrain.rows - 1, Math.max(0, picked.row)), col = Math.min(terrain.cols - 1, Math.max(0, picked.col));
    const i = row * terrain.cols + col;
    const { lat, lon } = cellToLatLon(terrain, col, row);
    return { i, lat, lon, height: terrain.height[i], place: placeName(i) || "서울 밖", name: picked.name, deal: picked.deal };
  })();
  const pickedLabel = info && fs && !fs.isWater[info.i] && values ? `${Math.round(values[info.i] * 100)}점` : null;
  const maxDong = dongRanking[0]?.score || 1;
  const weights = system === "풍수" ? CRITERIA : MODERN;
  const tab = layer === "compare" ? "compare" : layer.slice(0, 3);

  // ---- Presentation mode: open an item, and move the screen to what it is about ----
  // Every item shows the pillars fully open (the numbers fill up with the spread). The words: the formula line grows.
  // The 3D object and the places that cannot be picked: the whole city. How it is counted, the twin and the
  // unexplained part: one 동's tower (the one picked, or else Seoul's dearest as an example).
  const openHelp = (id: HelpId) => {
    if (helpOpen === id) { setHelpOpen(null); return; }
    setHelpOpen(id);
    setSpread(1);
    if (id === "name" || id === "object" || id === "how" || id === "blank" || id === "coactivity" || id === "message") pickOne(null);
    else if (id !== "words" && gapPick == null && model?.dongs.length) {
      pickOne(model.dongs.reduce((a, b) => (b.actual > a.actual ? b : a)).dong);
    }
  };
  const toggleHelp = () => { setHelp(!help); setHelpOpen(null); };
  const facts: Facts | null = model ? (() => {
    const all = model.dongs, d = gapMine;
    const avg = (f: (x: (typeof all)[number]) => number) => all.reduce((t, x) => t + f(x), 0) / (all.length || 1);
    const v = (f: (x: (typeof all)[number]) => number) => (d ? f(d) : avg(f));
    const actual = v((x) => x.actual), live = v((x) => x.live), other = v((x) => x.other);
    const signed = (x: number) => (x >= 0 ? `+${money(x)}` : `−${money(-x)}`);
    return {
      name: d ? shownName(d.dong) : en ? "Seoul average" : "서울 평균",
      actual: money(actual), live: money(live), buy: money(actual - live), other: signed(other),
      buyShare: Math.round(((actual - live) / actual) * 100), otherShare: Math.round((other / actual) * 100),
      twin: d && gapTwin ? { name: shownName(gapTwin.dong), actual: money(gapTwin.actual), share: Math.round((gapTwin.buy / gapTwin.actual) * 100) } : null,
      avgBuyShare: Math.round((1 - avg((x) => x.live) / avg((x) => x.actual)) * 100),
      deals: model.deals, r2: Math.round(model.r2 * 100), dongs: dongs.length, priced: all.length,
      strongest: model.coefficients.filter((c) => c.side !== "집").sort((a, b) => Math.abs(b.percent) - Math.abs(a.percent)).slice(0, 5)
        .map((c) => `${c.label} ${c.percent >= 0 ? "+" : "−"}${Math.abs(Math.round(c.percent))}%`).join(", "),
      palette,
    };
  })() : null;
  const helpHere = help && city === "seoul" && !!facts; // New York and London have no presentation mode
  const dot = (id: HelpId, style?: React.CSSProperties) => helpHere && (
    <HelpDot id={id} open={helpOpen === id} onOpen={openHelp} shape={role === "ipad" ? "number" : "question"} style={style} lang={lang} />
  );


  // Hand recognition, the same in every view (Seoul, New York, London): a button and, when on, the camera bottom right.
  // Camera preview, mirrored like a mirror: the palm centres, a ring where a pinch holds, and on the left a bar as high as
  // the pillars: 청 (살기) below and gold (사기) above, in the picked 동's (or the city's average) proportion.
  // The colour theme: the one setting left on the iPad, folded away bottom left
  const [paletteOpen, setPaletteOpen] = useState(false);
  const paletteList = paletteOpen && (
    <div className={styles.palettes}>
      {SEOUL_PALETTES.map((k) => PALETTES[k]).map((p, j) => (
        <button key={p.name} className={paletteNo === SEOUL_PALETTES[j] ? styles.active : ""} onClick={() => setPaletteNo(SEOUL_PALETTES[j])}>
          <i style={{ background: p.live }} /><i style={{ background: p.buy }} /><i style={{ background: p.mark }} /><i style={{ background: p.water }} />
          <span>{en ? p.en : p.name}</span>
        </button>
      ))}
    </div>
  );

  const volumeSlider = (
    <label className={styles.volume}>
      <span>{en ? "Volume" : "볼륨"}</span>
      <input type="range" min={0} max={1.5} step={0.05} value={bgmVolume} onChange={(e) => setBgmVolume(Number(e.target.value))} />
      <span>{Math.round(bgmVolume * 100)}%</span>
    </label>
  );
  const bgmList = bgmOpen && city !== "seoul" && (
    <div className={styles.palettes}>
      {volumeSlider}
      <button className={cityBgm ? styles.active : ""} onClick={() => setCityBgm(!cityBgm)}>
        <span>{cityBgm ? "♪ " : ""}{en ? CITY_SONGS[city].en : CITY_SONGS[city].ko}</span>
      </button>
      <small>{en ? "One slow melody for this city." : "이 도시의 느린 멜로디 하나예요."}</small>
    </div>
  ) || bgmOpen && (
    <div className={styles.palettes}>
      {volumeSlider}
      {LAYERS.map((m) => (
        <button key={m.key} className={bgm.includes(m.key) ? styles.active : ""}
          onClick={() => setBgm(bgm.includes(m.key) ? bgm.filter((k) => k !== m.key) : [...bgm, m.key])}>
          <span>{bgm.includes(m.key) ? "♪ " : ""}{en ? m.en : m.ko}</span>
        </button>
      ))}
      <small>{en ? "The first four together: one slow piece." : "위의 네 악기를 함께 켜면 느린 합주가 돼요."}</small>
      {bgm.length > 0 && <button onClick={() => setBgm([])}><span>{en ? "All off" : "모두 끄기"}</span></button>}
    </div>
  );

  // Until the browser lets sound out (one click on the screen)
  const soundButton = role !== "ipad" && !soundReady && (
    <button className={styles.soundButton} onClick={() => sound.unlock()?.then(() => setSoundReady(true))}>🔊 {en ? "Sound on" : "소리 켜기"}</button>
  );

  // The iPad's touch map: the ✋ button sits beside the pillar slider, and the camera picture in the top-left corner,
  // small, where it covers least (the city switcher is in the middle, the panel on the right)
  const touchShown = role === "ipad" && touch && (city !== "seoul" || tab === "gap");
  const handsButton = (
    <button className={`${styles.spreadHands} ${handsOn ? styles.active : ""}`} onClick={() => setHandsOn(!handsOn)} aria-label={handsOn ? "손 인식 끄기" : "손 인식 켜기"}>✋</button>
  );
  const handsBox = handsOn && (
        <div className={`${styles.handsBox} ${touchShown ? styles.handsCorner : ""}`}>
          <div className={styles.mirror}>
            <video ref={hands.video} muted playsInline />
            <svg viewBox="0 0 1 1" preserveAspectRatio="none">
              {(() => {
                const h = 0.86 * hands.view.spread, hb = h * liveShare; // the bar: 0.95 at the bottom, up to 0.09
                return <>
                  <rect x={0.03} y={0.95 - hb} width={0.04} height={hb} fill={palette.blue} fillOpacity={0.85} />
                  <rect x={0.03} y={0.95 - h} width={0.04} height={h - hb} fill={palette.buy} fillOpacity={0.85} />
                </>;
              })()}
              {hands.view.palms.map((p, k) => <circle key={k} cx={p.x} cy={p.y} r={0.02} fill={palette.live} fillOpacity={hands.view.pinching[k] ? 1 : 0.5} />)}
              {hands.view.grip && <circle cx={hands.view.grip.x} cy={hands.view.grip.y} r={0.05} fill="none" stroke={palette.buy} strokeWidth={0.012} />}
            </svg>
          </div>
          <p>{HAND_STATUS[hands.status]} {hands.view.mode && `${hands.view.mode} · `}손 {hands.view.palms.length}개 · 높이 {Math.round(hands.view.spread * 100)}</p>
          <p className={styles.handsHow}>
            한 손의 엄지와 검지로 집은 채 끌어올리면 기둥이 솟고, 내리면 내려가요. 손을 떼면 그 높이에 멈춰요.
            {" "}여러 번 나눠 올려도 돼요. 그 밖의 손 모양에는 반응하지 않아요.
          </p>
          <select value={cameraId} onChange={(e) => { setCameraId(e.target.value); localStorage.setItem("myeongdang-camera", e.target.value); }}>
            <option value="">기본 카메라</option>
            {hands.cameras.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </div>
  );
  const handsDock = (
    <div className={styles.handsDock}>
      {touchShown ? <div className={styles.handsCornerWrap}>{handsBox}</div> : handsBox}
      {city === "seoul" && paletteList}
      {bgmList}
      {/* Round buttons: the colour theme (Seoul only: its 살기 and 사기 colours) and the hands */}
      <div className={styles.roundDock}>
        <button className={`${styles.roundButton} ${bgmOpen || (city === "seoul" ? bgm.length : cityBgm) ? styles.active : ""}`} onClick={() => { setBgmOpen(!bgmOpen); setPaletteOpen(false); }} aria-label={en ? "Background music" : "배경음"}>♪</button>
        {city === "seoul" && (
          <button className={`${styles.roundButton} ${paletteOpen ? styles.active : ""}`} onClick={() => { setPaletteOpen(!paletteOpen); setBgmOpen(false); }} aria-label="색 테마">
            <i className={styles.themeIcon} style={{ background: `linear-gradient(90deg, ${palette.live} 50%, ${palette.buy} 50%)` }} />
          </button>
        )}
        {!touchShown && <button className={`${styles.roundButton} ${handsOn ? styles.active : ""}`} onClick={() => setHandsOn(!handsOn)} aria-label={handsOn ? "손 인식 끄기" : "손 인식 켜기"}>✋</button>}
        {city === "seoul" && <HelpToggle on={help} onToggle={toggleHelp} className={styles.roundButton} />}
        <button className={`${styles.roundButton} ${styles.langButton}`} onClick={() => setLang(en ? "ko" : "en")} aria-label={en ? "한국어로" : "In English"}>
          <span><b className={en ? styles.on : ""}>EN</b>/<b className={en ? "" : styles.on}>한</b></span>
        </button>
      </div>
    </div>
  );

  if (city !== "seoul") {
    return (
      <>
        <CityMap city={city} role={role} spread={spread} onSpread={setSpread} pick={cityPick} onPick={setCityPick}
          onCity={chooseCity} control={gapControl} columns={COLUMNS} buyLook={BUY_LOOK}
          palette={palette} route={route} onRoute={setRoute} touch={touch} onTouch={setTouch} onPose={posePhone} pose={pose}
          cityButtons={cityButtons} cityPicker={cityPicker} handsButton={handsButton} lang={lang}
          link={role === "solo" ? undefined : { text: `${role === "screen" ? "스크린" : "아이패드"} · ${sync.status}`, connected: sync.connected }} />
        {role !== "screen" && handsDock}
        {soundButton}
        <div ref={cursorEl} className={styles.handCursor} style={{ display: "none", color: palette.mark }}><i /><span ref={cursorName} /></div>
      </>
    );
  }

  const link = role === "solo" ? null : (
    <p className={`${styles.link} ${sync.connected ? styles.linked : ""}`}>{role === "screen" ? "스크린" : "아이패드"} · {sync.status}</p>
  );
  if (role === "ipad" && touch && tab === "gap") {
    return (
      <>
        <TouchPanel title={en ? "Myeong-dang · Seoul" : "명당 · 서울"} top={cityPicker} lang={lang} areas={dongs} model={model} palette={palette}
          picked={gapPick} route={route} spread={spread} onSpread={setSpread} hands={handsButton} onPick={setGapPick} onRoute={setRoute}
          onPose={posePhone} areaName={shownName} label={(k) => dongs[k]?.name ?? ""} money={money} link={link}
          water={terrain && fs ? { mask: fs.isWater, cols: terrain.cols, rows: terrain.rows, bounds: terrain.bounds } : null}
          marks={helpHere ? {
            actual: dot("words"), spread: dot("object"), live: dot("method"), other: dot("other"), hint: <>{dot("how")}{dot("blank")}</>, title: <>{dot("name")}{dot("coactivity")}{dot("message")}</>,
            twin: (
              <p className={styles.small}>
                {dot("twin")}{en ? "Twin 동" : "쌍둥이 동"}{facts?.twin ? ` · ${facts.twin.name} ${facts.twin.actual}` : en ? " · pick a 동 to see it" : " · 동을 고르면 보여요"}
              </p>
            ),
          } : undefined} />
        {helpHere && helpOpen && facts && <HelpNote id={helpOpen} facts={facts} onClose={() => setHelpOpen(null)} lang={lang} />}
        {handsDock}
      </>
    );
  }

  return (
    <main className={`${styles.container} ${role === "ipad" ? styles.ipad : ""} ${role === "screen" ? styles.onScreen : ""}`}>
      {role !== "solo" && (
        <p className={`${styles.link} ${sync.connected ? styles.linked : ""}`}>
          {role === "screen" ? "스크린" : "아이패드"} · {sync.status}
        </p>
      )}
      {role === "ipad" ? (
        <p className={styles.loading}>
          {terrain && fs ? "지도는 스크린에 보여요. 오른쪽 아래 ✋ 손 인식을 켜면 이 아이패드 카메라로 조작해요." : error || "서울 지형 불러오는 중…"}
        </p>
      ) : terrain && fs && colors ? (
        <Canvas dpr={[1, 2]} camera={{ position: [0, 22, 28], fov: 45 }} style={role === "screen" || framePreview ? SCREEN_FRAME : undefined}>
          <color attach="background" args={["#0b0d10"]} />
          {tab === "gap" ? (
            cellDong && fsTotal && model && (
              <Blocks terrain={terrain} isWater={fs.isWater} cellArea={cellDong} areas={dongs} model={model} money={money} lang={lang} twin={gapTwin?.dong ?? null}
                spread={spread} onSpread={wheelSpread} palette={palette} picked={gapPick} onPick={pickOne} control={gapControl}
                groundMap={show.satellite ? satelliteMap : null} areaName={shortName} columns={COLUMNS} buyLook={BUY_LOOK} cells={cells} route={route} pose={pose} />
            )
          ) : exploded ? (
            <Exploded terrain={terrain} sheets={sheets} onHoverChange={setHoverSheet}
              onPick={(k) => { setLayer(k); setExploded(false); }} />
          ) : (
            <Scene
              terrain={terrain} colors={colors} isWater={fs.isWater}
              deals={dealPoints} newDeals={newDealIndexes}
              onPickDeal={(k) => setPicked({ col: dealPoints[k].col, row: dealPoints[k].row, name: deals[k].name, deal: deals[k] })}
              traditional={traditional} topSpots={topSpots}
              picked={picked} pickedLabel={pickedLabel}
              onPick={(col, row) => setPicked({ col, row })}
              onPickPlace={(name, col, row) => setPicked({ col, row, name })}
              show={{ ...show, streets: show.streets || !!show.satellite }} mapOpacity={show.satellite ? 0.95 : mapOpacity}
              streetMap={show.satellite ? satelliteMap : streetMap}
              districts={districts} dongs={dongs} districtLabels={districtLabels}
            />
          )}
        </Canvas>
      ) : (
        <p className={styles.loading}>{error || "서울 지형 불러오는 중…"}</p>
      )}

      {/* The formula, always on the map: the numbers fill up as the hands open. */}
      {tab === "gap" && model && role !== "ipad" && ((m) => {
        const avg = (f: (d: (typeof m.dongs)[number]) => number) => m.dongs.reduce((t, d) => t + f(d), 0) / (m.dongs.length || 1);
        const along = route ? routeSummary(route, m) : null; // a drawn line: the average along it
        const actual = along ? along.actual : gapMine ? gapMine.actual : avg((d) => d.actual);
        const live = along ? along.live : gapMine ? gapMine.live : avg((d) => d.live);
        const buy = actual - live, s = Math.min(1, Math.max(0, spread));
        return (
          <div style={{ ...(role === "screen" || framePreview ? SCREEN_FRAME : { position: "absolute", inset: 0 }), pointerEvents: "none" }}>
            {route && (
              <div className={styles.sectionScreen}>
                <Section route={route} model={m} money={money} areaName={shortName} palette={palette} big lang={lang} />
              </div>
            )}
            <p className={`${styles.formula} ${helpHere && helpOpen === "words" ? helpStyles.focus : ""} ${helpHere && (helpOpen === "name" || helpOpen === "coactivity") ? helpStyles.away : ""}`}
              style={en && role === "screen" ? { fontSize: "clamp(16px, 1.7vw, 34px)" } : undefined /* English runs longer */}>
              <span>{along ? (en ? `Drawn line · ${along.count} 동 average` : `그은 선 · 동 ${along.count}곳 평균`) : gapMine ? shownName(gapMine.dong) : en ? "Seoul average" : "서울 평균"} · 84㎡</span>
              {tr(lang, "실거래가")} <b>{money(actual * s)}</b> − <span style={{ color: palette.live }}>{tr(lang, "살기 값")} <b>{money(live * s)}</b>{helpHere && <HelpMarks side="above">{dot("twin")}</HelpMarks>}</span>
              {" = "}<span style={{ color: palette.buy }}>{tr(lang, "사기 값")} <b>{money(buy * s)}</b> ({Math.round((buy / actual) * 100 * s)}%)</span>
              {helpHere && <HelpMarks side="after">{dot("words")}</HelpMarks>}
            </p>
            {/* Where the 3D things are: the city, a tower's 살기 parts (right of the middle, past their tags), its top (the unexplained part) */}
            {dot("object", { position: "absolute", left: "30%", top: "72%" })}
            {dot("method", { position: "absolute", left: "62%", top: "68%" })}
            {dot("other", { position: "absolute", left: "63%", top: "23%" })}
            {dot("blank", { position: "absolute", left: "76%", top: "82%" })}
            {dot("message", { position: "absolute", left: "49%", top: "45%" })}
            {dot("how", { position: "absolute", left: "40%", top: "82%" })}
            {dot("coactivity", { position: "absolute", left: "49%", top: "37%" })}
            {dot("name", { position: "absolute", left: "49%", top: "30%" })}
            {helpHere && helpOpen && facts && <HelpCard id={helpOpen} facts={facts} lang={lang} />}
          </div>
        );
      })(model)}

      {role !== "screen" && (<>
      {/* Left: what to look at. */}
      <div className={`${styles.drawer} ${panelOpen ? "" : styles.folded}`}>
      <aside className={`${styles.panel} ${styles.leftPanel}`}>
        <h1>명당 지도 · 서울</h1>
        {role === "ipad" && tab === "gap" && <button className={styles.explode} onClick={() => setTouch(true)}>✋ 터치 지도로</button>}
        <div className={styles.tabs}>
          <button className={styles.active}>서울</button>
          <button onClick={() => chooseCity("nyc")}>뉴욕</button>
          <button onClick={() => chooseCity("london")}>런던</button>
          <button onClick={() => chooseCity("daejeon")}>대전</button>
          <button onClick={() => chooseCity("paris")}>파리</button>
        </div>
        {role === "solo" && (
          <label className={styles.toggle}>
            <input type="checkbox" checked={framePreview} onChange={(e) => setFramePreview(e.target.checked)} /> 스크린 비율 미리보기 (1920×602)
          </label>
        )}
        <div className={styles.tabs}>
          {[["fs:", "fs:total", "풍수 명당"], ["mo:", "mo:total", "현대 명당"], ["compare", "compare", "비교"], ["gap", "gap", "살기·사기"]].map(([t, k, label]) => (
            <button key={k} disabled={k !== "fs:total" && !mo} className={tab === t ? styles.active : ""}
              onClick={() => { setLayer(k); setExploded(false); }}>{label}</button>
          ))}
        </div>
        {tab === "gap" ? (
          <>
            <p className={styles.small}>
              이 가격 중 얼마가 &lsquo;살기&rsquo; 위한 값이고, 얼마가 &lsquo;사기&rsquo; 위한 값인가?
              <> 손을 모으면 서울 땅만 보여요. 벌리면 동마다 땅 색(살기 값) 위에 금색(사기 값) 기둥이 솟아요. 높이 = 금액이라,
                다 벌리면 실제 비율에서 멈춰요. 동을 고르면 그 동의 기둥이 항목별 조각으로 쌓여요.</>
              {" "}(확대: ctrl + 휠, 트랙패드는 두 손가락 벌리기)
            </p>
            {!model && <p className={styles.small}>{status || "실거래·현대 데이터를 기다리는 중…"}</p>}

            <label className={styles.slider}>
              <span>벌리기 (손 벌림)</span>
              <input type="range" min={0} max={1} step={0.01} value={spread} onChange={(e) => setSpread(Number(e.target.value))} />
              <b>{Math.round(spread * 100)}</b>
            </label>

            {gapMine && (
              <>
                <h2>{dongName(gapMine.dong)} · 84㎡ 기준</h2>
                <p className={styles.deal}>
                  실제 <b>{eok84(gapMine.actual).toFixed(1)}억</b> = 살기 {eok84(gapMine.live).toFixed(1)}억 + 사기 {eok84(gapMine.buy).toFixed(1)}억
                </p>
                <div className={styles.share}>
                  <i style={{ width: `${(gapMine.live / gapMine.actual) * 100}%`, background: palette.blue }} />
                  <i style={{ flex: 1, background: palette.buy }} />
                </div>
                <p className={styles.small}>
                  살기 {Math.round((gapMine.live / gapMine.actual) * 100)}% · 사기 {Math.round((gapMine.buy / gapMine.actual) * 100)}% · 거래 {gapMine.deals}건
                </p>
                {gapTwin && (
                  <p className={styles.small}>
                    <b>살기 값에 살 수 있는 동네</b>: {dongName(gapTwin.dong)} · 실제 {eok84(gapTwin.actual).toFixed(1)}억 (살기 {Math.round((gapTwin.live / gapTwin.actual) * 100)}%)
                  </p>
                )}
              </>
            )}


            {model && fit && (
              <>
                <h2>오늘의 시장도 풍수에 값을 매길까?</h2>
                <ul className={styles.list}>
                  <li>집 자체(면적·층·연식)만으로 <b>{Math.round(fit.r2Flat * 100)}%</b></li>
                  <li>+ 풍수 땅 조건(다섯 기준, 한강·남향)을 더하면 <b>{Math.round(fit.r2Live * 100)}%</b></li>
                  <li>+ 역세권·학군·일자리까지 더하면 <b>{Math.round(model.r2 * 100)}%</b></li>
                </ul>
                <p className={styles.small}>
                  서울 아파트 값 차이 중 모델이 설명하는 몫이에요. 풍수 조건만 더해도 {Math.round((fit.r2Live - fit.r2Flat) * 100)}%p가 늘어요.
                  시장이 아직 값을 쳐주는 풍수: {model.coefficients.filter((c) => c.side === "살기" && c.percent > 0).sort((a, b) => b.percent - a.percent).map((c) => `${c.label} +${c.percent.toFixed(1)}%`).join(", ") || "없음"}.
                  오히려 깎는 풍수: {model.coefficients.filter((c) => c.side === "살기" && c.percent < 0).sort((a, b) => a.percent - b.percent).map((c) => `${c.label} ${c.percent.toFixed(1)}%`).join(", ") || "없음"}.
                </p>
                <h2>모델 (헤도닉) · 거래 {model.deals}건 · 동 {model.dongs.length}곳</h2>
                <p className={styles.small}>설명력 R² {model.r2.toFixed(2)} · 아래 = 표준편차 1만큼 좋아질 때 가격이 몇 % 바뀌나</p>
                <ul className={styles.list}>
                  {model.coefficients.map((c) => (
                    <li key={c.label}><small>{c.side}</small> {c.label} <b>{c.percent >= 0 ? "+" : ""}{c.percent.toFixed(1)}%</b></li>
                  ))}
                </ul>
              </>
            )}
          </>
        ) : (
        <>
        <button className={`${styles.explode} ${exploded ? styles.active : ""}`} disabled={!sheets.length}
          onClick={() => setExploded(!exploded)}>
          {exploded ? "▼ 레이어 합치기" : "▲ 레이어 펼치기 (Exploded)"}
        </button>

        <label>
          레이어
          <select value={layer} onChange={(e) => setLayer(e.target.value)}>
            <optgroup label="풍수">
              <option value="fs:total">풍수 명당 (종합)</option>
              {CRITERIA.map((c) => <option key={c.key} value={`fs:${c.key}`}>{c.label}</option>)}
            </optgroup>
            <optgroup label="현대 (자본)">
              <option value="mo:total" disabled={!mo}>현대 명당 (종합)</option>
              {MODERN.map((m) => <option key={m.key} value={`mo:${m.key}`} disabled={!mo}>{m.label}</option>)}
            </optgroup>
            <option value="compare" disabled={!mo}>비교: 풍수 vs 현대</option>
          </select>
        </label>
        <p className={styles.small}>{LAYER_HELP[layer]}</p>
        {status && <p className={styles.small}>{status}</p>}

        <h2>{system} 가중치</h2>
        {weights.map((c) => {
          const w = system === "풍수" ? fsWeights[c.key as CriterionKey] : moWeights[c.key as ModernKey];
          const set = (v: number) =>
            system === "풍수" ? setFsWeights({ ...fsWeights, [c.key]: v }) : setMoWeights({ ...moWeights, [c.key]: v });
          return (
            <label key={c.key} className={styles.slider}>
              <span>{c.label}</span>
              <input type="range" min={0} max={3} step={0.1} value={w} onChange={(e) => set(Number(e.target.value))} />
              <b>{w.toFixed(1)}</b>
            </label>
          );
        })}

        {["지도", "현대 서울"].map((group) => (
          <div key={group}>
            <h2>보이는 것 · {group}</h2>
            {SHOW_ITEMS.filter((it) => it.group === group).map((it) => (
              <label key={it.key} className={styles.toggle}>
                <input type="checkbox" checked={!!show[it.key]} onChange={(e) => setShow({ ...show, [it.key]: e.target.checked })} />
                <i className={styles.swatch} style={{ background: it.swatch }} />
                {it.label}
              </label>
            ))}
          </div>
        ))}
        {show.streets && (
          <label className={styles.slider}>
            <span>도로 지도 투명도</span>
            <input type="range" min={0} max={1} step={0.05} value={mapOpacity} onChange={(e) => setMapOpacity(Number(e.target.value))} />
            <b>{Math.round(mapOpacity * 100)}</b>
          </label>
        )}

        {info && fsTotal && fs && (
          <>
            <h2>선택한 곳{info.name ? ` · ${info.name}` : ""}</h2>
            <p className={styles.small}>
              {info.place} · {Math.round(info.height)} m · {FACING_NAMES[Math.round(fs.facingDeg[info.i] / 45) % 8]}향 · 경사 {fs.slopeDeg[info.i].toFixed(1)}°
            </p>
            {info.deal && (
              <p className={styles.deal}>
                {info.deal.gu} {info.deal.dong} {info.deal.name} · {info.deal.area}㎡ {info.deal.floor}층<br />
                <b>{money(info.deal.amount)}원</b> ({Math.round(info.deal.amount / info.deal.area).toLocaleString()}만/㎡) · 계약{" "}
                {info.deal.day.slice(4, 6)}/{info.deal.day.slice(6)}
              </p>
            )}
            {fs.isWater[info.i] ? <p className={styles.small}>물 (하천)</p> : (
              <div className={styles.cards}>
                <div>
                  <h3>풍수 <b>{Math.round(fsTotal[info.i] * 100)}</b></h3>
                  <p className={styles.small}>서울 상위 {topPercent(fsSorted, fsTotal[info.i])}%</p>
                  {CRITERIA.map((c) => <p key={c.key}>{c.label.split(" · ")[0]} <b>{Math.round(fs[c.key][info.i] * 100)}</b></p>)}
                </div>
                <div>
                  <h3>현대 <b>{moTotal ? Math.round(moTotal[info.i] * 100) : "…"}</b></h3>
                  <p className={styles.small}>{moTotal ? `서울 상위 ${topPercent(moSorted, moTotal[info.i])}%` : "불러오는 중"}</p>
                  {mo && MODERN.map((m) => <p key={m.key}>{m.label.split(" · ")[0]} <b>{Math.round(mo[m.key][info.i] * 100)}</b></p>)}
                </div>
              </div>
            )}
          </>
        )}

        <h2>전통 명당은 몇 위? ({system})</h2>
        <ul className={styles.list}>
          {traditional.map((m) => <li key={m.name}>{m.name} <b>상위 {m.top}%</b></li>)}
        </ul>
        </>
        )}
        <p className={styles.small}>
          고도 AWS Terrarium · 구·동 경계 통계청 2013 · 지도 © OpenStreetMap · 지하철·실거래 서울 열린데이터광장 ·
          상가 소상공인시장진흥공단 · 학교 전국초중등학교위치표준데이터
        </p>
      </aside>
        {/* The handle on the panel's right edge: slides the panel out of the way and back. */}
        <button className={styles.handle} onClick={() => setPanelOpen(!panelOpen)} title={panelOpen ? "패널 접기" : "패널 펴기"}>
          <svg viewBox="0 0 10 16" width="10" height="16"><path d={panelOpen ? "M7 2 L2 8 L7 14" : "M3 2 L8 8 L3 14"} fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>
        </button>
      </div>

      {/* Right: exploded layer list, or live market + rankings. Folds away with the left panel. */}
      <aside className={`${styles.panel} ${styles.right} ${panelOpen ? "" : styles.rightFolded}`}>
        {tab === "gap" ? (
          <>
            {model && (
              <div className={styles.card}>
                <h2>살기 값은 어떻게?</h2>
                <ol>
                  <li>서울 실거래 {model.deals}건으로, 집값을 그 집이 가진 조건들의 값으로 나눠요 (헤도닉 가격 모델).</li>
                  <li>살기 값 = 땅(풍수 다섯 기준·한강·남향)과 생활(병원·마트)도 그대로, 일자리·역세권·학군만 서울의 평범한 동 수준으로 낮춘 값.</li>
                  <li>사기 값 = 실거래가 − 살기 값.</li>
                </ol>
                <h2>{gapMine ? dongName(gapMine.dong) : "서울 평균"} · 84㎡</h2>
                <Breakdown model={model} area={gapPick} money={eokText} palette={palette} className={styles.partBars} />
              </div>
            )}
            <h2>사기 비율이 높은 동 → 낮은 동</h2>
            <p className={styles.small}>84㎡ 기준 실제 값 · 막대 = 살기 | 사기</p>
            <ul className={styles.gapList}>
              {gapList.map((d) => (
                <li key={d.dong} className={gapPick === d.dong ? styles.active : ""} onClick={() => pickOne(d.dong)}>
                  <span>{dongName(d.dong)}</span>
                  <i><b style={{ width: `${(d.live / d.actual) * 100}%`, background: palette.blue }} /><b style={{ flex: 1, background: palette.buy }} /></i>
                  <em>{eok84(d.actual).toFixed(1)}억</em>
                </li>
              ))}
            </ul>
          </>
        ) : exploded ? (
          <>
            <h2>레이어 (위 → 아래) · 눌러서 열기</h2>
            <ul className={styles.sheetList}>
              {[...sheets].reverse().map((s) => (
                <li key={s.key} className={hoverSheet === s.key ? styles.active : ""}
                  onClick={() => { setLayer(s.key); setExploded(false); }}>
                  <small>{s.group}</small> {s.label}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <>
            <h2><span className={styles.live} /> 실거래가 · 실시간 ({deals.length}건)</h2>
            <p className={styles.small}>
              {dealsAt ? `${new Date(dealsAt).toLocaleTimeString("ko-KR")} 갱신 · 1분마다` : "받는 중…"}
              {newIds.size > 0 && ` · 새 거래 ${newIds.size}건`}
            </p>
            <p className={styles.small}>
              최신 계약일 {latestDay ? `${latestDay.slice(4, 6)}/${latestDay.slice(6)}` : "…"} · 서울시가 하루 1번 갱신하고,
              거래는 계약 뒤 30일 안에 신고되어 최근 며칠은 아직 적게 잡힙니다.
            </p>
            {market && (
              <div className={styles.corr}>
                <p>구별 ㎡당 실거래가와 순위가 얼마나 같은가 (−1 ~ 1)</p>
                <p>풍수 점수 <b>{market.fsR.toFixed(2)}</b> · 현대 점수 <b>{market.moR?.toFixed(2) ?? "…"}</b></p>
              </div>
            )}
            <ul className={styles.ticker}>
              {deals.slice(0, 6).map((d, k) => (
                <li key={d.id} className={newIds.has(d.id) ? styles.fresh : ""}
                  onClick={() => dealPoints[k] && setPicked({ col: dealPoints[k].col, row: dealPoints[k].row, name: d.name, deal: d })}>
                  <span>{d.day.slice(4, 6)}/{d.day.slice(6)} {d.gu} {d.dong} · {d.name}</span>
                  <b>{money(d.amount)}</b>
                </li>
              ))}
            </ul>

            <h2>{tab === "compare" ? "현대" : system} 명당 TOP {TOP_COUNT}</h2>
            <ol className={styles.rank}>
              {topSpots.map((s, k) => (
                <li key={k} onClick={() => setPicked({ col: s.col, row: s.row })}>
                  <span className={styles.rankNo}>{k + 1}</span>
                  <span>{s.name || "—"}</span>
                  <b>{Math.round(s.score * 100)}</b>
                </li>
              ))}
            </ol>

            <h2>동별 평균 점수 TOP {DONG_COUNT}</h2>
            <ul className={styles.bars}>
              {dongRanking.map((d) => (
                <li key={d.gu + d.name} onClick={() => setPicked({ col: d.col, row: d.row, name: d.name })}>
                  <span>{d.name}<small>{d.gu}</small></span>
                  <i style={{ width: `${(d.score / maxDong) * 100}%` }} />
                  <b>{Math.round(d.score * 100)}</b>
                </li>
              ))}
            </ul>

            {market && (
              <>
                <h2>구별 ㎡당 실거래가 (천만원)</h2>
                <ul className={styles.bars}>
                  {market.rows.map((r) => (
                    <li key={r.name}>
                      <span>{r.name}<small>{r.n}건</small></span>
                      <i className={styles.priceBar} style={{ width: `${(r.perM2 / market.rows[0].perM2) * 100}%` }} />
                      <b>{(r.perM2 / 1000).toFixed(1)}</b>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </aside>
      </>)}

      {role !== "screen" && handsDock}
      {soundButton}

      {/* The hand cursor (one hand): moved by handActions.cursor (on the screen, from the iPad's camera). */}
      <div ref={cursorEl} className={styles.handCursor} style={{ display: "none", color: palette.mark }}>
        <i />
        <span ref={cursorName} />
      </div>

      <div className={`${styles.legend} ${helpHere && (helpOpen === "name" || helpOpen === "coactivity") ? helpStyles.away : ""}`}>
        {tab === "gap" ? (
          <>
            <em><b className={styles.water} style={{ background: palette.live }} /> {tr(lang, "살기 값")}</em>
            <em><b className={styles.water} style={{ background: palette.buy }} /> {tr(lang, "사기 값")}</em>
            <em><b className={styles.water} style={{ background: palette.mark }} /> {tr(lang, "고른 동 · 쌍둥이")}</em>
          </>
        ) : tab === "compare" && !exploded ? (
          COMPARE_KEY.map((k) => <em key={k.label}><b className={styles.water} style={{ background: k.color }} /> {k.label}</em>)
        ) : (
          <>
            <span>흉지</span>
            <i style={{ background: LEGEND }} />
            <span>명당</span>
            <em><b className={styles.water} /> 물</em>
          </>
        )}
      </div>
    </main>
  );
}
