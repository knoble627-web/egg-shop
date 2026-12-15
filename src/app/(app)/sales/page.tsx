import Link from "next/link";
import { getCtx, kes, canSeeCosts } from "@/lib/ctx";
import { Flash } from "@/components/Flash";
import { cancelSaleAction } from "@/app/ops-actions";

export default async function Sales({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const { supabase, role } = await getCtx();
  const { data } = await supabase.from("sales").select("id, created_at, status, total, amount_paid, balance_due, customers(full_name)").order("created_at", { ascending: false }).limit(50);
  return (
    <div className="max-w-3xl"><h1 className="mb-4 text-xl font-bold">Sales</h1><Flash ok={sp.ok} err={sp.err} />
      <div className="card"><table className="w-full text-sm"><tbody>
        {(data ?? []).map((s: any) => (
          <tr key={s.id} className={`border-t first:border-0 align-top ${s.status === "cancelled" ? "opacity-50" : ""}`}>
            <td className="py-2.5"><Link href={`/receipt/${s.id}`} className="font-medium text-amber-800 underline">{new Date(s.created_at).toLocaleString("en-GB", { timeZone: "Africa/Nairobi", dateStyle: "short", timeStyle: "short" })}</Link>
              <div className="text-xs text-stone-500">{s.customers?.full_name ?? "Walk-in"} {s.status === "cancelled" ? "· CANCELLED" : Number(s.balance_due) > 0 ? `· owes ${kes(Number(s.balance_due))}` : "· paid"}</div>
              {canSeeCosts(role) && s.status === "confirmed" && (<details className="mt-1 text-xs"><summary className="cursor-pointer text-red-700">Cancel sale</summary>
                <form action={cancelSaleAction} className="mt-1 grid gap-2"><input type="hidden" name="id" value={s.id} />
                  <input name="reason" required placeholder="Reason for cancelling" className="input !py-1.5" />
                  {Number(s.amount_paid) > 0 && <select name="refund" className="input !py-1.5" defaultValue="cash"><option value="cash">Refund {kes(Number(s.amount_paid))} in cash</option><option value="mpesa">Refund {kes(Number(s.amount_paid))} by M-Pesa</option><option value="bank">Refund {kes(Number(s.amount_paid))} by bank</option></select>}
                  <button className="btn-ghost">Confirm cancellation</button></form></details>)}</td>
            <td className="py-2.5 text-right font-semibold">{kes(Number(s.total))}</td></tr>))}
        {(data ?? []).length === 0 && <tr><td className="py-3 text-stone-500">No sales yet.</td></tr>}
      </tbody></table></div></div>
  );
}
