// Colour sets for the 살기 · 사기 view. Three colours carry meaning; the rest is the map.
//   live = 살기 값 (and the 풍수 layer), buy = 사기 값, mark = what you picked and its twin,
//   water = the Han and its streams (so Seoul reads as Seoul), ink = lines and layer names,
//   blue (청) = the 살기 volume and the 정혈 line, both from 풍수.

export type Palette = { name: string; bg: string; ground: string; live: string; buy: string; mark: string; water: string; ink: string; blue: string };

export const PALETTES: Palette[] = [
  { name: "삼태극 · 청홍황", bg: "#0e1116", ground: "#2a2e36", live: "#2f62a8", buy: "#c8352e", mark: "#e8b730", water: "#6f9bd8", ink: "#c9cdd6", blue: "#2f62a8" },
  { name: "백자 · 백먹금", bg: "#0d0d0d", ground: "#2a2a2a", live: "#ece7da", buy: "#c99a3c", mark: "#d0482f", water: "#8b9aa8", ink: "#d8d3c6", blue: "#3a64a8" },
  { name: "백자 · 밝은 바탕", bg: "#ece8df", ground: "#cfc9bb", live: "#3a3a3a", buy: "#b8892c", mark: "#c8352e", water: "#7d93a8", ink: "#3a3a3a", blue: "#2f5a96" },
  { name: "단청 · 남홍", bg: "#12141a", ground: "#2c3038", live: "#2b4f8f", buy: "#b23a2c", mark: "#3c8c6a", water: "#5f8ccf", ink: "#c9cdd6", blue: "#2b4f8f" },
  { name: "오방 · 청황", bg: "#101317", ground: "#2b2f37", live: "#2c7096", buy: "#dca72a", mark: "#f2efe6", water: "#5fa6cc", ink: "#d6d9de", blue: "#2c7096" },
  // New York: steel and dollar green, taxi yellow for what is picked
  { name: "뉴욕 · 강철과 달러", bg: "#0b0e10", ground: "#272c30", live: "#d9dee2", buy: "#4fae78", mark: "#f2c230", water: "#6f94ad", ink: "#d3d9dd", blue: "#3a6a96" },
  // London: Portland stone and bus red, Underground blue for what is picked
  { name: "런던 · 돌과 버스", bg: "#0e0d0d", ground: "#2c2a29", live: "#e6dfd0", buy: "#c8402f", mark: "#3d7fd6", water: "#7e939f", ink: "#d9d3c7", blue: "#2a5a9e" },
];
