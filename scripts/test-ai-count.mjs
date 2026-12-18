import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
mkdirSync(".next/ai-test", { recursive: true });
// compile detect.ts + ai-count.ts together (zod resolved from the project)
execSync("npx tsc src/lib/ai-count.ts src/lib/detect.ts --outDir .next/ai-test --module esnext --target es2020 --moduleResolution bundler --skipLibCheck", { stdio: "inherit" });
writeFileSync(".next/ai-test/package.json", '{"type":"module"}');
let src = readFileSync(".next/ai-test/ai-count.js", "utf8").replace('from "./detect"', 'from "./detect.js"');
writeFileSync(".next/ai-test/ai-count.js", src);
const { AiReport, aiToBoxes } = await import(process.cwd() + "/.next/ai-test/ai-count.js");
const rep = AiReport.parse({ eggs: [
  { x: 0.2, y: 0.2, w: 0.1, h: 0.08, confidence: "high" }, { x: 0.201, y: 0.201, w: 0.1, h: 0.08, confidence: "medium" }, // same egg listed twice
  { x: 0.5, y: 0.5, w: 0.1, h: 0.08, confidence: "low" }, { x: 0.8, y: 0.8, w: 0.1, h: 0.08, confidence: "weird" },
  { x: 2, y: 0.5, w: 0.1, h: 0.08, confidence: "high" }, { x: 0.5, y: 0.5, w: 0.9, h: 0.9, confidence: "high" }, // off-photo centre, absurdly big box
] });
const b = aiToBoxes(rep);
assert.equal(b.length, 3, "duplicate, off-photo and absurd boxes removed");
assert.ok(b.every((x) => x.x1 >= 0 && x.x2 <= 1 && x.y1 >= 0 && x.y2 <= 1), "inside the photo");
assert.ok(b.find((x) => x.score === 0.9) && b.find((x) => x.score === 0.4) && b.find((x) => x.score === 0.6), "confidence mapped, unknown value defaults to medium");
console.log("AI COUNT MAPPING TESTS PASSED");
