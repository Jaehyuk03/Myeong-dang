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
Open http://localhost:3000 (the laptop alone: map and panels together).

### 저장된 데이터 (데모용)
- 모든 도시는 `public/data`에 저장해 둔 파일로 바로 열려요. 실시간 API(서울 상가 정보는 1분쯤 걸려요)는 기다리지 않아요.
- 스크린과 아이패드는 데모 내내 저장본만 써서 숫자가 바뀌지 않아요. 노트북 혼자(`/`)일 때만 서울 실거래가를 1분마다 새로 받아요.
- 데모 전에 새로 받기:
  1. `pnpm dev:mobile`을 켜 둔 채로 `pnpm save:cities` → 서울(상가·지하철, 실거래가, 구·동 경계), 뉴욕, 런던.
  2. `node scripts/save-daejeon.mjs` → 대전 (서버 없이, 4분쯤).
  3. `node scripts/save-paris.mjs` → 파리 (서버 없이, 30초쯤). 파리 거래 자료(DVF)는 반년마다(4월·10월) 나와요.
- 지형 타일도 `public/tiles`에 저장돼 있어서 AWS를 기다리지 않아요. 도시를 더하거나 범위를 바꿀 때만 `node scripts/save-tiles.mjs`.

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
- 스크린의 3D 지도는 아이패드 지도를 그대로 따라가요: 아이패드에서 평평하면 스크린도 바로 위에서, 기울이면 같은 각도로, 돌리고 키우고 옮기는 것도 같이 움직여요. 동을 고르면 그 동의 탑을 옆에서 봐요.
- 손 제스처는 아이패드 카메라로 읽고, 스크린의 기둥이 움직여요. 한 손의 엄지와 검지로 집은 채 끌어올리면 기둥이 솟고, 집은 채 내리면 내려가요. 손을 떼면 그 높이에 멈춰요. 집은 곳에서 움직인 만큼만 바뀌니 다시 잡아도 튀지 않고, 여러 번 나눠 올려도 돼요. 양손 어느 쪽이든 되고, 집는 동작이 잠깐(0.12초) 이어져야 잡혀요.

### 발표 모드 (`app/Help.tsx`)
- 아이패드 오른쪽 아래 둥근 **?** 버튼으로 켜고 꺼요. 켜지면 빨간 ?, 꺼지면 회색 ?예요. 서울에서만 보여요.
- 켜면 설명할 요소 옆에 작은 원이 떠요. 아이패드에는 발표 순서 번호(0~9), 스크린에는 ?가 표시돼요.
  0. 명당 (제목과 개념. 스크린 가운데에 明堂 : MYEONGDANG 표지가 뜨고, 뒤에 서울이 서 있어요)
  1. 살기 값 · 사기 값
  2. 스크린과 3D 오브젝트
  3. 만지는 법 (손 집게 동작과 아이패드 손가락 동작만 따로)
  4. 어떻게 계산했나
  5. 쌍둥이 동
  6. 보이지 않는 몫 (탑 맨 위, 선으로만 그린 금색 조각)
  7. 선택 안 되는 곳
  8. COACTIVITY (수업 주제와 작품의 관계. 0번처럼 스크린 가운데에 COACTIVITY 표지가 떠요)
  9. 명당은 어디인가 (작품의 메시지, 스크린 가운데 큰 카드)
- 번호를 누르면 아이패드에는 발표자 노트가, 스크린 왼쪽에는 짧은 카드가 떠요.
- 노트는 말할 시간(모두 약 8분), 할 것(빨간 글씨), 말할 문장 순이에요. 자세한 설명은 "질문이 나오면"을 눌러야 펼쳐져요.
- 동시에 스크린이 해당 요소로 움직여요.
  - 1번: 공식 줄이 커져요.
  - 0번, 2번, 3번, 7번, 8번, 9번: 서울 전체가 보여요.
  - 4·5·6번: 고른 동의 탑이 보여요. 고른 동이 없으면 서울에서 가장 비싼 동을 예로 골라요.
- 카드를 열면 기둥이 끝까지 솟아요. 카드의 숫자는 지금 모델 값으로 채워져요.
- 문장은 `HELP` 목록(영어는 `EN`)에서 고쳐요. `card`는 스크린 카드, `note`는 아이패드 노트, `time`은 말할 시간이에요.
- ? 버튼을 끄면 원과 카드만 사라지고 화면은 그대로 이어져요.

### 언어 (`app/lang.ts`)
- 아이패드 오른쪽 아래 **EN/한** 버튼으로 스크린과 아이패드 터치 화면을 한국어 ↔ 영어로 바꿔요. 두 기기가 같이 바뀌어요.
- 영어에서는 서울 값이 ₩로 나와요(예: ₩2.79B). 동 이름은 한글 옆에 로마자가 같이 나와요(예: 강남구 압구정동 (Apgujeong-dong), `app/roman.ts`, 국어의 로마자 표기법). 아이패드 지도 위 작은 이름과 노트북 패널은 한국어만 있어요.

