import { getCtx } from "@/lib/ctx";
import Pos from "@/components/Pos";

export default async function PosPage() {
  const { supabase, role } = await getCtx();
  const { data: inv } = await supabase.from("inventory").select("qty_eggs, products(id, name, eggs_per_tray, price_tray, price_half_tray, price_loose, active)");
  const products = (inv ?? []).map((r: any) => ({ ...r.products, qty: r.qty_eggs })).filter((p: any) => p.active)
    .map((p: any) => ({ ...p, price_tray: Number(p.price_tray), price_half_tray: Number(p.price_half_tray), price_loose: Number(p.price_loose) }));
  const { data: customers } = await supabase.from("customers").select("id, full_name, phone").order("full_name");
  return (<div><h1 className="mb-4 text-xl font-bold">Point of Sale</h1>
    <Pos products={products} customers={customers ?? []} canDiscount={role === "owner" || role === "manager"} /></div>);
}
