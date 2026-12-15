import { NextResponse, type NextRequest } from "next/server";
import { getCtx, canSeeCosts } from "@/lib/ctx";
import { resolvePeriod } from "@/lib/period";

const esc = (v: unknown) => { let s = String(v ?? ""); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

export async function GET(req: NextRequest) {
  const { supabase, role } = await getCtx();
  if (!canSeeCosts(role)) return new NextResponse("Not allowed", { status: 403 });
  const u = req.nextUrl.searchParams; const per = resolvePeriod("custom", u.get("from") ?? "", u.get("to") ?? "");
  let head: string[], rows: unknown[][];
  if (u.get("type") === "expenses") {
    const { data } = await supabase.from("expenses").select("expense_date, title, amount, method, description, voided, expense_categories(name)").gte("expense_date", per.from).lt("expense_date", per.toExcl).order("expense_date");
    head = ["Date", "Category", "Title", "Amount", "Paid by", "Notes", "Voided"];
    rows = (data ?? []).map((r: any) => [r.expense_date, r.expense_categories?.name, r.title, r.amount, r.method, r.description, r.voided ? "yes" : "no"]);
  } else {
    const { data } = await supabase.from("sales").select("created_at, status, subtotal, discount, total, amount_paid, balance_due, customers(full_name)").gte("created_at", per.fromIso).lt("created_at", per.toIso).order("created_at");
    head = ["Date", "Customer", "Status", "Subtotal", "Discount", "Total", "Paid", "Balance"];
    rows = (data ?? []).map((r: any) => [new Date(r.created_at).toLocaleString("en-GB", { timeZone: "Africa/Nairobi" }), r.customers?.full_name ?? "Walk-in", r.status, r.subtotal, r.discount, r.total, r.amount_paid, r.balance_due]);
  }
  const csv = [head, ...rows].map((r) => r.map(esc).join(",")).join("\n");
  return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${u.get("type") ?? "sales"}-${per.from}.csv"` } });
}
