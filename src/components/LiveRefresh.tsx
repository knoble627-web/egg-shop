"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

let lastRefresh = 0; // shared by every indicator on the page so a change refreshes the data only once

// Subscribes to database changes (respecting each person's access) and refreshes the page data when something changes.
// Failures are swallowed on purpose: live updates are a bonus and must never break a page.
export function LiveRefresh({ tables }: { tables: string[] }) {
  const router = useRouter();
  const [live, setLive] = useState(false);
  const key = tables.join(",");
  useEffect(() => {
    let cleanup = () => {};
    try {
      const sb = createClient(); let t: ReturnType<typeof setTimeout>;
      const bump = () => {
        clearTimeout(t);
        t = setTimeout(() => { if (Date.now() - lastRefresh > 1500) { lastRefresh = Date.now(); router.refresh(); } }, 700);
      };
      // unique name per instance: two components must never share one channel
      let ch = sb.channel("live-" + Math.random().toString(36).slice(2));
      key.split(",").forEach((table) => { ch = ch.on("postgres_changes", { event: "*", schema: "public", table }, bump); });
      ch.subscribe((s) => setLive(s === "SUBSCRIBED"));
      cleanup = () => { clearTimeout(t); sb.removeChannel(ch); };
    } catch (e) { console.warn("Live updates unavailable:", e); }
    return cleanup;
  }, [router, key]);
  return <span className={`live ${live ? "on" : ""}`} title={live ? "Live: updates appear automatically" : "Connecting..."}><i />{live ? "Live" : "..."}</span>;
}
