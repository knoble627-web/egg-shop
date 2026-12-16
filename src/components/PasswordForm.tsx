"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export function PasswordForm({ redirectTo }: { redirectTo?: string }) {
  const router = useRouter();
  const [pw, setPw] = useState(""), [pw2, setPw2] = useState(""), [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setMsg(null);
    if (pw.length < 8) return setMsg({ ok: false, t: "Use at least 8 characters." });
    if (pw !== pw2) return setMsg({ ok: false, t: "The two passwords do not match." });
    setBusy(true);
    const { error } = await createClient().auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return setMsg({ ok: false, t: error.message });
    setMsg({ ok: true, t: "Password updated." }); setPw(""); setPw2("");
    if (redirectTo) { router.push(redirectTo); router.refresh(); }
  }
  return (
    <form onSubmit={submit} className="card space-y-4">
      <div><label className="label">New password</label><input className="input" type="password" autoComplete="new-password" required minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} /></div>
      <div><label className="label">Repeat new password</label><input className="input" type="password" autoComplete="new-password" required minLength={8} value={pw2} onChange={(e) => setPw2(e.target.value)} /></div>
      {msg && <p className={`text-sm ${msg.ok ? "text-green-700" : "text-red-700"}`}>{msg.t}</p>}
      <button className="btn w-full" disabled={busy}>{busy ? "Saving..." : "Save new password"}</button>
    </form>
  );
}
