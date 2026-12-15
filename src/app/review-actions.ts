"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getCtx, canSeeCosts } from "@/lib/ctx";
import { askClaude, MODEL } from "@/lib/claude";

const DAILY_LIMIT = 10;
const go = (k: "ok" | "err", m: string): never => redirect(`/review?${k}=${encodeURIComponent(m)}`);

export async function runReview(fd: FormData) {
  const { supabase, businessId, role } = await getCtx();
  const { data: allowed } = await supabase.rpc("is_review_admin");
  if (!allowed || !businessId || !canSeeCosts(role)) return go("err", "You are not allowed to run Claude reviews.");
  const days = [7, 30, 90].includes(Number(fd.get("days"))) ? Number(fd.get("days")) : 30;

  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count } = await supabase.from("claude_reviews").select("id", { count: "exact", head: true }).gte("created_at", since);
  if ((count ?? 0) >= DAILY_LIMIT) return go("err", `Daily limit reached (${DAILY_LIMIT} reviews per 24 hours).`);

  const { data: context, error: cErr } = await supabase.rpc("review_context", { p_business: businessId, p_days: days });
  if (cErr) return go("err", cErr.message);

  let result;
  try { result = await askClaude(context); } catch (e: any) { return go("err", e?.message ?? "The review failed."); }

  const { error: sErr } = await supabase.rpc("save_review", { p_business: businessId, p_days: days, p_model: MODEL, p_result: result });
  if (sErr) return go("err", sErr.message);
  revalidatePath("/review"); return go("ok", "Review complete.");
}
