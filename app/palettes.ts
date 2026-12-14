// Colour sets for the 살기 · 사기 view. Three colours carry meaning; the rest is the map.
//   live = 살기 값 (and the 풍수 layer), buy = 사기 값, mark = what you picked and its twin,
//   water = the Han and its streams (so Seoul reads as Seoul), ink = lines and layer names,
//   blue (청) = the 살기 volume and the 정혈 line, both from 풍수.

export type Palette = { name: string; en: string; bg: string; ground: string; live: string; buy: string; mark: string; water: string; ink: string; blue: string };

// Seoul: colours of 단청, the paint under the eaves of palaces and temples. 살기 (the land) takes a cool colour of
// the eaves (green or blue), 사기 (the market) a warm one (red, vermilion or yellow); what is picked is 분 (white)
// or 석황 (yellow). Only Seoul's colours can be changed (the round colour button); New York and London keep theirs.
//   뇌록 noerok: the pale green ground under the eaves   석간주 seokganju: the red-brown of beams and pillars
//   삼청 samcheong: sky blue                             장단 jangdan: vermilion
//   양록 yangnok: bright green                           석황 seokhwang: yellow
//   군청 gunceong: ultramarine                           주홍 juhong: scarlet          먹 meok: ink   분 bun: white
export const SEOUL_PALETTES = [0, 1, 2, 3, 4];
export const PALETTES: Palette[] = [
  { name: "단청 · 뇌록과 석간주", en: "Dancheong · green and red-brown", bg: "#0f1210", ground: "#29302b", live: "#79a88e", buy: "#b8492f", mark: "#f1ebdd", water: "#6aa0be", ink: "#dad6cb", blue: "#4f8a72" },
  { name: "단청 · 삼청과 장단", en: "Dancheong · sky blue and vermilion", bg: "#0e1116", ground: "#292e36", live: "#74aed0", buy: "#e2622f", mark: "#e9c046", water: "#4f7fb5", ink: "#d6d9de", blue: "#3e6fa8" },
  { name: "단청 · 양록과 석황", en: "Dancheong · green and yellow", bg: "#0e120f", ground: "#28302a", live: "#45a06c", buy: "#e6b83c", mark: "#e0452c", water: "#5d9cc4", ink: "#d6dbd5", blue: "#2f7a57" },
  { name: "단청 · 군청과 주홍", en: "Dancheong · ultramarine and scarlet", bg: "#0d0f16", ground: "#282c38", live: "#4f6cb8", buy: "#e04a2e", mark: "#f0c648", water: "#7096d0", ink: "#d3d6e0", blue: "#3b57a0" },
  { name: "오방 · 청황", en: "Obang · blue and yellow", bg: "#101317", ground: "#2b2f37", live: "#2c7096", buy: "#dca72a", mark: "#f2efe6", water: "#5fa6cc", ink: "#d6d9de", blue: "#2c7096" },
  // New York: steel and dollar green, taxi yellow for what is picked
  { name: "뉴욕 · 강철과 달러", en: "New York · steel and dollar", bg: "#0b0e10", ground: "#272c30", live: "#d9dee2", buy: "#4fae78", mark: "#f2c230", water: "#6f94ad", ink: "#d3d9dd", blue: "#3a6a96" },
  // London: Portland stone and bus red, Underground blue for what is picked
  { name: "런던 · 돌과 버스", en: "London · stone and bus", bg: "#0e0d0d", ground: "#2c2a29", live: "#e6dfd0", buy: "#c8402f", mark: "#3d7fd6", water: "#7e939f", ink: "#d9d3c7", blue: "#2a5a9e" },
  // Daejeon: the 한밭 (the big field it is named after) and the science town's blue, a warm orange for what is picked
  { name: "대전 · 한밭과 과학", en: "Daejeon · field and science", bg: "#0c0f12", ground: "#283036", live: "#dfe3c8", buy: "#3fa9d6", mark: "#f2873a", water: "#6c9cb4", ink: "#d5dbdc", blue: "#2f6f96" },
  // Paris: the zinc of its roofs and the gilding of its domes, métro red for what is picked
  { name: "파리 · 아연 지붕과 금박", en: "Paris · zinc roofs and gilding", bg: "#0e0f12", ground: "#2b2d33", live: "#a9bccb", buy: "#d9a93a", mark: "#e2574c", water: "#6d8fa8", ink: "#d8d8dc", blue: "#3b5f8a" },
];
