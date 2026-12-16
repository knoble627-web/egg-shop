"use client";
import { useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

export default function Forgot() {
  const [email, setEmail] = useState(""), [sent, setSent] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const expired = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("expired") === "1";
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr("");
    const { error } = await createClient().auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/auth/callback?next=/reset-password` });
    setBusy(false);
    if (error && /rate|seconds|limit/i.test(error.message)) return setErr("Too many requests. Please wait a few minutes and try again.");
    setSent(true); // same message whether or not the account exists, so nobody can probe which emails are registered
  }
  return (
    <main className="page mx-auto flex min-h-screen max-w-sm flex-col justify-center p-6"><div>
      <h1 className="gold-text mb-1 text-3xl font-bold"><span className="egg">🥚</span> Reset password</h1>
      <p className="mb-6 text-sm text-stone-500">Enter your email and we will send you a link to choose a new password.</p>
      {expired && !sent && <p className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">That link has expired or was already used. Request a new one below.</p>}
      {sent ? <div className="card text-sm">If an account exists for <b>{email}</b>, a reset link is on its way. Check your inbox and spam folder. The link works once and expires after a while.</div> : (
        <form onSubmit={submit} className="card space-y-4"><div><label className="label">Email</label><input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          {err && <p className="text-sm text-red-700">{err}</p>}<button className="btn w-full" disabled={busy}>{busy ? "Sending..." : "Send reset link"}</button></form>)}
      <Link href="/login" className="mt-4 inline-block text-sm text-amber-700 underline">Back to sign in</Link>
    </div></main>
  );
}
