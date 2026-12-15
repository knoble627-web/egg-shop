"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
export function NavLink({ href, label }: { href: string; label: string }) {
  const path = usePathname();
  const active = path === href || path.startsWith(href + "/");
  return <Link href={href} className={`nav-link ${active ? "active" : ""}`}>{label}</Link>;
}
