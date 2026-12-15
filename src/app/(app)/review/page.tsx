import { redirect } from "next/navigation";
import { getCtx } from "@/lib/ctx";
import { Flash } from "@/components/Flash";
import { runReview } from "@/app/review-actions";

export const maxDuration = 60;
const SEV: Record<string, string> = { critical: "bg-red-100 text-red-800", high: "bg-orange-100 text-orange-800", medium: "bg-amber-100 text-amber-800", low: "bg-stone-100 text-stone-700" };

export default async function Review({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const { supabase } = await getCtx();
  const { data: allowed } = await supabase.rpc("is_review_admin");
  if (!allowed) redirect("/dashboard");
  const { data: reviews } = await supabase.from("claude_reviews").select("id, created_at, period_days, model, result").order("created_at", { ascending: false }).limit(5);
  return (
    <div className="max-w-3xl">
      <h1 className="mb-1 text-xl font-bold">Claude Review</h1>
      <p className="mb-3 text-sm text-stone-500">Claude reads a privacy-reduced summary of your recent records (staff and customers appear as aliases; no emails or phone numbers) and points out figures that do not add up or patterns worth checking. It cannot change any record, and its findings are suggestions to investigate, not proof.</p>
      <Flash ok={sp.ok} err={sp.err} />
      <form action={runReview} className="card mb-5 flex flex-wrap items-end gap-3"><div><label className="label">Look back</label><select name="days" defaultValue="30" className="input"><option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option></select></div>
        <button className="btn">Run Claude review</button><span className="text-xs text-stone-500">Takes up to a minute.</span></form>
      <div className="space-y-5">{(reviews ?? []).map((r: any, i: number) => (
        <div key={r.id} className="card"><div className="mb-2 text-xs text-stone-500">{new Date(r.created_at).toLocaleString("en-GB", { timeZone: "Africa/Nairobi" })} · last {r.period_days} days · {r.model}{i === 0 ? " · latest" : ""}</div>
          <p className="mb-3 text-sm">{r.result.summary}</p>
          {(r.result.findings ?? []).map((f: any, k: number) => (
            <div key={k} className="mb-2 rounded-lg border border-stone-200 p-3 text-sm"><div className="mb-1 flex items-center gap-2"><span className={`rounded px-2 py-0.5 text-xs font-semibold capitalize ${SEV[f.severity] ?? SEV.low}`}>{f.severity}</span><b>{f.title}</b></div>
              <p><b>Evidence:</b> {f.evidence}</p>{f.why_it_matters && <p className="text-stone-600"><b>Why it matters:</b> {f.why_it_matters}</p>}{f.suggested_check && <p className="text-stone-600"><b>Suggested check:</b> {f.suggested_check}</p>}</div>))}
          {(r.result.looks_ok ?? []).length > 0 && <div className="mt-2 text-sm"><b>Looks fine:</b><ul className="list-disc pl-5 text-stone-600">{r.result.looks_ok.map((x: string, k: number) => <li key={k}>{x}</li>)}</ul></div>}
        </div>))}
        {(reviews ?? []).length === 0 && <div className="card text-sm text-stone-500">No reviews yet. Record some sales and expenses first, then run one.</div>}</div>
    </div>
  );
}
