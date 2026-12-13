"use client";

import { useRef } from "react";
import styles from "./page.module.css";

// The city switcher on the iPad: the cities on a drum that turns left and right, like the mode strip of a phone
// camera. The chosen city big in front, its neighbours smaller, dimmer and turned away on either side.
// Tap a neighbour or an arrow, or swipe across it.
export function CityPicker<T extends string>({ cities, value, onChange }: { cities: [T, string][]; value: T; onChange: (c: T) => void }) {
  const n = cities.length, at = Math.max(0, cities.findIndex(([c]) => c === value));
  const go = (step: number) => onChange(cities[(at + step + n) % n][0]);
  // Where each city sat last time: one that goes round the back (from far left to far right) jumps, it does not slide across
  const was = useRef(new Map<T, number>());
  const swipe = useRef<{ x: number; done: boolean } | null>(null);
  return (
    <div className={styles.cityPicker}
      onPointerDown={(e) => { swipe.current = { x: e.clientX, done: false }; }}
      onPointerUp={(e) => {
        const s = swipe.current;
        if (s && Math.abs(e.clientX - s.x) > 40) { s.done = true; go(e.clientX < s.x ? 1 : -1); }
      }}>
      <button className={styles.cityArrow} onClick={() => go(-1)} aria-label="이전 도시">‹</button>
      <div className={styles.cityDrum}>
        {cities.map(([c, label], k) => {
          let o = k - at;
          if (o > n / 2) o -= n;
          if (o < -n / 2) o += n;
          const jump = Math.abs(o - (was.current.get(c) ?? o)) > 1;
          was.current.set(c, o);
          return (
            <button key={c} className={styles.cityName} aria-current={o === 0}
              style={{
                transform: `translateX(${o * 120}%) translateZ(${-Math.abs(o) * 60}px) rotateY(${-o * 50}deg) scale(${o ? 0.6 : 1})`,
                opacity: Math.abs(o) > 1 ? 0 : o ? 0.4 : 1,
                transition: jump ? "none" : undefined,
              }}
              onClick={() => { if (!swipe.current?.done && o) go(o); }}>
              {label}
            </button>
          );
        })}
      </div>
      <button className={styles.cityArrow} onClick={() => go(1)} aria-label="다음 도시">›</button>
    </div>
  );
}
