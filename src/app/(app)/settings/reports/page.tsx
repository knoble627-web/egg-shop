import { redirect } from "next/navigation";
import { getCtx } from "@/lib/ctx";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { mailConfigured } from "@/lib/mail";
import { addRecipient, toggleRecipient, removeRecipient, sendTestReport } from "@/app/report-actions";

export default async function ReportSettings({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const { supabase, role, businessId } = await getCtx();
  if (role !== "owner" || !businessId) redirect("/dashboard");
  const { data: rec } = await supabase.from("report_recipients").select("id, email, active").eq("business_id", businessId).order("email");
  const { data: runs } = await supabase.from("report_runs").select("report_date, status, detail, sent_to").eq("business_id", businessId).order("report_date", { ascending: false }).limit(10);
  const ok = mailConfigured();
  return (
    <div className="max-w-2xl"><h1 className="mb-1 text-xl font-bold">Daily report emails</h1>
      <p className="mb-3 text-sm text-stone-500">Every evening at 9:30 pm (Nairobi) each active recipient gets an email with the day's sales, profit, money collected, stock, and open alerts.</p>
      <Flash ok={sp.ok} err={sp.err} />
      <div className={`card mb-4 text-sm ${ok ? "" : "!border-amber-500/40"}`}>{ok ? "🟢 Email sending is set up on the server." : "🟠 Email sending is NOT set up yet, so no emails can go out. Add the SMTP settings in your hosting dashboard (steps are in the chat / README)."}
        <form action={sendTestReport} className="mt-3"><SubmitButton className="btn-ghost">Send a test report to me now</SubmitButton></form></div>
      <div className="card mb-4"><div className="label">Recipients</div>
        {(rec ?? []).map((r: any) => (<div key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-2.5 first:border-0"><div className={r.active ? "" : "opacity-50"}>{r.email}{r.active ? "" : " (paused)"}</div>
          <div className="flex gap-2"><form action={toggleRecipient}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="active" value={String(!r.active)} /><button className="btn-ghost !py-1.5">{r.active ? "Pause" : "Resume"}</button></form>
            <form action={removeRecipient}><input type="hidden" name="id" value={r.id} /><button className="btn-ghost !py-1.5 text-red-700">Remove</button></form></div></div>))}
        {(rec ?? []).length === 0 && <p className="text-sm text-stone-500">No recipients yet.</p>}
        <form action={addRecipient} className="mt-3 flex gap-2"><input name="email" type="email" required placeholder="name@example.com" className="input" /><button className="btn">Add</button></form></div>
      {(runs ?? []).length > 0 && <div className="card"><div className="label">Recent sends</div><table className="w-full text-sm"><tbody>{(runs ?? []).map((r: any) => (
        <tr key={r.report_date} className="border-t first:border-0"><td className="py-2">{new Date(r.report_date + "T12:00:00").toLocaleDateString("en-GB")}</td><td className="capitalize">{r.status}</td><td className="text-right text-xs text-stone-500">{r.sent_to} sent{r.status !== "sent" ? ` · ${r.detail}` : ""}</td></tr>))}</tbody></table></div>}
    </div>
  );
}
