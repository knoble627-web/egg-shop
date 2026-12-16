import { getCtx } from "@/lib/ctx";
import Scanner from "@/components/Scanner";

export default async function ScanPage({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const sp = await searchParams;
  const { supabase, businessId } = await getCtx();
  const mode = sp.mode === "count" ? "count" : "pos";
  const { data: inv } = await supabase.from("inventory").select("qty_eggs, products(id, name, eggs_per_tray, active)");
  const products = (inv ?? []).map((r: any) => ({ id: r.products.id, name: r.products.name, eggs_per_tray: r.products.eggs_per_tray, active: r.products.active, qty: r.qty_eggs })).filter((p: any) => p.active);
  return (<div><h1 className="mb-1 text-xl font-bold">{mode === "pos" ? "Scan eggs for a sale" : "Count stock with the camera"}</h1>
    <div className="mb-3 flex gap-2"><a href="/scan?mode=pos" className={`btn-ghost ${mode === "pos" ? "!bg-amber-100" : ""}`}>For a sale</a><a href="/scan?mode=count" className={`btn-ghost ${mode === "count" ? "!bg-amber-100" : ""}`}>Stock count</a></div>
    {products.length === 0 ? <div className="card text-sm text-stone-500">Add products first.</div> : <Scanner products={products} businessId={businessId!} mode={mode} />}</div>);
}
