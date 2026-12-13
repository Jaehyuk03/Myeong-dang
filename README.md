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
Open http://localhost:3000 (the laptop alone: map and panels together). The first load of places takes ~30 s (data.go.kr allows few calls per second).

## 전시: 스크린 + 아이패드 (`pnpm dev:mobile`)
두 기기가 같은 설정을 나눠 써요. 스크린은 지도만, 아이패드는 패널과 카메라(손 인식)만 보여요.

| 주소 | 기기 | 보이는 것 |
|---|---|---|
| `/screen` | 스크린에 연결된 컴퓨터 | 지도만. 아이패드에서 바꾼 것을 그대로 따라가요 |
| `/ipad` | 단상의 아이패드 | 왼쪽·오른쪽 패널, 카메라 미리보기. 손 인식은 아이패드 카메라로 |
| `/` | 노트북 혼자 | 지도와 패널 함께 (중계 서버 없이) |

1. 컴퓨터와 아이패드를 **같은 Wi-Fi**에 연결해요. 학교 Wi-Fi가 기기끼리 통신을 막으면 휴대폰 핫스팟을 써요.
2. 컴퓨터에서 실행 중인 `pnpm dev`가 있으면 `Ctrl + C`로 끄고, Myeong-dang 폴더에서 `pnpm dev:mobile`을 실행해요.
   - 처음 실행할 때 Mac 비밀번호를 물어볼 수 있어요. 이 컴퓨터에서 쓸 보안 인증서를 만드는 단계예요.
   - 출력에 `phone: https://192.168.x.x:4000`처럼 이 컴퓨터의 Wi-Fi 주소가 나와요. 터미널에서 `ipconfig getifaddr en0`으로도 볼 수 있어요.
3. 컴퓨터(스크린)의 Chrome에서 `https://localhost:3000/screen`을 열어요. 경고가 뜨면 "고급" → "계속 진행"을 눌러요.
4. 아이패드 Safari에서 `https://<컴퓨터 IP>:4000`을 먼저 열어요.
   - "이 연결은 비공개 연결이 아닙니다"가 뜨면 **세부사항 보기** → **이 웹 사이트 방문** → 다시 **웹 사이트 방문**을 눌러요.
   - "socket relay ok"가 보이면 돼요. 이 단계를 건너뛰면 페이지는 열려도 스크린으로 아무것도 전달되지 않아요.
5. 아이패드 Safari에서 `https://<컴퓨터 IP>:3000/ipad`를 열고, 같은 방법으로 경고를 넘어가요.
6. 양쪽 오른쪽 아래에 초록 점과 "연결됨"이 보이면 연결된 거예요.
7. 아이패드 패널의 **살기·사기** 탭 → **손 인식 켜기**를 누르고, 카메라 권한을 **허용**해요. 기본은 아이패드 전면 카메라예요.

- 경고 넘어가기와 카메라 허용은 아이패드마다 한 번만 하면 돼요.
- 아이패드나 스크린을 새로고침해도, 이미 켜져 있는 쪽의 설정(탭, 벌림, 고른 동 등)을 그대로 이어받아요.
- 손 제스처는 아이패드 카메라로 읽고, 스크린의 지도가 움직여요. 한 손 커서와 집기 선택은 스크린 화면 기준이에요.

### 발표 모드 (`app/Help.tsx`)
- 아이패드 오른쪽 아래 둥근 **?** 버튼으로 켜고 꺼요. 켜지면 빨간 ?, 꺼지면 회색 ?에 사선(/)이 그어져요. 서울에서만 보여요.
- 켜면 설명할 요소 옆에 작은 원이 떠요. 아이패드에는 발표 순서 번호(1~6), 스크린에는 ?가 표시돼요.
  1. 살기 값 · 사기 값
  2. 스크린과 3D 오브젝트
  3. 어떻게 계산했나
  4. 쌍둥이 동
  5. 보이지 않는 몫 (탑 맨 위, 선으로만 그린 금색 조각)
  6. 선택 안 되는 곳
- 번호를 누르면 아이패드에는 발표자 노트가, 스크린 왼쪽에는 짧은 카드가 떠요.
- 노트는 말할 시간(모두 약 6분), 할 것(빨간 글씨), 말할 문장 순이에요. 자세한 설명은 "질문이 나오면"을 눌러야 펼쳐져요.
- 동시에 스크린이 해당 요소로 움직여요.
  - 1번: 공식 줄이 커져요.
  - 2번, 6번: 서울 전체가 보여요.
  - 3·4·5번: 고른 동의 탑이 보여요. 고른 동이 없으면 서울에서 가장 비싼 동을 예로 골라요.
- 카드를 열면 기둥이 끝까지 솟아요. 카드의 숫자는 지금 모델 값으로 채워져요.
- 문장은 `HELP` 목록(영어는 `EN`)에서 고쳐요. `card`는 스크린 카드, `note`는 아이패드 노트, `time`은 말할 시간이에요.
- ? 버튼을 끄면 원과 카드만 사라지고 화면은 그대로 이어져요.

