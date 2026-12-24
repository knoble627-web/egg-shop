"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { decode, letterbox, median, nms, type Box } from "@/lib/detect";

declare global { interface Window { ort?: any } }
type Product = { id: string; name: string; eggs_per_tray: number; qty: number };
type Manifest = { name: string; version: string; file: string; input: number; conf?: number; iou?: number; classIds?: number[] };
type Item = { id: number; kind: "det" | "manual"; cx: number; cy: number; box?: Box; removed: boolean };

const loadScript = (src: string) => new Promise<void>((res, rej) => {
  if (document.querySelector(`script[src="${src}"]`)) return res();
  const s = document.createElement("script"); s.src = src; s.onload = () => res(); s.onerror = () => rej(new Error("Could not load " + src)); document.head.appendChild(s);
});

export default function Scanner({ products, businessId, mode }: { products: Product[]; businessId: string; mode: "pos" | "count" }) {
  const router = useRouter();
  const video = useRef<HTMLVideoElement>(null), work = useRef<HTMLCanvasElement | null>(null), snap = useRef<HTMLCanvasElement>(null);
  const stream = useRef<MediaStream | null>(null), session = useRef<any>(null), manifest = useRef<Manifest | null>(null), busy = useRef(false), history = useRef<number[]>([]);
  const [model, setModel] = useState<"loading" | "ready" | "none" | "error">("loading");
  const [cam, setCam] = useState<"off" | "on" | "denied">("off");
  const [live, setLive] = useState<Box[]>([]), [liveN, setLiveN] = useState(0), [dim, setDim] = useState({ w: 1280, h: 720 });
  const [cloud, setCloud] = useState<{ on: boolean; model?: string; problem?: string }>({ on: false }), [engine, setEngine] = useState<"local" | "cloud" | "manual">("manual"), [counting, setCounting] = useState(false);
  const [frozen, setFrozen] = useState(false), [items, setItems] = useState<Item[]>([]), [hidden, setHidden] = useState(0);
  const [productId, setProductId] = useState(products[0]?.id ?? ""), [msg, setMsg] = useState(""), [saving, setSaving] = useState(false);
  const product = products.find((p) => p.id === productId);

  // ---- load the model (if one is installed) ----
  useEffect(() => {
    (async () => {
      try {
        const r = await fetch("/models/model.json", { cache: "no-store" });
        if (!r.ok) return setModel("none");
        const m: Manifest = await r.json(); manifest.current = m;
        await loadScript("/ort/ort.min.js");
        const ort = window.ort; ort.env.wasm.wasmPaths = "/ort/"; ort.env.wasm.numThreads = 1;
        session.current = await ort.InferenceSession.create(`/models/${m.file}`, { executionProviders: ["wasm"] });
        setModel("ready");
      } catch (e) { console.warn("Model failed to load", e); setModel("error"); }
    })();
    return () => stream.current?.getTracks().forEach((t) => t.stop());
  }, []);

  useEffect(() => { fetch("/api/count-eggs").then((r) => (r.ok ? r.json() : null)).then((d) => d && setCloud({ on: !!d.configured, model: d.model ?? undefined, problem: d.problem ?? undefined })).catch(() => {}); }, []);

  // Optional cloud counter: the photo is shrunk, sent to OUR server, which asks Roboflow. The key never reaches the browser.
  const cloudDetect = async (c: HTMLCanvasElement): Promise<Box[]> => {
    const k = Math.min(1, 1280 / Math.max(c.width, c.height)), t = document.createElement("canvas");
    t.width = Math.round(c.width * k); t.height = Math.round(c.height * k); t.getContext("2d")!.drawImage(c, 0, 0, t.width, t.height);
    const blob: Blob = await new Promise((res, rej) => t.toBlob((b) => (b ? res(b) : rej(new Error("could not prepare the photo"))), "image/jpeg", 0.85));
    const fd = new FormData(); fd.append("image", blob, "tray.jpg");
    const r = await fetch("/api/count-eggs", { method: "POST", body: fd }), d = await r.json();
    if (!r.ok) throw new Error(d.error ?? "request failed");
    const sx = c.width / d.width, sy = c.height / d.height;
    return (d.boxes as Box[]).map((b) => ({ x1: b.x1 * sx, y1: b.y1 * sy, x2: b.x2 * sx, y2: b.y2 * sy, score: b.score }));
  };

  const openCamera = async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } }, audio: false });
      stream.current = s; const v = video.current!; v.srcObject = s; await v.play();
      setDim({ w: v.videoWidth || 1280, h: v.videoHeight || 720 }); setCam("on");
    } catch { setCam("denied"); }
  };

  // ---- live detection loop ----
  const infer = useCallback(async (v: CanvasImageSource, w: number, h: number): Promise<Box[]> => {
    const m = manifest.current!, size = m.input || 640, ort = window.ort;
    const c = (work.current ??= document.createElement("canvas")); c.width = c.height = size;
    const ctx = c.getContext("2d", { willReadFrequently: true })!, lb = letterbox(w, h, size);
    ctx.fillStyle = "#727272"; ctx.fillRect(0, 0, size, size); ctx.drawImage(v, lb.padX, lb.padY, lb.nw, lb.nh);
    const px = ctx.getImageData(0, 0, size, size).data, plane = size * size, input = new Float32Array(3 * plane);
    for (let i = 0; i < plane; i++) { input[i] = px[i * 4] / 255; input[plane + i] = px[i * 4 + 1] / 255; input[2 * plane + i] = px[i * 4 + 2] / 255; }
    const out = await session.current.run({ [session.current.inputNames[0]]: new ort.Tensor("float32", input, [1, 3, size, size]) });
    const o = out[session.current.outputNames[0]];
    return nms(decode(o.data as Float32Array, o.dims as number[], m.conf ?? 0.35, lb, w, h, m.classIds), m.iou ?? 0.5);
  }, []);

  useEffect(() => {
    if (cam !== "on" || model !== "ready" || frozen) return;
    let stop = false;
    (async () => {
      while (!stop) {
        const v = video.current;
        if (v && v.readyState >= 2 && !busy.current) {
          busy.current = true;
          try {
            const b = await infer(v, v.videoWidth, v.videoHeight); setLive(b);
            history.current = [...history.current.slice(-4), b.length]; setLiveN(median(history.current));
          } catch (e) { console.warn(e); } finally { busy.current = false; }
        }
        await new Promise((r) => setTimeout(r, 220));
      }
    })();
    return () => { stop = true; };
  }, [cam, model, frozen, infer]);

  // ---- freeze a frame for review and correction ----
  const freeze = async () => {
    const v = video.current!, c = snap.current!; c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext("2d")!.drawImage(v, 0, 0); setDim({ w: c.width, h: c.height });
    let dets: Box[] = [], eng: "local" | "cloud" | "manual" = "manual", note = "";
    if (model === "ready") { try { dets = await infer(c, c.width, c.height); } catch { dets = live; } eng = "local"; }
    else if (cloud.on) {
      setCounting(true);
      try { dets = await cloudDetect(c); eng = "cloud"; } catch (e: any) { note = `Automatic counting failed (${e?.message ?? "error"}). Tap each egg to count them instead.`; }
      setCounting(false);
    }
    setEngine(eng);
    setItems(dets.map((b, i) => ({ id: i, kind: "det", cx: (b.x1 + b.x2) / 2, cy: (b.y1 + b.y2) / 2, box: b, removed: false })));
    setHidden(0); setFrozen(true); setMsg(note);
  };
  const retake = () => { setFrozen(false); setItems([]); setHidden(0); history.current = []; };
  const tapBackground = (e: React.MouseEvent<SVGRectElement>) => {
    const r = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
    const cx = ((e.clientX - r.left) / r.width) * dim.w, cy = ((e.clientY - r.top) / r.height) * dim.h;
    setItems((it) => [...it, { id: Date.now(), kind: "manual", cx, cy, removed: false }]);
  };
  const toggle = (id: number) => setItems((it) => it.flatMap((x) => (x.id !== id ? [x] : x.kind === "manual" ? [] : [{ ...x, removed: !x.removed }])));

  const active = items.filter((i) => !i.removed), detActive = active.filter((i) => i.kind === "det");
  const count = Math.max(0, active.length + hidden);
  const detected = items.filter((i) => i.kind === "det").length;
  const avgConf = detActive.length ? detActive.reduce((s, i) => s + i.box!.score, 0) / detActive.length : null;
  const lowConf = detActive.filter((i) => i.box!.score < 0.5).length;
  const poorVisibility = engine !== "manual" && frozen && (detActive.length === 0 || (avgConf ?? 1) < 0.5 || lowConf / Math.max(1, detActive.length) > 0.3);
  const r = Math.max(14, dim.w / 45);
  const trays = product ? Math.floor(count / product.eggs_per_tray) : 0, loose = product ? count % product.eggs_per_tray : 0;

  // Saves the photo and the boxes a person has just checked, so the owner can send them to train the counter.
  const saveSample = async (scanId: string | null) => {
    if (process.env.NEXT_PUBLIC_SAVE_TRAINING_SAMPLES === "0") return;
    const manual = active.filter((i) => i.kind === "manual").length;
    if (detActive.length === 0 || manual / Math.max(1, active.length) > 0.3) return; // hand-placed markers have guessed sizes: skip photos that rely on them
    const med = (xs: number[]) => [...xs].sort((p, q) => p - q)[Math.floor(xs.length / 2)];
    const mw = med(detActive.map((i) => i.box!.x2 - i.box!.x1)), mh = med(detActive.map((i) => i.box!.y2 - i.box!.y1));
    const c = snap.current!, k = Math.min(1, 1280 / Math.max(c.width, c.height)), t = document.createElement("canvas");
    t.width = Math.round(c.width * k); t.height = Math.round(c.height * k); t.getContext("2d")!.drawImage(c, 0, 0, t.width, t.height);
    const blob: Blob = await new Promise((res, rej) => t.toBlob((b) => (b ? res(b) : rej(new Error("encode failed"))), "image/jpeg", 0.88));
    const boxes = active.map((i) => (i.kind === "det" ? [i.box!.x1, i.box!.y1, i.box!.x2, i.box!.y2] : [i.cx - mw / 2, i.cy - mh / 2, i.cx + mw / 2, i.cy + mh / 2]).map((v) => Math.round(v * k)));
    const sb = createClient(), path = `${businessId}/scans/${crypto.randomUUID()}.jpg`;
    const up = await sb.storage.from("training-images").upload(path, blob, { contentType: "image/jpeg" });
    if (up.error) throw up.error;
    const { error } = await sb.rpc("record_training_sample", { p_business: businessId, p_scan: scanId, p_path: path, p_w: t.width, p_h: t.height, p_boxes: boxes, p_engine: engine });
    if (error) throw error;
  };

  const confirm = async () => {
    if (!product) return setMsg("Choose the egg type first.");
    setSaving(true); setMsg("");
    const sb = createClient();
    const { data: scanId, error } = await sb.rpc("record_scan", { p_business: businessId, p_purpose: mode === "pos" ? "pos" : "stock_count", p_product: product.id,
      p_detected: engine !== "manual" ? detected : null, p_corrected: count, p_model: engine === "local" ? `${manifest.current!.name}@${manifest.current!.version}` : engine === "cloud" ? `roboflow:${cloud.model ?? "model"}` : "manual", p_conf: avgConf, p_low: lowConf });
    if (error) { setSaving(false); return setMsg(error.message); }
    try { await saveSample(scanId); } catch (e) { console.warn("Could not save the training sample", e); } // never blocks the sale or the count
    if (mode === "pos") {
      const lines = [...(trays > 0 ? [{ product_id: product.id, unit: "tray", quantity: trays }] : []), ...(loose > 0 ? [{ product_id: product.id, unit: "loose", quantity: loose }] : [])];
      sessionStorage.setItem("pos_draft", JSON.stringify({ items: lines, scanIds: [scanId] })); router.push("/pos"); return;
    }
    const { error: e2 } = await sb.rpc("submit_stock_count", { p_business: businessId, p_product: product.id, p_counted: count, p_method: engine !== "manual" ? "camera" : "manual", p_scan: scanId, p_notes: null });
    setSaving(false);
    if (e2) return setMsg(e2.message);
    const diff = count - product.qty;
    setMsg(diff === 0 ? "Count matches the system. Nothing to adjust." : `Count submitted for approval: ${count} counted vs ${product.qty} in the system (${diff > 0 ? "+" : ""}${diff}). Stock has NOT been changed; a manager or owner must approve it.`);
    retake();
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="card text-sm">
        {model === "loading" && <span>Loading the egg detector…</span>}
        {model === "ready" && <span>🟢 Egg detector ready ({manifest.current?.name} v{manifest.current?.version}). Counts are suggestions: always check them.</span>}
        {model !== "ready" && model !== "loading" && cloud.on && <span>☁ <b>The trained egg counter is on.</b> After you tap Capture, the photo goes securely to our server and the counting service, then you check and correct the result. When you confirm, the photo and the boxes you checked may be saved privately to help teach the counter. Only the app developer can see them.</span>}
        {model === "none" && !cloud.on && <span>🟠 <b>No trained egg model is installed yet</b>, so automatic detection is off. You can still use the camera and <b>tap each egg</b> to count it.{cloud.problem ? <> <i>Cloud counter: {cloud.problem}.</i></> : null} Training instructions are in the project's <code>ml/</code> folder.</span>}
        {model === "error" && !cloud.on && <span>🔴 The egg detector failed to load, so manual tap-counting is used. Check the model files.</span>}
      </div>

      <div className="card space-y-3">
        <div><label className="label">Egg type</label><select className="input" value={productId} onChange={(e) => setProductId(e.target.value)}>{products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.qty} in system)</option>)}</select></div>

        <div className="relative overflow-hidden rounded-2xl bg-black" style={{ aspectRatio: `${dim.w} / ${dim.h}` }}>
          <video ref={video} playsInline muted autoPlay className="absolute inset-0 h-full w-full object-contain" style={{ visibility: frozen ? "hidden" : "visible" }} />
          <canvas ref={snap} className="absolute inset-0 h-full w-full object-contain" style={{ visibility: frozen ? "visible" : "hidden" }} />
          {cam !== "on" && <div className="absolute inset-0 grid place-items-center p-4 text-center text-sm text-stone-500">{cam === "denied" ? "Camera permission was denied. Allow camera access in your browser settings, then try again." : "Camera is off"}</div>}
          <svg viewBox={`0 0 ${dim.w} ${dim.h}`} className="absolute inset-0 h-full w-full" style={{ pointerEvents: frozen ? "auto" : "none" }}>
            {!frozen && live.map((b, i) => <rect key={i} x={b.x1} y={b.y1} width={b.x2 - b.x1} height={b.y2 - b.y1} rx={8} fill="none" strokeWidth={dim.w / 300} stroke={b.score < 0.5 ? "#f0b35a" : "#D0A988"} strokeDasharray={b.score < 0.5 ? "10 6" : undefined} />)}
            {frozen && <rect x={0} y={0} width={dim.w} height={dim.h} fill="transparent" onClick={tapBackground} />}
            {frozen && items.map((it) => it.kind === "det"
              ? <rect key={it.id} x={it.box!.x1} y={it.box!.y1} width={it.box!.x2 - it.box!.x1} height={it.box!.y2 - it.box!.y1} rx={8} fill={it.removed ? "rgba(239,68,68,.25)" : "rgba(208,169,136,.12)"} strokeWidth={dim.w / 260}
                  stroke={it.removed ? "#ef4444" : it.box!.score < 0.5 ? "#f0b35a" : "#D0A988"} strokeDasharray={it.removed || it.box!.score < 0.5 ? "10 6" : undefined} onClick={() => toggle(it.id)} style={{ cursor: "pointer" }} />
              : <circle key={it.id} cx={it.cx} cy={it.cy} r={r} fill="rgba(240,223,206,.25)" stroke="#F0DFCE" strokeWidth={dim.w / 260} onClick={() => toggle(it.id)} style={{ cursor: "pointer" }} />)}
          </svg>
          {!frozen && cam === "on" && model === "ready" && <div className="absolute left-3 top-3 rounded-full bg-black/60 px-3 py-1 text-sm font-semibold">{liveN} eggs</div>}
        </div>

        {cam !== "on" && <button className="btn w-full py-3" onClick={openCamera}>Open camera</button>}
        {cam === "on" && !frozen && <button className="btn w-full py-3" onClick={freeze} disabled={counting}>{counting ? "Counting eggs…" : model === "ready" || cloud.on ? "Capture and count" : "Capture, then tap each egg"}</button>}

        {frozen && (<div className="space-y-3">
          <p className="text-xs text-stone-500">Tap a box to remove a wrong detection (it turns red). Tap an empty spot to mark an egg the camera missed. Amber dashed boxes are uncertain.</p>
          {poorVisibility && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">⚠ The detector is not confident. Try another angle, better light, or fewer overlapping eggs, and check the count carefully.</p>}
          <div className="flex items-center justify-between rounded-xl bg-white/5 p-3"><div><div className="label !mb-0">Eggs counted</div><div className="text-3xl font-bold">{count}</div>
            <div className="text-xs text-stone-500">{engine !== "manual" ? `${detected} detected` : "manual"} · {items.filter((i) => i.kind === "manual").length} added · {items.filter((i) => i.removed).length} removed{hidden ? ` · ${hidden > 0 ? "+" : ""}${hidden} hidden` : ""}</div></div>
            <div className="text-right"><div className="label !mb-0">Hidden eggs (not visible)</div><div className="mt-1 flex items-center justify-end gap-2"><button className="btn-ghost px-3" onClick={() => setHidden((h) => h - 1)}>−</button><b className="w-8 text-center">{hidden}</b><button className="btn-ghost px-3" onClick={() => setHidden((h) => h + 1)}>+</button></div></div></div>
          {product && mode === "pos" && <p className="text-sm">Will add to the sale: <b>{trays} tray(s)</b>{loose > 0 ? <> + <b>{loose} loose egg(s)</b></> : null} of {product.name}. You still choose payment at the POS, and stock only changes when the sale is confirmed.</p>}
          {product && mode === "count" && <p className="text-sm">System shows <b>{product.qty}</b> eggs. Difference: <b>{count - product.qty > 0 ? "+" : ""}{count - product.qty}</b>. Submitting does <b>not</b> change stock; a manager or owner must approve it.</p>}
          <div className="grid grid-cols-2 gap-2"><button className="btn-ghost py-3" onClick={retake}>Rescan</button><button className="btn py-3" disabled={saving || (mode === "pos" && count === 0)} onClick={confirm}>{saving ? "Saving…" : mode === "pos" ? "Confirm count → POS" : "Submit count"}</button></div>
        </div>)}
        {msg && <p className="rounded-lg bg-white/5 p-3 text-sm">{msg}</p>}
      </div>
      <p className="px-1 text-xs text-stone-500">A single photo cannot count eggs hidden underneath other eggs or trays. Use the Hidden eggs control when you know some are out of view. Confirmed scans may be saved, with the boxes you checked, to help train the counter. They are private and only the app developer can see them.</p>
    </div>
  );
}
