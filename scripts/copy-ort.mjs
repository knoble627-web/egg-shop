// Copies the in-browser model runtime (ONNX Runtime Web) into /public/ort so the scanner has no CDN dependency.
import { mkdirSync, copyFileSync, existsSync } from "node:fs";
const src = "node_modules/onnxruntime-web/dist", dst = "public/ort";
const files = ["ort.min.js", "ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"];
if (!existsSync(src)) { console.warn("onnxruntime-web not installed; skipping copy"); process.exit(0); }
mkdirSync(dst, { recursive: true });
for (const f of files) copyFileSync(`${src}/${f}`, `${dst}/${f}`);
console.log("ONNX Runtime files copied to public/ort");
