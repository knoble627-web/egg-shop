import { notFound } from "next/navigation";
import { getCtx, kes } from "@/lib/ctx";
import { PrintButton } from "@/components/PrintButton";
import Link from "next/link";

export default async function Receipt({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, bizName } = await getCtx();
  const { data: s } = await supabase.from("sales").select("*, customers(full_name, phone), sale_items(unit, quantity, unit_price, line_total, products(name)), payments(method, amount, mpesa_ref)").eq("id", id).maybeSingle();
  if (!s) notFound();
  const sale: any = s;
  const unit: Record<string, string> = { tray: "tray", half_tray: "half-tray", loose: "loose" };
  return (
    <div className="mx-auto max-w-sm">
      <div className="card text-sm">
        <div className="text-center"><div className="text-lg font-bold">{bizName}</div><div className="text-xs text-stone-500">Receipt · {new Date(sale.created_at).toLocaleString("en-GB", { timeZone: "Africa/Nairobi" })}</div>
          <div className="text-xs text-stone-500">Ref {sale.id.slice(0, 8).toUpperCase()}</div></div>
        {sale.customers && <div className="mt-2">Customer: {sale.customers.full_name}</div>}
        <table className="mt-3 w-full"><tbody>{sale.sale_items.map((i: any, k: number) => (
          <tr key={k} className="border-t"><td className="py-1">{i.products?.name}<div className="text-xs text-stone-500">{i.quantity} {unit[i.unit]} × {kes(Number(i.unit_price))}</div></td><td className="text-right">{kes(Number(i.line_total))}</td></tr>))}</tbody></table>
        <div className="mt-2 space-y-1 border-t pt-2">
          <div className="flex justify-between"><span>Subtotal</span><span>{kes(Number(sale.subtotal))}</span></div>
          {Number(sale.discount) > 0 && <div className="flex justify-between"><span>Discount</span><span>− {kes(Number(sale.discount))}</span></div>}
          <div className="flex justify-between text-base font-bold"><span>Total</span><span>{kes(Number(sale.total))}</span></div>
          {sale.payments.map((p: any, k: number) => <div key={k} className="flex justify-between text-stone-600"><span className="capitalize">Paid · {p.method}{p.mpesa_ref ? ` (${p.mpesa_ref})` : ""}</span><span>{kes(Number(p.amount))}</span></div>)}
          {Number(sale.balance_due) > 0 && <div className="flex justify-between font-semibold text-red-700"><span>Balance owing</span><span>{kes(Number(sale.balance_due))}</span></div>}
        </div>
        <p className="mt-3 text-center text-xs text-stone-500">Thank you for shopping with us.</p>
      </div>
      <div className="mt-4 flex gap-2 print:hidden"><PrintButton /><Link href="/pos" className="btn-ghost">New sale</Link></div>
    </div>
  );
}
