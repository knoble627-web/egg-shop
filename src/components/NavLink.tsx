"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "./Icons";
export function NavLink({ href, label, icon }: { href: string; label: string; icon?: string }) {
  const path = usePathname();
  const active = path === href || path.startsWith(href + "/");
  return <Link href={href} className={`nav-link ${active ? "active" : ""}`}><span className="flex items-center gap-2.5">{icon && <Icon name={icon} size={18} />}{label}</span></Link>;
}
