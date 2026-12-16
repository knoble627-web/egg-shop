export type DailyReport = {
  business_name: string; date: string; revenue: number; sale_count: number; cancelled_count: number; cogs: number; expenses: number; credit_given: number; repayments: number;
  collected: { cash: number; mpesa: number; bank: number }; receivables: number; stock_loss: number; eggs_sold: { name: string; eggs: number }[];
  low_stock: { name: string; eggs: number }[]; out_of_stock: string[]; pending_counts: number;
  alerts: { critical: number; high: number; medium: number; low: number; top: { severity: string; title: string; description: string }[] };
};
const kes = (n: number) => "KES " + Number(n).toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const prettyDate = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export function buildReportEmail(r: DailyReport) {
  const gross = r.revenue - r.cogs, net = gross - r.expenses, collected = r.collected.cash + r.collected.mpesa + r.collected.bank;
  const openAlerts = r.alerts.critical + r.alerts.high + r.alerts.medium + r.alerts.low;
  const subject = `${r.business_name} daily report, ${prettyDate(r.date)}: ${kes(r.revenue)} sales${r.alerts.critical + r.alerts.high > 0 ? " (needs attention)" : ""}`;
  const row = (k: string, v: string, strong = false) => `<tr><td style="padding:6px 0;color:#b39a85">${esc(k)}</td><td style="padding:6px 0;text-align:right;${strong ? "font-weight:700;color:#F0DFCE" : "color:#ead8c6"}">${esc(v)}</td></tr>`;
  const section = (t: string, body: string) => `<div style="margin-top:18px;padding:16px;border-radius:14px;background:#2c1e18;border:1px solid #493027"><div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#D0A988;margin-bottom:8px">${esc(t)}</div>${body}</div>`;
  const html = `<!doctype html><html><body style="margin:0;background:#211713;font-family:Segoe UI,Arial,sans-serif"><div style="max-width:560px;margin:0 auto;padding:24px;color:#ead8c6">
    <div style="font-size:13px;color:#b39a85">🥚 ${esc(r.business_name)} · daily report</div><div style="font-size:20px;font-weight:700;color:#F0DFCE;margin:2px 0 14px">${esc(prettyDate(r.date))}</div>
    <div style="padding:20px;border-radius:18px;background:linear-gradient(180deg,#765038,#493027 55%,#2c1e18);border:1px solid #765038"><div style="font-size:13px;color:#d6c0aa">Sales today</div><div style="font-size:34px;font-weight:700;color:#F0DFCE">${esc(kes(r.revenue))}</div><div style="font-size:13px;color:#d6c0aa">${r.sale_count} sale(s) · ${esc(kes(collected))} collected${r.cancelled_count ? ` · ${r.cancelled_count} cancelled` : ""}</div></div>
    ${section("Profit today", `<table width="100%" style="border-collapse:collapse;font-size:14px">${row("Sales revenue", kes(r.revenue))}${row("Cost of eggs sold", kes(r.cogs))}${row("Gross profit", kes(gross))}${row("Expenses", kes(r.expenses))}${row("Net operating profit", kes(net), true)}</table><div style="font-size:11px;color:#8c6f5c;margin-top:6px">Simple shop profit (sales − egg cost − expenses). Stock lost to breakage: ${esc(kes(r.stock_loss))}, not included.</div>`)}
    ${section("Money", `<table width="100%" style="border-collapse:collapse;font-size:14px">${row("Cash", kes(r.collected.cash))}${row("M-Pesa", kes(r.collected.mpesa))}${row("Bank", kes(r.collected.bank))}${row("Credit given today", kes(r.credit_given))}${row("Debts repaid today", kes(r.repayments))}${row("Total owed to you", kes(r.receivables), true)}</table>`)}
    ${section("Eggs sold", r.eggs_sold.length ? `<table width="100%" style="border-collapse:collapse;font-size:14px">${r.eggs_sold.map((e) => row(e.name, `${e.eggs} eggs (${(e.eggs / 30).toFixed(1)} trays)`)).join("")}</table>` : `<div style="font-size:14px;color:#b39a85">No sales today.</div>`)}
    ${section("Stock", `<div style="font-size:14px">${r.out_of_stock.map((n) => `🔴 ${esc(n)}: out of stock`).join("<br>")}${r.out_of_stock.length && r.low_stock.length ? "<br>" : ""}${r.low_stock.map((l) => `🟠 ${esc(l.name)}: ${l.eggs} eggs left`).join("<br>")}${!r.out_of_stock.length && !r.low_stock.length ? "All products above their low-stock level." : ""}${r.pending_counts ? `<br><br>⚠ ${r.pending_counts} stock count(s) waiting for approval.` : ""}</div>`)}
    ${section(`Health Monitor · ${openAlerts} open alert(s)`, `<div style="font-size:14px">${openAlerts === 0 ? "No open alerts. ✅" : `Critical ${r.alerts.critical} · High ${r.alerts.high} · Medium ${r.alerts.medium} · Low ${r.alerts.low}<br><br>${r.alerts.top.map((a) => `<b style="text-transform:capitalize">${esc(a.severity)}:</b> ${esc(a.title)}<br><span style="color:#b39a85;font-size:12px">${esc(a.description)}</span>`).join("<br><br>")}`}</div><div style="font-size:11px;color:#8c6f5c;margin-top:8px">An alert is a reason to check a record, not proof that anyone did something wrong.</div>`)}
    <div style="margin-top:20px;font-size:11px;color:#8c6f5c;text-align:center">Sent automatically each evening. Recipients can be changed by the owner in the app under Daily report emails.</div></div></body></html>`;
  const text = [`${r.business_name} daily report, ${prettyDate(r.date)}`, "",
    `Sales: ${kes(r.revenue)} (${r.sale_count} sales, ${r.cancelled_count} cancelled)`, `Collected: ${kes(collected)} (cash ${kes(r.collected.cash)}, M-Pesa ${kes(r.collected.mpesa)}, bank ${kes(r.collected.bank)})`,
    `Gross profit: ${kes(gross)}   Expenses: ${kes(r.expenses)}   Net operating profit: ${kes(net)}`, `Credit given: ${kes(r.credit_given)}   Repaid: ${kes(r.repayments)}   Owed to you: ${kes(r.receivables)}`,
    `Eggs sold: ${r.eggs_sold.map((e) => `${e.name} ${e.eggs}`).join(", ") || "none"}`, `Out of stock: ${r.out_of_stock.join(", ") || "none"}   Low stock: ${r.low_stock.map((l) => `${l.name} (${l.eggs})`).join(", ") || "none"}`,
    `Open alerts: critical ${r.alerts.critical}, high ${r.alerts.high}, medium ${r.alerts.medium}, low ${r.alerts.low}`, ...r.alerts.top.map((a) => ` - ${a.severity}: ${a.title}`)].join("\n");
  return { subject, html, text };
}
