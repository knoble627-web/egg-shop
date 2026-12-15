import { redirect } from "next/navigation";
import { getCtx } from "@/lib/ctx";
import { Flash } from "@/components/Flash";
import { addProduct, updatePrices, toggleProduct } from "@/app/actions";

export default async function Products({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const { supabase, role } = await getCtx();
  if (role !== "owner") redirect("/dashboard");
  const { data: products } = await supabase.from("products").select("*").order("name");
  const N = (name: string, label: string, def?: string) => (
    <div><label className="label">{label}</label><input name={name} type="number" step="any" min="0" defaultValue={def} required className="input" /></div>
  );
  return (
    <div className="max-w-4xl">
      <h1 className="mb-4 text-xl font-bold">Products</h1>
      <Flash ok={sp.ok} err={sp.err} />
      <form action={addProduct} className="card mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="col-span-2 md:col-span-4 font-semibold">Add egg product</div>
        <div className="col-span-2"><label className="label">Name</label><input name="name" required className="input" placeholder="e.g. Large eggs" /></div>
        {N("eggs_per_tray", "Eggs per tray", "30")}{N("min_stock_eggs", "Low-stock level (eggs)", "60")}
        {N("price_tray", "Price per tray (KES)")}{N("price_half_tray", "Price per half-tray")}{N("price_loose", "Price per loose egg")}
        <div className="flex items-end"><button className="btn w-full">Add product</button></div>
      </form>
      <div className="space-y-3">
        {(products ?? []).length === 0 && <p className="text-sm text-stone-500">No products yet. Add your first egg size above.</p>}
        {(products ?? []).map((p: any) => (
          <div key={p.id} className={`card ${p.active ? "" : "opacity-60"}`}>
            <div className="mb-2 flex items-center justify-between"><div className="font-semibold">{p.name} <span className="text-xs font-normal text-stone-500">({p.eggs_per_tray} per tray){p.active ? "" : " · inactive"}</span></div>
              <form action={toggleProduct}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="active" value={String(p.active)} /><button className="btn-ghost">{p.active ? "Deactivate" : "Activate"}</button></form></div>
            <form action={updatePrices} className="grid grid-cols-2 gap-3 md:grid-cols-5">
              <input type="hidden" name="id" value={p.id} />
              {N("price_tray", "Tray", String(p.price_tray))}{N("price_half_tray", "Half-tray", String(p.price_half_tray))}{N("price_loose", "Loose", String(p.price_loose))}{N("min_stock_eggs", "Low-stock level", String(p.min_stock_eggs))}
              <div className="flex items-end"><button className="btn-ghost w-full">Save changes</button></div>
            </form>
          </div>
        ))}
      </div>
    </div>
  );
}
