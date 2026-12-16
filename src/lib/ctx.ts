import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type Role = "owner" | "manager" | "attendant";

export async function getCtx() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: m } = await supabase.from("business_members").select("business_id, role, businesses(name)")
    .eq("user_id", user.id).eq("active", true).order("business_id").limit(1).maybeSingle();
  const businessId = (m?.business_id as string | undefined) ?? null;
  const role = (m?.role as Role | undefined) ?? null;
  const bizName = ((m as any)?.businesses?.name as string | undefined) ?? "";
  return { supabase, user, businessId, role, bizName };
}
export const kes = (n: number) => new Intl.NumberFormat("en-KE", { style: "currency", currency: "KES", maximumFractionDigits: 2 }).format(n);
export const canSeeCosts = (r: Role | null) => r === "owner" || r === "manager";
