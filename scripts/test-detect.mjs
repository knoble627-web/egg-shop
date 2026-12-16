// Unit test for src/lib/detect.ts using the TypeScript compiler (no browser needed)
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
mkdirSync("/tmp/detect-test", { recursive: true });
execSync("npx tsc src/lib/detect.ts --outDir /tmp/detect-test --module esnext --target es2020 --skipLibCheck", { stdio: "inherit" });
writeFileSync("/tmp/detect-test/package.json", '{"type":"module"}');
const { letterbox, decode, nms, median } = await import("/tmp/detect-test/detect.js");

// 1280x720 frame into a 640 model: scale .5, vertical padding (640-360)/2 = 140
const lb = letterbox(1280, 720, 640);
assert.equal(lb.r, 0.5); assert.equal(lb.padX, 0); assert.equal(lb.padY, 140);
// three eggs + one duplicate of egg 1 + one weak detection. channels-first [1, 5, N]
const eggs = [[100, 200, 40, 50, 0.9], [300, 300, 40, 50, 0.8], [500, 400, 40, 50, 0.6], [102, 201, 40, 50, 0.7], [250, 250, 40, 50, 0.1], [450, 150, 40, 50, 0.05]];
const N = eggs.length, out = new Float32Array(5 * N);
eggs.forEach((e, i) => e.forEach((v, c) => (out[c * N + i] = v)));
const kept = nms(decode(out, [1, 5, N], 0.25, lb, 1280, 720), 0.5);
assert.equal(kept.length, 3, "3 eggs after NMS and threshold");
// egg 1: centre (100,200) in model px -> x = 200, y = (200-140)/.5 = 120 in the camera frame
const e1 = kept.find((b) => Math.abs((b.x1 + b.x2) / 2 - 200) < 1);
assert.ok(e1 && Math.abs((e1.y1 + e1.y2) / 2 - 120) < 1 && Math.abs(e1.x2 - e1.x1 - 80) < 1, "coordinates map back to the camera frame");
// channels-last layout [1, N, 5] gives the same answer
const outT = new Float32Array(5 * N); eggs.forEach((e, i) => e.forEach((v, c) => (outT[i * 5 + c] = v)));
assert.equal(nms(decode(outT, [1, N, 5], 0.25, lb, 1280, 720), 0.5).length, 3, "channels-last layout");
// multi-class model, class filter
const mc = new Float32Array(6 * 8); [[100, 100, 40, 40, 0.9, 0.1], [300, 300, 40, 40, 0.1, 0.8]].forEach((e, i) => e.forEach((v, c) => (mc[c * 8 + i] = v)));
assert.equal(decode(mc, [1, 6, 8], 0.25, lb, 1280, 720, [1]).length, 1, "class filter");
assert.equal(median([5, 3, 4, 9, 4]), 4);
console.log("DETECTION MATHS TESTS PASSED");
