import { useEffect, useRef, useState, type RefObject } from "react";

let cached: boolean | null = null;
/** True when the browser can create a WebGL context (cached). Everything works without it. */
export function hasWebGL(): boolean {
  if (cached !== null) return cached;
  try {
    const c = document.createElement("canvas");
    cached = !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch { cached = false; }
  return cached;
}

/** Render a 3D scene only while it is on screen and the tab is visible. */
export function useActive<T extends Element>(): [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [onScreen, setOnScreen] = useState(true);
  const [visible, setVisible] = useState(document.visibilityState === "visible");
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setOnScreen(e.isIntersecting), { rootMargin: "80px" });
    io.observe(el);
    const vis = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", vis);
    return () => { io.disconnect(); document.removeEventListener("visibilitychange", vis); };
  }, []);
  return [ref, onScreen && visible];
}

/** Low-power hint: few cores or reduced data → fewer particles. */
export const lowPower = () => (navigator.hardwareConcurrency ?? 8) <= 4;

/** Re-read theme colours when the theme changes. */
export function useThemeVersion() {
  const [v, setV] = useState(0);
  useEffect(() => {
    const h = () => setV((x) => x + 1);
    window.addEventListener("ss:theme", h);
    return () => window.removeEventListener("ss:theme", h);
  }, []);
  return v;
}

/** True while the dark theme is active (follows the "ss:theme" event). */
export function useDark() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  useEffect(() => {
    const h = () => setDark(document.documentElement.classList.contains("dark"));
    window.addEventListener("ss:theme", h);
    return () => window.removeEventListener("ss:theme", h);
  }, []);
  return dark;
}
