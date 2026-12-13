"use client";

import type { CSSProperties, ReactNode } from "react";
import type { Lang } from "./lang";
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
  avgBuyShare: number; // Seoul's average 사기 값 / 실거래가, %
  palette: Palette;
};

type Text = {
  title: string;
  card: (f: Facts) => ReactNode;
  note: (f: Facts) => ReactNode;
};
type Item = Text & {
  id: HelpId;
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
          <li>동을 고르면 그 자리에서 기둥이 분해돼 탑이 돼요. 아래부터 기본 땅값 → 살기 조각 → 사기 조각 → 설명 안 되는 몫. 나무 소리는 살기 조각, 동전 소리는 사기 조각, 맨 위 설명 안 되는 몫은 바람 소리예요.</li>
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
          <li>스크린에서는 탑 왼쪽에 작게, 같은 축척으로 서 있어요. 이 동의 실거래가 가운데 살기 값만큼의 집이에요.</li>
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
        <p>땅과 삶의 조건을 모두 재고도 남는 값이에요.</p>
        <p className={styles.example}>{f.name}: <Buy f={f}>{f.other}</Buy> (실거래가의 {f.otherShare}%)</p>
        <p>이 모델은 거래 가격 차이의 <b>{f.r2}%</b>만 설명해요. 나머지는 사는 사람이 아니라, 사고파는 사람의 이유예요.</p>
        <p>옛 명당을 정한 것이 눈에 보이지 않는 기(氣)였다면, 오늘의 명당을 정하는 것은 이 보이지 않는 몫일지도 몰라요.</p>
      </>
    ),
    note: (f) => (
      <>
        <p><b>무엇인가.</b> 실거래가 − 모델이 조건들로 계산한 값. 탑 맨 위에서 흐려졌다 짙어지는 조각이고, 바람 소리를 내요. +이면 조건보다 비싸게, −이면 싸게 거래된 동이에요.</p>
        <p><b>왜 {f.r2}%밖에 설명이 안 되나.</b></p>
        <ul>
          <li>위치 조건은 모두 동의 평균이에요. 같은 동 안의 거래는 조건이 같아서, 신축 대단지와 구축 나홀로 아파트의 차이를 볼 수 없어요.</li>
          <li>공개 실거래 자료에는 단지 규모, 브랜드, 재건축 단계 같은 정보가 없어요. 집 조건은 면적·층·연식 세 가지뿐이에요.</li>
          <li>풍수는 시장이 직접 값을 매기는 항목이 아니에요. 지형에서 계산한 점수라, 가격과의 관계가 약한 게 자연스러워요.</li>
          <li>두 달치 거래라 급매, 가족 간 거래, 시점의 분위기가 섞여 있어요.</li>
        </ul>
        <p><b>무엇이 들어 있을까.</b> 재건축·개발에 대한 기대, 주소의 이름값, 단지와 브랜드, 투자 수요와 희소성, 규제 같은 정책. 데이터로 하나하나 확인한 것은 아니에요. 측정할 수 없거나, 애초에 숫자가 아니라 믿음과 기대이기 때문이에요.</p>
        <p><b>왜 사기 값인가.</b> 땅이 살기 좋은 정도는 살기 조건으로 다 넣었어요. 그래서 남은 차이는 땅 밖의 이유로 봤어요.</p>
        <p><b>이렇게 말해요.</b></p>
        <ul>
          <li>&ldquo;땅과 삶의 조건은 최대한 정밀하게 쟀습니다. 그래도 거래 가격 차이의 {f.r2}%만 설명됩니다. 나머지는 사는 사람이 아니라 사고파는 사람의 이유입니다.&rdquo;</li>
          <li>&ldquo;옛 명당은 보이지 않는 기가 정했습니다. 오늘의 명당도 보이지 않는 이 몫이 정합니다.&rdquo;</li>
        </ul>
        <p className={styles.example}>{f.name}: 설명 안 되는 몫 {f.other}, 실거래가의 {f.otherShare}%.</p>
        <p className={styles.dim}>주의: {f.r2}%는 가격 &lsquo;차이&rsquo;를 설명하는 비율이에요. 집값에서 사기 값이 차지하는 비율(서울 평균 {f.avgBuyShare}%)과는 다른 숫자예요.</p>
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

// The same six in English (the "EN/한" button). Facts come in English then (money as ₩, "Seoul average").
const EN: Record<HelpId, Text> = {
  words: {
    title: "Living value · Buying value",
    card: (f) => (
      <>
        <p className={styles.big}>Sale price = <Live f={f}>living value</Live> + <Buy f={f}>buying value</Buy></p>
        <p><Live f={f}>Living value</Live>: what you pay because the land is good to live on. Mountains and water, sunlight, daily life nearby.</p>
        <p><Buy f={f}>Buying value</Buy>: what is added because homes are bought and sold. Jobs, subway, schools, and an unexplained share.</p>
        <p className={styles.example}>{f.name} · 84㎡ : {f.actual} = <Live f={f}>{f.live}</Live> + <Buy f={f}>{f.buy} ({f.buyShare}%)</Buy></p>
      </>
    ),
    note: (f) => (
      <>
        <p>One price holds two kinds of reasons: that is where this work starts. In Korean, &lsquo;to live&rsquo; is <i>salda</i> and &lsquo;to buy&rsquo; is <i>sada</i>: 살기 and 사기.</p>
        <ul>
          <li><Live f={f}>Living value</Live>: what the land itself is worth to live on. The five criteria of traditional feng shui (pungsu), the Han River and facing south, hospitals and shops nearby.</li>
          <li><Buy f={f}>Buying value</Buy>: the sale price minus the living value. What the market pays for jobs within reach, subway stations, school districts, and a share the model cannot explain.</li>
          <li>Every number is for one 84㎡ apartment, the standard Korean family size, in won.</li>
          <li>The formula line on top of the screen always shows this sum for the place on view (or Seoul&rsquo;s average).</li>
        </ul>
        <p className={styles.example}>Now: {f.name} {f.actual} = living {f.live} + buying {f.buy}. {f.buyShare}% of the price is buying value.</p>
      </>
    ),
  },
  object: {
    title: "The screen and the 3D object",
    card: (f) => (
      <>
        <p>The ground is Seoul&rsquo;s real terrain. A pillar stands on every 100 m of it.</p>
        <p>The lower pillar is the <Live f={f}>living value</Live>, the one on top the <Buy f={f}>buying value</Buy>. Height is money.</p>
        <p>Open your hands and they rise from the ground; fully open, they stop at the real ratio. What rises above is that spot&rsquo;s buying value.</p>
      </>
    ),
    note: (f) => (
      <ul>
        <li>Ground: Seoul&rsquo;s real elevation on a 100 m grid. The Han and the streams show as water.</li>
        <li>One pillar = one 100 m cell, the price of an 84㎡ apartment there. Each cell differs a little from its 동&rsquo;s average by its own conditions (at most 1.4 times).</li>
        <li>Lower <Live f={f}>living pillar</Live>, upper <Buy f={f}>buying pillar</Buy>. All of Seoul is on one scale, so fully open shows the real ratio.</li>
        <li>Hands together: only the ground. Opening the hands is opening one price into two.</li>
        <li>Pick a 동 and its pillar comes apart into a tower: base land → living parts → buying parts → the unexplained share. Wood sounds for living parts, coins for buying parts, wind for the unexplained share on top.</li>
        <li>On the iPad: tap for one 동, draw a line for every 동 it crosses and a cross-section.</li>
      </ul>
    ),
  },
  method: {
    title: "How it is counted",
    card: (f) => (
      <>
        <p><b>① Feng shui as numbers</b> · five criteria from the terrain, each 0–1: ridge behind, shelter of hills, water in front, a gentle site, facing south.</p>
        <p><b>② Hedonic price model</b> · {f.deals.toLocaleString()} real sales, their prices split into what each condition adds.</p>
        <p><b>③</b> <Live f={f}>Living value</Live> = this 동&rsquo;s land as it is, with jobs, subway and schools only as plain as Seoul&rsquo;s ordinary 동.</p>
        <p><b>④</b> <Buy f={f}>Buying value</Buy> = sale price − living value.</p>
      </>
    ),
    note: (f) => (
      <>
        <p><b>Feng shui as numbers.</b> Computed for every cell of Seoul&rsquo;s elevation (100 m grid).</p>
        <ul>
          <li>Ganryong (ridge): a mountain ridge rising behind, unbroken, up to 3 km.</li>
          <li>Jangpung (shelter): looking in 16 directions, high behind and on both sides, open in front.</li>
          <li>Deuksu (water): water in front; best at about 300 m.</li>
          <li>Jeonghyeol (site): gentle (3–12°), dry, slightly raised ground.</li>
          <li>Jwahyang (facing): facing south.</li>
        </ul>
        <p><b>Hedonic price model.</b> An economics method that reads a home&rsquo;s price as the sum of what its conditions are worth.</p>
        <ul>
          <li>log(price per ㎡) = base + Σ weight × condition</li>
          <li>Living conditions: the five feng shui criteria + Han River · south + daily life. Buying: jobs + subway + schools.</li>
          <li>Size, floor and building age are held at Seoul&rsquo;s average, so like is compared with like.</li>
          <li>Data: Ministry of Land apartment sales, the last two months or so, {f.deals.toLocaleString()} sales. The model explains {f.r2}% of the price differences.</li>
          <li>One standard deviation better: {f.strongest}</li>
        </ul>
        <p><b>Living value</b> = the model&rsquo;s price with this 동&rsquo;s land (living conditions) kept, and its buying conditions lowered to an ordinary 동 (lowest 10%). <b>Buying value</b> = sale price − living value.</p>
        <p className={styles.example}>{f.name}: living {f.live} + buying {f.buy} = {f.actual}. All the parts of the tower add up to the sale price.</p>
      </>
    ),
  },
  twin: {
    title: "The twin 동",
    card: (f) => f.twin ? (
      <>
        <p>With {f.name}&rsquo;s <Live f={f}>living value of {f.live}</Live>, you could really buy in</p>
        <p className={styles.big}>→ {f.twin.name} <span className={styles.dim}>sale price {f.twin.actual}</span></p>
        <p>By the land alone, the two are worth the same. The rest, a <Buy f={f}>buying value of {f.buy}</Buy>, is paid for reasons other than the land.</p>
      </>
    ) : <p>Pick a 동, and the place its living value could buy appears.</p>,
    note: (f) => (
      <>
        <ul>
          <li>Twin = the 동 whose real sale price is closest to this 동&rsquo;s living value.</li>
          <li>Chosen among 동 whose buying share is at or below Seoul&rsquo;s middle, so it is not a place that is itself mostly buying value.</li>
          <li>Meaning: pay only the &lsquo;living&rsquo; part of this 동&rsquo;s price, and you live in its twin.</li>
          <li>On the screen it stands left of the tower, small, on the same scale: a home worth only this 동&rsquo;s living value.</li>
        </ul>
        {f.twin && (
          <p className={styles.example}>{f.name} {f.actual} (living {f.live}) ↔ {f.twin.name} {f.twin.actual} (buying share {f.twin.share}%)</p>
        )}
      </>
    ),
  },
  other: {
    title: "The unexplained share",
    card: (f) => (
      <>
        <p>What is left after every condition of the land and of life has been measured.</p>
        <p className={styles.example}>{f.name}: <Buy f={f}>{f.other}</Buy> ({f.otherShare}% of the sale price)</p>
        <p>This model explains only <b>{f.r2}%</b> of the differences between sale prices. The rest are the reasons of those who buy and sell, not of those who live.</p>
        <p>If an unseen energy, gi (氣), once chose the auspicious site, what chooses it today may be this unseen share.</p>
      </>
    ),
    note: (f) => (
      <>
        <p><b>What it is.</b> Sale price − what the model computes from the conditions. The top part of the tower, fading in and out, with the sound of wind. Above 0: sold for more than its conditions; below 0: for less.</p>
        <p><b>Why only {f.r2}% is explained.</b></p>
        <ul>
          <li>Every place condition is a 동 average. Sales in one 동 share them, so a new large complex and an old single building look the same.</li>
          <li>Public sales records have no complex size, brand or redevelopment stage. The home itself is only size, floor and age.</li>
          <li>Feng shui is not something the market prices directly. It is computed from the terrain, so a weak link to prices is natural.</li>
          <li>Two months of sales: quick sales, sales within families and the mood of the moment are all in it.</li>
        </ul>
        <p><b>What may be in it.</b> Expectations of redevelopment, the name of the address, complexes and brands, investment demand and scarcity, policy. Not measured one by one: they cannot be, or they are beliefs and hopes rather than numbers.</p>
        <p><b>Why buying value.</b> How good the land is to live on is all in the model as living conditions, so what is left is taken as reasons from outside the land.</p>
        <p><b>Say it like this.</b></p>
        <ul>
          <li>&ldquo;The land and life were measured as closely as we could. Still, only {f.r2}% of the differences in price is explained. The rest are the reasons of those who buy and sell, not of those who live.&rdquo;</li>
          <li>&ldquo;An unseen energy once chose the auspicious site. An unseen share chooses it today.&rdquo;</li>
        </ul>
        <p className={styles.example}>{f.name}: unexplained {f.other}, {f.otherShare}% of the sale price.</p>
        <p className={styles.dim}>Careful: {f.r2}% is about the differences in price. The buying value&rsquo;s share of a price (Seoul average {f.avgBuyShare}%) is another number.</p>
      </>
    ),
  },
  blank: {
    title: "Places you cannot pick",
    card: (f) => (
      <>
        <p>Where there are no pillars, and what is dark on the iPad, cannot be picked.</p>
        <p>동 with fewer than 3 apartment sales in the last two months: {f.dongs - f.priced} of Seoul&rsquo;s {f.dongs} 동.</p>
        <p>No price is made up: only places that really sold are shown.</p>
      </>
    ),
    note: (f) => (
      <ul>
        <li>동 with fewer than 3 sales in about two months are left out of the model. Only {f.priced} of Seoul&rsquo;s {f.dongs} 동 have a price.</li>
        <li>Places with hardly any apartments (mountains and parks, houses, business districts), or with few sales in those two months.</li>
        <li>The Han and the streams are water: no pillars.</li>
        <li>Sales are fetched again every minute. As new ones come in, more 동 can be picked.</li>
        <li>The empty land says something too: a map of prices keeps only what is bought and sold.</li>
      </ul>
    ),
  },
};

const textOf = (id: HelpId, lang: Lang): Text => (lang === "en" ? EN[id] : HELP.find((h) => h.id === id)!);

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
export function HelpDot({ id, open, onOpen, shape, style, lang = "ko" }: {
  id: HelpId; open: boolean; onOpen: (id: HelpId) => void; shape: "number" | "question"; style?: CSSProperties; lang?: Lang;
}) {
  return (
    <button className={`${styles.dot} ${open ? styles.open : ""}`} style={style}
      onClick={(e) => { e.stopPropagation(); onOpen(id); }} onPointerDown={(e) => e.stopPropagation()}
      aria-label={textOf(id, lang).title}>
      {shape === "number" ? helpNumber(id) : "?"}
    </button>
  );
}

// The iPad: the presenter's note for the open item, floating over the map on the left
export function HelpNote({ id, facts, onClose, lang = "ko" }: { id: HelpId; facts: Facts; onClose: () => void; lang?: Lang }) {
  const item = textOf(id, lang);
  return (
    <aside className={styles.note}>
      <header>
        <span className={styles.no}>{helpNumber(id)}</span>
        <h2>{item.title}</h2>
        <button onClick={onClose} aria-label={lang === "en" ? "Close" : "닫기"}>×</button>
      </header>
      {item.note(facts)}
    </aside>
  );
}

// The screen: the short card for the open item, on the left, clear of the map in the middle
export function HelpCard({ id, facts, lang = "ko" }: { id: HelpId; facts: Facts; lang?: Lang }) {
  const item = textOf(id, lang);
  return (
    <aside className={styles.card} key={id}>
      <h2><span className={styles.no}>?</span>{item.title}</h2>
      {item.card(facts)}
    </aside>
  );
}
