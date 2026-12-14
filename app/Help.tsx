"use client";

import type { CSSProperties, ReactNode } from "react";
import type { Lang } from "./lang";
import type { Palette } from "./palettes";
import styles from "./help.module.css";

// Presentation mode: small numbered circles on the iPad, small "?" circles on the screen, beside the things the
// audience needs explained. The round "?" button (bottom right on the iPad) turns them on and off.
//   iPad:   tap a number → the presenter's note opens on the iPad
//   screen: the same item opens as a short card on the left, and the view moves to what it is about
// Both devices share which item is open (MyeongdangMap.tsx, useShared "helpOpen").
// The texts are here, in the order of the talk, about 8 minutes in all; the last one is the message. Numbers in them come from the model, live (Facts).
// A note: how long, what to do on the iPad, what to say; the rest is folded under "질문이 나오면" for questions.

export type HelpId = "name" | "words" | "object" | "how" | "method" | "twin" | "other" | "blank" | "coactivity" | "message";

// The live numbers the texts use: the shown 동 (or Seoul's average when none is picked)
export type Facts = {
  name: string; // "강남구 압구정동" or "서울 평균"
  actual: string; live: string; buy: string; other: string; // 84㎡, in 억
  buyShare: number; // 사기 값 / 실거래가, %
  otherShare: number; // 보이지 않는 몫 / 실거래가, % (can be below 0)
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
  time: string; // how long to talk about it
  card: (f: Facts) => ReactNode; // the screen: a few lines, for the audience
  note: (f: Facts) => ReactNode; // the iPad: what the presenter does and says
};
type Item = Text & { id: HelpId };

const Live = ({ f, children }: { f: Facts; children: ReactNode }) => <b style={{ color: f.palette.live }}>{children}</b>;
const Buy = ({ f, children }: { f: Facts; children: ReactNode }) => <b style={{ color: f.palette.buy }}>{children}</b>;

