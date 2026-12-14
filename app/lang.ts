// Korean or English: the screen and the iPad's touch view (the round "EN/한" button, bottom right).
// Both devices share the choice (MyeongdangMap.tsx, useShared "lang"). The laptop's own panels stay Korean.
// Place names (동, ZIP areas, wards) stay as they are.

export type Lang = "ko" | "en";

const EN: Record<string, string> = {
  "실거래가": "Sale price",
  "살기 값": "Living value",
  "사기 값": "Buying value",
  "살기": "Living",
  "사기": "Buying",
  "기본 땅값": "Base land",
  "간룡": "Ridge",
  "장풍": "Shelter",
  "득수": "Water",
  "정혈": "Site",
  "좌향": "South-facing",
  "한강·남향": "Han River · south",
  "물가·남향": "Waterside · south",
  "생활": "Daily life",
  "일자리": "Jobs",
  "역세권": "Subway",
  "학군": "Schools",
  "보이지 않는 몫": "Unseen",
  "고른 동 · 쌍둥이": "Picked · twin",
  "쌍둥이": "Twin",
  "평균": "Average",
  "서울": "Seoul",
  "뉴욕": "New York",
  "런던": "London",
  "대전": "Daejeon",
  "파리": "Paris",
  "물": "Water",
  "선 지우기": "Clear the line",
  "선택 지우기": "Clear the pick",
  "지도 불러오는 중…": "Loading the map…",
  "실거래 모델을 기다리는 중…": "Waiting for the price model…",
  "연결됨": "connected",
  "스크린": "Screen",
  "아이패드": "iPad",
};

// The English for a Korean word, when there is one; the Korean otherwise
export const tr = (lang: Lang, ko: string) => (lang === "en" ? EN[ko] ?? ko : ko);

// A Seoul 84㎡ price, given in 억 (100 million won): ₩720M, ₩2.79B
export const krw = (eok: number) => {
  const won = eok * 1e8;
  return Math.abs(won) >= 1e9 ? `₩${(won / 1e9).toFixed(2)}B` : `₩${Math.round(won / 1e6)}M`;
};
