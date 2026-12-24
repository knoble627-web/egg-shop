import { NavLink } from "@/components/NavLink";
import { MobileNav } from "@/components/MobileNav";
import { LiveRefresh } from "@/components/LiveRefresh";
import { getCtx } from "@/lib/ctx";
import { createBusiness, signOut } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";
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
          <SubmitButton>Create shop</SubmitButton>
        </form>
      </main>
    );
  }
  let openAlerts = 0; let reviewAdmin = false; let isDev = false;
  if (role !== "attendant") {
    const sb2 = await createClient();
    const { count } = await sb2.from("anomaly_alerts").select("id", { count: "exact", head: true }).in("status", ["new", "under_review"]);
    openAlerts = count ?? 0;
    const { data: ra } = await sb2.rpc("is_review_admin"); reviewAdmin = !!ra;
    const { data: dv } = await sb2.rpc("is_app_admin"); isDev = !!dv;
  }
  const links: { href: string; label: string; icon: string }[] = [
    { href: "/dashboard", label: "Dashboard", icon: "home" },
    { href: "/pos", label: "Point of Sale", icon: "plus" },
    { href: "/inventory", label: "Inventory", icon: "box" },
    { href: "/scan", label: "Egg Scanner", icon: "camera" },
    { href: "/sales", label: "Sales", icon: "receipt" },
    { href: "/customers", label: "Customers", icon: "users" },
    ...(role !== "attendant" ? [{ href: "/debts", label: "Debts", icon: "wallet" }, { href: "/expenses", label: "Expenses", icon: "tag" }, { href: "/reports", label: "Reports", icon: "chart" }, { href: "/stock-counts", label: "Stock counts", icon: "check" },
      { href: "/health", label: openAlerts > 0 ? `Health (${openAlerts})` : "Health Monitor", icon: "shield" }] : []),
    { href: "/account", label: "My account", icon: "staff" },
    ...(isDev && role === "owner" ? [{ href: "/training", label: "Teach the counter", icon: "camera" }] : []),
    ...(reviewAdmin ? [{ href: "/review", label: "Claude Review", icon: "spark" }] : []),
    ...(role === "owner" ? [{ href: "/products", label: "Products", icon: "egg" }, { href: "/employees", label: "Staff", icon: "staff" }, { href: "/audit", label: "Audit log", icon: "log" }, { href: "/settings/reports", label: "Daily report emails", icon: "chart" }] : []),
  ];
  const liveTables = role === "attendant" ? ["sales", "payments", "inventory"] : ["sales", "payments", "inventory", "expenses", "anomaly_alerts"];
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Nairobi", hour: "numeric", hour12: false }).format(new Date())) % 24;
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const initial = (user.email ?? "?").charAt(0).toUpperCase();
  return (
    <div className="min-h-screen md:flex">
      <aside className="glass hidden print:hidden md:sticky md:top-0 md:block md:h-screen md:w-60 md:shrink-0 md:overflow-y-auto md:border-r">
        <div className="p-4"><div className="gold-text text-lg font-bold"><span className="egg">🥚</span> {bizName}</div>
          <div className="mt-1 flex items-center gap-2 text-xs capitalize text-stone-500"><span>{role}</span><LiveRefresh tables={liveTables} /></div><div className="truncate text-xs text-stone-500">{user.email}</div></div>
        <nav className="flex flex-col gap-1 px-2 pb-4">
          {links.map((l) => <NavLink key={l.href} href={l.href} label={l.label} icon={l.icon} />)}
          <form action={signOut}><button className="nav-link w-full text-left !text-stone-500">Sign out</button></form>
        </nav>
      </aside>
      <header className="topbar md:hidden print:hidden">
        <div className="avatar">{initial}</div>
        <div className="min-w-0 flex-1"><div className="text-xs text-stone-500">{greet}</div><div className="truncate font-semibold">{bizName}</div></div>
        <LiveRefresh tables={liveTables} />
      </header>
      <main className="page min-w-0 flex-1 p-4 pb-36 md:p-8 md:pb-8">{children}</main>
      <MobileNav links={links} signOut={signOut} />
    </div>
  );
}
