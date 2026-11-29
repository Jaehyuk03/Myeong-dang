# 명당 Myeong-dang

> 이 가격 중 얼마가 '살기' 위한 값이고, 얼마가 '사기' 위한 값인가?
> 당신에게 땅이란, 살기 위한 것인가요? 사기 위한 것인가요? 또는 둘 다인가요?

A 3D map of Seoul that splits each 동's apartment price into a 살기 값 (what its land is worth to live on, from 풍수) and a 사기 값 (the rest). Started as a KAIST ID412 Web Workshop experiment (W3, 명당 지도 2).

- Stack: Next.js 16 (App Router), TypeScript, CSS Modules, three.js via @react-three/fiber + drei. pnpm, Node 24+.
- Keys (server only): `DATA_GO_KR_KEY`, `SEOUL_OPEN_DATA_KEY`, in `.env.local` locally and in the Vercel project's environment variables. See `.env.example`.

## Run
```bash
pnpm install
pnpm dev
```
Open http://localhost:3000. The first load of places takes ~30 s (data.go.kr allows few calls per second).

## How it works
- `app/fengshui.ts`: 간룡 · 장풍 · 득수 · 정혈 · 좌향 from elevation (`app/terrain.ts`, AWS Terrarium tiles).
- `app/api/myeongdang/route.ts` calls the APIs live: subway stations and apartment sales (서울 열린데이터광장 `subwayStationMaster`, `tbLnOpendataRtmsV`), academies, hospitals, clinics, marts (소상공인 상가(상권)정보). Places are kept in server memory for an hour; sales are fetched fresh every call.
- `app/capital.ts`: 일자리 (distance to 강남 · 광화문 · 여의도), 역세권, 학군 (academies + `public/schools.json` from the 전국초중등학교위치표준데이터 CSV, which has no API), 한강·남향, 생활.
- `app/price.ts`: hedonic price model on log(price/m²) per sale (place features of its 동 + size, floor, age). 살기 값 = the price of the 동's land (풍수 5 + 한강·남향) with plain 사기 features (Seoul's lowest 10%); 사기 값 = real price − 살기 값. Twin 동 two ways: same land, or costs this 동's 살기 값. Shown as an 84㎡ price in 억.
- `app/Gap.tsx`: the 살기·사기 view, three layers. 1 현실 서울: the real ground. 2 살기 값: each 동 at the height of its 살기 값. 3 실거래가: each 동 at the height of its real price. Opening the hands (`spread` 0–1, the mouse wheel for now) lifts 2 and 3 together, so the gap between 2 and 3 is always spread × 사기 값: the gold volume. Between 1 and 2 the 살기 volume (empty or 청). At rest one 청 line shows 정혈. Clicking a volume picks that 동; it turns into a red volume. `app/palettes.ts`: colour sets (백자 · 백먹금 default).
- `app/hands.ts`: webcam hands (MediaPipe Hand Landmarker, in the browser; its model and wasm are served from `public/mediapipe`, so it works without the internet (and falls back to Google / jsDelivr if those files fail). When updating `@mediapipe/tasks-vision`, copy `vision_wasm_internal.js` and `.wasm` from its `wasm` folder again). Each hand is read as open, fist or pinch; two hands act only when they show the same shape. Two open hands: their distance sets the spread, and nothing else (calibrate "closed" and "open" in the panel). Two fists (held 0.15 s): raise both to view from the side (the relief), lower to view from above; turn them like a steering wheel to turn the map a little; still fists keep the map still. Two pinching hands (held 0.2 s): apart = zoom in, together = zoom out. One hand: a cursor at the base of the index finger shows the 동 under it; pinching picks it. No hands for 2 s: the layers close. Turned on with "손 인식 켜기" in the 살기·사기 panel, where the camera is chosen too (remembered): an Intel RealSense works as is, by picking its RGB camera. The left panel slides away with the handle on its right edge.
- `app/page.tsx`: the page and its tweaks; also the earlier 풍수 / 현대 / 비교 views (`app/Scene.tsx`, `app/Exploded.tsx`, `app/modern.ts`).

## Status / next
Sales come from 서울시's copy of the 국토교통부 reports (about two months, ~4,800 deals, ~160 동 with 3+ sales, R² ≈ 0.33), placed at their 법정동 centre. Webcam hands work in Chrome on the laptop (gestures still to be tuned). Next: try the RealSense (pick its RGB camera), for a fully offline exhibition, also save the map data (terrain tiles, borders, sales, places) as files.
