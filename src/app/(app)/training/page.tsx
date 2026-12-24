import { redirect } from "next/navigation";
import { getCtx } from "@/lib/ctx";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { TrainingUpload } from "@/components/TrainingUpload";
import { sendSamples, startTraining, saveModel, deleteSent } from "@/app/teach-actions";

export const maxDuration = 60;
const clean = (v: string | undefined) => (v ?? "").trim().replace(/^["']|["']$/g, "").trim();

export default async function Teach({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const { supabase, role, businessId } = await getCtx();
  const { data: dev } = await supabase.rpc("is_app_admin");
  if (!dev || role !== "owner" || !businessId) redirect("/dashboard"); // developer only
  const key = clean(process.env.ROBOFLOW_API_KEY), ws = clean(process.env.ROBOFLOW_WORKSPACE), project = clean(process.env.ROBOFLOW_PROJECT);
  const ready = !!key && !!project;
  const { data: samples } = await supabase.from("training_samples").select("status").limit(5000);
  const count = (s: string) => (samples ?? []).filter((x: any) => x.status === s).length;
  const fresh = count("new") + count("failed"), sent = count("sent");
  const { data: cs } = await supabase.from("counter_settings").select("model_id").eq("business_id", businessId).maybeSingle();
  const model = cs?.model_id ?? clean(process.env.ROBOFLOW_MODEL_ID);
  const { data: files } = await supabase.storage.from("training-images").list(businessId, { limit: 1000 });
  const raw = (files ?? []).filter((f: any) => f.name && !f.name.startsWith(".") && f.id).length;
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const { data: scans } = await supabase.from("camera_scans").select("detected_count, corrected_count").gte("created_at", since).not("detected_count", "is", null);
  const n = (scans ?? []).length, same = (scans ?? []).filter((x: any) => x.detected_count === x.corrected_count).length, within1 = (scans ?? []).filter((x: any) => Math.abs(x.detected_count - x.corrected_count) <= 1).length;
  let jobs: any[] = [];
  if (key && ws && project) {
    try { const r = await fetch(`https://api.roboflow.com/${ws}/${project}/jobs?api_key=${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(6000), cache: "no-store" }); const j: any = await r.json(); jobs = (Array.isArray(j) ? j : j.jobs ?? []).slice(0, 5); } catch { /* optional panel */ }
  }
  const link = ws && project ? `https://app.roboflow.com/${ws}/${project}` : "https://app.roboflow.com";
  const Step = ({ n, t, children }: { n: number; t: string; children: React.ReactNode }) => <div className="card"><div className="mb-1 flex items-center gap-2"><span className="grid h-7 w-7 place-items-center rounded-full bg-amber-500/20 text-sm font-bold text-amber-700">{n}</span><b>{t}</b></div><div className="text-sm text-stone-600">{children}</div></div>;
  return (
    <div className="max-w-2xl space-y-4"><div><h1 className="mb-1 text-xl font-bold">Teach the counter</h1>
      <p className="text-sm text-stone-500">Every scan staff check and confirm becomes a labelled example. Send those to your model's project, train a new version, and switch the scanner to it. The counter improves from your own shop's photos.</p></div>
      <Flash ok={sp.ok} err={sp.err} />
      {!ready && <div className="card !border-amber-500/40 text-sm">🟠 Roboflow is not fully set up on the server. Add <code>ROBOFLOW_API_KEY</code>, <code>ROBOFLOW_WORKSPACE</code> and <code>ROBOFLOW_PROJECT</code> in your hosting settings, then redeploy.</div>}

      <Step n={1} t="Send the checked photos to Roboflow">
        <p><b>{fresh}</b> waiting · <b>{sent}</b> already sent.{count("failed") ? ` ${count("failed")} failed last time and will be retried.` : ""} Each photo goes with the boxes staff confirmed. Up to 12 are sent per press.</p>
        <form action={sendSamples} className="mt-2"><SubmitButton className="btn" >Send next batch to Roboflow</SubmitButton></form></Step>

      <Step n={2} t="Create a new version in Roboflow">
        <p>Open your project, go to <b>Versions → Create New Version</b>, and check the split (train / valid / test) and that the boxes look right. Roboflow can't create versions from outside, so this one click is yours.</p>
        <a href={link} target="_blank" rel="noreferrer" className="btn-ghost mt-2">Open the Roboflow project ↗</a></Step>

      <Step n={3} t="Train it">
        <p>Press <b>Train</b> in Roboflow, or enter the version number here to queue training from the app (needs a Roboflow plan and key that allow it).</p>
        <form action={startTraining} className="mt-2 flex gap-2"><input name="version" type="number" min="1" placeholder="Version number, e.g. 5" className="input" /><SubmitButton className="btn-ghost whitespace-nowrap">Start training</SubmitButton></form>
        {jobs.length > 0 && <div className="mt-3 text-xs text-stone-500"><div className="label">Recent training jobs (from Roboflow)</div>{jobs.map((j: any, i: number) => <div key={i}>{`Version ${j.version ?? "?"} · ${j.model_type ?? ""} · ${j.status ?? j.state ?? "unknown"}${j.progress != null ? ` · ${j.progress}%` : ""}`}</div>)}</div>}</Step>

      <Step n={4} t="Switch the scanner to the new model">
        <p>When training finishes, copy its model id from Roboflow (the Deploy tab) and paste it here. No redeploy needed. Test it on a counted tray before staff rely on it.</p>
        <p className="mt-1">Now using: <code className="break-all">{model || "none set"}</code></p>
        <form action={saveModel} className="mt-2 flex gap-2"><input name="model" placeholder="workspace/model-id" className="input" /><SubmitButton className="btn whitespace-nowrap">Use this model</SubmitButton></form></Step>

      <div className="card text-sm"><div className="label">How the counter is doing in real use (last 30 days)</div>
        {n === 0 ? <p className="text-stone-500">No scans yet.</p> : <p><b>{n}</b> scans · counted exactly right <b>{Math.round((same / n) * 100)}%</b> · within 1 egg <b>{Math.round((within1 / n) * 100)}%</b>. Corrections are the most valuable training examples. Aim for 95% within 1 egg before relying on it.</p>}</div>

      <div className="card text-sm"><div className="label">Extra photos (unlabelled)</div><p className="mb-2 text-stone-500">{raw} photo(s) uploaded by hand. These have no boxes yet: upload them to Roboflow to label with its tools.</p><TrainingUpload businessId={businessId} initial={raw} /></div>
      {sent > 0 && <form action={deleteSent}><SubmitButton className="btn-ghost">Remove the {sent} photo(s) already sent to Roboflow</SubmitButton></form>}
    </div>
  );
}
