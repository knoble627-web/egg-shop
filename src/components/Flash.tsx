export function Flash({ ok, err }: { ok?: string; err?: string }) {
  if (!ok && !err) return null;
  return <div className={`mb-4 rounded-lg px-4 py-3 text-sm ${err ? "bg-red-50 text-red-800" : "bg-green-50 text-green-800"}`}>{err ?? ok}</div>;
}
