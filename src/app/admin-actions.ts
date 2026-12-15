"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/ctx";

const go = (path: string, k: "ok" | "err", m: string): never => redirect(`${path}?${k}=${encodeURIComponent(m)}`);
const role = z.enum(["owner", "manager", "attendant"]);

export async function addStaff(fd: FormData) {
  const { supabase, businessId } = await getCtx();
  const p = z.object({ email: z.string().trim().email(), role }).safeParse(Object.fromEntries(fd));
  if (!p.success || !businessId) return go("/employees", "err", "Enter a valid email address and choose a role.");
  const { error } = await supabase.rpc("add_member", { p_business: businessId, p_email: p.data.email, p_role: p.data.role });
  if (error) return go("/employees", "err", error.message);
  revalidatePath("/employees"); return go("/employees", "ok", "Staff member added.");
}

export async function changeStaff(fd: FormData) {
  const { supabase, businessId } = await getCtx();
  const p = z.object({ user_id: z.string().uuid(), role, active: z.enum(["true", "false"]) }).safeParse(Object.fromEntries(fd));
  if (!p.success || !businessId) return go("/employees", "err", "Invalid change.");
  const { error } = await supabase.rpc("set_member", { p_business: businessId, p_user: p.data.user_id, p_role: p.data.role, p_active: p.data.active === "true" });
  if (error) return go("/employees", "err", error.message);
  revalidatePath("/employees"); return go("/employees", "ok", "Staff member updated.");
}

export async function updateAlertAction(fd: FormData) {
  const { supabase } = await getCtx();
  const p = z.object({ id: z.string().uuid(), status: z.enum(["new", "under_review", "confirmed_issue", "false_positive", "resolved"]), note: z.string().max(500).optional() }).safeParse(Object.fromEntries(fd));
  if (!p.success) return go("/health", "err", "Invalid update.");
  const { error } = await supabase.rpc("update_alert", { p_alert: p.data.id, p_status: p.data.status, p_note: p.data.note ?? "" });
  if (error) return go("/health", "err", error.message);
  revalidatePath("/health"); return go("/health", "ok", "Alert updated.");
}

export async function saveThresholds(fd: FormData) {
  const { supabase, businessId } = await getCtx();
  const keys = ["discount_pct", "big_sale_mult", "big_sale_min", "cancel_count", "loss_eggs", "expense_mult", "expense_min", "open_hour", "close_hour", "debt_days", "debt_amount"];
  const params: Record<string, number> = {};
  for (const k of keys) { const v = fd.get(k); if (v !== null && String(v) !== "") { const n = Number(v); if (!Number.isFinite(n) || n < 0) return go("/health", "err", `Check the value for ${k}.`); params[k] = n; } }
  const { error } = await supabase.rpc("set_anomaly_params", { p_business: businessId, p_params: params });
  if (error) return go("/health", "err", error.message);
  revalidatePath("/health"); return go("/health", "ok", "Thresholds saved. They apply from the next check.");
}
