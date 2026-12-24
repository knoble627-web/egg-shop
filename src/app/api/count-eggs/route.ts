import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { toBoxes, type RfPrediction } from "@/lib/roboflow";

export const runtime = "nodejs";
export const maxDuration = 30;
export const dynamic = "force-dynamic";

// The egg counter: sends a captured photo to YOUR trained Roboflow model. The key stays on the server.
// The model id is saved in the app (Teach the counter page) and falls back to ROBOFLOW_MODEL_ID. Env: ROBOFLOW_API_KEY, optional ROBOFLOW_CONFIDENCE, ROBOFLOW_OVERLAP, ROBOFLOW_CLASSES
const MAX_BYTES = 5 * 1024 * 1024;
const MODEL_RE = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const clean = (v: string | undefined) => (v ?? "").trim().replace(/^["']|["']$/g, "").trim();
const recent = new Map<string, number[]>(); // best-effort throttle per user

async function staff() {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return null;
  const { data: m } = await sb.from("business_members").select("business_id").eq("user_id", user.id).eq("active", true).order("business_id").limit(1).maybeSingle();
  if (!m) return null;
  const { data: s } = await sb.from("counter_settings").select("model_id").eq("business_id", m.business_id).maybeSingle();
  return { uid: user.id, model: clean(s?.model_id) || clean(process.env.ROBOFLOW_MODEL_ID), key: clean(process.env.ROBOFLOW_API_KEY) };
}

export async function GET() {
  const c = await staff();
  if (!c) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const ok = !!c.key && MODEL_RE.test(c.model);
  const problem = ok ? null : !c.key && !c.model ? "ROBOFLOW_API_KEY and a model id are both missing" : !c.key ? "ROBOFLOW_API_KEY is missing on the server" : !c.model ? "no model id is set (set one on the Teach the counter page)" : "the model id has an unexpected format";
  return NextResponse.json({ configured: ok, model: ok ? c.model : null, problem });
}

export async function POST(req: NextRequest) {
  const c = await staff();
  if (!c) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!c.key || !MODEL_RE.test(c.model)) return NextResponse.json({ error: "The egg counter is not set up on the server." }, { status: 503 });

  const now = Date.now(), hits = (recent.get(c.uid) ?? []).filter((t) => now - t < 10 * 60_000);
  if (hits.length >= 40) return NextResponse.json({ error: "Too many scans in a short time. Wait a few minutes." }, { status: 429 });
  recent.set(c.uid, [...hits, now]);

  let file: File | null = null;
  try { const f = (await req.formData()).get("image"); file = f instanceof File ? f : null; } catch { /* handled below */ }
  if (!file || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) return NextResponse.json({ error: "Send a JPEG, PNG or WebP image." }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "Image is too large." }, { status: 413 });

  const body = Buffer.from(await file.arrayBuffer()).toString("base64");
  const qs = new URLSearchParams({ confidence: process.env.ROBOFLOW_CONFIDENCE ?? "0.4", overlap: process.env.ROBOFLOW_OVERLAP ?? "0.5", format: "json", disable_active_learning: "true" });
  let res: Response;
  try {
    res = await fetch(`https://serverless.roboflow.com/${c.model}?${qs}`, { method: "POST", headers: { Authorization: `Bearer ${c.key}`, "Content-Type": "application/x-www-form-urlencoded" }, body, signal: AbortSignal.timeout(25_000) });
  } catch { return NextResponse.json({ error: "The egg counter did not respond in time." }, { status: 504 }); }
  if (!res.ok) {
    const msg = res.status === 401 || res.status === 403 ? "The Roboflow key was rejected." : res.status === 404 ? "The Roboflow model was not found. Check the model id on the Teach the counter page." : res.status === 429 ? "Roboflow is rate-limiting requests." : `The egg counter returned an error (${res.status}).`;
    return NextResponse.json({ error: msg }, { status: 502 });
  }
  const data = await res.json();
  const img = Array.isArray(data.image) ? data.image[0] : data.image;
  if (!img?.width || !img?.height) return NextResponse.json({ error: "Unexpected response from the egg counter." }, { status: 502 });
  const boxes = toBoxes((data.predictions ?? []) as RfPrediction[], process.env.ROBOFLOW_CLASSES?.split(","));
  return NextResponse.json({ boxes, count: boxes.length, width: img.width, height: img.height, model: c.model });
}
