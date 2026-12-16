import Link from "next/link";
import { getCtx, kes, canSeeCosts } from "@/lib/ctx";
import { Flash } from "@/components/Flash";
import { HeroCarousel } from "@/components/HeroCarousel";
import { Icon } from "@/components/Icons";
import { resolvePeriod } from "@/lib/period";

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const { supabase, role, businessId } = await getCtx();
  const mgr = canSeeCosts(role);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Nairobi" }).format(new Date());
  const start = `${today}T00:00:00+03:00`;
  const [{ data: inv }, { data: ts }, { data: tp }, { data: recent }] = await Promise.all([
    supabase.from("inventory").select("product_id, qty_eggs, products(name, eggs_per_tray, min_stock_eggs, active)"),
    supabase.from("sales").select("total, balance_due").eq("status", "confirmed").gte("created_at", start),
    supabase.from("payments").select("amount").gte("created_at", start),
    supabase.from("sales").select("id, created_at, status, total, balance_due, customers(full_name)").order("created_at", { ascending: false }).limit(8),
  ]);
  const rows = (inv ?? []).map((r: any) => ({ id: r.product_id as string, qty: r.qty_eggs as number, ...r.products })).filter((r: any) => r.active);
  const totalEggs = rows.reduce((s: number, r: any) => s + r.qty, 0);
  const low = rows.filter((r: any) => r.qty > 0 && r.qty <= r.min_stock_eggs), out = rows.filter((r: any) => r.qty === 0);
  const n = (a: any[] | null, k: string) => (a ?? []).reduce((s, x) => s + Number(x[k]), 0);
  const salesToday = n(ts, "total"), creditToday = n(ts, "balance_due"), cashToday = n(tp, "amount");

  let value = 0, owed = 0, monthNet: number | null = null;
  if (mgr) {
    const { data: c } = await supabase.from("inventory_costs").select("product_id, avg_cost_per_egg");
    const m = new Map((c ?? []).map((x: any) => [x.product_id, Number(x.avg_cost_per_egg)]));
    value = rows.reduce((s: number, r: any) => s + r.qty * (m.get(r.id) ?? 0), 0);
    const { data: l } = await supabase.from("customer_ledger").select("amount"); owed = n(l, "amount");
    const per = resolvePeriod("month");
    const { data: f } = await supabase.rpc("financial_summary", { p_business: businessId, p_from: per.fromIso, p_to: per.toIso });
    if (f) monthNet = Number(f.revenue) - Number(f.cogs) - Number(f.expenses);
  }
  const slides = mgr ? [
    { label: "Sales today", value: salesToday, kes: true, sub: `${(ts ?? []).length} sale(s) · ${kes(cashToday)} collected` },
    { label: "Stock value (at cost)", value, kes: true, sub: `${totalEggs.toLocaleString()} eggs · ${(totalEggs / 30).toFixed(1)} trays` },
    { label: "Owed to you", value: owed, kes: true, sub: `${kes(creditToday)} credit given today` },
    ...(monthNet !== null ? [{ label: "Net operating profit · this month", value: monthNet, kes: true, sub: "Sales − stock cost − expenses" }] : []),
  ] : [
    { label: "Your sales today", value: salesToday, kes: true, sub: `${(ts ?? []).length} sale(s)` },
    { label: "Eggs in stock", value: totalEggs, sub: `${(totalEggs / 30).toFixed(1)} trays` },
  ];
  const qa = [{ href: "/pos", label: "New sale", icon: "plus", hi: true }, { href: "/scan", label: "Scan eggs", icon: "camera" }, { href: "/inventory", label: "Stock", icon: "box" },
    ...(mgr ? [{ href: "/expenses", label: "Expense", icon: "tag" }] : []), { href: "/customers", label: "Customers", icon: "users" },
    ...(mgr ? [{ href: "/reports", label: "Reports", icon: "chart" }, { href: "/debts", label: "Debts", icon: "wallet" }] : [])];
  const stat = (t: string, v: string, s?: string) => <div className="card"><div className="label">{t}</div><div className="text-2xl font-bold">{v}</div>{s && <div className="text-xs text-stone-500">{s}</div>}</div>;
  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <HeroCarousel slides={slides} />
      <div className="qa">{qa.map((q) => (<Link key={q.href} href={q.href} className="qa-item"><span className={`qa-circle ${q.hi ? "hi" : ""}`}><Icon name={q.icon} /></span>{q.label}</Link>))}</div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {stat("Eggs in stock", totalEggs.toLocaleString(), `${(totalEggs / 30).toFixed(1)} trays`)}
        {stat("Cash collected today", kes(cashToday), mgr ? "Includes repayments" : undefined)}
        {stat("Low stock", String(low.length), "products")}{stat("Out of stock", String(out.length), "products")}
      </div>
      {(low.length > 0 || out.length > 0) && (
        <div className="card mt-4"><div className="label">Needs attention</div><ul className="space-y-1 text-sm">
          {out.map((r: any) => <li key={r.id}>🔴 {r.name}: out of stock</li>)}
          {low.map((r: any) => <li key={r.id}>🟠 {r.name}: only {r.qty} eggs left (minimum {r.min_stock_eggs})</li>)}</ul></div>)}
      <div className="panel mt-5">
        <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">Recent transactions</h2><Link href="/sales" className="qa-circle !h-9 !w-9" aria-label="All sales"><Icon name="arrow" size={18} /></Link></div>
        <div className="space-y-2">{(recent ?? []).map((s: any) => {
          const kind = s.status === "cancelled" ? "void" : Number(s.balance_due) > 0 ? "credit" : "paid";
          return (
            <Link key={s.id} href={`/receipt/${s.id}`} className={`tx tx-${kind}`}>
              <span className="tx-ic"><Icon name={kind === "paid" ? "check" : kind === "credit" ? "clock" : "x"} size={20} /></span>
              <span className="min-w-0 flex-1"><span className="block truncate font-medium">{s.customers?.full_name ?? "Walk-in sale"}</span>
                <span className="block text-xs text-stone-500">{new Date(s.created_at).toLocaleString("en-GB", { timeZone: "Africa/Nairobi", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</span></span>
              <span className="text-right"><span className="block font-semibold">{kes(Number(s.total))}</span>
                <span className="block text-xs text-stone-500">{kind === "paid" ? "Paid" : kind === "credit" ? `Owes ${kes(Number(s.balance_due))}` : "Cancelled"}</span></span>
            </Link>);
        })}{(recent ?? []).length === 0 && <p className="py-4 text-center text-sm text-stone-500">No sales yet. Tap the + button to make your first one.</p>}</div>
      </div>
    </div>
  );
}
