"use client";
import { useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

// Resizes in the browser (also strips location data) and uploads to the owner-only private bucket
async function shrink(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file); const k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  return await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("encode failed"))), "image/jpeg", 0.88));
}
export function TrainingUpload({ businessId, initial }: { businessId: string; initial: number }) {
  const [total, setTotal] = useState(initial), [busy, setBusy] = useState(false), [note, setNote] = useState(""), input = useRef<HTMLInputElement>(null);
  async function onFiles(files: FileList | null) {
    if (!files?.length) return; setBusy(true); setNote(""); const sb = createClient(); let ok = 0, fail = 0;
    for (const f of Array.from(files)) {
      try { const blob = await shrink(f); const path = `${businessId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
        const { error } = await sb.storage.from("training-images").upload(path, blob, { contentType: "image/jpeg" }); if (error) throw error; ok++; setTotal((t) => t + 1);
      } catch { fail++; }
      setNote(`Uploaded ${ok}${fail ? `, ${fail} failed` : ""}…`);
    }
    setBusy(false); setNote(`Done: ${ok} uploaded${fail ? `, ${fail} failed` : ""}.`); if (input.current) input.current.value = "";
  }
  return (<div className="card space-y-3"><div className="text-3xl font-bold">{total} <span className="text-sm font-normal text-stone-500">photos collected</span></div>
    <input ref={input} type="file" accept="image/*" multiple onChange={(e) => onFiles(e.target.files)} className="input" disabled={busy} />
    <p className="text-xs text-stone-500">On a phone this lets you take photos with the camera or pick several from the gallery. Photos are shrunk, stripped of location data, and stored privately for the owner only.</p>{note && <p className="text-sm">{note}</p>}</div>);
}
