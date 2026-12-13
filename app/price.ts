// 살기 값 · 사기 값: how much of a 동's apartment price is paid for living there, and how much for buying it.
//
// Hedonic price model (특성 가격 모델): every sale's price per m² is explained by what its place and its flat bring.
// As usual for prices, the model works on the logarithm, so each feature multiplies the price:
//
//   log(price/m²) = base + Σ coefficient × feature  (+ what the features cannot explain)
//
//   살기 features: the five 풍수 criteria and 한강·남향 (land that is good to live on).
//   사기 features: 일자리, 역세권, 학군 (time saved, what is passed on) and, by default, 생활.
//   Controls:      flat size, floor, building age. Held at the Seoul average, so 동 compare like for like.
//
//   살기 값 = the price the model gives this 동's land if its 사기 features were as plain as a
//            plain 동 in Seoul (the lowest 10% of the 동 with sales).
//   사기 값 = the real (like-for-like) price − 살기 값: the 사기 features and everything unexplained (보이지 않는 몫).
//
// For the layer stack, each price is also split into parts that add up exactly:
//   real price = base + Σ 살기 parts (살기 값) + Σ 사기 parts + other (사기 값)
//   base  = what a 동 of average land and plain 사기 would cost (the same for every 동)
//   parts = what each feature adds or takes away, in money; other = what the model cannot explain

export type Feature = { key: string; label: string; side: "live" | "buy" };

export type DongPrice = {
  dong: number; // index into the 행정동 list
  deals: number;
  actual: number; // 만원/m², like for like (controls at the Seoul average)
  live: number; // 살기 값, 만원/m²
  buy: number; // 사기 값 = actual − live (0 when the 동 costs less than its land alone)
  liveScore: number; // the 살기 features' own part (log): what the land itself does to the price
  parts: number[]; // per feature (same order as `features`), in money; 살기 parts sum to live − base, 사기 parts + other to buy
  other: number; // the part of 사기 값 the features do not explain (can be below 0)
};

export type PriceModel = {
  dongs: DongPrice[];
  base: number; // see above, same unit as actual
  features: Feature[];
  r2: number; // how much of the price differences the features explain (0–1)
  // The 살기 rule, for any place (not only a 동): 살기 값 = exp(start + Σ weight × (x − mean) / spread), x = that place's
  // 살기 features. Numbers only, so it can travel to the iPad. See liveAt().
  liveRule: { start: number; terms: { j: number; weight: number; mean: number; spread: number }[] };
  // Every feature's weight (log price for one deviation more), for cellValues().
  priceRule: { j: number; weight: number; spread: number }[];
  deals: number;
  coefficients: { label: string; side: string; percent: number }[]; // % price change for one standard deviation more
};

const PLAIN = 0.1; // "plain" 사기 = the 10th percentile of the 동 with sales

// Log parts → money. Each part alone: from × (e^part − 1). What they do together (and any cap) is shared out by size,
// so the money parts add up to exactly `total`.
function money(total: number, from: number, logs: number[]) {
  const own = logs.map((p) => from * (Math.exp(p) - 1));
  const size = own.reduce((t, m) => t + Math.abs(m), 0);
  const rest = total - own.reduce((t, m) => t + m, 0);
  return own.map((m) => (size ? m + (rest * Math.abs(m)) / size : 0));
}

// Solve (XᵀX + λI) b = Xᵀy by Gaussian elimination. λ keeps the answer steady when features move together.
function ridge(X: number[][], y: number[], lambda: number) {
  const p = X[0].length;
  const A = Array.from({ length: p }, () => new Array(p + 1).fill(0));
  for (let r = 0; r < X.length; r++) {
    for (let i = 0; i < p; i++) {
      A[i][p] += X[r][i] * y[r];
      for (let j = 0; j < p; j++) A[i][j] += X[r][i] * X[r][j];
    }
  }
  for (let i = 0; i < p; i++) A[i][i] += lambda;
  for (let c = 0; c < p; c++) {
    let best = c;
    for (let r = c + 1; r < p; r++) if (Math.abs(A[r][c]) > Math.abs(A[best][c])) best = r;
    [A[c], A[best]] = [A[best], A[c]];
    for (let r = 0; r < p; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k <= p; k++) A[r][k] -= f * A[c][k];
    }
  }
  return A.map((row, i) => row[p] / row[i]);
}