// Parts of a note: what to do, what to say (one line each), and more for questions (folded)
const Do = ({ children }: { children: ReactNode }) => <p className={styles.do}>{children}</p>;
const Say = ({ lines }: { lines: ReactNode[] }) => <ul className={styles.say}>{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>;
const More = ({ title, children }: { title: string; children: ReactNode }) => (
  <details className={styles.more}><summary>{title}</summary>{children}</details>
);
const MORE = "질문이 나오면";
const MORE_EN = "If asked";

export const HELP: Item[] = [
  {
    id: "name",
    title: "명당",
    time: "30초",
    card: () => (
      <>
        <p>서울의 집값을 살기 값과 사기 값으로 나누어 보는 3D 지도</p>
      </>
    ),
    note: () => (
      <>
        <Do>스크린 가운데에 제목이 떠요. 기둥은 다 솟아 있어요. 말한 뒤 1번으로.</Do>
        <Say lines={[
          <>제 작품의 이름은 명당, 밝을 명에 집 당입니다.</>,
          <>풍수지리에서 명당은 산이 바람을 막아 주고 물이 앞을 흐르는, 살기 좋은 땅을 말합니다.</>,
          <>오늘 서울에서 명당이라 불리는 곳은 집값이 가장 비싼 동네입니다. 이 작품은 그 값을 살기 좋아서 붙은 값과 사고팔아서 붙은 값으로 나누어, 서울을 다시 그립니다.</>,
        ]} />
      </>
    ),
  },
  {
    id: "words",
    title: "살기 값 · 사기 값",
    time: "1분",
    card: (f) => (
      <>
        <p className={styles.big}>실거래가 = <Live f={f}>살기 값</Live> + <Buy f={f}>사기 값</Buy></p>
        <p><Live f={f}>살기 값</Live>: 그 땅에 살기 좋아서 내는 값</p>
        <p><Buy f={f}>사기 값</Buy>: 사고팔기 때문에 붙는 값</p>
        <p className={styles.example}>{f.name} · 84㎡ : {f.actual} = <Live f={f}>{f.live}</Live> + <Buy f={f}>{f.buy} ({f.buyShare}%)</Buy></p>
      </>
    ),
    note: (f) => (
      <>
        <Do>아무 동도 고르지 않은 채로. 스크린 위 공식 줄이 커져요.</Do>
        <Say lines={[
          <>명당은 원래 살기 좋은 땅을 뜻했습니다. 그런데 지금 우리가 명당이라 부르는 곳은, 집값이 비싼 곳입니다.</>,
          <>그래서 집값 하나를 둘로 나눠 봤습니다. 그 땅에 살기 좋아서 내는 <Live f={f}>살기 값</Live>, 사고팔기 때문에 붙는 <Buy f={f}>사기 값</Buy>입니다.</>,
          <>{f.name}으로 보면 {f.actual} 가운데 {f.buyShare}%가 사기 값입니다.</>,
        ]} />
        <More title={MORE}>
          <ul>
            <li>살기 값: 풍수 다섯 기준, 한강·남향, 병원·마트 같은 생활 편의.</li>
            <li>사기 값: 일자리, 역세권, 학군, 그리고 보이지 않는 몫.</li>
            <li>모든 숫자는 84㎡(국민평형) 아파트 한 채, 억 원 기준이에요.</li>
          </ul>
        </More>
      </>
    ),
  },
  {
    id: "object",
    title: "스크린과 3D 오브젝트",
    time: "1분",
    card: (f) => (
      <>
        <p>바닥은 서울의 실제 지형. 100m마다 기둥이 하나씩 서요.</p>
        <p>아래 기둥은 <Live f={f}>살기 값</Live>, 그 위는 <Buy f={f}>사기 값</Buy>. 높이가 곧 돈이에요.</p>
        <p>한 손으로 집어서 끌어올리면 땅에서 솟고, 동을 고르면 탑으로 분해돼요.</p>
      </>
    ),
    note: (f) => (
      <>
        <Do>카메라 앞에서 한 손의 엄지와 검지로 집은 채 천천히 끌어올려요. 내릴 땐 집은 채 내려요.</Do>
        <Say lines={[
          <>바닥은 서울의 실제 지형이고, 100m마다 기둥이 하나씩 섭니다.</>,
          <>손으로 집어 끌어올리면 기둥이 솟습니다. 아래가 <Live f={f}>살기 값</Live>, 위에 얹힌 것이 <Buy f={f}>사기 값</Buy>. 높이가 곧 돈입니다.</>,
          <>땅에 묻혀 있던 값을 손끝으로 집어 끌어올리는 동작입니다. 집은 채 내리면 다시 땅으로 내려갑니다.</>,
          <>아이패드로 동을 고르면, 그 자리의 기둥이 조각으로 나뉘어 탑이 됩니다.</>,
        ]} />
        <More title={MORE}>
          <ul>
            <li>지형: 서울 고도 데이터를 100m 격자로. 한강과 하천은 물이에요.</li>
            <li>기둥은 칸마다 그 자리 조건만큼 동 평균에서 조금씩 달라요(최대 1.4배). 서울 전체가 한 축척이라, 끝까지 올리면 실제 비율이에요.</li>
            <li>탑은 아래부터 기본 땅값 → 살기 조각 → 사기 조각 → 맨 위 보이지 않는 몫.</li>
            <li>아이패드에서 손가락으로 그으면, 지나간 동이 모두 탑이 되고 단면도가 나와요.</li>
          </ul>
        </More>
      </>
    ),
  },
  {
    id: "how",
    title: "만지는 법",
    time: "40초",
    card: () => (
      <>
        <p><b>손</b> · 카메라 앞에서 엄지와 검지로 집어 끌어올리면 기둥이 솟고, 집은 채 내리면 내려가요.</p>
        <p><b>아이패드</b> · 톡: 동네 하나 · 쓱 긋기: 지나간 동네 모두 · 두 손가락: 돌리기 · 기울이기 · 크기 · 세 손가락: 옮기기</p>
        <p>아이패드 지도를 움직이면 스크린도 같이 움직여요.</p>
      </>
    ),
    note: () => (
      <>
        <Do>카메라 앞에서 집어 올려 보이고, 아이패드로 동 하나를 톡, 한 줄을 쓱 그어 보여요.</Do>
        <Say lines={[
          <>이 작품은 두 가지로 만집니다. 스크린 앞의 손, 그리고 아이패드입니다.</>,
          <>카메라 앞에서 엄지와 검지로 집어 끌어올리면 기둥이 솟고, 집은 채 내리면 내려갑니다. 손을 떼면 그 높이에 멈춥니다.</>,
          <>아이패드에서 동을 톡 누르면 그 동이 탑이 되고, 손가락으로 쓱 그으면 지나간 동이 모두 탑이 되면서 단면도가 나옵니다.</>,
          <>두 손가락으로 돌리고 기울이고 크기를 바꾸고, 세 손가락으로 옮깁니다. 아이패드 지도를 움직이면 스크린의 지도도 같이 움직입니다.</>,
        ]} />
        <More title={MORE}>
          <ul>
            <li>손이 잘 안 잡히면 아이패드 아래 기둥 막대로 올려요. 기둥이 올라갈수록 아이패드 지도에도 색이 차올라요.</li>
            <li>맨 위 도시 이름을 누르면 도시 목록이 열려요: 서울, 뉴욕, 런던, 파리, 대전.</li>
            <li>♪ 버튼: 도시마다 다른 배경음과 볼륨. 색 버튼: 색 테마(서울).</li>
          </ul>
        </More>
      </>
    ),
  },
  {
    id: "method",
    title: "어떻게 계산했나",
    time: "1분 30초",
    card: (f) => (
      <>
        <p><b>① 풍수를 숫자로</b> · 지형에서 다섯 기준을 0~1점으로: 간룡, 장풍, 득수, 정혈, 좌향</p>
        <p><b>② 헤도닉 가격 모델</b> · 실거래 {f.deals.toLocaleString()}건의 값을 조건별 몫으로</p>
        <p><b>③</b> <Live f={f}>살기 값</Live> = 땅은 그대로, 일자리·역세권·학군만 평범한 동 수준일 때의 값</p>
        <p><b>④</b> <Buy f={f}>사기 값</Buy> = 실거래가 − 살기 값</p>
      </>
    ),
    note: (f) => (
      <>
        <Do>압구정동이 자동으로 골라져 탑이 서요. 탑을 가리키며.</Do>
        <Say lines={[
          <>먼저 풍수를 숫자로 바꿨습니다. 지형 높이로 다섯 가지를 0에서 1점으로 매겼습니다. 뒤에 산줄기가 있는지, 산이 둘러싸는지, 앞에 물이 있는지, 땅이 완만한지, 남쪽을 보는지.</>,
          <>그리고 실제 거래 {f.deals.toLocaleString()}건에 헤도닉 가격 모델을 썼습니다. 집값을 그 집이 가진 조건마다의 값으로 나누는 경제학 방법입니다.</>,
          <><Live f={f}>살기 값</Live>은, 이 동의 땅은 그대로 두고 일자리·역세권·학군만 서울의 평범한 동 수준으로 낮춘 값입니다. <Buy f={f}>사기 값</Buy>은 실거래가에서 살기 값을 뺀 나머지입니다.</>,
        ]} />
        <p className={styles.example}>{f.name}: {f.actual} = 살기 {f.live} + 사기 {f.buy}</p>
        <More title={MORE}>
          <ul>
            <li>간룡: 등 뒤 3km까지 산줄기가 끊기지 않고 높아지는가. 장풍: 뒤와 양옆은 높고 앞은 트였는가. 득수: 앞 300m 안팎에 물이 있는가. 정혈: 경사 3~12°, 마르고 살짝 솟은 땅인가. 좌향: 남향인가.</li>
            <li>log(㎡당 가격) = 기본값 + Σ 계수 × 조건. 살기 조건: 풍수 다섯 + 한강·남향 + 생활. 사기 조건: 일자리 + 역세권 + 학군.</li>
            <li>면적·층·연식은 서울 평균으로 맞춰 같은 집끼리 비교해요. 평범한 동 = 사기 조건 하위 10%.</li>
            <li>데이터: 국토교통부 아파트 실거래가 최근 약 두 달. 표준편차 1만큼 좋아질 때: {f.strongest}</li>
          </ul>
        </More>
      </>
    ),
  },
  {
    id: "twin",
    title: "쌍둥이 동",
    time: "40초",
    card: (f) => f.twin ? (
      <>
        <p>{f.name}의 <Live f={f}>살기 값 {f.live}</Live>로 실제로 살 수 있는 동네</p>
        <p className={styles.big}>→ {f.twin.name} <span className={styles.dim}>실거래가 {f.twin.actual}</span></p>
        <p>땅의 조건만 따지면 두 동은 같은 값이에요. 나머지 <Buy f={f}>사기 값 {f.buy}</Buy>은 땅이 아닌 이유로 붙은 값이에요.</p>
      </>
    ) : <p>동을 하나 고르면, 그 동의 살기 값으로 살 수 있는 동네가 나와요.</p>,
    note: (f) => (
      <>
        <Do>쌍둥이 동 자리에 선 작은 탑을 가리키며. 화면 밖이면 아이패드에서 세 손가락으로 옮겨요.</Do>
        {f.twin ? (
          <Say lines={[
            <>{f.name}의 살기 값 {f.live}로 실제로 살 수 있는 동네가 있습니다. {f.twin.name}, 실거래가 {f.twin.actual}입니다.</>,
            <>땅의 조건만 따지면 두 동은 같은 값입니다. 나머지 {f.buy}은 땅이 아닌 이유로 붙은 값입니다.</>,
          ]} />
        ) : <p>먼저 동을 하나 골라요.</p>}
        <More title={MORE}>
          <ul>
            <li>쌍둥이 = 실거래가가 이 동의 살기 값과 가장 가까운 동. 사기 몫이 서울 중간 이하인 동 가운데서 골라요.</li>
            <li>같은 축척이라, 작은 탑의 높이가 곧 살기 값만큼의 집이에요.</li>
          </ul>
        </More>
      </>
    ),
  },
  {
    id: "other",
    title: "보이지 않는 몫",
    time: "2분",
    card: (f) => (
      <>
        <p>모든 조건을 재고도 남는 값. 채우지 못해 선으로만 그렸어요.</p>
        <p className={styles.example}>{f.name}: <Buy f={f}>{f.other}</Buy> (실거래가의 {f.otherShare}%)</p>
        <p>모델은 가격 차이의 <b>{f.r2}%</b>만 설명해요. 재건축 기대, 주소의 이름값, 단지와 브랜드, 투자 수요: 데이터에 보이지 않는 이유들.</p>
      </>
    ),
    note: (f) => (
      <>
        <Do>탑 맨 위, 선으로만 그려진 조각을 가리키며.</Do>
        <Say lines={[
          <>탑 맨 위에 선으로만 그려진 조각이 있습니다. 보이지 않는 몫입니다. 땅과 삶의 조건, 일자리와 역, 학군까지 모두 재고도 남는 값입니다. {f.name}에서는 {f.other}, 집값의 {f.otherShare}%입니다.</>,
          <>이 모델은 거래 가격 차이의 {f.r2}%만 설명합니다. 데이터에는 보이지 않는 이유들이 있기 때문입니다. 이런 것들입니다.</>,
          <><b>재건축 기대.</b> 지금 집이 아니라 앞으로 지어질 집의 값이라, 오늘의 조건에는 보이지 않습니다.</>,
          <><b>주소의 이름값.</b> 같은 조건이어도 이름난 동네라는 것 자체가 값을 냅니다. 이름은 지형에 없습니다.</>,
          <><b>단지와 브랜드.</b> 같은 동 안에서도 단지마다 값이 다릅니다. 모델은 동 단위로만 봐서 이 차이를 보지 못합니다.</>,
          <><b>투자 수요와 희소성.</b> 살 사람이 아니라 사고팔 사람이 매기는 값입니다. 오를 거라는 믿음은 숫자로 재기 어렵습니다.</>,
          <>그래서 이 조각은 채우지 않고 선으로만 그렸습니다. 계산하려 했지만 채우지 못한 값입니다.</>,
          <>옛 명당은 눈에 보이지 않는 기가 정했습니다. 오늘의 명당은, 이 보이지 않는 몫이 정하고 있는지도 모릅니다.</>,
        ]} />
        <More title={MORE}>
          <ul>
            <li>정의: 실거래가 − 모델이 조건들로 계산한 값. −이면 아래로 향한 빈 상자로, 조건보다 싸게 거래된 동이에요.</li>
            <li>왜 {f.r2}%인가: 위치 조건이 동 평균이라 같은 동 안의 차이를 못 봐요. 공개 자료에는 단지 규모·브랜드·재건축 단계가 없어요. 풍수는 시장이 직접 값을 매기는 항목이 아니에요. 두 달치 거래라 급매·가족 간 거래가 섞여 있어요.</li>
            <li>왜 사기 값에 넣었나: 땅이 살기 좋은 정도는 살기 조건으로 다 넣었으니, 남은 차이는 땅 밖의 이유로 봤어요.</li>
            <li>그 안의 이유들은 하나하나 측정한 것이 아니라, 있을 수 있는 것들이에요.</li>
            <li>{f.r2}%는 가격 &lsquo;차이&rsquo;를 설명하는 비율이에요. 집값에서 사기 값의 비율(서울 평균 {f.avgBuyShare}%)과는 다른 숫자예요.</li>
          </ul>
        </More>
      </>
    ),
  },
  {
    id: "blank",
    title: "선택 안 되는 곳",
    time: "15초",
    card: () => (
      <>
        <p>기둥이 없는 곳, 아이패드에서 어둡게 보이는 곳은 고를 수 없어요.</p>
        <p>최근 두 달 아파트 거래가 3건이 안 된 동이에요. 값을 지어내지 않고, 실제로 팔린 곳만 보여 줘요.</p>
      </>
    ),
    note: (f) => (
      <>
        <Do>말한 뒤 8번으로.</Do>
        <Say lines={[
          <>기둥이 없는 곳은 최근 두 달 거래가 3건이 안 된 동입니다. 값을 지어내지 않고, 실제로 팔린 곳만 보여 줍니다.</>,
        ]} />
        <More title={MORE}>
          <ul>
            <li>서울 {f.dongs}개 동 가운데 {f.priced}개만 값이 있어요. 산과 공원, 단독주택·상업 지역, 또는 두 달 사이 거래가 적었던 곳이에요.</li>
            <li>스크린과 아이패드는 미리 저장해 둔 거래로 보여 줘요. 노트북 한 대로 볼 때는 1분마다 새 거래를 받아, 쌓일수록 고를 수 있는 동이 늘어요.</li>
          </ul>
        </More>
      </>
    ),
  },
  {
    id: "coactivity",
    title: "COACTIVITY",
    time: "40초",
    card: () => (
      <>
        <p>한 사람은 손으로 기둥을 끌어올리고, 다른 사람은 아이패드로 동네를 고릅니다.</p>
        <p>사기 값도 한 사람이 아니라, 사고파는 많은 사람이 함께 쌓아 올린 값입니다.</p>
      </>
    ),
    note: () => (
      <>
        <Do>스크린 가운데에 COACTIVITY가 떠요. 말한 뒤 9번으로.</Do>
        <Say lines={[
          <>이 수업의 주제는 COACTIVITY, 함께 하는 활동입니다.</>,
          <>이 작품은 혼자서는 다 볼 수 없습니다. 한 사람이 스크린 앞에서 기둥을 끌어올리고, 다른 사람이 아이패드로 동네를 골라야 그 동네의 값이 탑으로 나뉩니다.</>,
          <>작품이 보여 주는 값도 그렇습니다. 사기 값은 한 사람이 매긴 값이 아니라, 사고파는 많은 사람의 기대가 함께 쌓아 올린 값입니다.</>,
          <>관객이 함께 기둥을 끌어올리는 동작은, 우리가 함께 집값을 끌어올려 온 모습이기도 합니다.</>,
        ]} />
      </>
    ),
  },
  {
    id: "message",
    title: "명당은 어디인가",
    time: "40초",
    card: (f) => (
      <>
        <p className={styles.big}>우리가 명당이라 부르는 곳은<br />살기 좋은 땅일까요, 사기 좋은 땅일까요?</p>
        <p>서울 평균, 집값의 <Buy f={f}>{f.avgBuyShare}%</Buy>는 <Buy f={f}>사기 값</Buy>입니다.</p>
        <p>땅은 그대로인데, 값은 사고파는 사람들의 기대 위에 쌓입니다.</p>
      </>
    ),
    note: (f) => (
      <>
        <Do>서울 전체의 기둥이 다 솟아 있어요. 말한 뒤 설명 모드를 끄고, 아이패드를 관객에게 넘겨요.</Do>
        <Say lines={[
          <>명당은 원래 살기 좋은 땅이었습니다. 이 작품은 오늘 서울의 집값으로, 그 땅의 값을 다시 재 보았습니다.</>,
          <>서울 평균, 집값의 {f.avgBuyShare}%는 살기 때문이 아니라 사고팔기 때문에 붙은 값이었습니다. 그 일부는 데이터로도 보이지 않는 몫이었습니다.</>,
          <>그래서 묻고 싶습니다. 우리가 명당이라 부르는 곳은, 살기 좋은 땅일까요, 사기 좋은 땅일까요?</>,
          <>이제 직접 해 보세요. 손으로 집어 기둥을 끌어올리고, 아이패드로 여러분이 사는 동네를 골라 보세요.</>,
        ]} />
      </>
    ),
  },
];

// The same items in English (the "EN/한" button). Facts come in English then (money as ₩, "Seoul average").
const EN: Record<HelpId, Text> = {
  name: {
    title: "Myeongdang",
    time: "30 s",
    card: () => (
      <>
        <p>A 3D map of Seoul that splits each home&rsquo;s price into living value and buying value</p>
      </>
    ),
    note: () => (
      <>
        <Do>The title shows in the middle of the screen, all pillars up. Then go on to 1.</Do>
        <Say lines={[
          <>My work is called Myeongdang, written 明堂: a bright hall.</>,
          <>In feng shui, myeongdang is land where the mountains hold off the wind and water runs in front: land that is good to live on.</>,
          <>In Seoul today, the places called myeongdang are the dearest neighbourhoods. This work splits their price into what living there is worth and what buying and selling adds, and draws Seoul again.</>,
        ]} />
      </>
    ),
  },
  words: {
    title: "Living value · Buying value",
    time: "1 min",
    card: (f) => (
      <>
        <p className={styles.big}>Sale price = <Live f={f}>living value</Live> + <Buy f={f}>buying value</Buy></p>
        <p><Live f={f}>Living value</Live>: what you pay because the land is good to live on</p>
        <p><Buy f={f}>Buying value</Buy>: what is added because homes are bought and sold</p>
        <p className={styles.example}>{f.name} · 84㎡ : {f.actual} = <Live f={f}>{f.live}</Live> + <Buy f={f}>{f.buy} ({f.buyShare}%)</Buy></p>
      </>
    ),
    note: (f) => (
      <>
        <Do>With no 동 picked. The formula line on the screen grows.</Do>
        <Say lines={[
          <>Myeongdang once meant land that is good to live on. Today, what we call myeongdang is where homes are expensive.</>,
          <>So I split one price into two: the <Live f={f}>living value</Live>, paid because the land is good to live on, and the <Buy f={f}>buying value</Buy>, added because homes are bought and sold.</>,
          <>For {f.name}, {f.buyShare}% of {f.actual} is buying value.</>,
        ]} />
        <More title={MORE_EN}>
          <ul>
            <li>Living value: the five feng shui criteria, the Han River and facing south, hospitals and shops nearby.</li>
            <li>Buying value: jobs, subway, schools, and the unseen share.</li>
            <li>Every number is for one 84㎡ apartment, the standard Korean family size.</li>
          </ul>
        </More>
      </>
    ),
  },
  object: {
    title: "The screen and the 3D object",
    time: "1 min",
    card: (f) => (
      <>
        <p>The ground is Seoul&rsquo;s real terrain. A pillar stands on every 100 m.</p>
        <p>The lower pillar is the <Live f={f}>living value</Live>, the one on top the <Buy f={f}>buying value</Buy>. Height is money.</p>
        <p>Pinch with one hand and lift, and they rise; pick a 동 and it comes apart into a tower.</p>
      </>
    ),
    note: (f) => (
      <>
        <Do>In front of the camera, pinch with the thumb and index finger of one hand and lift slowly. To lower, keep the pinch and move down.</Do>
        <Say lines={[
          <>The ground is Seoul&rsquo;s real terrain, with a pillar on every 100 meters.</>,
          <>Pinch and lift, and the pillars rise. Below, the <Live f={f}>living value</Live>; on top, the <Buy f={f}>buying value</Buy>. Height is money.</>,
          <>It is picking the value up out of the land with your fingertips. Keep the pinch and lower it, and it sinks back.</>,
          <>Pick a 동 on the iPad, and its pillar comes apart into a tower.</>,
        ]} />
        <More title={MORE_EN}>
          <ul>
            <li>Terrain: Seoul&rsquo;s elevation on a 100 m grid. The Han and the streams are water.</li>
            <li>Each pillar differs a little from its 동&rsquo;s average by its own conditions (at most 1.4 times). One scale for all of Seoul, so lifted all the way shows the real ratio.</li>
            <li>The tower, from the bottom: base land → living parts → buying parts → the unseen share on top.</li>
            <li>Draw a line on the iPad: every 동 it crosses becomes a tower, with a cross-section.</li>
          </ul>
        </More>
      </>
    ),
  },
  how: {
    title: "How to use it",
    time: "40 s",
    card: () => (
      <>
        <p><b>Hand</b> · In front of the camera, pinch with the thumb and index finger and lift: the pillars rise. Keep the pinch and lower: they sink.</p>
        <p><b>iPad</b> · Tap: one neighbourhood · Swipe: every one it crosses · Two fingers: turn, tilt, size · Three fingers: move</p>
        <p>Move the iPad map, and the screen moves with it.</p>
      </>
    ),
    note: () => (
      <>
        <Do>Pinch and lift in front of the camera, then tap one 동 and swipe one line on the iPad.</Do>
        <Say lines={[
          <>You touch this work in two ways: your hand in front of the screen, and the iPad.</>,
          <>In front of the camera, pinch with the thumb and index finger and lift, and the pillars rise. Keep the pinch and lower it, and they sink. Let go, and they stay.</>,
          <>On the iPad, tap a 동 and it becomes a tower; swipe a line, and every 동 it crosses becomes a tower, with a section drawing.</>,
          <>Two fingers turn, tilt and size the map; three fingers move it. Move the iPad map, and the map on the screen moves with it.</>,
        ]} />
        <More title={MORE_EN}>
          <ul>
            <li>If the hand is not picked up, use the pillar bar at the bottom of the iPad. As the pillars rise, colour fills the iPad map too.</li>
            <li>Tap the city name at the top for the list of cities: Seoul, New York, London, Paris, Daejeon.</li>
            <li>♪: a different background melody for each city, and its volume. The colour button: colour themes (Seoul).</li>
          </ul>
        </More>
      </>
    ),
  },
  method: {
    title: "How it is counted",
    time: "1 min 30 s",
    card: (f) => (
      <>
        <p><b>① Feng shui as numbers</b> · five criteria from the terrain, each 0–1: ridge, shelter, water, site, facing</p>
        <p><b>② Hedonic price model</b> · {f.deals.toLocaleString()} real sales, split into what each condition adds</p>
        <p><b>③</b> <Live f={f}>Living value</Live> = the land as it is, with jobs, subway and schools only as plain as an ordinary 동</p>
        <p><b>④</b> <Buy f={f}>Buying value</Buy> = sale price − living value</p>
      </>
    ),
    note: (f) => (
      <>
        <Do>Apgujeong-dong is picked for you and its tower stands. Point at the tower.</Do>
        <Say lines={[
          <>First, I turned feng shui into numbers. From the height of the terrain, five things, each from 0 to 1: a ridge behind, hills around, water in front, gentle ground, facing south.</>,
          <>Then I used a hedonic price model on {f.deals.toLocaleString()} real sales. It is an economics method that splits a price into what each condition of the home is worth.</>,
          <>The <Live f={f}>living value</Live> keeps this 동&rsquo;s land as it is, and lowers only jobs, subway and schools to an ordinary 동. The <Buy f={f}>buying value</Buy> is the sale price minus the living value.</>,
        ]} />
        <p className={styles.example}>{f.name}: {f.actual} = living {f.live} + buying {f.buy}</p>
        <More title={MORE_EN}>
          <ul>
            <li>Ridge: unbroken and rising behind, up to 3 km. Shelter: high behind and on both sides, open in front. Water: in front, best at about 300 m. Site: 3–12°, dry, slightly raised. Facing: south.</li>
            <li>log(price per ㎡) = base + Σ weight × condition. Living: five feng shui + Han River · south + daily life. Buying: jobs + subway + schools.</li>
            <li>Size, floor and age held at Seoul&rsquo;s average, so like is compared with like. Ordinary 동 = lowest 10% in buying conditions.</li>
            <li>Data: Ministry of Land apartment sales, the last two months or so. One standard deviation better: {f.strongest}</li>
          </ul>
        </More>
      </>
    ),
  },
  twin: {
    title: "The twin 동",
    time: "40 s",
    card: (f) => f.twin ? (
      <>
        <p>With {f.name}&rsquo;s <Live f={f}>living value of {f.live}</Live>, you could really buy in</p>
        <p className={styles.big}>→ {f.twin.name} <span className={styles.dim}>sale price {f.twin.actual}</span></p>
        <p>By the land alone, the two are worth the same. The rest, a <Buy f={f}>buying value of {f.buy}</Buy>, is paid for reasons other than the land.</p>
      </>
    ) : <p>Pick a 동, and the place its living value could buy appears.</p>,
    note: (f) => (
      <>
        <Do>Point at the small tower standing on the twin 동. If it is off the screen, move the map with three fingers on the iPad.</Do>
        {f.twin ? (
          <Say lines={[
            <>With {f.name}&rsquo;s living value of {f.live}, you could really buy in {f.twin.name}, where homes sell for {f.twin.actual}.</>,
            <>By the land alone, the two are worth the same. The other {f.buy} is paid for reasons other than the land.</>,
          ]} />
        ) : <p>Pick a 동 first.</p>}
        <More title={MORE_EN}>
          <ul>
            <li>Twin = the 동 whose sale price is closest to this 동&rsquo;s living value, among 동 whose buying share is at or below Seoul&rsquo;s middle.</li>
            <li>Same scale: the small tower is a home worth only this 동&rsquo;s living value.</li>
          </ul>
        </More>
      </>
    ),
  },
  other: {
    title: "The unseen share",
    time: "2 min",
    card: (f) => (
      <>
        <p>What is left after every condition is measured. It could not be filled in, so it is drawn in lines only.</p>
        <p className={styles.example}>{f.name}: <Buy f={f}>{f.other}</Buy> ({f.otherShare}% of the sale price)</p>
        <p>The model explains only <b>{f.r2}%</b> of the differences in price. Redevelopment hopes, the name of the address, complexes and brands, investment demand: reasons the data cannot see.</p>
      </>
    ),
    note: (f) => (
      <>
        <Do>Point at the top of the tower, the part drawn in lines only.</Do>
        <Say lines={[
          <>On top of the tower is a part drawn only in lines: the unseen share. It is what is left after the land, daily life, jobs, subway and schools are all measured. In {f.name}, {f.other}, {f.otherShare}% of the price.</>,
          <>This model explains only {f.r2}% of the differences in price, because some reasons cannot be seen in the data. Reasons like these.</>,
          <><b>Redevelopment hopes.</b> It is the value of a home still to be built, so today&rsquo;s conditions cannot show it.</>,
          <><b>The name of the address.</b> With the same conditions, a famous name is worth something by itself. A name is not in the terrain.</>,
          <><b>Complexes and brands.</b> Inside one 동, each complex has its own price. The model sees only whole 동, so it misses this.</>,
          <><b>Investment demand and scarcity.</b> A price set by those who buy and sell, not by those who live. A belief that prices will rise is hard to measure.</>,
          <>So this part is not filled in. It is drawn in lines only: a value I tried to count, and could not fill.</>,
          <>An unseen energy, gi, once chose the auspicious site. Today, it may be this unseen share that chooses it.</>,
        ]} />
        <More title={MORE_EN}>
          <ul>
            <li>Definition: sale price − what the model computes from the conditions. Below 0, it is an empty box pointing down: sold for less than its conditions.</li>
            <li>Why {f.r2}%: place conditions are 동 averages, so differences inside a 동 are missed. Public records have no complex size, brand or redevelopment stage. Feng shui is not priced by the market directly. Two months of sales include quick sales and sales within families.</li>
            <li>Why in the buying value: how good the land is to live on is all in the living conditions, so what is left is taken as reasons from outside the land.</li>
            <li>The reasons in it are possibilities, not measured one by one.</li>
            <li>{f.r2}% is about differences in price. The buying value&rsquo;s share of a price (Seoul average {f.avgBuyShare}%) is another number.</li>
          </ul>
        </More>
      </>
    ),
  },
  blank: {
    title: "Places you cannot pick",
    time: "15 s",
    card: () => (
      <>
        <p>Where there are no pillars, and what is dark on the iPad, cannot be picked.</p>
        <p>동 with fewer than 3 apartment sales in the last two months. No price is made up: only places that really sold.</p>
      </>
    ),
    note: (f) => (
      <>
        <Do>Then go on to 8.</Do>
        <Say lines={[
          <>Where there are no pillars, fewer than 3 homes sold in the last two months. No price is made up: only places that really sold are shown.</>,
        ]} />
        <More title={MORE_EN}>
          <ul>
            <li>Only {f.priced} of Seoul&rsquo;s {f.dongs} 동 have a price: mountains and parks, houses and business districts, or few sales in those two months.</li>
            <li>The screen and the iPad show sales saved beforehand. On a single laptop, new sales are fetched every minute, and as they come in, more 동 can be picked.</li>
          </ul>
        </More>
      </>
    ),
  },
  coactivity: {
    title: "COACTIVITY",
    time: "40 s",
    card: () => (
      <>
        <p>One person lifts the pillars by hand; another picks a neighbourhood on the iPad.</p>
        <p>The buying value, too, is set not by one person but stacked up by the many who buy and sell.</p>
      </>
    ),
    note: () => (
      <>
        <Do>COACTIVITY shows in the middle of the screen. Then go on to 9.</Do>
        <Say lines={[
          <>The theme of this class is COACTIVITY: acting together.</>,
          <>This work cannot be seen in full alone. One person lifts the pillars in front of the screen, another picks a neighbourhood on the iPad, and only then does its price come apart into a tower.</>,
          <>So is the value it shows. The buying value is not set by one person; it is stacked up by the hopes of the many who buy and sell.</>,
          <>Lifting the pillars together is also how we have pushed up home prices together.</>,
        ]} />
      </>
    ),
  },
  message: {
    title: "Where is myeongdang?",
    time: "40 s",
    card: (f) => (
      <>
        <p className={styles.big}>The places we call myeongdang:<br />good land to live on, or good land to buy?</p>
        <p>On Seoul&rsquo;s average, <Buy f={f}>{f.avgBuyShare}%</Buy> of a home&rsquo;s price is <Buy f={f}>buying value</Buy>.</p>
        <p>The land stays as it is; the price is stacked on the hopes of those who buy and sell.</p>
      </>
    ),
    note: (f) => (
      <>
        <Do>All of Seoul&rsquo;s pillars stand. Then turn the presentation mode off and hand the iPad to the audience.</Do>
        <Say lines={[
          <>Myeongdang once meant land that is good to live on. This work measured that land again, with today&rsquo;s prices in Seoul.</>,
          <>On average, {f.avgBuyShare}% of a home&rsquo;s price comes not from living but from buying and selling. Part of it cannot be seen even in the data.</>,
          <>So I want to ask: the places we call myeongdang, are they good land to live on, or good land to buy?</>,
          <>Now, try it yourself. Pinch and lift the pillars, and pick the neighbourhood you live in on the iPad.</>,
        ]} />
      </>
    ),
  },
};

const textOf = (id: HelpId, lang: Lang): Text => (lang === "en" ? EN[id] : HELP.find((h) => h.id === id)!);

export const helpNumber = (id: HelpId) => HELP.findIndex((h) => h.id === id); // 0 is the title

// The round on/off button: a red "?" when on, a grey "?" when off
export function HelpToggle({ on, onToggle, className }: { on: boolean; onToggle: () => void; className?: string }) {
  return (
    <button className={`${className ?? ""} ${styles.toggle}`} onClick={onToggle} aria-label={on ? "설명 모드 끄기" : "설명 모드 켜기"}>
      <svg viewBox="0 0 24 24" width="26" height="26">
        <text x="12" y="18" textAnchor="middle" fontSize="19" fontWeight="700" fill={on ? "#ff4a3d" : "#5f636a"}>?</text>
      </svg>
    </button>
  );
}

// Circles laid over the page, taking no room, so nothing moves when the mode is turned on: placed where they
// would stand in the line, then moved to its left (before), its right (after) or above it (above)
export function HelpMarks({ side, children }: { side: "before" | "after" | "above"; children: ReactNode }) {
  return <span className={`${styles.marks} ${styles[side]}`}>{children}</span>;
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
        <h2>{item.title} <small>{item.time}</small></h2>
        <button onClick={onClose} aria-label={lang === "en" ? "Close" : "닫기"}>×</button>
      </header>
      {item.note(facts)}
    </aside>
  );
}

// The screen: the short card for the open item, on the left, clear of the map in the middle.
// 0, the title, is a cover instead: the name in the middle of the screen, the city standing behind it. So is COACTIVITY.
export function HelpCard({ id, facts, lang = "ko" }: { id: HelpId; facts: Facts; lang?: Lang }) {
  const item = textOf(id, lang);
  if (id === "coactivity") return (
    <div className={styles.cover} key={id}>
      <p className={styles.latin} style={{ color: facts.palette.buy }}>COACTIVITY</p>
      <div style={{ color: facts.palette.ink }}>{item.card(facts)}</div>
    </div>
  );
  if (id === "name") return (
    <div className={styles.cover} key={id}>
      <p className={styles.han} style={{ color: facts.palette.buy }}>明堂 :</p>
      <p className={styles.latin} style={{ color: facts.palette.buy }}>MYEONGDANG</p>
      <div style={{ color: facts.palette.ink }}>{item.card(facts)}</div>
    </div>
  );
  return (
    <aside className={`${styles.card} ${id === "message" ? styles.message : ""}`} key={id}>
      <h2><span className={styles.no}>?</span>{item.title}</h2>
      {item.card(facts)}
    </aside>
  );
}
