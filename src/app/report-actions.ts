"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/ctx";
import { buildReportEmail } from "@/lib/report-email";
import { mailConfigured, sendMail } from "@/lib/mail";

const go = (k: "ok" | "err", m: string): never => redirect(`/settings/reports?${k}=${encodeURIComponent(m)}`);

export async function addRecipient(fd: FormData) {
  const { supabase, businessId } = await getCtx();
  const p = z.string().trim().email().safeParse(fd.get("email"));
  if (!p.success || !businessId) return go("err", "Enter a valid email address.");
  const { error } = await supabase.rpc("add_report_recipient", { p_business: businessId, p_email: p.data });
  if (error) return go("err", error.message);
  revalidatePath("/settings/reports"); return go("ok", "Recipient added.");
}
export async function toggleRecipient(fd: FormData) {
  const { supabase } = await getCtx();
  const p = z.object({ id: z.string().uuid(), active: z.enum(["true", "false"]) }).safeParse(Object.fromEntries(fd));
  if (!p.success) return go("err", "Invalid request.");
  const { error } = await supabase.rpc("set_report_recipient", { p_id: p.data.id, p_active: p.data.active === "true" });
  if (error) return go("err", error.message);
  revalidatePath("/settings/reports"); return go("ok", "Updated.");
}
export async function removeRecipient(fd: FormData) {
  const { supabase } = await getCtx();
  const id = z.string().uuid().safeParse(fd.get("id"));
  if (!id.success) return go("err", "Invalid request.");
  const { error } = await supabase.rpc("remove_report_recipient", { p_id: id.data });
  if (error) return go("err", error.message);
  revalidatePath("/settings/reports"); return go("ok", "Recipient removed.");
}
export async function sendTestReport() {
  const { supabase, businessId, user } = await getCtx();
  if (!businessId || !user.email) return go("err", "No shop or email found.");
  if (!mailConfigured()) return go("err", "Email sending is not set up yet. Add the SMTP settings in your hosting dashboard first (see the setup steps).");
  const { data, error } = await supabase.rpc("daily_report_preview", { p_business: businessId });
  if (error) return go("err", error.message);
  try { await sendMail({ to: user.email, ...buildReportEmail(data) }); } catch (e: any) { return go("err", "Could not send: " + String(e?.message ?? e).slice(0, 200)); }
  return go("ok", `Test report sent to ${user.email}. Check your inbox and spam folder.`);
}
