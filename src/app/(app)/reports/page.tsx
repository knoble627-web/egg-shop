import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx, kes, canSeeCosts } from "@/lib/ctx";
import { PERIODS, resolvePeriod } from "@/lib/period";
import { PrintButton } from "@/components/PrintButton";

export default async function Reports({ searchParams }: { searchParams: Promise<{ p?: string; from?: string; to?: string }> }) {
  const sp = await searchParams;
  const { supabase, role, businessId, bizName } = await getCtx();
  if (!canSeeCosts(role) || !businessId) redirect("/dashboard");
  const per = resolvePeriod(sp.p, sp.from, sp.to);
  const { data, error } = await supabase.rpc("financial_summary", { p_business: businessId, p_from: per.fromIso, p_to: per.toIso });
  const f: any = data ?? {};
  const n = (x: any) => Number(x ?? 0);
  const gross = n(f.revenue) - n(f.cogs), net = gross - n(f.expenses);
  const maxDay = Math.max(1, ...(f.daily ?? []).map((d: any) => n(d.revenue)));
  const q = `from=${per.from}&to=${new Date(new Date(per.toExcl + "T00:00:00Z").getTime() - 864e5).toISOString().slice(0, 10)}`;
  const C = ({ t, v, s, tone }: { t: string; v: string; s?: string; tone?: string }) => <div className="card"><div className="label">{t}</div><div className={`text-xl font-bold ${tone ?? ""}`}>{v}</div>{s && <div className="text-xs text-stone-500">{s}</div>}</div>;
  return (
    <div className="max-w-4xl">
      <div className="hidden text-sm print:block">{bizName} · Business report · {per.label}</div>
      <h1 className="mb-3 text-xl font-bold">Reports</h1>
      <div className="mb-3 flex flex-wrap gap-2 print:hidden">{PERIODS.filter((x) => x[0] !== "custom").map(([k, l]) => <Link key={k} href={`/reports?p=${k}`} className={`btn-ghost ${per.key === k ? "!bg-amber-100" : ""}`}>{l}</Link>)}</div>
      <form className="mb-4 flex flex-wrap items-end gap-2 print:hidden"><input type="hidden" name="p" value="custom" />
        <div><label className="label">From</label><input type="date" name="from" defaultValue={per.from} className="input" /></div>
        <div><label className="label">To</label><input type="date" name="to" className="input" defaultValue={per.key === "custom" ? sp.to : undefined} /></div><button className="btn-ghost">Apply</button></form>
      {error && <p className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error.message}</p>}
      <div className="mb-2 text-sm font-semibold">{per.label}</div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <C t="Sales revenue" v={kes(n(f.revenue))} s={`${n(f.sale_count)} sale(s)`} /><C t="Cost of goods sold" v={kes(n(f.cogs))} s="At weighted avg cost" />
        <C t="Gross profit" v={kes(gross)} s={n(f.revenue) > 0 ? `${((gross / n(f.revenue)) * 100).toFixed(1)}% margin` : undefined} />
        <C t="Operating expenses" v={kes(n(f.expenses))} /><C t="Net operating profit" v={kes(net)} tone={net < 0 ? "text-red-700" : "text-green-700"} s="Gross profit − expenses" />
      </div>
      <div className="mb-2 mt-5 text-sm font-semibold">Money and stock</div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <C t="Cash collected" v={kes(n(f.collected?.cash) + n(f.collected?.mpesa) + n(f.collected?.bank))} s="After refunds; includes repayments" />
        <C t="Repayments received" v={kes(n(f.repayments))} s="Not counted as revenue" /><C t="Credit given" v={kes(n(f.credit_given))} s="Unpaid part of sales" />
        <C t="Owed to you now" v={kes(n(f.receivables))} s="All customers, today" />
        <C t="Cash" v={kes(n(f.collected?.cash))} /><C t="M-Pesa" v={kes(n(f.collected?.mpesa))} /><C t="Bank" v={kes(n(f.collected?.bank))} />
        <C t="Stock lost (damaged/broken)" v={kes(n(f.stock_loss))} s="At cost; not in the profit above" tone="text-red-700" />
      </div>
      <div className="mt-2 text-xs text-stone-500">{n(f.cancelled_count)} cancelled sale(s) in this period are excluded from revenue. Net operating profit is a simple shop figure (sales − stock cost − expenses). It is not full accounting profit and ignores tax, depreciation and stock losses.</div>
      {(f.expenses_by_category ?? []).length > 0 && <div className="card mt-4"><div className="label">Expenses by category</div><table className="w-full text-sm"><tbody>{f.expenses_by_category.map((e: any) => <tr key={e.name} className="border-t first:border-0"><td className="py-1.5">{e.name}</td><td className="text-right">{kes(n(e.amount))}</td></tr>)}</tbody></table></div>}
      {(f.daily ?? []).length > 0 && <div className="card mt-4"><div className="label">Daily sales</div><div className="space-y-1.5 text-sm">{f.daily.map((d: any) => (
        <div key={d.day} className="flex items-center gap-2"><div className="w-20 text-xs text-stone-500">{new Date(d.day + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short" })}</div>
          <div className="h-4 flex-1 rounded bg-stone-100"><div className="h-4 rounded bg-amber-500" style={{ width: `${(n(d.revenue) / maxDay) * 100}%` }} /></div><div className="w-28 text-right">{kes(n(d.revenue))}</div></div>))}</div></div>}
      <div className="mt-4 flex flex-wrap gap-2 print:hidden"><PrintButton /><a className="btn-ghost" href={`/reports/csv?type=sales&${q}`}>Download sales (CSV)</a><a className="btn-ghost" href={`/reports/csv?type=expenses&${q}`}>Download expenses (CSV)</a></div>
    </div>
  );
}
