import { NavLink } from "@/components/NavLink";
import { getCtx } from "@/lib/ctx";
import { createBusiness, signOut } from "@/app/actions";
import { createClient } from "@/lib/supabase/server";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { businessId, role, bizName, user } = await getCtx();
  if (!businessId) {
    const sb = await createClient();
    const { data: isAdmin } = await sb.rpc("is_app_admin");
    if (!isAdmin) {
      return (
        <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center p-6">
          <h1 className="mb-2 text-xl font-bold">Almost there</h1>
          <p className="mb-4 text-sm text-stone-600">Your account ({user.email}) is not linked to a shop yet. Ask the shop owner to add your email under <b>Staff</b>, then refresh this page.</p>
          <form action={signOut}><button className="btn-ghost">Sign out</button></form>
        </main>
      );
    }
    return (
      <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center p-6">
        <h1 className="mb-1 text-2xl font-bold">Set up your shop</h1>
        <p className="mb-6 text-sm text-stone-500">You will be the Owner of this business.</p>
        <form action={createBusiness} className="card space-y-4">
          <div><label className="label">Business name</label><input name="name" className="input" required minLength={2} placeholder="e.g. Njeri Fresh Eggs" /></div>
          <button className="btn w-full">Create shop</button>
        </form>
      </main>
    );
  }
  let openAlerts = 0; let reviewAdmin = false;
  if (role !== "attendant") {
    const sb2 = await createClient();
    const { count } = await sb2.from("anomaly_alerts").select("id", { count: "exact", head: true }).in("status", ["new", "under_review"]);
    openAlerts = count ?? 0;
    const { data: ra } = await sb2.rpc("is_review_admin"); reviewAdmin = !!ra;
  }
  const links = [
    { href: "/dashboard", label: "Dashboard" },
    { href: "/pos", label: "Point of Sale" },
    { href: "/inventory", label: "Inventory" },
    { href: "/sales", label: "Sales" },
    { href: "/customers", label: "Customers" },
    ...(role !== "attendant" ? [{ href: "/debts", label: "Debts" }, { href: "/expenses", label: "Expenses" }, { href: "/reports", label: "Reports" }, { href: "/health", label: openAlerts > 0 ? `Health Monitor (${openAlerts})` : "Health Monitor" }] : []),
    ...(reviewAdmin ? [{ href: "/review", label: "Claude Review" }] : []),
    ...(role === "owner" ? [{ href: "/products", label: "Products" }, { href: "/employees", label: "Staff" }, { href: "/audit", label: "Audit log" }] : []),
  ];
  return (
    <div className="min-h-screen md:flex">
      <aside className="glass print:hidden border-b md:sticky md:top-0 md:h-screen md:w-60 md:shrink-0 md:overflow-y-auto md:border-b-0 md:border-r">
        <div className="p-4"><div className="gold-text text-lg font-bold"><span className="egg">🥚</span> {bizName}</div><div className="mt-0.5 text-xs capitalize text-stone-500">{role} · {user.email}</div></div>
        <nav className="flex gap-1 overflow-x-auto px-2 pb-2 md:flex-col md:pb-4">
          {links.map((l) => <NavLink key={l.href} href={l.href} label={l.label} />)}
          <form action={signOut}><button className="nav-link w-full text-left !text-stone-500">Sign out</button></form>
        </nav>
      </aside>
      <main className="page min-w-0 flex-1 p-4 md:p-8">{children}</main>
    </div>
  );
}