### 소리 (`app/sound.ts`)
- 소리 파일 없이 Tone.js로 그 자리에서 만들어요. 스크린에서만 나요. 핵심 인터랙션 네 가지만 소리가 나고, 움직임에 따라 소리가 계속 바뀌어요. 모두 긴 잔향 하나를 같이 써요.
  - 기둥 높이: 낮은 울림이 기둥이 오를수록 5도 올라가고 밝아져요. 금속성 떨림(사기)이 같이 커져요. 높이가 바뀌는 동안만 나고, 멈추면 2초쯤 잔향으로 사라져요.
  - 돌리기·확대: 바람 소리. 가까이 갈수록 높아지고, 도는 쪽으로 소리가 흘러가요. 빨리 움직일수록 커요.
  - 동 고르기: 종소리. 비싼 동일수록 높아요. 탑이 쌓일 때 조각마다 한 음씩 올라가요. 살기 조각은 나무, 사기 조각은 쇠, 보이지 않는 몫은 소리가 없어요.
  - 선 긋기: 선 위의 동을 왼쪽부터 차례로, 비싼 만큼 높은 음으로 연주해요.
  - 도시 바꾸기: 기내 안내음(딩-동) 뒤에 제트기가 왼쪽에서 오른쪽으로 지나가요. 이륙하며 커지고, 멀어지며 낮아져요. 도착하면 낮은 종이 한 번 울려요.
