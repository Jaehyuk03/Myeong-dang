"use client";

import { useEffect, useState } from "react";

// How far down the window the screen's picture sits (SCREEN_FRAME in CityMap.tsx), as a share of the window's
// height (vh), so it lands in the same place whatever the window's size. The projector also lights the floor, so
// the picture must end where the wall ends. On site, the ↑ and ↓ keys on the screen laptop move it 1 vh
// (Shift: 0.2 vh), and it is kept on that laptop.
const DOWN = 20;
const KEY = "myeongdang-screen-vh";

export function ScreenPlace() {
  const [down, setDown] = useState<number | null>(null);
  const [shown, setShown] = useState(false); // the number shows for a moment after a key

  useEffect(() => { setDown(Number(localStorage.getItem(KEY) ?? DOWN)); }, []);
  useEffect(() => {
    if (down == null) return;
    document.documentElement.style.setProperty("--frame-top", `${down}vh`);
    localStorage.setItem(KEY, String(down));
  }, [down]);
  useEffect(() => {
    let timer = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      const step = (e.shiftKey ? 0.2 : 1) * (e.key === "ArrowDown" ? 1 : -1);
      setDown((d) => Math.max(0, Math.round(((d ?? DOWN) + step) * 10) / 10));
      setShown(true);
      clearTimeout(timer);
      timer = window.setTimeout(() => setShown(false), 1500);
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); clearTimeout(timer); };
  }, []);

  return shown ? (
    <p style={{ position: "fixed", left: 12, top: 12, zIndex: 50, margin: 0, padding: "4px 10px", borderRadius: 999, background: "rgba(10, 12, 16, 0.85)", color: "white", fontSize: 13 }}>
      화면 위치 ↓ {down}vh
    </p>
  ) : null;
}
