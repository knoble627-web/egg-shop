import Link from "next/link";
import { getCtx, kes, canSeeCosts } from "@/lib/ctx";
import { Flash } from "@/components/Flash";
import { addCustomer } from "@/app/pos-actions";

export default async function Customers({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; q?: string }> }) {
  const sp = await searchParams;
  const { supabase, role } = await getCtx();
  let query = supabase.from("customers").select("id, full_name, phone, customer_type").order("full_name");
  if (sp.q) query = query.or(`full_name.ilike.%${sp.q.replace(/[%,()]/g, "")}%,phone.ilike.%${sp.q.replace(/[%,()]/g, "")}%`);
  const { data: customers } = await query;
  const bal = new Map<string, number>();
  if (canSeeCosts(role)) { const { data: l } = await supabase.from("customer_ledger").select("customer_id, amount"); (l ?? []).forEach((x: any) => bal.set(x.customer_id, (bal.get(x.customer_id) ?? 0) + Number(x.amount))); }
  return (
    <div className="max-w-3xl">
      <h1 className="mb-4 text-xl font-bold">Customers</h1><Flash ok={sp.ok} err={sp.err} />
      <form action={addCustomer} className="card mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="col-span-2"><label className="label">Full name</label><input name="full_name" required className="input" /></div>
        <div><label className="label">Phone</label><input name="phone" className="input" placeholder="07XXXXXXXX" /></div>
        <div><label className="label">Type</label><select name="customer_type" className="input"><option value="retail">Retail</option><option value="wholesale">Wholesale</option><option value="regular">Regular</option><option value="business">Business</option><option value="walk_in">Walk-in</option></select></div>
        <div className="col-span-2 md:col-span-4"><button className="btn">Add customer</button></div>
      </form>
      <form className="mb-3"><input name="q" defaultValue={sp.q} placeholder="Search name or phone..." className="input" /></form>
      <div className="card"><table className="w-full text-sm"><tbody>
        {(customers ?? []).map((c: any) => (<tr key={c.id} className="border-t first:border-0"><td className="py-2.5"><Link className="font-medium text-amber-800 underline" href={`/customers/${c.id}`}>{c.full_name}</Link><div className="text-xs capitalize text-stone-500">{c.customer_type.replace("_", "-")} {c.phone ? `· ${c.phone}` : ""}</div></td>
          {canSeeCosts(role) && <td className={`text-right ${(bal.get(c.id) ?? 0) > 0 ? "font-semibold text-red-700" : "text-stone-400"}`}>{kes(bal.get(c.id) ?? 0)}</td>}</tr>))}
        {(customers ?? []).length === 0 && <tr><td className="py-3 text-stone-500">No customers found.</td></tr>}
      </tbody></table></div>
    </div>
  );
}
