"use client";

import type { CSSProperties, ReactNode } from "react";
import type { Palette } from "./palettes";
import styles from "./help.module.css";

// Presentation mode: small numbered circles on the iPad, small "?" circles on the screen, beside the things the
// audience needs explained. The round "?" button (bottom right on the iPad) turns them on and off.
//   iPad:   tap a number → the presenter's note (the long version) opens on the iPad
//   screen: the same item opens as a short card on the left, and the view moves to what it is about
// Both devices share which item is open (MyeongdangMap.tsx, useShared "helpOpen").
// The texts are here, in the order of the talk. Numbers in them come from the model, live (Facts).

export type HelpId = "words" | "object" | "method" | "twin" | "other" | "blank";

// The live numbers the texts use: the shown 동 (or Seoul's average when none is picked)
export type Facts = {
  name: string; // "강남구 압구정동" or "서울 평균"
  actual: string; live: string; buy: string; other: string; // 84㎡, in 억
  buyShare: number; // 사기 값 / 실거래가, %
  otherShare: number; // 설명 안 되는 몫 / 실거래가, % (can be below 0)
  twin: { name: string; actual: string; share: number } | null; // the 동 this 동's 살기 값 could buy
  deals: number; // sales the model was fitted on
  r2: number; // 0–100
  dongs: number; // all 동 of Seoul
  priced: number; // 동 with enough sales to be picked
  strongest: string; // "역세권 +8%, 일자리 +6%, …"
  palette: Palette;
};

type Item = {
  id: HelpId;
  title: string;
  card: (f: Facts) => ReactNode; // the screen: a few lines, for the audience
  note: (f: Facts) => ReactNode; // the iPad: what the presenter says
};

const Live = ({ f, children }: { f: Facts; children: ReactNode }) => <b style={{ color: f.palette.live }}>{children}</b>;
const Buy = ({ f, children }: { f: Facts; children: ReactNode }) => <b style={{ color: f.palette.buy }}>{children}</b>;

