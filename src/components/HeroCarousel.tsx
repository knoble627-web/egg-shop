"use client";
import { useEffect, useRef, useState } from "react";
import { CountUp } from "./CountUp";

type Slide = { label: string; value: number; kes?: boolean; sub?: string };

export function HeroCarousel({ slides }: { slides: Slide[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  const paused = useRef(false);
  const go = (n: number) => { const el = ref.current; if (el) el.scrollTo({ left: n * el.clientWidth, behavior: "smooth" }); };
  useEffect(() => {
    const id = setInterval(() => { if (!paused.current && slides.length > 1) go((i + 1) % slides.length); }, 6500);
    return () => clearInterval(id);
  }, [i, slides.length]);
  return (
    <div className="hero" onPointerDown={() => (paused.current = true)} onMouseEnter={() => (paused.current = true)} onMouseLeave={() => (paused.current = false)}>
      <div ref={ref} className="hero-track" onScroll={(e) => { const el = e.currentTarget; setI(Math.round(el.scrollLeft / el.clientWidth)); }}>
        {slides.map((s, k) => (
          <div key={k} className="hero-slide">
            <div className="hero-label">{s.label}</div>
            <div className="hero-value"><CountUp value={s.value} kes={s.kes} run={k === i} /></div>
            {s.sub && <div className="hero-sub">{s.sub}</div>}
          </div>))}
      </div>
      <div className="dots">{slides.map((_, k) => <button key={k} aria-label={`Slide ${k + 1}`} className={`dot ${k === i ? "on" : ""}`} onClick={() => go(k)} />)}</div>
    </div>
  );
}
