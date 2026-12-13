// Korean place names in Latin letters, for the English view (Revised Romanization of Korean, the official one):
//   "압구정동" → "Apgujeong-dong", "노량진1동" → "Noryangjin 1-dong", "종로구" → "Jongno-gu".
// A syllable is split into its first sound, vowel and last sound, and the sounds that meet between two syllables
// change as they are spoken (신림 → Sillim, 왕십리 → Wangsimni). The unit at the end (동, 구, 가) stays as it is,
// after a hyphen.

const FIRST = ["g", "kk", "n", "d", "tt", "r", "m", "b", "pp", "s", "ss", "", "j", "jj", "ch", "k", "t", "p", "h"];
const VOWEL = ["a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o", "wa", "wae", "oe", "yo", "u", "wo", "we", "wi", "yu", "eu", "ui", "i"];
// The last sound as it is said at the end: k, n, t, l, m, p or ng (and "" for none). Index = Unicode's final order.
const LAST = ["", "k", "k", "k", "n", "n", "n", "t", "l", "k", "m", "l", "l", "l", "p", "l", "m", "p", "p", "t", "t", "ng", "t", "t", "k", "t", "p", "t"];
// The same last sound moved onto a following ㅇ (a vowel): 종암 → Jongam, 석아 → Seoga
const CARRY = ["", "g", "kk", "g", "n", "n", "n", "d", "r", "g", "m", "r", "r", "r", "p", "r", "m", "b", "b", "s", "ss", "ng", "j", "ch", "k", "t", "p", ""];

function word(text: string) {
  const parts: { first: number; vowel: number; last: number }[] = [];
  let out = "";
  for (const ch of text) {
    const c = ch.charCodeAt(0) - 0xac00;
    if (c < 0 || c > 11171) { flush(); out += ch; continue; }
    parts.push({ first: Math.floor(c / 588), vowel: Math.floor((c % 588) / 28), last: c % 28 });
  }
  flush();
  return out;

  function flush() {
    parts.forEach((p, k) => {
      const prev = parts[k - 1], next = parts[k + 1];
      // the first sound, as the last sound before it lets it be said
      let first = FIRST[p.first];
      if (prev) {
        const end = LAST[prev.last];
        if (p.first === 5) first = end === "l" || end === "n" ? "l" : end ? "n" : "r"; // ㄹ: 신림 Sillim, 종로 Jongno
        if (p.first === 11 && prev.last) first = CARRY[prev.last] === "ng" ? "" : CARRY[prev.last]; // ㅇ takes the sound before
      }
      // the last sound, as the next first sound lets it be said
      let last = LAST[p.last];
      if (next && p.last) {
        if (next.first === 11) last = CARRY[p.last] === "ng" ? "ng" : ""; // moved onto the vowel (or ng stays)
        else if (next.first === 2 || next.first === 6 || (next.first === 5 && last !== "l" && last !== "n")) // ㄴ, ㅁ, ㄹ after it
          last = { k: "ng", t: "n", p: "m" }[last] ?? last;
        else if (next.first === 5 && last === "n") last = "l"; // 신라 → Silla
      }
      out += first + VOWEL[p.vowel] + last;
    });
    parts.length = 0;
  }
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// One name: "압구정동" → "Apgujeong-dong", "종로1·2·3·4가동" → "Jongno 1.2.3.4-ga-dong", "강남구" → "Gangnam-gu"
export function romanize(name: string) {
  const m = name.match(/^(.*?)(제?)([0-9][0-9·.,]*)?(가)?(동|구|가)$/);
  if (!m || !m[1]) return capital(word(name));
  const [, base, , no, ga, unit] = m;
  return `${capital(word(base))}${no ? " " + no.replace(/[·,]/g, ".") : ""}${ga ? "-ga" : ""}-${word(unit)}`;
}

// "강남구 압구정동" → "강남구 압구정동 (Apgujeong-dong)": the Korean kept, the 동 in Latin letters beside it
export const withRoman = (full: string) => {
  const last = full.trim().split(/\s+/).pop() ?? "";
  return last ? `${full} (${romanize(last)})` : full;
};