- 끄려면 `ENABLED`를 `false`로 바꿔요.
- 배경음 (`app/music.ts`): 오른쪽 아래 ♪ 버튼에서 켜고 꺼요. 목록 맨 위 볼륨 슬라이더로 배경음 크기만 바꿔요(0~150%, `app/musicVolume.ts`, 효과음은 그대로). 아이패드에서 밀면 스크린 소리가 바뀌어요. 여러 개를 함께 켤 수 있어요. 스크린(과 노트북 단독 화면)에서만 나요. 효과음과 같은 다섯 음(E F# A B C#, E 평조) 위에 있어 부딪히지 않아요.
  - 대금, 해금, 가야금, 장구는 한 곡의 네 파트예요. 아주 느린 곡(1분에 36박, 6박씩 8마디, 약 80초 반복)이라 함께 켜면 합주가 되고, 하나만 켜도 그 파트만 나와요.
    - 대금 · 가락: E에서 올라가 높은 E까지 열렸다가 E로 돌아오는 가락. 음마다 아래에서 밀어 올리고(시김새) 흔들어요(농음). 생황 같은 5도 화음이 낮게 깔려요.
    - 해금 · 둘째 가락: 대금 아래에서 더 긴 음으로 반대로 움직이다가 마지막에 E에서 만나요. 코맹맹이 같은 활 소리이고, 음마다 위에서 미끄러져 내려와 점점 더 흔들어요.
    - 가야금 · 받는 소리: 마디 첫 박에 낮은 줄, 넷째 박에 대금 가락을 한 옥타브 아래에서 받아 줘요. 흔들거나(농현) 꺾어요.
    - 장구 · 장단: 덩(첫 박) · 쿵(넷째 박) · 기덕. 마지막 마디는 더러러러로 닫아요.
  - 산사 · 풍경: 따로 흘러요. 바람, 바람이 불 때 울리는 풍경, 가끔 멀리서 범종(두 음이 살짝 어긋나 맥놀이가 나요).
- 다른 도시의 배경음 (`app/cityMusic.ts`): 그 도시에서 ♪ 버튼을 누르면 느린 멜로디 하나가 나와요. 쉬었다가 되풀이해요. 서울로 돌아오면 서울 배경음으로 바뀌어요.
  - 뉴욕: 거슈윈 「랩소디 인 블루」(1924, 저작권 만료) 첫머리. 클라리넷의 떨림과 길게 미끄러져 오르는 소리, 이어서 그 분위기로 새로 쓴 블루스 가락과 피아노 화음.
  - 런던: 빅벤 종소리(웨스트민스터 차임, 1793) 뒤에 「런던 브리지」(전래 동요)를 오르골 소리로.
  - 파리: 사티 「짐노페디 1번」(1888, 저작권 만료) 앞부분을 부드러운 피아노로.
  - 대전: 옛 트로트 블루스풍으로 새로 쓴 느린 가락. 약음기 트럼펫과 오르간, 처음에 밤기차가 지나가요.
  - 수업용 음원: `public/music-local/<도시>.mp3`(`nyc`, `london`, `paris`, `daejeon`)를 넣으면 멜로디 대신 그 파일이 반복해서 나와요. 이 폴더는 git에 올라가지 않아서(.gitignore) 배포 사이트에는 없고, 파일을 넣은 노트북에서만 나요.
  - 첫 악기를 켜면 곡이 처음부터 시작하고, 모두 끄면 멈춰요.

### 색 (`app/palettes.ts`)
- 서울만 색을 바꿀 수 있어요(오른쪽 아래 둥근 색 버튼). 단청에서 가져온 네 가지와 오방 · 청황: 뇌록과 석간주, 삼청과 장단, 양록과 석황, 군청과 주홍. 살기는 처마의 차가운 색(녹·청), 사기는 따뜻한 색(적·황)이에요.
- 뉴욕(강철과 달러), 런던(돌과 버스), 대전(한밭과 과학), 파리(아연 지붕과 금박)는 고정이에요.

### 쌍둥이 동
- 동 하나를 고르고 탑이 서면, 쌍둥이 동(그 동의 살기 값으로 살 수 있는 동)이 실제 그 동 자리에 작은 탑으로 같은 축척에 서요. 고른 탑보다 가늘고 살짝 투명해요.

## How it works
- Other cities (`app/CityMap.tsx`, `app/cities.ts`): New York, London, 대전 and Paris on the same three layers. 대전: 행정동 borders (통계청, vuski/admdongkor), 국토교통부 apartment sales of the last 6 months (data.go.kr, as an 84㎡ price), each placed at its 법정동 (looked up on OpenStreetMap), 도시철도 1호선 and 대전역 · 서대전역 (OpenStreetMap). Saved only (`scripts/save-daejeon.mjs`). Paris: the 80 quartiers (Ville de Paris), every flat sold in 2025 (DVF géolocalisées, data.gouv.fr, as an 84㎡ price, each at its own address), métro and RER stops with their lines (Île-de-France Mobilités), and the Seine drawn from OpenStreetMap (the elevation tiles miss it in the centre). Saved only (`scripts/save-paris.mjs`).
- `app/fengshui.ts`: 간룡 · 장풍 · 득수 · 정혈 · 좌향 from elevation (`app/terrain.ts`, AWS Terrarium tiles).
- `app/api/myeongdang/route.ts` calls the APIs live: subway stations and apartment sales (서울 열린데이터광장 `subwayStationMaster`, `tbLnOpendataRtmsV`), academies, hospitals, clinics, marts (소상공인 상가(상권)정보). Places are kept in server memory for an hour; sales are fetched fresh every call.
- `app/capital.ts`: 일자리 (distance to 강남 · 광화문 · 여의도), 역세권, 학군 (academies + `public/schools.json` from the 전국초중등학교위치표준데이터 CSV, which has no API), 한강·남향, 생활.
- `app/price.ts`: hedonic price model on log(price/m²) per sale (place features of its 동 + size, floor, age). 살기 값 = the price of the 동's land (풍수 5 + 한강·남향) with plain 사기 features (Seoul's lowest 10%); 사기 값 = real price − 살기 값. Twin 동 two ways: same land, or costs this 동's 살기 값. Shown as an 84㎡ price in 억.
- `app/Gap.tsx`: the 살기·사기 view, three layers. 1 현실 서울: the real ground. 2 살기 값: each 동 at the height of its 살기 값. 3 실거래가: each 동 at the height of its real price. Opening the hands (`spread` 0–1, the mouse wheel for now) lifts 2 and 3 together, so the gap between 2 and 3 is always spread × 사기 값: the gold volume. Between 1 and 2 the 살기 volume (empty or 청). At rest one 청 line shows 정혈. Clicking a volume picks that 동; it turns into a red volume. `app/palettes.ts`: colour sets (백자 · 백먹금 default).
- `app/hands.ts`: webcam hands (MediaPipe Hand Landmarker, in the browser; its model and wasm are served from `public/mediapipe`, so it works without the internet (and falls back to Google / jsDelivr if those files fail). When updating `@mediapipe/tasks-vision`, copy `vision_wasm_internal.js` and `.wasm` from its `wasm` folder again). It reacts to one gesture only: a pinch (thumb tip on index tip) with either hand, moved up or down → the pillars follow by how far the pinch moved since it closed; let go and they stay. A pinch must last 0.12 s to take hold and be open 0.2 s to let go. Anything else changes nothing. Turned on with "손 인식 켜기" in the 살기·사기 panel, where the camera is chosen too (remembered): an Intel RealSense works as is, by picking its RGB camera. The left panel slides away with the handle on its right edge.
- `app/sync.ts` + `app/useSocket.ts` + `socket-server.mjs` (from the ID412 template): the screen and the iPad share their settings through the relay (room `myeongdang`); `useShared` works like `useState`, and a device that joins late takes over the other's settings. Hand gestures go from the iPad to the screen as events.
- `app/MyeongdangMap.tsx`: the page and its tweaks, used three ways (`app/page.tsx` solo, `app/screen/page.tsx`, `app/ipad/page.tsx`); also the earlier 풍수 / 현대 / 비교 views (`app/Scene.tsx`, `app/Exploded.tsx`, `app/modern.ts`).

## Status / next
Sales come from 서울시's copy of the 국토교통부 reports (about two months, ~4,800 deals, ~160 동 with 3+ sales, R² ≈ 0.33), placed at their 법정동 centre. Webcam hands work in Chrome on the laptop (gestures still to be tuned). Next: try the RealSense (pick its RGB camera), for a fully offline exhibition, also save the map data (terrain tiles, borders, sales, places) as files.
