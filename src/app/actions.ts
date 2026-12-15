"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCtx } from "@/lib/ctx";

const back = (path: string, kind: "ok" | "err", msg: string): never => redirect(`${path}?${kind}=${encodeURIComponent(msg)}`);

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

export async function createBusiness(fd: FormData) {
  const name = z.string().trim().min(2).max(80).safeParse(fd.get("name"));
  if (!name.success) back("/dashboard", "err", "Enter a business name (2-80 characters).");
  const supabase = await createClient();
  const { error } = await supabase.rpc("create_business", { p_name: name.data! });
  if (error) back("/dashboard", "err", error.message);
  revalidatePath("/", "layout");
  redirect("/dashboard");
}

const productSchema = z.object({
  name: z.string().trim().min(1).max(60),
  eggs_per_tray: z.coerce.number().int().positive().refine((n) => n % 2 === 0, "Eggs per tray must be even (so half-trays work)"),
  price_tray: z.coerce.number().min(0), price_half_tray: z.coerce.number().min(0), price_loose: z.coerce.number().min(0),
  min_stock_eggs: z.coerce.number().int().min(0),
});

export async function addProduct(fd: FormData) {
  const { supabase, businessId, role } = await getCtx();
  if (role !== "owner" || !businessId) back("/products", "err", "Only the owner can add products.");
  const p = productSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) back("/products", "err", p.error.issues[0].message);
  const { error } = await supabase.from("products").insert({ business_id: businessId, ...p.data! });
  if (error) back("/products", "err", error.code === "23505" ? "A product with that name already exists." : error.message);
  revalidatePath("/products"); back("/products", "ok", "Product added.");
}

export async function updatePrices(fd: FormData) {
  const { supabase, role } = await getCtx();
  if (role !== "owner") back("/products", "err", "Only the owner can change prices.");
  const p = z.object({ id: z.string().uuid(), price_tray: z.coerce.number().min(0), price_half_tray: z.coerce.number().min(0),
    price_loose: z.coerce.number().min(0), min_stock_eggs: z.coerce.number().int().min(0) }).safeParse(Object.fromEntries(fd));
  if (!p.success) back("/products", "err", "Check the prices you entered.");
  const { id, ...rest } = p.data!;
  const { error } = await supabase.from("products").update(rest).eq("id", id);
  if (error) back("/products", "err", error.message);
  revalidatePath("/products"); back("/products", "ok", "Prices updated.");
}

export async function toggleProduct(fd: FormData) {
  const { supabase, role } = await getCtx();
  if (role !== "owner") back("/products", "err", "Only the owner can do that.");
  const id = String(fd.get("id")); const active = fd.get("active") === "true";
  const { error } = await supabase.from("products").update({ active: !active }).eq("id", id);
  if (error) back("/products", "err", error.message);
  revalidatePath("/products"); back("/products", "ok", active ? "Product deactivated." : "Product activated.");
}

export async function receiveStock(fd: FormData) {
  const { supabase, role } = await getCtx();
  if (role !== "owner" && role !== "manager") back("/inventory", "err", "Only the owner or a manager can record stock.");
  const p = z.object({ product_id: z.string().uuid(), trays: z.coerce.number().int().min(0), loose: z.coerce.number().int().min(0),
    total_cost: z.coerce.number().min(0), note: z.string().max(200).optional(), confirm: z.string().optional() }).safeParse(Object.fromEntries(fd));
  if (!p.success) back("/inventory", "err", "Check the numbers you entered.");
  const { data: prod } = await supabase.from("products").select("eggs_per_tray, price_loose").eq("id", p.data!.product_id).single();
  if (!prod) back("/inventory", "err", "Product not found.");
  const eggs = p.data!.trays * prod!.eggs_per_tray + p.data!.loose;
  if (eggs <= 0) back("/inventory", "err", "Enter at least one tray or egg.");
  const perEgg = p.data!.total_cost / eggs;
  if (perEgg > Number(prod!.price_loose) && p.data!.confirm !== "on")
    back("/inventory", "err", `Check the cost: KES ${perEgg.toFixed(2)} per egg is MORE than your selling price (KES ${Number(prod!.price_loose).toFixed(2)}). The box asks for the TOTAL cost of everything you received, not the cost per tray. If it really is correct, tick the confirmation box and save again.`);
  const { error } = await supabase.rpc("receive_stock", { p_product: p.data!.product_id, p_eggs: eggs, p_total_cost: p.data!.total_cost, p_note: p.data!.note || null });
  if (error) back("/inventory", "err", error.message);
  revalidatePath("/inventory"); revalidatePath("/dashboard");
  back("/inventory", "ok", `Stock received: ${eggs} eggs added.`);
}