### 언어 (`app/lang.ts`)
- 아이패드 오른쪽 아래 **EN/한** 버튼으로 스크린과 아이패드 터치 화면을 한국어 ↔ 영어로 바꿔요. 두 기기가 같이 바뀌어요.
- 영어에서는 서울 값이 ₩로 나와요(예: ₩2.79B). 동 이름은 한글 그대로예요. 노트북 패널은 한국어만 있어요.

### 소리 (`app/sound.ts`)
- 지금은 꺼 두었어요(`ENABLED = false`). 파일을 `public/sounds`에 이름대로 넣고 `true`로 바꾸면 다시 나요. 파일 목록은 `public/sounds/README.md`.

### 쌍둥이 동
- 동 하나를 고르고 탑이 서면, 탑 왼쪽에 쌍둥이 동(그 동의 살기 값으로 살 수 있는 동)이 작은 탑으로 같은 축척에 서요.

## How it works
- `app/fengshui.ts`: 간룡 · 장풍 · 득수 · 정혈 · 좌향 from elevation (`app/terrain.ts`, AWS Terrarium tiles).
- `app/api/myeongdang/route.ts` calls the APIs live: subway stations and apartment sales (서울 열린데이터광장 `subwayStationMaster`, `tbLnOpendataRtmsV`), academies, hospitals, clinics, marts (소상공인 상가(상권)정보). Places are kept in server memory for an hour; sales are fetched fresh every call.
- `app/capital.ts`: 일자리 (distance to 강남 · 광화문 · 여의도), 역세권, 학군 (academies + `public/schools.json` from the 전국초중등학교위치표준데이터 CSV, which has no API), 한강·남향, 생활.
- `app/price.ts`: hedonic price model on log(price/m²) per sale (place features of its 동 + size, floor, age). 살기 값 = the price of the 동's land (풍수 5 + 한강·남향) with plain 사기 features (Seoul's lowest 10%); 사기 값 = real price − 살기 값. Twin 동 two ways: same land, or costs this 동's 살기 값. Shown as an 84㎡ price in 억.
- `app/Gap.tsx`: the 살기·사기 view, three layers. 1 현실 서울: the real ground. 2 살기 값: each 동 at the height of its 살기 값. 3 실거래가: each 동 at the height of its real price. Opening the hands (`spread` 0–1, the mouse wheel for now) lifts 2 and 3 together, so the gap between 2 and 3 is always spread × 사기 값: the gold volume. Between 1 and 2 the 살기 volume (empty or 청). At rest one 청 line shows 정혈. Clicking a volume picks that 동; it turns into a red volume. `app/palettes.ts`: colour sets (백자 · 백먹금 default).
- `app/hands.ts`: webcam hands (MediaPipe Hand Landmarker, in the browser; its model and wasm are served from `public/mediapipe`, so it works without the internet (and falls back to Google / jsDelivr if those files fail). When updating `@mediapipe/tasks-vision`, copy `vision_wasm_internal.js` and `.wasm` from its `wasm` folder again). Each hand is read as open, fist or pinch; two hands act only when they show the same shape. Two open hands: their distance sets the spread, and nothing else (calibrate "closed" and "open" in the panel). Two fists (held 0.15 s): raise both to view from the side (the relief), lower to view from above; turn them like a steering wheel to turn the map a little; still fists keep the map still. Two pinching hands (held 0.2 s): apart = zoom in, together = zoom out. One hand: a cursor at the base of the index finger shows the 동 under it; pinching picks it. No hands for 2 s: the layers close. Turned on with "손 인식 켜기" in the 살기·사기 panel, where the camera is chosen too (remembered): an Intel RealSense works as is, by picking its RGB camera. The left panel slides away with the handle on its right edge.
- `app/sync.ts` + `app/useSocket.ts` + `socket-server.mjs` (from the ID412 template): the screen and the iPad share their settings through the relay (room `myeongdang`); `useShared` works like `useState`, and a device that joins late takes over the other's settings. Hand gestures go from the iPad to the screen as events.
- `app/MyeongdangMap.tsx`: the page and its tweaks, used three ways (`app/page.tsx` solo, `app/screen/page.tsx`, `app/ipad/page.tsx`); also the earlier 풍수 / 현대 / 비교 views (`app/Scene.tsx`, `app/Exploded.tsx`, `app/modern.ts`).

## Status / next
Sales come from 서울시's copy of the 국토교통부 reports (about two months, ~4,800 deals, ~160 동 with 3+ sales, R² ≈ 0.33), placed at their 법정동 centre. Webcam hands work in Chrome on the laptop (gestures still to be tuned). Next: try the RealSense (pick its RGB camera), for a fully offline exhibition, also save the map data (terrain tiles, borders, sales, places) as files.
