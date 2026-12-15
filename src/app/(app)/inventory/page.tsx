import { getCtx, kes, canSeeCosts } from "@/lib/ctx";
import { Flash } from "@/components/Flash";
import { receiveStock } from "@/app/actions";
import { recordLoss, correctPurchaseCost } from "@/app/ops-actions";

export default async function Inventory({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const { supabase, role } = await getCtx();
  const costs = canSeeCosts(role);
  const { data: inv } = await supabase.from("inventory").select("product_id, qty_eggs, products(name, eggs_per_tray, min_stock_eggs, active)");
  const rows = (inv ?? []).map((r: any) => ({ id: r.product_id as string, qty: r.qty_eggs as number, ...r.products })).filter((r: any) => r.active);
  const avg = new Map<string, number>();
  let moves: any[] = [];
  let purchases: any[] = [];
  if (role === "owner") {
    const { data: pu } = await supabase.from("inventory_movements").select("id, created_at, qty_eggs, unit_cost, reason, products(name)").eq("movement_type", "purchase").order("created_at", { ascending: false }).limit(15);
    purchases = pu ?? [];
  }
  if (costs) {
    const { data: c } = await supabase.from("inventory_costs").select("product_id, avg_cost_per_egg");
    (c ?? []).forEach((x: any) => avg.set(x.product_id, Number(x.avg_cost_per_egg)));
    const { data: m } = await supabase.from("inventory_movements").select("created_at, movement_type, qty_eggs, unit_cost, reason, products(name)").order("created_at", { ascending: false }).limit(25);
    moves = m ?? [];
  }
  return (
    <div className="max-w-4xl">
      <h1 className="mb-4 text-xl font-bold">Inventory</h1>
      <Flash ok={sp.ok} err={sp.err} />
      <div className="card mb-6 overflow-x-auto"><table className="w-full text-sm">
        <thead><tr className="text-left text-xs uppercase text-stone-500"><th className="py-2">Product</th><th>Eggs</th><th>Trays</th><th>Status</th>{costs && <><th>Avg cost/egg</th><th>Value</th></>}</tr></thead>
        <tbody>{rows.map((r: any) => (
          <tr key={r.id} className="border-t border-stone-100"><td className="py-2 font-medium">{r.name}</td><td>{r.qty}</td>
            <td>{Math.floor(r.qty / r.eggs_per_tray)} + {r.qty % r.eggs_per_tray}</td>
            <td>{r.qty === 0 ? "🔴 Out" : r.qty <= r.min_stock_eggs ? "🟠 Low" : "🟢 OK"}</td>
            {costs && <><td>{kes(avg.get(r.id) ?? 0)}</td><td>{kes(r.qty * (avg.get(r.id) ?? 0))}</td></>}</tr>
        ))}{rows.length === 0 && <tr><td colSpan={6} className="py-4 text-stone-500">No active products. {role === "owner" ? "Add products first." : "Ask the owner to add products."}</td></tr>}</tbody>
      </table></div>
      {costs && rows.length > 0 && (
        <form action={receiveStock} className="card mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="col-span-2 md:col-span-4 font-semibold">Receive stock (purchase)</div>
          <div className="col-span-2"><label className="label">Product</label><select name="product_id" className="input" required>{rows.map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
          <div><label className="label">Trays</label><input name="trays" type="number" min="0" step="1" defaultValue="0" className="input" required /></div>
          <div><label className="label">Loose eggs</label><input name="loose" type="number" min="0" step="1" defaultValue="0" className="input" required /></div>
          <div className="col-span-2"><label className="label">Total cost incl. transport (KES)</label><input name="total_cost" type="number" min="0" step="any" className="input" required /></div>
          <div className="col-span-2"><label className="label">Supplier / reference (optional)</label><input name="note" className="input" maxLength={200} /></div>
          <label className="col-span-2 flex items-center gap-2 text-xs text-stone-600 md:col-span-4"><input type="checkbox" name="confirm" /> Yes, this cost is correct even if it is higher than my selling price (only needed if the system warns you)</label>
          <div className="col-span-2 md:col-span-4"><button className="btn">Confirm stock received</button></div>
        </form>
      )}
      {role === "owner" && purchases.length > 0 && (
        <div className="card mb-6"><div className="label">Recent purchases (owner: fix a wrongly typed cost)</div>
          <div className="divide-y text-sm">{purchases.map((pu: any) => (
            <div key={pu.id} className="py-2.5"><div className="flex justify-between gap-2"><div><b>{pu.products?.name}</b> · {pu.qty_eggs} eggs<div className="text-xs text-stone-500">{new Date(pu.created_at).toLocaleDateString("en-GB", { timeZone: "Africa/Nairobi" })}{pu.reason ? ` · ${pu.reason}` : ""}</div></div>
              <div className="text-right"><div className="font-semibold">{kes(pu.qty_eggs * Number(pu.unit_cost))}</div><div className="text-xs text-stone-500">{kes(Number(pu.unit_cost))} per egg</div></div></div>
              <details className="mt-1 text-xs"><summary className="cursor-pointer text-amber-800">Correct this cost</summary>
                <form action={correctPurchaseCost} className="mt-2 grid gap-2 md:grid-cols-[1fr_2fr_auto]"><input type="hidden" name="id" value={pu.id} />
                  <input name="total" type="number" step="any" min="0" required placeholder="Correct TOTAL cost (KES)" className="input !py-1.5" />
                  <input name="reason" required minLength={3} placeholder="Reason, e.g. typed an extra zero" className="input !py-1.5" />
                  <button className="btn-ghost">Save correction</button></form></details></div>))}</div></div>
      )}
      {costs && rows.length > 0 && (
        <form action={recordLoss} className="card mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="col-span-2 font-semibold md:col-span-4">Write off damaged or broken eggs</div>
          <div className="col-span-2"><label className="label">Product</label><select name="product_id" className="input" required>{rows.map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
          <div><label className="label">Eggs</label><input name="eggs" type="number" min="1" step="1" required className="input" /></div>
          <div><label className="label">Type</label><select name="type" className="input"><option value="breakage">Broken</option><option value="damage">Damaged / spoilt</option></select></div>
          <div className="col-span-2 md:col-span-4"><label className="label">Reason</label><input name="reason" required minLength={3} maxLength={200} className="input" placeholder="e.g. tray dropped during delivery" /></div>
          <div className="col-span-2 md:col-span-4"><button className="btn">Write off eggs</button></div>
        </form>
      )}
      {costs && (
        <div className="card overflow-x-auto"><div className="label">Recent stock movements</div><table className="w-full text-sm"><tbody>
          {moves.map((m: any, i: number) => (
            <tr key={i} className="border-t border-stone-100"><td className="py-2 text-stone-500">{new Date(m.created_at).toLocaleString("en-GB", { timeZone: "Africa/Nairobi" })}</td>
              <td>{m.products?.name}</td><td className="capitalize">{m.movement_type}</td><td className={m.qty_eggs < 0 ? "text-red-700" : "text-green-700"}>{m.qty_eggs > 0 ? "+" : ""}{m.qty_eggs}</td><td className="text-stone-500">{m.reason ?? ""}</td></tr>
          ))}{moves.length === 0 && <tr><td className="py-2 text-stone-500">No movements yet.</td></tr>}
        </tbody></table></div>
      )}
    </div>
  );
}
