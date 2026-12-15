import { redirect } from "next/navigation";
import Link from "next/link";
import { getCtx } from "@/lib/ctx";

export default async function Audit({ searchParams }: { searchParams: Promise<{ a?: string }> }) {
  const sp = await searchParams;
  const { supabase, role, businessId } = await getCtx();
  if (role !== "owner" || !businessId) redirect("/dashboard");
  const { data: mem } = await supabase.rpc("list_members", { p_business: businessId });
  const who = new Map<string, string>((mem ?? []).map((m: any) => [m.user_id as string, m.email as string]));
  let q = supabase.from("audit_logs").select("id, created_at, user_id, action, reason, old_value, new_value").order("created_at", { ascending: false }).limit(100);
  if (sp.a) q = q.eq("action", sp.a);
  const { data: rows } = await q;
  const { data: all } = await supabase.from("audit_logs").select("action").order("created_at", { ascending: false }).limit(500);
  const actions = Array.from(new Set((all ?? []).map((x: any) => x.action as string))).sort();
  const show = (v: any) => (v ? Object.entries(v).map(([k, x]) => `${k}: ${typeof x === "object" ? JSON.stringify(x) : x}`).join(", ") : "");
  return (
    <div className="max-w-4xl"><h1 className="mb-1 text-xl font-bold">Audit log</h1>
      <p className="mb-3 text-sm text-stone-500">Every important action, who did it and when. This log cannot be edited or deleted by anyone in the app.</p>
      <div className="mb-3 flex flex-wrap gap-1.5 text-xs"><Link href="/audit" className={`btn-ghost ${!sp.a ? "!bg-amber-100" : ""}`}>All</Link>{actions.map((a) => <Link key={a} href={`/audit?a=${a}`} className={`btn-ghost ${sp.a === a ? "!bg-amber-100" : ""}`}>{a.replace(/_/g, " ")}</Link>)}</div>
      <div className="card"><table className="w-full text-sm"><tbody>{(rows ?? []).map((r: any) => (
        <tr key={r.id} className="border-t align-top first:border-0"><td className="whitespace-nowrap py-2 pr-3 text-xs text-stone-500">{new Date(r.created_at).toLocaleString("en-GB", { timeZone: "Africa/Nairobi", dateStyle: "short", timeStyle: "short" })}</td>
          <td className="py-2"><div className="font-medium capitalize">{String(r.action).replace(/_/g, " ")}</div><div className="text-xs text-stone-500">{who.get(r.user_id) ?? "Unknown user"}{r.reason ? ` · "${r.reason}"` : ""}</div>
            {(r.old_value || r.new_value) && <div className="text-xs text-stone-400">{r.old_value ? `Before: ${show(r.old_value)}  ` : ""}{r.new_value ? `After: ${show(r.new_value)}` : ""}</div>}</td></tr>))}
        {(rows ?? []).length === 0 && <tr><td className="py-3 text-stone-500">Nothing recorded.</td></tr>}</tbody></table></div></div>
  );
}
