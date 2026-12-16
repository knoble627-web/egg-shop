import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { buildReportEmail, type DailyReport } from "@/lib/report-email";
import { mailConfigured, sendMail } from "@/lib/mail";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

// Called every evening by the scheduler (netlify/functions/daily-report.mjs). Protected by CRON_SECRET; the same secret unlocks the database function.
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET ?? "";
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  const a = Buffer.from(got), b = Buffer.from(secret);
  if (secret.length < 24 || a.length !== b.length || !timingSafeEqual(a, b)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const date = req.nextUrl.searchParams.get("date"), force = req.nextUrl.searchParams.get("force") === "1";
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
  const { data, error } = await sb.rpc("cron_daily_report", { p_token: secret, p_date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null, p_force: force });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const results: unknown[] = [];
  for (const item of (data ?? []) as { report: DailyReport & { business_id: string }; recipients: string[] }[]) {
    const { report, recipients } = item; let sent = 0; const failures: string[] = [];
    if (!mailConfigured()) failures.push("SMTP is not configured");
    else {
      const mail = buildReportEmail(report);
      for (const to of recipients) { try { await sendMail({ to, ...mail }); sent++; } catch (e: any) { failures.push(`${to}: ${String(e?.message ?? e).slice(0, 120)}`); } }
    }
    const status = failures.length === 0 ? "sent" : sent > 0 ? "partial" : "failed";
    await sb.rpc("cron_mark_report", { p_token: secret, p_business: report.business_id, p_date: report.date, p_status: status, p_detail: failures.join(" | ") || "ok", p_sent: sent });
    results.push({ business: report.business_name, date: report.date, status, sent, failures });
  }
  return NextResponse.json({ ok: true, results });
}
