import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx, kes, canSeeCosts } from "@/lib/ctx";

export default async function Debts() {
  const { supabase, role } = await getCtx();
  if (!canSeeCosts(role)) redirect("/dashboard");
  const { data: l } = await supabase.from("customer_ledger").select("customer_id, amount, created_at, entry_type");
  const { data: cs } = await supabase.from("customers").select("id, full_name, phone");
  const bal = new Map<string, number>(); const oldest = new Map<string, string>();
  (l ?? []).forEach((x: any) => { bal.set(x.customer_id, (bal.get(x.customer_id) ?? 0) + Number(x.amount)); if (x.entry_type === "credit_sale" && !oldest.has(x.customer_id)) oldest.set(x.customer_id, x.created_at); });
  const rows = (cs ?? []).map((c: any) => ({ ...c, bal: bal.get(c.id) ?? 0 })).filter((c) => c.bal > 0).sort((a, b) => b.bal - a.bal);
  const total = rows.reduce((s, r) => s + r.bal, 0);
  return (
    <div className="max-w-2xl"><h1 className="mb-4 text-xl font-bold">Customer debts</h1>
      <div className="card mb-4"><div className="label">Total receivables</div><div className="text-3xl font-bold text-red-700">{kes(total)}</div><div className="text-xs text-stone-500">{rows.length} customer(s) owe money</div></div>
      <div className="card"><table className="w-full text-sm"><tbody>{rows.map((r) => (
        <tr key={r.id} className="border-t first:border-0"><td className="py-2.5"><Link href={`/customers/${r.id}`} className="font-medium text-amber-800 underline">{r.full_name}</Link><div className="text-xs text-stone-500">{r.phone ?? ""} {oldest.get(r.id) ? `· owing since ${new Date(oldest.get(r.id)!).toLocaleDateString("en-GB", { timeZone: "Africa/Nairobi" })}` : ""}</div></td><td className="text-right font-semibold">{kes(r.bal)}</td></tr>))}
        {rows.length === 0 && <tr><td className="py-3 text-stone-500">No outstanding debts. 🎉</td></tr>}</tbody></table></div></div>
  );
}
