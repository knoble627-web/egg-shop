"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

// Subscribes to database changes (respecting each person's access) and refreshes the page data when something changes.
export function LiveRefresh({ tables }: { tables: string[] }) {
  const router = useRouter();
  const [live, setLive] = useState(false);
  useEffect(() => {
    const sb = createClient(); let t: ReturnType<typeof setTimeout>;
    const bump = () => { clearTimeout(t); t = setTimeout(() => router.refresh(), 700); };
    let ch = sb.channel("live-" + tables.join("-"));
    tables.forEach((table) => { ch = ch.on("postgres_changes", { event: "*", schema: "public", table }, bump); });
    ch.subscribe((s) => setLive(s === "SUBSCRIBED"));
    return () => { clearTimeout(t); sb.removeChannel(ch); };
  }, [router, tables.join(",")]);
  return <span className={`live ${live ? "on" : ""}`} title={live ? "Live: updates appear automatically" : "Connecting..."}><i />{live ? "Live" : "..."}</span>;
}
