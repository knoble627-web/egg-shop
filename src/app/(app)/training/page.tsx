import { redirect } from "next/navigation";
import { getCtx } from "@/lib/ctx";
import { TrainingUpload } from "@/components/TrainingUpload";

export default async function Training() {
  const { supabase, role, businessId } = await getCtx();
  if (role !== "owner" || !businessId) redirect("/dashboard");
  const { data } = await supabase.storage.from("training-images").list(businessId, { limit: 1000 });
  return (
    <div className="max-w-2xl"><h1 className="mb-1 text-xl font-bold">Egg photos for training</h1>
      <p className="mb-3 text-sm text-stone-500">The egg counter must learn from photos of <b>your</b> eggs. Collect about 250–400 varied photos, then follow <code>ml/README.md</code> to label and train the model.</p>
      <TrainingUpload businessId={businessId} initial={(data ?? []).filter((f: any) => f.name && !f.name.startsWith(".")).length} />
      <div className="card mt-4 text-sm"><div className="label">What to photograph</div><ul className="list-disc space-y-1 pl-5 text-stone-600">
        <li>Full trays, half-filled trays, nearly empty trays, loose eggs, and several trays in one shot.</li>
        <li>Every size and colour you sell (white, brown, kienyeji).</li>
        <li>Daylight, shop lighting, shade, and evening light.</li>
        <li>From above, and from slight angles. Eggs touching and slightly overlapping.</li>
        <li>On the counter you really use. About a third of the photos should be the hard cases.</li></ul></div>
    </div>
  );
}
