// Converts a Roboflow object-detection response (x,y = box CENTRE; width,height) into corner boxes the scanner understands.
export type RfPrediction = { x: number; y: number; width: number; height: number; confidence: number; class?: string };
export type OutBox = { x1: number; y1: number; x2: number; y2: number; score: number };

export function toBoxes(preds: RfPrediction[], classes?: string[]): OutBox[] {
  const want = classes?.length ? classes.map((c) => c.trim().toLowerCase()) : null;
  return preds
    .filter((p) => [p.x, p.y, p.width, p.height, p.confidence].every((v) => typeof v === "number" && Number.isFinite(v)))
    .filter((p) => !want || want.includes(String(p.class ?? "").toLowerCase()))
    .map((p) => ({ x1: p.x - p.width / 2, y1: p.y - p.height / 2, x2: p.x + p.width / 2, y2: p.y + p.height / 2, score: p.confidence }));
}