export const HELP: Item[] = [
  {
    id: "words",
    title: "살기 값 · 사기 값",
    card: (f) => (
      <>
        <p className={styles.big}>실거래가 = <Live f={f}>살기 값</Live> + <Buy f={f}>사기 값</Buy></p>
        <p><Live f={f}>살기 값</Live>: 그 땅에 살기 좋아서 내는 값. 산과 물, 햇빛, 동네 생활처럼 땅이 가진 조건.</p>
        <p><Buy f={f}>사기 값</Buy>: 사고팔기 때문에 붙는 값. 일자리, 역세권, 학군, 그리고 설명 안 되는 몫.</p>
        <p className={styles.example}>{f.name} · 84㎡ : {f.actual} = <Live f={f}>{f.live}</Live> + <Buy f={f}>{f.buy} ({f.buyShare}%)</Buy></p>
      </>
    ),
    note: (f) => (
      <>
        <p>같은 집값 안에 두 가지 이유가 섞여 있다는 것이 이 작품의 출발점이에요. 집을 &lsquo;살다&rsquo;와 &lsquo;사다&rsquo;에서 이름을 따왔어요.</p>
        <ul>
          <li><Live f={f}>살기 값</Live>: 땅이 살기 좋아서 붙는 값. 전통 풍수의 다섯 기준, 한강·남향, 병원·마트 같은 생활 편의.</li>
          <li><Buy f={f}>사기 값</Buy>: 실거래가에서 살기 값을 뺀 나머지. 일자리까지의 거리, 역세권, 학군처럼 시장이 값을 매기는 조건과, 모델이 설명하지 못하는 몫.</li>
          <li>모든 숫자는 84㎡(국민평형) 아파트 한 채 기준, 억 원이에요.</li>
          <li>스크린 위 공식 줄은 항상 지금 보는 동(아무것도 안 골랐으면 서울 평균)의 이 식을 보여 줘요.</li>
        </ul>
        <p className={styles.example}>지금: {f.name} {f.actual} = 살기 {f.live} + 사기 {f.buy}. 값의 {f.buyShare}%가 사기 값이에요.</p>
      </>
    ),
  },
  {
    id: "object",
    title: "스크린과 3D 오브젝트",
    card: (f) => (
      <>
        <p>바닥은 서울의 실제 지형. 그 위에 100m마다 기둥이 하나씩 서요.</p>
        <p>아래 기둥은 <Live f={f}>살기 값</Live>, 그 위에 얹힌 기둥은 <Buy f={f}>사기 값</Buy>. 높이가 곧 돈이에요.</p>
        <p>두 손을 벌리면 땅에서 솟고, 다 벌리면 실제 비율에서 멈춰요. 위로 더 솟은 만큼이 그 자리의 사기 값.</p>
      </>
    ),
    note: (f) => (
      <>
        <ul>
          <li>바닥: 서울의 실제 고도 데이터를 100m 격자로 만든 지형. 한강과 하천은 물로 보여요.</li>
          <li>기둥 하나 = 100m 칸 하나의 84㎡ 아파트 값. 칸마다 그 자리의 조건만큼 동 평균에서 조금씩 달라요(최대 1.4배).</li>
          <li>아래 <Live f={f}>살기 기둥</Live>, 위 <Buy f={f}>사기 기둥</Buy>. 서울 전체가 같은 축척이라, 다 벌리면 실제 비율이에요.</li>
          <li>손을 모으면 땅만 남아요. 손을 벌리는 동작이 곧 하나의 집값을 둘로 갈라 보는 동작이에요.</li>
          <li>동을 고르면 그 자리에서 기둥이 분해돼 탑이 돼요. 아래부터 기본 땅값 → 살기 조각 → 사기 조각 → 설명 안 되는 몫. 나무 소리는 살기 조각, 동전 소리는 사기 조각이에요.</li>
          <li>아이패드: 톡 누르면 동 하나, 손가락으로 그으면 지나간 동 전부와 단면도.</li>
        </ul>
      </>
    ),
  },
  {
    id: "method",
    title: "어떻게 계산했나",
    card: (f) => (
      <>
        <p><b>① 풍수를 숫자로</b> · 지형 높이에서 다섯 기준을 0~1 점수로: 간룡(뒤의 산줄기), 장풍(둘러싼 산), 득수(앞의 물), 정혈(완만한 터), 좌향(남향).</p>
        <p><b>② 헤도닉 가격 모델</b> · 실거래 {f.deals.toLocaleString()}건의 값을 조건별 몫으로 나눠요.</p>
        <p><b>③</b> <Live f={f}>살기 값</Live> = 이 동의 땅은 그대로 두고, 일자리·역세권·학군만 서울의 평범한 동 수준일 때의 값.</p>
        <p><b>④</b> <Buy f={f}>사기 값</Buy> = 실거래가 − 살기 값.</p>
      </>
    ),
    note: (f) => (
      <>
        <p><b>풍수를 숫자로.</b> 서울 지형 고도(100m 격자)에서 칸마다 계산해요.</p>
        <ul>
          <li>간룡: 등 뒤 3km까지 산줄기가 끊기지 않고 높아지는가.</li>
          <li>장풍: 16방향을 살펴, 뒤와 양옆(현무·청룡·백호)은 높고 앞(주작)은 트였는가.</li>
          <li>득수: 앞쪽에 물이 있는가. 300m 안팎이 가장 좋아요.</li>
          <li>정혈: 경사 3~12°로 완만하고, 마르고, 살짝 솟은 땅인가.</li>
          <li>좌향: 남쪽을 향하는가.</li>
        </ul>
        <p><b>헤도닉 가격 모델.</b> 집값을 그 집이 가진 조건들의 값의 합으로 보는 경제학 방법이에요.</p>
        <ul>
          <li>log(㎡당 가격) = 기본값 + Σ 계수 × 조건</li>
          <li>살기 조건: 풍수 다섯 + 한강·남향 + 생활. 사기 조건: 일자리 + 역세권 + 학군.</li>
          <li>면적·층·연식은 서울 평균으로 맞춰, 같은 집끼리 비교해요.</li>
          <li>데이터: 국토교통부 아파트 실거래가 최근 약 두 달, {f.deals.toLocaleString()}건. 모델이 가격 차이의 {f.r2}%를 설명해요.</li>
          <li>표준편차 1만큼 좋아질 때 가격: {f.strongest}</li>
        </ul>
        <p><b>살기 값</b> = 모델에서 이 동의 땅(살기 조건)은 그대로, 사기 조건만 서울의 평범한 동(하위 10%) 수준으로 낮췄을 때의 값. <b>사기 값</b> = 실거래가 − 살기 값.</p>
        <p className={styles.example}>{f.name}: 살기 {f.live} + 사기 {f.buy} = {f.actual}. 탑의 조각을 모두 더하면 실거래가예요.</p>
      </>
    ),
  },
  {
    id: "twin",
    title: "쌍둥이 동",
    card: (f) => f.twin ? (
      <>
        <p>{f.name}의 <Live f={f}>살기 값 {f.live}</Live>로 실제로 살 수 있는 동네</p>
        <p className={styles.big}>→ {f.twin.name} <span className={styles.dim}>실거래가 {f.twin.actual}</span></p>
        <p>땅의 조건만 따지면 두 동은 같은 값이에요. 나머지 <Buy f={f}>사기 값 {f.buy}</Buy>은 땅이 아닌 다른 이유로 붙은 값이에요.</p>
      </>
    ) : <p>동을 하나 고르면, 그 동의 살기 값으로 살 수 있는 동네가 나와요.</p>,
    note: (f) => (
      <>
        <ul>
          <li>쌍둥이 = 실거래가가 이 동의 살기 값과 가장 비슷한 동이에요.</li>
          <li>사기 몫이 이미 큰 동은 빼고, 사기 몫이 서울 중간 이하인 동 가운데서 골라요.</li>
          <li>뜻: 이 동에 살면서 내는 값 가운데 &lsquo;살기&rsquo; 몫만 내면, 쌍둥이 동에 살 수 있어요.</li>
        </ul>
        {f.twin && (
          <p className={styles.example}>{f.name} {f.actual} (살기 {f.live}) ↔ {f.twin.name} {f.twin.actual} (사기 몫 {f.twin.share}%)</p>
        )}
      </>
    ),
  },
  {
    id: "other",
    title: "설명 안 되는 몫",
    card: (f) => (
      <>
        <p>모델에 넣은 조건으로는 설명되지 않는 나머지 값이에요.</p>
        <p>풍수, 한강·남향, 생활, 일자리, 역세권, 학군, 면적·층·연식을 모두 빼고도 남는 값.</p>
        <p className={styles.example}>{f.name}: <Buy f={f}>{f.other}</Buy> (실거래가의 {f.otherShare}%)</p>
        <p>땅의 조건은 이미 살기 값에 들어 있어서, 이 몫은 <Buy f={f}>사기 값</Buy>에 넣었어요.</p>
      </>
    ),
    note: (f) => (
      <>
        <ul>
          <li>정의: 실거래가 − 모델이 조건들로 계산한 값. 탑의 맨 위 조각이에요.</li>
          <li>+이면 조건에 비해 비싸게, −이면 싸게 거래된 동이에요.</li>
          <li>왜 사기 값인가: 땅이 살기 좋은 정도는 살기 조건으로 모델에 다 넣었어요. 그래서 남은 차이는 땅 밖의 이유로 봤어요.</li>
          <li>그 안에는 앞으로 오를 거라는 기대, 아파트 브랜드, 재건축 가능성, 희소성 같은 것이 섞여 있을 수 있어요. 데이터로 하나하나 확인한 것은 아니에요.</li>
          <li>모델은 거래 가격 차이의 {f.r2}%를 설명해요. 설명하지 못한 나머지가 동마다 모인 것이 이 몫이에요.</li>
        </ul>
        <p className={styles.example}>{f.name}: 설명 안 되는 몫 {f.other}, 실거래가의 {f.otherShare}%.</p>
      </>
    ),
  },
  {
    id: "blank",
    title: "선택 안 되는 곳",
    card: (f) => (
      <>
        <p>기둥이 없는 곳, 아이패드에서 어둡게 보이는 곳은 고를 수 없어요.</p>
        <p>최근 두 달 아파트 실거래가 3건이 안 되는 동이에요. 서울 {f.dongs}개 동 가운데 {f.dongs - f.priced}개.</p>
        <p>값을 지어내지 않고, 실제로 거래된 곳만 보여 줘요.</p>
      </>
    ),
    note: (f) => (
      <>
        <ul>
          <li>실거래가 최근 약 두 달 동안 3건 미만인 동은 모델에서 빠져요. 서울 {f.dongs}개 동 중 {f.priced}개만 값이 있어요.</li>
          <li>아파트가 거의 없는 곳(산과 공원, 단독주택·상업 지역)이거나, 두 달 사이 거래가 적었던 곳이에요.</li>
          <li>한강과 하천은 물이라 기둥이 없어요.</li>
          <li>거래 데이터는 1분마다 다시 받아요. 새 거래가 쌓이면 고를 수 있는 동이 늘 수 있어요.</li>
          <li>비어 있는 땅도 메시지예요. 집값 지도에는 사고팔리는 곳만 남아요.</li>
        </ul>
      </>
    ),
  },
];