const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / (v.length || 1);
const std = (v: number[]) => { const m = mean(v); return Math.sqrt(mean(v.map((x) => (x - m) ** 2))) || 1; };

/**
 * @param features  what each column means and which side it is on
 * @param dongFeatures  per 동, the average of every feature over its land (same order as `features`)
 * @param sales  each sale: its 동, price per m², and its flat (size m², floor, building year)
 */
export function priceModel(
  features: Feature[],
  dongFeatures: number[][],
  sales: { dong: number; perM2: number; area: number; floor: number; year: number }[],
  minDeals = 3,
): PriceModel | null {
  const now = new Date().getFullYear();
  const used = sales.filter((s) => s.dong >= 0 && s.perM2 > 0);
  if (used.length < 50) return null;

  // Columns: place features (from the 동), then the flat itself. All standardised (mean 0, deviation 1).
  const raw = used.map((s) => [...dongFeatures[s.dong], s.area, s.floor, s.year ? now - s.year : 20]);
  const p = raw[0].length, nf = features.length;
  const mu = Array.from({ length: p }, (_, j) => mean(raw.map((r) => r[j])));
  const sd = Array.from({ length: p }, (_, j) => std(raw.map((r) => r[j])));
  const X = raw.map((r) => r.map((x, j) => (x - mu[j]) / sd[j]));
  const y = used.map((s) => Math.log(s.perM2));
  const yMean = mean(y);
  const b = ridge(X, y.map((v) => v - yMean), used.length * 0.01);

  const predict = (row: number[]) => yMean + row.reduce((s, x, j) => s + b[j] * x, 0);
  const ssTot = y.reduce((s, v) => s + (v - yMean) ** 2, 0);
  const ssRes = X.reduce((s, row, r) => s + (y[r] - predict(row)) ** 2, 0);

  // A plain 동's 사기 features: for each, the value 10% of the 동 with sales stay below (on the cheap side).
  const z = (j: number, x: number) => (x - mu[j]) / sd[j];
  const soldDongs = [...new Set(used.map((s) => s.dong))];
  const plain = features.map((f, j) => {
    const vals = soldDongs.map((d) => z(j, dongFeatures[d][j])).sort((a, c) => a - c);
    const k = Math.floor((b[j] >= 0 ? PLAIN : 1 - PLAIN) * (vals.length - 1));
    return vals[k];
  });

  const logBase = yMean + features.reduce((t, f, j) => t + (f.side === "buy" ? b[j] * plain[j] : 0), 0);
  const base = Math.exp(logBase);
  const dongs: DongPrice[] = [];
  for (const d of soldDongs) {
    const own = used.map((s, r) => ({ s, r })).filter(({ s }) => s.dong === d);
    if (own.length < minDeals) continue;
    // Like for like: take out what each flat's size, floor and age did to its price.
    const actual = Math.exp(mean(own.map(({ r }) => y[r] - X[r].slice(nf).reduce((t, x, k) => t + b[nf + k] * x, 0))));
    let liveScore = 0, logLive = yMean;
    features.forEach((f, j) => {
      if (f.side === "live") { const part = b[j] * z(j, dongFeatures[d][j]); liveScore += part; logLive += part; }
      else logLive += b[j] * plain[j];
    });
    const live = Math.min(Math.exp(logLive), actual);
    // 살기 parts: from the base to 살기 값. 사기 parts: from 살기 값 to what the 사기 features predict; the rest is "other".
    const liveLogs = features.map((f, j) => (f.side === "live" ? b[j] * z(j, dongFeatures[d][j]) : 0));
    const buyLogs = features.map((f, j) => (f.side === "buy" ? b[j] * (z(j, dongFeatures[d][j]) - plain[j]) : 0));
    const explained = live * (Math.exp(buyLogs.reduce((t, x) => t + x, 0)) - 1);
    const liveMoney = money(live - base, base, liveLogs), buyMoney = money(explained, live, buyLogs);
    const parts = features.map((f, j) => (f.side === "live" ? liveMoney[j] : buyMoney[j]));
    dongs.push({ dong: d, deals: own.length, actual, live, buy: actual - live, liveScore, parts, other: actual - live - explained });
  }

  const pct = (x: number) => (Math.exp(x) - 1) * 100;
  const liveRule = {
    start: yMean + features.reduce((t, f, j) => t + (f.side === "buy" ? b[j] * plain[j] : 0), 0),
    terms: features.flatMap((f, j) => (f.side === "live" ? [{ j, weight: b[j], mean: mu[j], spread: sd[j] }] : [])),
  };
  return {
    dongs,
    base,
    features,
    liveRule,
    priceRule: features.map((_, j) => ({ j, weight: b[j], spread: sd[j] })),
    r2: 1 - ssRes / ssTot,
    deals: used.length,
    coefficients: [
      ...features.map((f, j) => ({ label: f.label, side: f.side === "live" ? "살기" : "사기", percent: pct(b[j]) })),
      { label: "면적", side: "집", percent: pct(b[nf]) },
      { label: "층", side: "집", percent: pct(b[nf + 1]) },
      { label: "연식", side: "집", percent: pct(b[nf + 2]) },
    ],
  };
}

