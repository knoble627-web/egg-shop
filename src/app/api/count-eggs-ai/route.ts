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
  if (!res.ok) {
    const msg = res.status === 401 ? "The Claude key was rejected." : res.status === 404 ? "The Claude model name was not found. Check ANTHROPIC_COUNT_MODEL." : res.status === 429 ? "Claude is rate-limiting requests. Try again in a minute." : `The AI counter returned an error (${res.status}).`;
    return NextResponse.json({ error: msg }, { status: 502 });
  }
  const data = await res.json();
  const block = (data.content ?? []).find((b: any) => b.type === "tool_use" && b.name === TOOL.name);
  const parsed = AiReport.safeParse(block?.input);
  if (!parsed.success) return NextResponse.json({ error: "The AI counter gave an unreadable answer. Try again." }, { status: 502 });
  const boxes = aiToBoxes(parsed.data);
  return NextResponse.json({ boxes, count: boxes.length, normalized: true, notes: parsed.data.notes ?? null, model: MODEL });
}
