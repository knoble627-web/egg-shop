import { redirect } from "next/navigation";
import { getCtx } from "@/lib/ctx";
import { Flash } from "@/components/Flash";
import { addStaff, changeStaff } from "@/app/admin-actions";

export default async function Employees({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const { supabase, role, businessId, user } = await getCtx();
  if (role !== "owner" || !businessId) redirect("/dashboard");
  const { data } = await supabase.rpc("list_members", { p_business: businessId });
  const members: any[] = data ?? [];
  return (
    <div className="max-w-3xl">
      <h1 className="mb-4 text-xl font-bold">Staff</h1><Flash ok={sp.ok} err={sp.err} />
      <div className="card mb-4 text-sm text-stone-600"><b>How to add someone:</b> 1) They open the app's login page and choose <i>Create account</i> with their own email and a password. 2) Come back here, type their email, pick a role and press Add. They then sign in and see only what their role allows.
        <ul className="mt-2 list-disc pl-5 text-xs"><li><b>Attendant:</b> POS, customers, receipts, stock levels.</li><li><b>Manager:</b> everything above plus purchases, expenses, reports, debts, discounts, cancellations and the Health Monitor.</li><li><b>Owner:</b> everything, including prices, staff, the audit log and cost corrections.</li></ul></div>
      <form action={addStaff} className="card mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="col-span-2"><label className="label">Staff email</label><input name="email" type="email" required className="input" /></div>
        <div><label className="label">Role</label><select name="role" className="input" defaultValue="attendant"><option value="attendant">Attendant</option><option value="manager">Manager</option><option value="owner">Owner</option></select></div>
        <div className="flex items-end"><button className="btn w-full">Add staff</button></div>
      </form>
      <div className="card space-y-3">{members.map((m) => (
        <div key={m.user_id} className={`flex flex-wrap items-center justify-between gap-2 border-t pt-3 first:border-0 first:pt-0 ${m.active ? "" : "opacity-60"}`}>
          <div><div className="font-medium">{m.email}{m.user_id === user.id ? " (you)" : ""}</div><div className="text-xs capitalize text-stone-500">{m.role}{m.active ? "" : " · access removed"}</div></div>
          {m.user_id !== user.id && (
            <form action={changeStaff} className="flex gap-2"><input type="hidden" name="user_id" value={m.user_id} />
              <select name="role" defaultValue={m.role} className="input !w-auto !py-1.5"><option value="attendant">Attendant</option><option value="manager">Manager</option><option value="owner">Owner</option></select>
              <select name="active" defaultValue={String(m.active)} className="input !w-auto !py-1.5"><option value="true">Active</option><option value="false">Remove access</option></select>
              <button className="btn-ghost">Save</button></form>)}
        </div>))}</div>
    </div>
  );
}