// The 동 to compare with — two ways, so both can be tried in front of an audience.
//   "land":  the 동 whose land (살기 features) is most alike, and what it really costs.
//   "price": the 동 that really costs what this 동's 살기 값 is, with little 사기 in it.
export type TwinMethod = "land" | "price";
export function twinOf(model: PriceModel, dong: number, method: TwinMethod) {
  const me = model.dongs.find((d) => d.dong === dong);
  if (!me) return null;
  const others = model.dongs.filter((d) => d.dong !== dong);
  if (method === "land") {
    return others.reduce((best, d) =>
      Math.abs(d.liveScore - me.liveScore) < Math.abs(best.liveScore - me.liveScore) ? d : best);
  }
  const shares = model.dongs.map((d) => d.buy / d.actual).sort((a, c) => a - c);
  const median = shares[Math.floor(shares.length / 2)];
  const plainOnes = others.filter((d) => d.buy / d.actual <= median);
  return (plainOnes.length ? plainOnes : others).reduce((best, d) =>
    Math.abs(d.actual - me.live) < Math.abs(best.actual - me.live) ? d : best);
}

// 만원/m² → the price of an 84 m² flat (국민평형), in 억.
export const eok84 = (perM2: number) => (perM2 * 84) / 10000;

// 살기 값 of any place from its own features (same order as model.features), e.g. one grid cell instead of a whole 동.
export function liveAt(model: PriceModel, row: number[]) {
  const { start, terms } = model.liveRule;
  return Math.exp(terms.reduce((t, { j, weight, mean, spread }) => t + (weight * (row[j] - mean)) / spread, start));
}

const SPOT = Math.log(1.4);

// Every grid cell's own 살기 값 and price, for the finer pillars on the map.
//   살기 값: liveAt() from the cell's own land.
//   price:   its 동's real price, moved by how much this cell differs from its 동's average on every feature
//            (a cell by the river in a 동 that mostly isn't costs a little more), within ×1.4 either way.
// So in every cell, 실거래가 = 살기 + 사기 still holds: 사기 = price − 살기.
export function cellValues(model: PriceModel, columns: (Float32Array | null)[], cellArea: Int16Array, areaCount: number, isWater?: Uint8Array) {
  const n = cellArea.length, live = new Float32Array(n), price = new Float32Array(n);
  // Each 동's average of each feature, over its cells
  const sum = columns.map(() => new Float64Array(areaCount)), count = new Float64Array(areaCount);
  for (let i = 0; i < n; i++) {
    const k = cellArea[i];
    if (k < 0 || isWater?.[i]) continue; // land only, like the 동 averages the model was fitted on
    count[k]++;
    columns.forEach((col, j) => { sum[j][k] += col?.[i] ?? 0; });
  }
  const actual = new Map(model.dongs.map((d) => [d.dong, d.actual]));
  const row = new Array(columns.length).fill(0);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < columns.length; j++) row[j] = columns[j]?.[i] ?? 0;
    live[i] = liveAt(model, row);
    const k = cellArea[i], a = k >= 0 ? actual.get(k) : undefined;
    if (a === undefined || !count[k]) continue;
    const shift = model.priceRule.reduce((t, { j, weight, spread }) => t + (weight * (row[j] - sum[j][k] / count[k])) / spread, 0);
    // The model was fitted on 동 averages, which vary much less than single cells: so at most ×1.4 or ÷1.4 either way.
    price[i] = a * Math.exp(Math.min(SPOT, Math.max(-SPOT, shift)));
  }
  return { live, price };
}