export const helpNumber = (id: HelpId) => HELP.findIndex((h) => h.id === id) + 1;

// The round on/off button: a red "?" when on; off, a dark grey "?" crossed by "/"
export function HelpToggle({ on, onToggle, className }: { on: boolean; onToggle: () => void; className?: string }) {
  return (
    <button className={`${className ?? ""} ${styles.toggle}`} onClick={onToggle} aria-label={on ? "설명 모드 끄기" : "설명 모드 켜기"}>
      <svg viewBox="0 0 24 24" width="26" height="26">
        <text x="12" y="18" textAnchor="middle" fontSize="19" fontWeight="700" fill={on ? "#ff4a3d" : "#5f636a"}>?</text>
        {!on && <line x1="5" y1="20" x2="19" y2="4" stroke="#8a8d93" strokeWidth="2" strokeLinecap="round" />}
      </svg>
    </button>
  );
}

// One small circle beside an element: its number on the iPad, "?" on the screen
export function HelpDot({ id, open, onOpen, shape, style }: {
  id: HelpId; open: boolean; onOpen: (id: HelpId) => void; shape: "number" | "question"; style?: CSSProperties;
}) {
  return (
    <button className={`${styles.dot} ${open ? styles.open : ""}`} style={style}
      onClick={(e) => { e.stopPropagation(); onOpen(id); }} onPointerDown={(e) => e.stopPropagation()}
      aria-label={HELP.find((h) => h.id === id)?.title}>
      {shape === "number" ? helpNumber(id) : "?"}
    </button>
  );
}

// The iPad: the presenter's note for the open item, floating over the map on the left
export function HelpNote({ id, facts, onClose }: { id: HelpId; facts: Facts; onClose: () => void }) {
  const item = HELP.find((h) => h.id === id)!;
  return (
    <aside className={styles.note}>
      <header>
        <span className={styles.no}>{helpNumber(id)}</span>
        <h2>{item.title}</h2>
        <button onClick={onClose} aria-label="닫기">×</button>
      </header>
      {item.note(facts)}
    </aside>
  );
}

// The screen: the short card for the open item, on the left, clear of the map in the middle
export function HelpCard({ id, facts }: { id: HelpId; facts: Facts }) {
  const item = HELP.find((h) => h.id === id)!;
  return (
    <aside className={styles.card} key={id}>
      <h2><span className={styles.no}>?</span>{item.title}</h2>
      {item.card(facts)}
    </aside>
  );
}
