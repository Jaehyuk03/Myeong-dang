"use client";

import { useEffect, useState } from "react";

// Where the screen's picture sits on the wall and how tall it is (SCREEN_FRAME in CityMap.tsx), set on site from
// the screen laptop's keyboard and kept on that laptop:
//   ↑ ↓          move it up or down, 1 vh (a hundredth of the window's height); with Shift, 0.2 vh
//   ⌘ ↑ ⌘ ↓      make it taller or shorter, 5 % of the 1920 × 602 shape; with Shift, 1 %   (Ctrl on Windows)
// The projector also lights the floor, so the picture must end where the wall ends.
const DOWN = 20; // vh from the top of the window
const STRETCH = 1.15; // a little taller than 1920 × 602
const KEY = "myeongdang-screen-place";

type Place = { down: number; stretch: number };
const round = (x: number, to: number) => Math.round(x / to) * to;

export function ScreenPlace() {
  const [place, setPlace] = useState<Place | null>(null);
  const [shown, setShown] = useState(false); // the numbers show for a moment after a key

  useEffect(() => {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Place | null;
    const before = localStorage.getItem("myeongdang-screen-vh"); // the place kept before the height could be set
    setPlace({ down: saved?.down ?? (before ? Number(before) : DOWN), stretch: saved?.stretch ?? STRETCH });
  }, []);
  useEffect(() => {
    if (!place) return;
    document.documentElement.style.setProperty("--frame-top", `${place.down}vh`);
    document.documentElement.style.setProperty("--frame-stretch", String(place.stretch));
    localStorage.setItem(KEY, JSON.stringify(place));
  }, [place]);
  useEffect(() => {
    let timer = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      e.preventDefault();
      const up = e.key === "ArrowUp" ? 1 : -1;
      setPlace((p) => {
        const now = p ?? { down: DOWN, stretch: STRETCH };
        if (e.metaKey || e.ctrlKey) return { ...now, stretch: Math.max(0.5, round(now.stretch + up * (e.shiftKey ? 0.01 : 0.05), 0.01)) };
        return { ...now, down: Math.max(0, round(now.down - up * (e.shiftKey ? 0.2 : 1), 0.1)) };
      });
      setShown(true);
      clearTimeout(timer);
      timer = window.setTimeout(() => setShown(false), 1500);
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); clearTimeout(timer); };
  }, []);

  return shown && place ? (
    <p style={{ position: "fixed", left: 12, top: 12, zIndex: 50, margin: 0, padding: "4px 10px", borderRadius: 999, background: "rgba(10, 12, 16, 0.85)", color: "white", fontSize: 13 }}>
      화면 위치 ↓ {place.down}vh · 높이 ×{place.stretch.toFixed(2)}
    </p>
  ) : null;
}
