import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx, canSeeCosts } from "@/lib/ctx";
import { Flash } from "@/components/Flash";
import { updateAlertAction, saveThresholds } from "@/app/admin-actions";

const SEV: Record<string, string> = { critical: "bg-red-100 text-red-800", high: "bg-orange-100 text-orange-800", medium: "bg-amber-100 text-amber-800", low: "bg-stone-100 text-stone-700" };
const STATUS: Record<string, string> = { new: "New", under_review: "Under review", confirmed_issue: "Confirmed issue", false_positive: "False positive", resolved: "Resolved" };
const FIELDS: [string, string, number][] = [["discount_pct", "Discount alert above (% of sale)", 15], ["big_sale_mult", "Large sale = × average sale", 3], ["big_sale_min", "…and at least (KES)", 3000], ["cancel_count", "Cancellations per week to alert", 3], ["loss_eggs", "Broken/damaged eggs per week to alert", 30], ["expense_mult", "Expense = × category average", 3], ["expense_min", "…and at least (KES)", 1000], ["open_hour", "Opening hour (0-23)", 6], ["close_hour", "Closing hour (0-23)", 21], ["debt_days", "Debt overdue after (days)", 30], ["debt_amount", "High customer debt (KES)", 5000]];

export default async function Health({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; s?: string; sev?: string; cat?: string }> }) {
  const sp = await searchParams;
  const { supabase, role, businessId } = await getCtx();
  if (!canSeeCosts(role) || !businessId) redirect("/dashboard");
  const { error: scanErr } = await supabase.rpc("run_anomaly_scan", { p_business: businessId });
  const { data: mem } = await supabase.rpc("list_members", { p_business: businessId });
  const who = new Map<string, string>((mem ?? []).map((m: any) => [m.user_id as string, m.email as string]));
  const { data: all } = await supabase.from("anomaly_alerts").select("id, severity, status, category").limit(1000);
  const open = (all ?? []).filter((a: any) => a.status === "new" || a.status === "under_review");
  const count = (sev: string) => open.filter((a: any) => a.severity === sev).length;
  const filter = sp.s ?? "open";
  let q = supabase.from("anomaly_alerts").select("*, alert_notes(note, status_after, created_at, created_by)").order("created_at", { ascending: false }).limit(60);
  if (filter === "open") q = q.in("status", ["new", "under_review"]); else if (filter !== "all") q = q.eq("status", filter);
  if (sp.sev) q = q.eq("severity", sp.sev); if (sp.cat) q = q.eq("category", sp.cat);
  const { data: alerts } = await q;
  const { data: st } = await supabase.from("anomaly_settings").select("params").maybeSingle();
  const params: Record<string, number> = (st?.params as any) ?? {};
  const order = ["critical", "high", "medium", "low"];
  const list = (alerts ?? []).slice().sort((a: any, b: any) => order.indexOf(a.severity) - order.indexOf(b.severity));
  return (
    <div className="max-w-4xl"><h1 className="mb-1 text-xl font-bold">Business Health Monitor</h1>
      <p className="mb-3 text-sm text-stone-500">An alert means <b>a record deserves a look</b>. It is not proof of theft, fraud or a mistake by anyone. Checks run every time you open this page.</p>
      <Flash ok={sp.ok} err={sp.err ?? scanErr?.message} />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        {[["Open alerts", open.length, ""], ["Critical", count("critical"), "text-red-700"], ["High", count("high"), "text-orange-700"], ["Medium", count("medium"), ""], ["Low", count("low"), ""]].map(([t, v, c]) => (
          <div key={String(t)} className="card"><div className="label">{t}</div><div className={`text-2xl font-bold ${c}`}>{v}</div></div>))}</div>
      <div className="mb-3 flex flex-wrap gap-1.5 text-xs">
        {[["open", "Open"], ["all", "All"], ["confirmed_issue", "Confirmed"], ["false_positive", "False positives"], ["resolved", "Resolved"]].map(([k, l]) => <Link key={k} href={`/health?s=${k}`} className={`btn-ghost ${filter === k ? "!bg-amber-100" : ""}`}>{l}</Link>)}
        <span className="mx-1 text-stone-300">|</span>
        {order.map((s) => <Link key={s} href={`/health?s=${filter}&sev=${s}`} className={`btn-ghost capitalize ${sp.sev === s ? "!bg-amber-100" : ""}`}>{s}</Link>)}</div>
      <div className="space-y-3">{list.map((a: any) => (
        <div key={a.id} className="card"><div className="mb-1 flex flex-wrap items-center gap-2"><span className={`rounded px-2 py-0.5 text-xs font-semibold capitalize ${SEV[a.severity]}`}>{a.severity}</span><span className="text-xs capitalize text-stone-500">{a.category} · {STATUS[a.status]} · {new Date(a.created_at).toLocaleDateString("en-GB", { timeZone: "Africa/Nairobi" })}</span></div>
          <div className="font-semibold">{a.title}</div><p className="text-sm">{a.description}</p>
          <p className="mt-1 text-xs text-stone-500"><b>Why flagged:</b> {a.why_flagged}</p><p className="text-xs text-stone-500"><b>Suggested check:</b> {a.recommended}</p>
          {a.employee_id && <p className="text-xs text-stone-500"><b>Recorded by:</b> {who.get(a.employee_id) ?? "unknown user"}</p>}
          {(a.alert_notes ?? []).map((n: any, i: number) => <p key={i} className="mt-1 rounded bg-stone-50 p-2 text-xs">📝 {STATUS[n.status_after]}: {n.note ?? "(no note)"} — {who.get(n.created_by) ?? ""}</p>)}
          <form action={updateAlertAction} className="mt-2 grid gap-2 md:grid-cols-[10rem_1fr_auto]"><input type="hidden" name="id" value={a.id} />
            <select name="status" defaultValue={a.status} className="input !py-1.5">{Object.entries(STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <input name="note" placeholder="Investigation note (required to close)" className="input !py-1.5" maxLength={500} /><button className="btn-ghost">Update</button></form></div>))}
        {list.length === 0 && <div className="card text-sm text-stone-500">No alerts here. 🎉</div>}</div>
      {role === "owner" && (
        <details className="card mt-6"><summary className="cursor-pointer font-semibold">Alert thresholds (owner)</summary>
          <form action={saveThresholds} className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3">{FIELDS.map(([k, l, d]) => (
            <div key={k}><label className="label">{l}</label><input name={k} type="number" step="any" min="0" defaultValue={params[k] ?? d} className="input" /></div>))}
            <div className="col-span-2 md:col-span-3"><button className="btn">Save thresholds</button></div></form></details>)}
    </div>
  );
}
