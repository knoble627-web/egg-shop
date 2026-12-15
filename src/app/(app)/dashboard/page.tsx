import { getCtx, kes, canSeeCosts } from "@/lib/ctx";
import { Flash } from "@/components/Flash";

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const { supabase, role } = await getCtx();
  const { data: inv } = await supabase.from("inventory").select("product_id, qty_eggs, products(name, eggs_per_tray, min_stock_eggs, active)");
  const rows = (inv ?? []).map((r: any) => ({ id: r.product_id as string, qty: r.qty_eggs as number, ...r.products })).filter((r: any) => r.active);
  let value: number | null = null;
  if (canSeeCosts(role)) {
    const { data: costs } = await supabase.from("inventory_costs").select("product_id, avg_cost_per_egg");
    const m = new Map((costs ?? []).map((c: any) => [c.product_id, Number(c.avg_cost_per_egg)]));
    value = rows.reduce((s: number, r: any) => s + r.qty * (m.get(r.id) ?? 0), 0);
  }
  const totalEggs = rows.reduce((s: number, r: any) => s + r.qty, 0);
  const low = rows.filter((r: any) => r.qty > 0 && r.qty <= r.min_stock_eggs);
  const out = rows.filter((r: any) => r.qty === 0);
  let sales: { revenue: number; cash: number; credit: number; count: number; debt: number } | null = null;
  if (canSeeCosts(role)) {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Nairobi" }).format(new Date());
    const start = `${today}T00:00:00+03:00`;
    const { data: s } = await supabase.from("sales").select("total, balance_due").eq("status", "confirmed").gte("created_at", start);
    const { data: p } = await supabase.from("payments").select("amount").gte("created_at", start);
    const { data: l } = await supabase.from("customer_ledger").select("amount");
    sales = { revenue: (s ?? []).reduce((a: number, x: any) => a + Number(x.total), 0), credit: (s ?? []).reduce((a: number, x: any) => a + Number(x.balance_due), 0),
      count: (s ?? []).length, cash: (p ?? []).reduce((a: number, x: any) => a + Number(x.amount), 0), debt: (l ?? []).reduce((a: number, x: any) => a + Number(x.amount), 0) };
  }
  const Stat = ({ t, v, s }: { t: string; v: string; s?: string }) => <div className="card"><div className="label">{t}</div><div className="text-2xl font-bold">{v}</div>{s && <div className="text-xs text-stone-500">{s}</div>}</div>;
  return (
    <div>
      <h1 className="mb-4 text-xl font-bold">Dashboard</h1>
      <Flash ok={sp.ok} err={sp.err} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat t="Eggs in stock" v={totalEggs.toLocaleString()} />
        <Stat t="Trays (30-egg equiv.)" v={(totalEggs / 30).toFixed(1)} s="Whole + partial trays" />
        <Stat t="Low stock" v={String(low.length)} />
        <Stat t="Out of stock" v={String(out.length)} />
        {value !== null && <Stat t="Stock value (at cost)" v={kes(value)} s="Weighted average cost" />}
      </div>
      {sales && (<><h2 className="mb-2 mt-6 font-semibold">Today</h2><div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat t="Sales revenue" v={kes(sales.revenue)} s={`${sales.count} sale(s)`} /><Stat t="Cash collected" v={kes(sales.cash)} s="Includes debt repayments" />
        <Stat t="Credit given" v={kes(sales.credit)} s="Unpaid part of today's sales" /><Stat t="Total owed to you" v={kes(sales.debt)} s="All customers" /></div>
        <p className="mt-2 text-xs text-stone-500">Revenue is what was sold. Cash collected is money actually received. Profit and expenses arrive in Phase 4.</p></>)}
      {(low.length > 0 || out.length > 0) && (
        <div className="card mt-4"><div className="label">Needs attention</div><ul className="text-sm">
          {out.map((r: any) => <li key={r.id}>🔴 {r.name}: out of stock</li>)}
          {low.map((r: any) => <li key={r.id}>🟠 {r.name}: only {r.qty} eggs left (minimum {r.min_stock_eggs})</li>)}
        </ul></div>
      )}
    </div>
  );
}
