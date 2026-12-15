import { redirect } from "next/navigation";
import { getCtx, kes, canSeeCosts } from "@/lib/ctx";
import { Flash } from "@/components/Flash";
import { recordExpense, voidExpense } from "@/app/ops-actions";
import { todayNairobi } from "@/lib/period";

export default async function Expenses({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const { supabase, role } = await getCtx();
  if (!canSeeCosts(role)) redirect("/dashboard");
  const { data: cats } = await supabase.from("expense_categories").select("id, name").eq("active", true).order("name");
  const { data: rows } = await supabase.from("expenses").select("id, title, amount, expense_date, method, description, voided, void_reason, expense_categories(name)").order("expense_date", { ascending: false }).order("created_at", { ascending: false }).limit(60);
  const month = todayNairobi().slice(0, 7);
  const monthTotal = (rows ?? []).filter((r: any) => !r.voided && String(r.expense_date).startsWith(month)).reduce((s: number, r: any) => s + Number(r.amount), 0);
  return (
    <div className="max-w-3xl">
      <h1 className="mb-4 text-xl font-bold">Expenses</h1><Flash ok={sp.ok} err={sp.err} />
      <div className="card mb-4"><div className="label">This month's expenses</div><div className="text-2xl font-bold">{kes(monthTotal)}</div></div>
      <form action={recordExpense} className="card mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="col-span-2 font-semibold md:col-span-4">Record an expense</div>
        <div className="col-span-2"><label className="label">What was it for?</label><input name="title" required className="input" placeholder="e.g. Fuel for delivery" /></div>
        <div><label className="label">Category</label><select name="category" className="input" required>{(cats ?? []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
        <div><label className="label">Amount (KES)</label><input name="amount" type="number" step="any" min="1" required className="input" /></div>
        <div><label className="label">Date</label><input name="date" type="date" defaultValue={todayNairobi()} required className="input" /></div>
        <div><label className="label">Paid by</label><select name="method" className="input"><option value="cash">Cash</option><option value="mpesa">M-Pesa</option><option value="bank">Bank</option></select></div>
        <div className="col-span-2"><label className="label">Notes (optional)</label><input name="description" className="input" maxLength={300} /></div>
        <div className="col-span-2 md:col-span-4"><button className="btn">Save expense</button></div>
      </form>
      <div className="card"><table className="w-full text-sm"><tbody>
        {(rows ?? []).map((r: any) => (
          <tr key={r.id} className={`border-t first:border-0 align-top ${r.voided ? "opacity-50" : ""}`}>
            <td className="py-2.5"><div className={`font-medium ${r.voided ? "line-through" : ""}`}>{r.title}</div>
              <div className="text-xs text-stone-500">{new Date(r.expense_date + "T00:00:00").toLocaleDateString("en-GB")} · {r.expense_categories?.name} · <span className="capitalize">{r.method}</span>{r.voided ? ` · VOIDED: ${r.void_reason}` : ""}</div>
              {role === "owner" && !r.voided && (<details className="mt-1 text-xs"><summary className="cursor-pointer text-red-700">Void</summary>
                <form action={voidExpense} className="mt-1 flex gap-2"><input type="hidden" name="id" value={r.id} /><input name="reason" required placeholder="Reason" className="input !py-1.5" /><button className="btn-ghost">Confirm void</button></form></details>)}</td>
            <td className="py-2.5 text-right font-semibold">{kes(Number(r.amount))}</td></tr>))}
        {(rows ?? []).length === 0 && <tr><td className="py-3 text-stone-500">No expenses recorded yet.</td></tr>}
      </tbody></table></div>
    </div>
  );
}
