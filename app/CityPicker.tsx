"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./page.module.css";

// The city switcher on the iPad, like a carousel of dishes: the city names stand in a straight row that follows
// the finger. The chosen one big and sharp in the middle; the neighbours smaller, dimmer and blurred, as if behind it.
// Under it a line about the city that blurs out and blurs back in when the city changes.
// Swipe across it, tap a neighbour, or tap an arrow. Tap the chosen name (or the line under it) for a list of
// every city, and pick one there.
const STEP = 120; // px of finger travel from one city to the next
const GAP = 110; // px between two city names in the row

export function CityPicker<T extends string>({ cities, value, onChange }: { cities: [T, string, string][]; value: T; onChange: (c: T) => void }) {
  const n = cities.length, at = Math.max(0, cities.findIndex(([c]) => c === value));
  const go = (step: number) => onChange(cities[(at + step + n) % n][0]);
  const [listOpen, setListOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  // A tap anywhere else closes the list
  useEffect(() => {
    if (!listOpen) return;
    const away = (e: PointerEvent) => { if (!pickerRef.current?.contains(e.target as Node)) setListOpen(false); };
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [listOpen]);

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
    <div className={styles.cityPicker} ref={pickerRef}>
      <button className={styles.cityArrow} onClick={() => go(-1)} aria-label="이전 도시">‹</button>
      <div className={styles.cityWheel} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        {cities.map(([c, label], k) => {
          let o = k - at;
          if (o > n / 2) o -= n;
          if (o < -n / 2) o += n;
          const jump = Math.abs(o - (was.current.get(c) ?? o)) > 1;
          was.current.set(c, o);
          const p = o + drag / STEP, far = Math.min(1.5, Math.abs(p)); // p: place on the wheel, 0 = the middle
          return (
            <button key={c} className={styles.cityName} aria-current={o === 0}
              style={{
                transform: `translateX(${p * GAP}px) scale(${1 - 0.4 * Math.min(1, far)})`,
                zIndex: o === 0 ? 1 : 0,
                filter: `blur(${Math.min(1, far) * 1.8}px)`,
                opacity: far > 1.4 ? 0 : 1 - 0.6 * Math.min(1, far),
                transition: jump || dragging ? "none" : undefined,
              }}
              aria-expanded={o === 0 ? listOpen : undefined}
              onClick={() => { if (finger.current?.moved) return; if (o) go(o); else setListOpen(!listOpen); }}>
              {label}
            </button>
          );
        })}
      </div>
      <button className={styles.cityArrow} onClick={() => go(1)} aria-label="다음 도시">›</button>
      <p className={styles.cityLine} data-leaving={line.leaving || undefined} key={line.key} onClick={() => setListOpen(!listOpen)}>
        {shownLine} <span className={styles.cityCaret} data-open={listOpen || undefined}>▾</span>
      </p>
      {listOpen && (
        <div className={styles.cityList}>
          {cities.map(([c, label, about]) => (
            <button key={c} aria-current={c === value} onClick={() => { onChange(c); setListOpen(false); }}>
              <b>{label}</b>
              <small>{about}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
