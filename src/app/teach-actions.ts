"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/ctx";
import { toVoc } from "@/lib/voc";

const go = (k: "ok" | "err", m: string): never => redirect(`/training?${k}=${encodeURIComponent(m)}`);
const clean = (v: string | undefined) => (v ?? "").trim().replace(/^["']|["']$/g, "").trim();
const rf = () => ({ key: clean(process.env.ROBOFLOW_API_KEY), ws: clean(process.env.ROBOFLOW_WORKSPACE), project: clean(process.env.ROBOFLOW_PROJECT), label: clean(process.env.ROBOFLOW_CLASS) || "egg" });
const BATCH = 12;

// Teaching the counter is limited to the app developer (an app_admins email): checked here AND in the database.
async function owner() {
  const c = await getCtx();
  const { data: dev } = await c.supabase.rpc("is_app_admin");
  if (!dev || c.role !== "owner" || !c.businessId) redirect("/dashboard");
  return { ...c, businessId: c.businessId };
}
const splitFor = (id: string) => { const n = parseInt(id.slice(-1), 16); return n < 12 ? "train" : n < 15 ? "valid" : "test"; };

// Sends the next batch of corrected scans (photo + the boxes people checked) to the Roboflow project.
export async function sendSamples() {
  const { supabase, businessId } = await owner();
  const { key, project, label } = rf();
  if (!key || !project) return go("err", "Roboflow is not fully set up: ROBOFLOW_API_KEY and ROBOFLOW_PROJECT are needed on the server.");
  const { data: rows } = await supabase.from("training_samples").select("id, image_path, width, height, boxes").in("status", ["new", "failed"]).order("created_at").limit(BATCH);
  if (!rows?.length) return go("ok", "Nothing new to send.");
  let sent = 0; const errors: string[] = [];
  const one = async (r: any) => {
    const name = `eggshop-${r.id}.jpg`;
    try {
      const dl = await supabase.storage.from("training-images").download(r.image_path);
      if (dl.error || !dl.data) throw new Error("photo not found in storage");
      const fd = new FormData(); fd.append("file", dl.data, name); fd.append("name", name); fd.append("split", splitFor(r.id)); fd.append("tag", "eggshop-app");
      const up = await fetch(`https://api.roboflow.com/dataset/${encodeURIComponent(project)}/upload?name=${encodeURIComponent(name)}&split=${splitFor(r.id)}`, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: fd, signal: AbortSignal.timeout(25_000) });
      const j: any = await up.json().catch(() => ({}));
      if (!up.ok || !(j.id || j.image?.id)) throw new Error(String(j.error?.message ?? j.message ?? `upload failed (${up.status})`).slice(0, 120));
      const imageId = String(j.id ?? j.image?.id);
      if (!j.duplicate) {
        const an = await fetch(`https://api.roboflow.com/dataset/${encodeURIComponent(project)}/annotate/${encodeURIComponent(imageId)}?name=${encodeURIComponent(`eggshop-${r.id}.xml`)}`, {
          method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "text/plain" }, body: toVoc(name, r.width, r.height, r.boxes, label), signal: AbortSignal.timeout(25_000) });
        if (!an.ok) { const aj: any = await an.json().catch(() => ({})); throw new Error("labels rejected: " + String(aj.error?.message ?? aj.message ?? an.status).slice(0, 100)); }
      }
      await supabase.rpc("mark_training_sample", { p_id: r.id, p_status: "sent", p_rf_id: imageId, p_error: null }); sent++;
    } catch (e: any) {
      const msg = String(e?.message ?? e).slice(0, 150); errors.push(msg);
      await supabase.rpc("mark_training_sample", { p_id: r.id, p_status: "failed", p_rf_id: null, p_error: msg });
    }
  };
  for (let i = 0; i < rows.length; i += 4) await Promise.all(rows.slice(i, i + 4).map(one));
  revalidatePath("/training");
  return errors.length ? go(sent ? "ok" : "err", `Sent ${sent} of ${rows.length}. First problem: ${errors[0]}`) : go("ok", `Sent ${sent} photo(s) with their boxes to Roboflow.`);
}

// Queues training on a dataset version you created in Roboflow.
export async function startTraining(fd: FormData) {
  await owner();
  const { key, ws, project } = rf();
  const v = z.coerce.number().int().positive().safeParse(fd.get("version"));
  if (!v.success) return go("err", "Enter the version number you created in Roboflow (for example 5).");
  if (!key || !ws || !project) return go("err", "ROBOFLOW_API_KEY, ROBOFLOW_WORKSPACE and ROBOFLOW_PROJECT are needed on the server.");
  try {
    const res = await fetch(`https://api.roboflow.com/${encodeURIComponent(ws)}/${encodeURIComponent(project)}/jobs?api_key=${encodeURIComponent(key)}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(25_000),
      body: JSON.stringify({ version: v.data, model_type: clean(process.env.ROBOFLOW_TRAIN_MODEL_TYPE) || "rfdetr-nano", epochs: 100 }) });
    const j: any = await res.json().catch(() => ({}));
    if (!res.ok) return go("err", `Roboflow did not start training (${res.status}): ${String(j.error?.message ?? j.error ?? j.message ?? "unknown reason").slice(0, 160)}. You can press Train inside Roboflow instead.`);
    return go("ok", `Training queued for version ${v.data}. It can take from minutes to a couple of hours. Refresh to see its status.`);
  } catch { return go("err", "Could not reach Roboflow. Try again, or press Train inside Roboflow."); }
}

// Switches the app to a newly trained model. No redeploy needed.
export async function saveModel(fd: FormData) {
  const { supabase, businessId } = await owner();
  const id = z.string().trim().regex(/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/).safeParse(fd.get("model"));
  if (!id.success) return go("err", "The model id looks like workspace/model-name or project/version, with no spaces.");
  const { error } = await supabase.rpc("set_counter_model", { p_business: businessId, p_model: id.data });
  if (error) return go("err", error.message);
  revalidatePath("/training"); return go("ok", "The scanner now uses that model. Test it with a tray you have counted.");
}

// Removes photos already sent to Roboflow, to free storage.
export async function deleteSent() {
  const { supabase, businessId } = await owner();
  const { data: rows } = await supabase.from("training_samples").select("id, image_path").eq("status", "sent").limit(500);
  if (!rows?.length) return go("ok", "No sent photos to remove.");
  await supabase.storage.from("training-images").remove(rows.map((r: any) => r.image_path));
  await supabase.rpc("delete_training_samples", { p_business: businessId, p_ids: rows.map((r: any) => r.id) });
  revalidatePath("/training"); return go("ok", `Removed ${rows.length} photo(s) that were already in Roboflow.`);
}
