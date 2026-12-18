import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { toBoxes, type RfPrediction } from "@/lib/roboflow";

export const runtime = "nodejs";
export const maxDuration = 30;
export const dynamic = "force-dynamic";

// Optional CLOUD egg counter. The Roboflow key stays on the server; the browser only ever talks to this route.
// Env: ROBOFLOW_API_KEY, ROBOFLOW_MODEL_ID ("project/version"), optional ROBOFLOW_CONFIDENCE (0.4), ROBOFLOW_OVERLAP (0.5), ROBOFLOW_CLASSES ("egg")
const MAX_BYTES = 5 * 1024 * 1024;
const recent = new Map<string, number[]>(); // best-effort throttle per user (resets when the server instance restarts)

async function staffId() {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return null;
  const { data: m } = await sb.from("business_members").select("business_id").eq("user_id", user.id).eq("active", true).limit(1).maybeSingle();
  return m ? user.id : null;
}
// Roboflow accepts "project/version" (e.g. egg-detection-nsg7k/3) or "workspace/model-id" (newer models). Letters, digits . _ - only, so nothing else can reach the URL.
const MODEL_RE = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
// Trim spaces and stray quote marks that pasted/imported values sometimes carry
const clean = (v: string | undefined) => (v ?? "").trim().replace(/^["']|["']$/g, "").trim();
const settings = () => ({ key: clean(process.env.ROBOFLOW_API_KEY), model: clean(process.env.ROBOFLOW_MODEL_ID) });

export async function GET() {
  if (!(await staffId())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { key, model } = settings();
  const ok = !!key && MODEL_RE.test(model);
  const problem = ok ? null : !key && !model ? "ROBOFLOW_API_KEY and ROBOFLOW_MODEL_ID are both missing on the server" : !key ? "ROBOFLOW_API_KEY is missing on the server" : !model ? "ROBOFLOW_MODEL_ID is missing on the server" : "ROBOFLOW_MODEL_ID has an unexpected format";
  const ai = !!clean(process.env.ANTHROPIC_API_KEY);
  const pref = clean(process.env.COUNTER_ENGINE).toLowerCase();
  return NextResponse.json({ configured: ok, model: ok ? model : null, problem, ai, preferred: pref === "roboflow" && ok ? "roboflow" : ai ? "claude" : "roboflow" });
}

export async function POST(req: NextRequest) {
  const uid = await staffId();
  if (!uid) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { key, model } = settings();
  if (!key || !MODEL_RE.test(model)) return NextResponse.json({ error: "The cloud egg counter is not set up on the server." }, { status: 503 });

  const now = Date.now(), hits = (recent.get(uid) ?? []).filter((t) => now - t < 10 * 60_000);
  if (hits.length >= 40) return NextResponse.json({ error: "Too many scans in a short time. Wait a few minutes." }, { status: 429 });
  recent.set(uid, [...hits, now]);

  let file: File | null = null;
  try { const f = (await req.formData()).get("image"); file = f instanceof File ? f : null; } catch { /* handled below */ }
  if (!file || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) return NextResponse.json({ error: "Send a JPEG, PNG or WebP image." }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "Image is too large." }, { status: 413 });

  const body = Buffer.from(await file.arrayBuffer()).toString("base64");
  const qs = new URLSearchParams({ confidence: process.env.ROBOFLOW_CONFIDENCE ?? "0.4", overlap: process.env.ROBOFLOW_OVERLAP ?? "0.5", format: "json", disable_active_learning: "true" });
  let res: Response;
  try {
    res = await fetch(`https://serverless.roboflow.com/${model}?${qs}`, {
      method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded" }, body, signal: AbortSignal.timeout(25_000),
    });
  } catch { return NextResponse.json({ error: "The cloud counter did not respond in time." }, { status: 504 }); }
  if (!res.ok) {
    const msg = res.status === 401 || res.status === 403 ? "The Roboflow key was rejected." : res.status === 404 ? "The Roboflow model was not found. Check ROBOFLOW_MODEL_ID." : res.status === 429 ? "Roboflow is rate-limiting requests." : `The cloud counter returned an error (${res.status}).`;
    return NextResponse.json({ error: msg }, { status: 502 });
  }
  const data = await res.json();
  const img = Array.isArray(data.image) ? data.image[0] : data.image;
  if (!img?.width || !img?.height) return NextResponse.json({ error: "Unexpected response from the cloud counter." }, { status: 502 });
  const boxes = toBoxes((data.predictions ?? []) as RfPrediction[], process.env.ROBOFLOW_CLASSES?.split(","));
  return NextResponse.json({ boxes, count: boxes.length, width: img.width, height: img.height, model });
}
