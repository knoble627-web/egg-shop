"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCtx } from "@/lib/ctx";
import { normalizeKePhone } from "@/lib/phone";

const saleSchema = z.object({
  customer_id: z.string().uuid().nullable(),
  discount: z.number().min(0),
  scan_ids: z.array(z.string().uuid()).max(10).optional(),
  items: z.array(z.object({ product_id: z.string().uuid(), unit: z.enum(["tray", "half_tray", "loose"]), quantity: z.number().int().positive() })).min(1),
  payments: z.array(z.object({ method: z.enum(["cash", "mpesa", "bank"]), amount: z.number().positive(), ref: z.string().max(40).optional() })),
});

export async function confirmSaleAction(payload: unknown): Promise<{ error: string }> {
  const { supabase, businessId } = await getCtx();
  if (!businessId) return { error: "No business found." };
  const p = saleSchema.safeParse(payload);
  if (!p.success) return { error: "The sale details are invalid. Please check and try again." };
  const { data, error } = await supabase.rpc("confirm_sale", {
    p_business: businessId, p_customer: p.data.customer_id, p_discount: p.data.discount,
    p_items: p.data.items,
    p_payments: p.data.payments.map((x) => ({ method: x.method, amount: x.amount, mpesa_ref: x.ref ?? null })),
  });
  if (error) return { error: error.message.includes("payments_mpesa_ref_uniq") ? "That M-Pesa code was already used on another payment." : error.message };
  if (p.data.scan_ids?.length) await supabase.rpc("link_scans_to_sale", { p_sale: data, p_scans: p.data.scan_ids }); // best effort: never blocks the sale
  revalidatePath("/dashboard"); revalidatePath("/inventory");
  redirect(`/receipt/${data}`);
}

export async function addCustomer(fd: FormData) {
  const { supabase, businessId } = await getCtx();
  const back = (k: string, m: string): never => redirect(`/customers?${k}=${encodeURIComponent(m)}`);
  const p = z.object({ full_name: z.string().trim().min(2).max(80), phone: z.string().trim().optional(), customer_type: z.enum(["walk_in", "retail", "wholesale", "regular", "business"]) }).safeParse(Object.fromEntries(fd));
  if (!p.success || !businessId) return back("err", "Enter the customer's name (at least 2 letters).");
  let phone: string | null = null;
  if (p.data.phone) { phone = normalizeKePhone(p.data.phone); if (!phone) return back("err", "That phone number is not a valid Kenyan number."); }
  const { error } = await supabase.from("customers").insert({ business_id: businessId, full_name: p.data.full_name, phone, customer_type: p.data.customer_type });
  if (error) return back("err", error.message);
  revalidatePath("/customers"); return back("ok", "Customer added.");
}

export async function repay(fd: FormData) {
  const { supabase, businessId } = await getCtx();
  const id = String(fd.get("customer_id"));
  const back = (k: string, m: string): never => redirect(`/customers/${id}?${k}=${encodeURIComponent(m)}`);
  const p = z.object({ customer_id: z.string().uuid(), amount: z.coerce.number().positive(), method: z.enum(["cash", "mpesa", "bank"]), ref: z.string().max(40).optional() }).safeParse(Object.fromEntries(fd));
  if (!p.success || !businessId) return back("err", "Enter a valid amount.");
  const { error } = await supabase.rpc("record_repayment", { p_business: businessId, p_customer: p.data.customer_id, p_amount: p.data.amount, p_method: p.data.method, p_ref: p.data.ref || null });
  if (error) return back("err", error.message.includes("payments_mpesa_ref_uniq") ? "That M-Pesa code was already used." : error.message);
  revalidatePath(`/customers/${id}`); revalidatePath("/debts"); revalidatePath("/dashboard");
  return back("ok", "Repayment recorded.");
}
