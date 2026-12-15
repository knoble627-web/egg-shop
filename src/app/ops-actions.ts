"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/ctx";

const go = (path: string, k: "ok" | "err", m: string): never => redirect(`${path}?${k}=${encodeURIComponent(m)}`);
const method = z.enum(["cash", "mpesa", "bank"]);

export async function recordExpense(fd: FormData) {
  const { supabase, businessId } = await getCtx();
  const p = z.object({ title: z.string().trim().min(2).max(80), category: z.string().uuid(), amount: z.coerce.number().positive(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), method, description: z.string().max(300).optional() }).safeParse(Object.fromEntries(fd));
  if (!p.success || !businessId) return go("/expenses", "err", "Check the expense details (title, category, amount, date).");
  const { error } = await supabase.rpc("record_expense", { p_business: businessId, p_title: p.data.title, p_category: p.data.category, p_amount: p.data.amount, p_date: p.data.date, p_method: p.data.method, p_desc: p.data.description || null });
  if (error) return go("/expenses", "err", error.message);
  revalidatePath("/expenses"); return go("/expenses", "ok", "Expense recorded.");
}

export async function voidExpense(fd: FormData) {
  const { supabase } = await getCtx();
  const p = z.object({ id: z.string().uuid(), reason: z.string().trim().min(3).max(200) }).safeParse(Object.fromEntries(fd));
  if (!p.success) return go("/expenses", "err", "Give a reason (at least 3 characters).");
  const { error } = await supabase.rpc("void_expense", { p_expense: p.data.id, p_reason: p.data.reason });
  if (error) return go("/expenses", "err", error.message);
  revalidatePath("/expenses"); return go("/expenses", "ok", "Expense voided (kept in the audit trail).");
}

export async function recordLoss(fd: FormData) {
  const { supabase } = await getCtx();
  const p = z.object({ product_id: z.string().uuid(), eggs: z.coerce.number().int().positive(), type: z.enum(["damage", "breakage"]), reason: z.string().trim().min(3).max(200) }).safeParse(Object.fromEntries(fd));
  if (!p.success) return go("/inventory", "err", "Enter the number of eggs and a reason.");
  const { error } = await supabase.rpc("record_loss", { p_product: p.data.product_id, p_eggs: p.data.eggs, p_type: p.data.type, p_reason: p.data.reason });
  if (error) return go("/inventory", "err", error.message);
  revalidatePath("/inventory"); revalidatePath("/dashboard"); return go("/inventory", "ok", `${p.data.eggs} eggs written off.`);
}

export async function cancelSaleAction(fd: FormData) {
  const { supabase } = await getCtx();
  const p = z.object({ id: z.string().uuid(), reason: z.string().trim().min(3).max(200), refund: method.optional() }).safeParse(Object.fromEntries(fd));
  if (!p.success) return go("/sales", "err", "Give a reason (at least 3 characters).");
  const { error } = await supabase.rpc("cancel_sale", { p_sale: p.data.id, p_reason: p.data.reason, p_refund_method: p.data.refund ?? null });
  if (error) return go("/sales", "err", error.message);
  revalidatePath("/sales"); revalidatePath("/dashboard"); revalidatePath("/inventory"); return go("/sales", "ok", "Sale cancelled: stock restored, refund and debt adjusted.");
}

export async function correctPurchaseCost(fd: FormData) {
  const { supabase, role } = await getCtx();
  if (role !== "owner") return go("/inventory", "err", "Only the owner can correct a purchase cost.");
  const p = z.object({ id: z.string().uuid(), total: z.coerce.number().min(0), reason: z.string().trim().min(3).max(200) }).safeParse(Object.fromEntries(fd));
  if (!p.success) return go("/inventory", "err", "Enter the correct total cost and a reason.");
  const { error } = await supabase.rpc("correct_purchase_cost", { p_movement: p.data.id, p_new_total: p.data.total, p_reason: p.data.reason });
  if (error) return go("/inventory", "err", error.message);
  revalidatePath("/inventory"); revalidatePath("/dashboard"); revalidatePath("/reports");
  return go("/inventory", "ok", "Purchase cost corrected. Average cost and profit figures were recalculated.");
}
