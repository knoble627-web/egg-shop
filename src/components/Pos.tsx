"use client";
import { useEffect, useMemo, useState, useTransition } from "react";
import { confirmSaleAction } from "@/app/pos-actions";

type P = { id: string; name: string; eggs_per_tray: number; price_tray: number; price_half_tray: number; price_loose: number; qty: number };
type C = { id: string; full_name: string; phone: string | null };
type Unit = "tray" | "half_tray" | "loose";
type Line = { product_id: string; unit: Unit; quantity: number };
type Pay = { method: "cash" | "mpesa" | "bank"; amount: string; ref: string };
const money = (n: number) => "KES " + n.toLocaleString("en-KE", { maximumFractionDigits: 2 });
const eggsPer = (p: P, u: Unit) => (u === "tray" ? p.eggs_per_tray : u === "half_tray" ? p.eggs_per_tray / 2 : 1);
const priceOf = (p: P, u: Unit) => (u === "tray" ? p.price_tray : u === "half_tray" ? p.price_half_tray : p.price_loose);
const unitName = { tray: "tray", half_tray: "half-tray", loose: "loose egg" };

export default function Pos({ products, customers, canDiscount }: { products: P[]; customers: C[]; canDiscount: boolean }) {
  const [cart, setCart] = useState<Line[]>([]);
  const [customer, setCustomer] = useState("");
  const [discount, setDiscount] = useState("0");
  const [pays, setPays] = useState<Pay[]>([]);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const [scanIds, setScanIds] = useState<string[]>([]);
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("pos_draft"); if (!raw) return; sessionStorage.removeItem("pos_draft");
      const d = JSON.parse(raw) as { items: Line[]; scanIds?: string[] };
      const ok = d.items.filter((l) => products.some((p) => p.id === l.product_id) && ["tray", "half_tray", "loose"].includes(l.unit) && l.quantity > 0);
      if (ok.length) setCart(ok); if (d.scanIds) setScanIds(d.scanIds);
    } catch { /* ignore a damaged draft */ }
  }, [products]);
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const add = (product_id: string, unit: Unit) => setCart((c) => {
    const i = c.findIndex((l) => l.product_id === product_id && l.unit === unit);
    return i >= 0 ? c.map((l, k) => (k === i ? { ...l, quantity: l.quantity + 1 } : l)) : [...c, { product_id, unit, quantity: 1 }];
  });
  const setQty = (i: number, q: number) => setCart((c) => (q <= 0 ? c.filter((_, k) => k !== i) : c.map((l, k) => (k === i ? { ...l, quantity: q } : l))));

  const used = (pid: string) => cart.filter((l) => l.product_id === pid).reduce((s, l) => s + l.quantity * eggsPer(byId.get(pid)!, l.unit), 0);
  const subtotal = cart.reduce((s, l) => s + l.quantity * priceOf(byId.get(l.product_id)!, l.unit), 0);
  const disc = canDiscount ? Math.max(0, Number(discount) || 0) : 0;
  const total = Math.max(0, subtotal - disc);

  // Apply payments; any excess must come out of cash (that excess is the change given back)
  const calc = useMemo(() => {
    const rows = pays.map((p) => ({ ...p, amt: Math.max(0, Number(p.amount) || 0) })).filter((p) => p.amt > 0);
    const raw = rows.reduce((s, r) => s + r.amt, 0);
    let excess = Math.max(0, raw - total);
    const applied = rows.map((r) => ({ ...r }));
    for (let i = applied.length - 1; i >= 0 && excess > 0; i--) if (applied[i].method === "cash") { const t = Math.min(excess, applied[i].amt); applied[i].amt -= t; excess -= t; }
    const kept = applied.filter((r) => r.amt > 0);
    const paid = kept.reduce((s, r) => s + r.amt, 0);
    return { kept, paid, change: Math.max(0, raw - total) - excess, badExcess: excess > 0, balance: Math.max(0, total - paid) };
  }, [pays, total]);

  const addPay = (method: Pay["method"]) => setPays((x) => {
    const raw = x.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    return [...x, { method, amount: String(Math.max(0, total - raw)), ref: "" }];
  });

  const submit = () => {
    setError("");
    if (cart.length === 0) return setError("Add at least one item.");
    if (disc > subtotal) return setError("Discount cannot exceed the subtotal.");
    if (calc.badExcess) return setError("Overpayment can only be given back as cash change. Reduce the M-Pesa/bank amount.");
    if (calc.balance > 0 && !customer) return setError("Select a customer to sell on credit or take a part-payment.");
    for (const l of cart) { const p = byId.get(l.product_id)!; if (used(p.id) > p.qty) return setError(`Not enough ${p.name} in stock (${p.qty} eggs available).`); }
    start(async () => {
      const r = await confirmSaleAction({
        customer_id: customer || null, discount: disc, items: cart, scan_ids: scanIds,
        payments: calc.kept.map((k) => ({ method: k.method, amount: k.amt, ref: k.ref.trim() || undefined })),
      });
      if (r?.error) setError(r.error);
    });
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-3">
        <a href="/scan?mode=pos" className="btn-ghost w-full py-3">📷 Scan eggs with the camera</a>
        {products.length === 0 && <p className="text-sm text-stone-500">No active products yet.</p>}
        {products.map((p) => (
          <div key={p.id} className="card">
            <div className="flex justify-between"><b>{p.name}</b><span className={`text-xs ${p.qty - used(p.id) <= 0 ? "text-red-700" : "text-stone-500"}`}>{Math.max(0, p.qty - used(p.id))} eggs left</span></div>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {(["tray", "half_tray", "loose"] as Unit[]).map((u) => (
                <button key={u} type="button" onClick={() => add(p.id, u)} className="btn-ghost flex-col py-3"><span>+ {unitName[u]}</span><span className="text-xs text-stone-500">{money(priceOf(p, u))}</span></button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div id="cart" className="card h-fit space-y-4">
        <div className="font-semibold">Current sale</div>
        {cart.length === 0 && <p className="text-sm text-stone-500">Tap a product button to add it.</p>}
        {cart.map((l, i) => { const p = byId.get(l.product_id)!; return (
          <div key={i} className="flex items-center gap-2 text-sm">
            <div className="flex-1">{p.name} <span className="text-stone-500">· {unitName[l.unit]}</span></div>
            <button type="button" className="btn-ghost px-3" onClick={() => setQty(i, l.quantity - 1)}>−</button>
            <input className="input w-16 text-center" type="number" min="0" value={l.quantity} onChange={(e) => setQty(i, Math.floor(Number(e.target.value) || 0))} />
            <button type="button" className="btn-ghost px-3" onClick={() => setQty(i, l.quantity + 1)}>+</button>
            <div className="w-24 text-right">{money(l.quantity * priceOf(p, l.unit))}</div>
          </div>); })}
        <div><label className="label">Customer (needed only if they owe you)</label>
          <select className="input" value={customer} onChange={(e) => setCustomer(e.target.value)}>
            <option value="">Walk-in (no customer)</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.full_name}{c.phone ? ` · ${c.phone}` : ""}</option>)}
          </select></div>
        {canDiscount && <div><label className="label">Discount (KES)</label><input className="input" type="number" min="0" value={discount} onChange={(e) => setDiscount(e.target.value)} /></div>}
        <div className="space-y-1 border-t pt-3 text-sm"><div className="flex justify-between"><span>Subtotal</span><span>{money(subtotal)}</span></div>
          {disc > 0 && <div className="flex justify-between"><span>Discount</span><span>− {money(disc)}</span></div>}
          <div className="flex justify-between text-lg font-bold"><span>Total</span><span>{money(total)}</span></div></div>
        <div className="space-y-2">
          <div className="label !mb-0">How is the customer paying?</div>
          <div className="grid grid-cols-3 gap-2">
            {(["cash", "mpesa", "bank"] as const).map((m) => (
              <button key={m} type="button" className="btn-ghost py-3" onClick={() => addPay(m)}>+ {m === "cash" ? "Cash" : m === "mpesa" ? "M-Pesa" : "Bank"}</button>))}
          </div>
          <p className="text-xs text-stone-500">Tap a method, then type the amount received. Tap two methods for a split payment. Part-payments need a customer selected.</p>
          {pays.length === 0 && cart.length > 0 && <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">No payment entered: this sale will be recorded as CREDIT (the customer owes the full amount).</p>}
          {pays.map((p, i) => (
            <div key={i} className="grid grid-cols-[6.5rem_1fr_auto] gap-2">
              <select className="input" value={p.method} onChange={(e) => setPays((x) => x.map((r, k) => (k === i ? { ...r, method: e.target.value as Pay["method"] } : r)))}><option value="cash">Cash</option><option value="mpesa">M-Pesa</option><option value="bank">Bank</option></select>
              <input className="input" type="number" min="0" placeholder="Amount received (KES)" value={p.amount} onChange={(e) => setPays((x) => x.map((r, k) => (k === i ? { ...r, amount: e.target.value } : r)))} />
              <button type="button" className="btn-ghost" onClick={() => setPays((x) => x.filter((_, k) => k !== i))}>✕</button>
              {p.method !== "cash" && <input className="input col-span-3" placeholder={p.method === "mpesa" ? "M-Pesa code (e.g. QWE123ABCD)" : "Bank reference"} value={p.ref} onChange={(e) => setPays((x) => x.map((r, k) => (k === i ? { ...r, ref: e.target.value } : r)))} />}
            </div>))}
          <div className="flex justify-between text-sm"><span>Paid so far</span><b>{money(calc.paid)}</b></div>
          {calc.change > 0 && <div className="flex justify-between text-sm text-green-700"><span>Change to give</span><b>{money(calc.change)}</b></div>}
          {calc.balance > 0 && cart.length > 0 && <div className="flex justify-between text-sm text-red-700"><span>Balance on credit</span><b>{money(calc.balance)}</b></div>}
        </div>
        {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        <button type="button" className="btn w-full py-3 text-base" disabled={pending || cart.length === 0} onClick={submit}>{pending ? "Saving..." : "Confirm sale"}</button>
      </div>
      {cart.length > 0 && (
        <div className="posbar md:hidden"><div><div className="text-xs text-stone-500">{cart.reduce((a, l) => a + l.quantity, 0)} items</div><div className="text-lg font-bold">{money(total)}</div></div><a href="#cart" className="btn">Checkout</a></div>)}
    </div>
  );
}
