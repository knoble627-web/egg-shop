// Pure maths for YOLO (v8 / 11) detection: letterbox, decode, non-max suppression. No browser APIs, so it is unit-testable.
export type Box = { x1: number; y1: number; x2: number; y2: number; score: number };
export type Letterbox = { r: number; padX: number; padY: number; nw: number; nh: number; size: number };

export function letterbox(w: number, h: number, size: number): Letterbox {
  const r = Math.min(size / w, size / h);
  const nw = Math.round(w * r), nh = Math.round(h * r);
  return { r, nw, nh, padX: Math.floor((size - nw) / 2), padY: Math.floor((size - nh) / 2), size };
}

/** out: raw model output. dims: [1, 4+nc, N] (standard Ultralytics export) or [1, N, 4+nc]. Boxes are cx,cy,w,h in model-input pixels. */
export function decode(out: ArrayLike<number>, dims: number[], conf: number, lb: Letterbox, srcW: number, srcH: number, classIds?: number[]): Box[] {
  const [, a, b] = dims;
  const channelsFirst = a < b;
  const C = channelsFirst ? a : b, N = channelsFirst ? b : a;
  const nc = C - 4;
  const at = (i: number, c: number) => (channelsFirst ? out[c * N + i] : out[i * C + c]);
  const boxes: Box[] = [];
  for (let i = 0; i < N; i++) {
    let best = 0;
    for (let c = 0; c < nc; c++) { if (classIds && !classIds.includes(c)) continue; const s = at(i, 4 + c); if (s > best) best = s; }
    if (best < conf) continue;
    const cx = at(i, 0), cy = at(i, 1), w = at(i, 2), h = at(i, 3);
    const clamp = (v: number, m: number) => Math.max(0, Math.min(m, v));
    boxes.push({
      x1: clamp((cx - w / 2 - lb.padX) / lb.r, srcW), y1: clamp((cy - h / 2 - lb.padY) / lb.r, srcH),
      x2: clamp((cx + w / 2 - lb.padX) / lb.r, srcW), y2: clamp((cy + h / 2 - lb.padY) / lb.r, srcH), score: best,
    });
  }
  return boxes;
}

const iou = (p: Box, q: Box) => {
  const w = Math.max(0, Math.min(p.x2, q.x2) - Math.max(p.x1, q.x1)), h = Math.max(0, Math.min(p.y2, q.y2) - Math.max(p.y1, q.y1));
  const inter = w * h, u = (p.x2 - p.x1) * (p.y2 - p.y1) + (q.x2 - q.x1) * (q.y2 - q.y1) - inter;
  return u <= 0 ? 0 : inter / u;
};

export function nms(boxes: Box[], iouThr: number): Box[] {
  const sorted = [...boxes].sort((p, q) => q.score - p.score), keep: Box[] = [];
  for (const b of sorted) if (keep.every((k) => iou(k, b) < iouThr)) keep.push(b);
  return keep;
}

export const median = (xs: number[]) => { const s = [...xs].sort((p, q) => p - q); return s.length ? s[Math.floor(s.length / 2)] : 0; };
