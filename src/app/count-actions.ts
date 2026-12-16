"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/ctx";

export async function reviewCount(fd: FormData) {
  const { supabase } = await getCtx();
  const p = z.object({ id: z.string().uuid(), decision: z.enum(["approve", "reject"]), note: z.string().max(300).optional() }).safeParse(Object.fromEntries(fd));
  const go = (k: string, m: string): never => redirect(`/stock-counts?${k}=${encodeURIComponent(m)}`);
  if (!p.success) return go("err", "Invalid request.");
  const { error } = await supabase.rpc("review_stock_count", { p_count: p.data.id, p_approve: p.data.decision === "approve", p_note: p.data.note ?? "" });
  if (error) return go("err", error.message);
  revalidatePath("/stock-counts"); revalidatePath("/inventory"); revalidatePath("/dashboard");
  return go("ok", p.data.decision === "approve" ? "Count approved and stock adjusted." : "Count rejected. Stock unchanged.");
}
