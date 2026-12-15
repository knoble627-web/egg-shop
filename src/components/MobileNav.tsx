"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "./Icons";

type L = { href: string; label: string; icon: string };
const TABS: (L & { fab?: boolean })[] = [
  { href: "/dashboard", label: "Home", icon: "home" }, { href: "/inventory", label: "Stock", icon: "box" },
  { href: "/pos", label: "Sell", icon: "plus", fab: true }, { href: "/customers", label: "Customers", icon: "users" },
];

export function MobileNav({ links, signOut }: { links: L[]; signOut: () => Promise<void> }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const tabHrefs = TABS.map((t) => t.href);
  const more = links.filter((l) => !tabHrefs.includes(l.href));
  const on = (h: string) => path === h || path.startsWith(h + "/");
  return (
    <>
      <div className={`sheet-backdrop ${open ? "open" : ""}`} onClick={() => setOpen(false)} />
      <div className={`sheet ${open ? "open" : ""}`} role="dialog" aria-label="More">
        <div className="sheet-grip" />
        <div className="grid grid-cols-3 gap-3">
          {more.map((l) => (<Link key={l.href} href={l.href} className="sheet-item"><span><Icon name={l.icon} /></span>{l.label}</Link>))}
          <form action={signOut} className="contents"><button className="sheet-item"><span><Icon name="out" /></span>Sign out</button></form>
        </div>
      </div>
      <nav className="tabbar md:hidden print:hidden">
        {TABS.map((t) => t.fab ? (
          <Link key={t.href} href={t.href} className="tab" aria-label="New sale"><span className="fab"><Icon name="plus" size={26} /></span></Link>
        ) : (
          <Link key={t.href} href={t.href} className={`tab ${on(t.href) ? "active" : ""}`}><Icon name={t.icon} /><span>{t.label}</span></Link>))}
        <button className={`tab ${open ? "active" : ""}`} onClick={() => setOpen((o) => !o)}><Icon name="grid" /><span>More</span></button>
      </nav>
    </>
  );
}
