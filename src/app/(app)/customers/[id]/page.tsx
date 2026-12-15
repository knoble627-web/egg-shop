import { notFound } from "next/navigation";
import { getCtx, kes, canSeeCosts } from "@/lib/ctx";
import { Flash } from "@/components/Flash";
import { PrintButton } from "@/components/PrintButton";
import { repay } from "@/app/pos-actions";

export default async function Customer({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { id } = await params; const sp = await searchParams;
  const { supabase, role, bizName } = await getCtx();
  const { data: c } = await supabase.from("customers").select("*").eq("id", id).maybeSingle();
  if (!c) notFound();
  const { data: balance } = await supabase.rpc("customer_balance", { p_customer: id });
  const bal = Number(balance ?? 0);
  let ledger: any[] = [];
  if (canSeeCosts(role)) { const { data } = await supabase.from("customer_ledger").select("created_at, entry_type, amount").eq("customer_id", id).order("created_at"); ledger = data ?? []; }
  let run = 0;
  const label: Record<string, string> = { credit_sale: "Credit sale", repayment: "Repayment", write_off: "Write-off", reversal: "Reversal" };
  return (
    <div className="max-w-2xl">
      <div className="mb-1 text-xs text-stone-500 hidden print:block">{bizName} · Customer statement</div>
      <h1 className="mb-1 text-xl font-bold">{c.full_name}</h1>
      <p className="mb-4 text-sm text-stone-500">{c.phone ?? "No phone"} · <span className="capitalize">{c.customer_type.replace("_", "-")}</span></p>
      <Flash ok={sp.ok} err={sp.err} />
      <div className="card mb-4"><div className="label">Outstanding debt</div><div className={`text-3xl font-bold ${bal > 0 ? "text-red-700" : "text-green-700"}`}>{kes(bal)}</div></div>
      {bal > 0 && (
        <form action={repay} className="card mb-4 grid grid-cols-2 gap-3 print:hidden">
          <input type="hidden" name="customer_id" value={id} />
          <div className="col-span-2 font-semibold">Record repayment</div>
          <div><label className="label">Amount (KES)</label><input name="amount" type="number" step="any" min="1" max={bal} required className="input" /></div>
          <div><label className="label">Method</label><select name="method" className="input"><option value="cash">Cash</option><option value="mpesa">M-Pesa</option><option value="bank">Bank</option></select></div>
          <div className="col-span-2"><label className="label">M-Pesa code / reference (if any)</label><input name="ref" className="input" maxLength={40} /></div>
          <div className="col-span-2"><button className="btn">Record repayment</button></div>
        </form>)}
      {canSeeCosts(role) && (<div className="card"><div className="mb-2 flex items-center justify-between"><div className="label !mb-0">Statement</div><PrintButton /></div>
        <table className="w-full text-sm"><thead><tr className="text-left text-xs uppercase text-stone-500"><th className="py-1">Date</th><th>Entry</th><th className="text-right">Amount</th><th className="text-right">Balance</th></tr></thead><tbody>
          {ledger.map((l, i) => { run += Number(l.amount); return (<tr key={i} className="border-t"><td className="py-1.5">{new Date(l.created_at).toLocaleDateString("en-GB", { timeZone: "Africa/Nairobi" })}</td><td>{label[l.entry_type]}</td><td className="text-right">{kes(Number(l.amount))}</td><td className="text-right">{kes(run)}</td></tr>); })}
          {ledger.length === 0 && <tr><td colSpan={4} className="py-2 text-stone-500">No debt activity.</td></tr>}</tbody></table></div>)}
    </div>
  );
}
