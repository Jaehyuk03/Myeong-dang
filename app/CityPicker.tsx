"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./page.module.css";

// The city switcher on the iPad, like a carousel of dishes on a wheel: the city names stand on an arc that follows
// the finger. The chosen one big and sharp in the middle; the neighbours lower, smaller and blurred, cut by the edges.
// Under it a line about the city that blurs out and blurs back in when the city changes.
// Swipe across it, tap a neighbour, or tap an arrow.
const STEP = 120; // px of finger travel from one city to the next
const TURN = 0.55; // radians round the wheel from one city to the next
const RADIUS = 200; // px, the wheel's radius

export function CityPicker<T extends string>({ cities, value, onChange }: { cities: [T, string, string][]; value: T; onChange: (c: T) => void }) {
  const n = cities.length, at = Math.max(0, cities.findIndex(([c]) => c === value));
  const go = (step: number) => onChange(cities[(at + step + n) % n][0]);

  // The finger: how far it has dragged the wheel (px), and whether it moved enough not to count as a tap
  const [drag, setDrag] = useState(0);
  const finger = useRef<{ x: number; moved: boolean } | null>(null);
  const down = (e: React.PointerEvent) => { finger.current = { x: e.clientX, moved: false }; };
  const move = (e: React.PointerEvent) => {
    const f = finger.current;
    if (!f) return;
    const dx = e.clientX - f.x;
    if (!f.moved && Math.abs(dx) > 6) {
      f.moved = true;
      // Only a drag keeps the finger (so a plain tap still reaches the name under it)
      try { (e.currentTarget as Element).setPointerCapture(e.pointerId); } catch {}
    }
    if (f.moved) setDrag(dx);
  };
  const up = () => {
    const f = finger.current;
    finger.current = null;
    if (f?.moved && Math.abs(drag) > STEP * 0.3) go(drag < 0 ? 1 : -1);
    setDrag(0);
  };

  // The line under the name: blurs out (old city), then blurs in (new city)
  const [line, setLine] = useState({ key: value, leaving: false });
  useEffect(() => {
    if (value === line.key) return;
    setLine((l) => ({ ...l, leaving: true }));
    const t = setTimeout(() => setLine({ key: value, leaving: false }), 170);
    return () => clearTimeout(t);
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownLine = cities.find(([c]) => c === line.key)?.[2] ?? "";

  // Where each city sat last time: one that goes round the back (far left to far right) jumps, it does not fly across
  const was = useRef(new Map<T, number>());
  const dragging = !!finger.current?.moved;
  return (
    <div className={styles.cityPicker}>
      <button className={styles.cityArrow} onClick={() => go(-1)} aria-label="이전 도시">‹</button>
      <div className={styles.cityWheel} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        {cities.map(([c, label], k) => {
          let o = k - at;
          if (o > n / 2) o -= n;
          if (o < -n / 2) o += n;
          const jump = Math.abs(o - (was.current.get(c) ?? o)) > 1;
          was.current.set(c, o);
          const p = o + drag / STEP, far = Math.min(1.5, Math.abs(p)); // p: place on the wheel, 0 = the middle
          const a = p * TURN;
          return (
            <button key={c} className={styles.cityName} aria-current={o === 0}
              style={{
                transform: `translate(${Math.sin(a) * RADIUS}px, ${(1 - Math.cos(a)) * RADIUS}px) rotate(${a}rad) scale(${1 - 0.35 * Math.min(1, far)})`,
                filter: `blur(${Math.min(1, far) * 1.6}px)`,
                opacity: far > 1.4 ? 0 : 1 - 0.5 * Math.min(1, far),
                transition: jump || dragging ? "none" : undefined,
              }}
              onClick={() => { if (!finger.current?.moved && o) go(o); }}>
              {label}
            </button>
          );
        })}
      </div>
      <button className={styles.cityArrow} onClick={() => go(1)} aria-label="다음 도시">›</button>
      <p className={styles.cityLine} data-leaving={line.leaving || undefined} key={line.key}>{shownLine}</p>
    </div>
  );
}
