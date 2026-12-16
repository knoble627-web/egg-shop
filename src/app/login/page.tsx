"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function Login() {
  const router = useRouter();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg("");
    const supabase = createClient();
    if (mode === "up") {
      const { data, error } = await supabase.auth.signUp({ email, password });
      if (error) { setMsg(error.message); setBusy(false); return; }
      if (!data.session) { setMsg("Account created. Check your email to confirm, then sign in."); setBusy(false); setMode("in"); return; }
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) { setMsg(error.message); setBusy(false); return; }
    }
    router.push("/dashboard"); router.refresh();
  }
  return (
    <main className="page mx-auto flex min-h-screen max-w-sm flex-col justify-center p-6"><div>
      <h1 className="gold-text mb-1 text-3xl font-bold"><span className="egg">🥚</span> Egg Shop</h1>
      <p className="mb-6 text-sm text-stone-500">{mode === "in" ? "Sign in to your shop" : "Create your account"}</p>
      <form onSubmit={submit} className="card space-y-4">
        <div><label className="label">Email</label><input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <div><label className="label">Password</label><input className="input" type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} /></div>
        {msg && <p className="text-sm text-red-700">{msg}</p>}
        <button className="btn w-full" disabled={busy}>{busy ? "Please wait..." : mode === "in" ? "Sign in" : "Create account"}</button>
      </form>
      <Link href="/forgot" className="mt-4 block text-sm text-stone-500 underline">Forgot password?</Link>
      <button className="mt-3 text-sm text-amber-700 underline" onClick={() => { setMode(mode === "in" ? "up" : "in"); setMsg(""); }}>
        {mode === "in" ? "First time? Create the owner account" : "Already have an account? Sign in"}
      </button>
    </div></main>
  );
}
