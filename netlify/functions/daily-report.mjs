// Netlify scheduled function: runs every day at 18:30 UTC = 21:30 Nairobi time. Change the cron below to change the time (it is in UTC).
export default async () => {
  const base = process.env.SITE_URL || process.env.URL;
  if (!base || !process.env.CRON_SECRET) { console.error("SITE_URL or CRON_SECRET is not set"); return; }
  const res = await fetch(`${base}/api/cron/daily-report`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
  console.log("daily report:", res.status, await res.text());
};
export const config = { schedule: "30 18 * * *" };
