"use client";
import { useEffect, useRef, useState } from "react";

export function CountUp({ value, kes = false, run = true }: { value: number; kes?: boolean; run?: boolean }) {
  const [v, setV] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    if (!run) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setV(value); return; }
    const t0 = performance.now(), a = from.current, dur = 1000; let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 4);
      setV(a + (value - a) * e);
      if (p < 1) raf = requestAnimationFrame(tick); else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, run]);
  const shown = kes ? new Intl.NumberFormat("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v) : Math.round(v).toLocaleString("en-KE");
  return <span>{kes && <span className="hero-cur">KES </span>}{shown}</span>;
}
