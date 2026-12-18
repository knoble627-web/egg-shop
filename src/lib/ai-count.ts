import { z } from "zod";
import { nms, type Box } from "./detect";

// What Claude reports for each egg: centre x,y and size w,h as fractions of the photo (0..1), plus how sure it is.
const Egg = z.object({ x: z.coerce.number(), y: z.coerce.number(), w: z.coerce.number(), h: z.coerce.number(), confidence: z.enum(["high", "medium", "low"]).catch("medium") });
export const AiReport = z.object({ eggs: z.array(Egg), notes: z.string().optional().catch(undefined) });
const SCORE = { high: 0.9, medium: 0.6, low: 0.4 } as const;

/** Normalised (0..1) corner boxes. Drops nonsense boxes and removes duplicates of the same egg. */
export function aiToBoxes(report: z.infer<typeof AiReport>): Box[] {
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  const boxes: Box[] = report.eggs
    .filter((e) => [e.x, e.y, e.w, e.h].every(Number.isFinite) && e.w > 0.01 && e.h > 0.01 && e.w < 0.6 && e.h < 0.6 && e.x >= 0 && e.x <= 1 && e.y >= 0 && e.y <= 1)
    .map((e) => ({ x1: clamp(e.x - e.w / 2), y1: clamp(e.y - e.h / 2), x2: clamp(e.x + e.w / 2), y2: clamp(e.y + e.h / 2), score: SCORE[e.confidence] }));
  return nms(boxes, 0.5);
}

export const TOOL = {
  name: "report_eggs",
  description: "Report every individual egg that is visibly present in the photo.",
  input_schema: {
    type: "object",
    properties: {
      eggs: { type: "array", items: { type: "object", properties: {
        x: { type: "number", description: "horizontal centre of the egg, 0 (left edge) to 1 (right edge)" },
        y: { type: "number", description: "vertical centre of the egg, 0 (top edge) to 1 (bottom edge)" },
        w: { type: "number", description: "egg width as a fraction of the photo width" },
        h: { type: "number", description: "egg height as a fraction of the photo height" },
        confidence: { type: "string", enum: ["high", "medium", "low"] } }, required: ["x", "y", "w", "h", "confidence"] } },
      notes: { type: "string", description: "anything that makes the count uncertain (glare, overlap, stacked trays, hidden eggs)" },
    },
    required: ["eggs"],
  },
} as const;

export const PROMPT = `This is a photo taken in an egg shop in Kenya. Count the eggs and report each one with the report_eggs tool.
Rules:
- Report ONLY real eggs that are visibly present. Empty tray pockets, tray holes, round bumps or pegs on the tray, shadows, and the table are NOT eggs.
- Eggs may be white, cream, pink, light or dark brown, speckled, on plastic trays (red, teal) or cardboard trays.
- If trays are stacked, count only eggs sitting in the top tray unless an egg in a lower tray is clearly and fully visible. Do not guess hidden eggs.
- An egg cut off by the photo edge counts only if more than half of it is visible.
- Give each egg its own entry with its centre and size. Never list the same egg twice. Check the total once more before answering.
- Mark confidence "low" for eggs you are unsure about (glare, overlap, partly hidden).
- Use the notes field to say anything that could make the count wrong.`;
