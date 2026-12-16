import { redirect } from "next/navigation";
import { getCtx, canSeeCosts } from "@/lib/ctx";
import { Flash } from "@/components/Flash";
import { reviewCount } from "@/app/count-actions";

export default async function StockCounts({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const { supabase, role } = await getCtx();
  if (!canSeeCosts(role)) redirect("/dashboard");
  const { data: rows } = await supabase.from("stock_counts").select("id, created_at, counted_eggs, system_eggs, difference, method, status, notes, review_note, products(name)").order("created_at", { ascending: false }).limit(40);
  const pending = (rows ?? []).filter((r: any) => r.status === "pending"), done = (rows ?? []).filter((r: any) => r.status !== "pending");
  const badge: Record<string, string> = { matched: "Matched", approved: "Approved", rejected: "Rejected" };
  return (
    <div className="max-w-3xl"><h1 className="mb-1 text-xl font-bold">Stock counts</h1>
      <p className="mb-3 text-sm text-stone-500">A physical count never changes stock by itself. Approve it only after you are sure the count is right; approving records an adjustment in the stock history and the audit log.</p>
      <Flash ok={sp.ok} err={sp.err} />
      <div className="space-y-3">{pending.map((c: any) => (
        <div key={c.id} className="card"><div className="flex justify-between gap-3"><div><div className="font-semibold">{c.products?.name}</div><div className="text-xs text-stone-500">{new Date(c.created_at).toLocaleString("en-GB", { timeZone: "Africa/Nairobi" })} · {c.method === "camera" ? "camera" : "manual"} count</div></div>
          <div className="text-right"><div className="text-lg font-bold">{c.counted_eggs} <span className="text-sm font-normal text-stone-500">counted</span></div><div className="text-xs text-stone-500">system {c.system_eggs}</div><div className={`text-sm font-semibold ${c.difference < 0 ? "text-red-700" : "text-green-700"}`}>{c.difference > 0 ? "+" : ""}{c.difference} eggs</div></div></div>
          <form action={reviewCount} className="mt-3 grid gap-2 md:grid-cols-[1fr_auto_auto]"><input type="hidden" name="id" value={c.id} />
            <input name="note" placeholder="Note (required to reject)" className="input !py-1.5" maxLength={300} />
            <button name="decision" value="approve" className="btn">Approve &amp; adjust</button><button name="decision" value="reject" className="btn-ghost">Reject</button></form></div>))}
        {pending.length === 0 && <div className="card text-sm text-stone-500">No counts waiting for approval.</div>}</div>
      {done.length > 0 && <div className="card mt-5"><div className="label">History</div><table className="w-full text-sm"><tbody>{done.map((c: any) => (
        <tr key={c.id} className="border-t first:border-0"><td className="py-2">{c.products?.name}<div className="text-xs text-stone-500">{new Date(c.created_at).toLocaleDateString("en-GB", { timeZone: "Africa/Nairobi" })}{c.review_note ? ` · ${c.review_note}` : ""}</div></td>
          <td className="text-right">{c.counted_eggs} vs {c.system_eggs}</td><td className="text-right text-xs text-stone-500">{badge[c.status]}</td></tr>))}</tbody></table></div>}
    </div>
  );
}
