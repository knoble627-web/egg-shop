import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { AiReport, PROMPT, TOOL, aiToBoxes } from "@/lib/ai-count";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

// Counts eggs with Claude's vision. The Anthropic key stays on the server. Staff only; the result is always checked by a person.
const MODEL = (process.env.ANTHROPIC_COUNT_MODEL ?? "").trim() || "claude-sonnet-5-5";
const MAX_BYTES = 5 * 1024 * 1024;
const recent = new Map<string, number[]>();

async function explain(res: Response): Promise<string> {
  let detail = "";
  try { detail = String((await res.json())?.error?.message ?? "").slice(0, 200); } catch { /* not JSON */ }
  if (/credit balance/i.test(detail)) return "The Anthropic account has no credit left. Add credit in the Anthropic console.";
  if (res.status === 401) return "The Claude key was rejected. Create a new API key in the Anthropic console and update ANTHROPIC_API_KEY.";
  if (res.status === 403) return "The Claude key is not allowed to use this model or feature." + (detail ? ` (${detail})` : "");
  if (res.status === 404) return `The Claude model "${MODEL}" was not found. Set ANTHROPIC_COUNT_MODEL to a model your account can use.`;
  if (res.status === 429) return "Claude is rate-limiting requests. Try again in a minute.";
  if (res.status === 529 || res.status >= 500) return "Claude is busy or down right now. Try again shortly.";
  return `The AI counter returned an error (${res.status})${detail ? `: ${detail}` : ""}.`;
}

// Health check for the owner: open /api/count-eggs-ai in the browser while signed in. Sends a 1-word request (costs almost nothing).
export async function GET() {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { data: m } = await sb.from("business_members").select("role").eq("user_id", user.id).eq("active", true).limit(1).maybeSingle();
  if (!m || m.role === "attendant") return NextResponse.json({ error: "owner or manager only" }, { status: 403 });
  const key = (process.env.ANTHROPIC_API_KEY ?? "").trim();
  if (!key) return NextResponse.json({ ok: false, problem: "ANTHROPIC_API_KEY is missing on the server", model: MODEL });
  const t = Date.now();
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: MODEL, max_tokens: 5, messages: [{ role: "user", content: "Reply with the word OK." }] }), signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return NextResponse.json({ ok: false, problem: await explain(res), model: MODEL, status: res.status });
    return NextResponse.json({ ok: true, model: MODEL, keyStartsWith: key.slice(0, 10) + "…", seconds: (Date.now() - t) / 1000 });
  } catch (e: any) { return NextResponse.json({ ok: false, problem: "Could not reach Anthropic from the server: " + String(e?.message ?? e).slice(0, 120), model: MODEL }); }
}

export async function POST(req: NextRequest) {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { data: m } = await sb.from("business_members").select("business_id").eq("user_id", user.id).eq("active", true).limit(1).maybeSingle();
  if (!m) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const key = (process.env.ANTHROPIC_API_KEY ?? "").trim();
  if (!key) return NextResponse.json({ error: "The AI counter is not set up on the server." }, { status: 503 });

  const now = Date.now(), hits = (recent.get(user.id) ?? []).filter((t) => now - t < 10 * 60_000);
  if (hits.length >= 30) return NextResponse.json({ error: "Too many scans in a short time. Wait a few minutes." }, { status: 429 });
  recent.set(user.id, [...hits, now]);

  let file: File | null = null;
  try { const f = (await req.formData()).get("image"); file = f instanceof File ? f : null; } catch { /* handled below */ }
  if (!file || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) return NextResponse.json({ error: "Send a JPEG, PNG or WebP image." }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "Image is too large." }, { status: 413 });

  let res: Response;
  try {
    res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: MODEL, max_tokens: 6000, tools: [TOOL], tool_choice: { type: "tool", name: TOOL.name },
        messages: [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: file.type, data: Buffer.from(await file.arrayBuffer()).toString("base64") } }, { type: "text", text: PROMPT }] }] }),
      signal: AbortSignal.timeout(55_000),
    });
  } catch { return NextResponse.json({ error: "The AI counter did not respond in time." }, { status: 504 }); }
  if (!res.ok) return NextResponse.json({ error: await explain(res) }, { status: 502 });
  const data = await res.json();
  const block = (data.content ?? []).find((b: any) => b.type === "tool_use" && b.name === TOOL.name);
  const parsed = AiReport.safeParse(block?.input);
  if (!parsed.success) return NextResponse.json({ error: "The AI counter gave an unreadable answer. Try again." }, { status: 502 });
  const boxes = aiToBoxes(parsed.data);
  return NextResponse.json({ boxes, count: boxes.length, normalized: true, notes: parsed.data.notes ?? null, model: MODEL });
}
