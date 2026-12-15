// Normalises Kenyan numbers (0712345678, 712345678, 254712345678, +254712345678) to +254712345678. Returns null if invalid.
export function normalizeKePhone(input: string): string | null {
  const d = input.replace(/[\s\-()]/g, "").replace(/^\+/, "");
  let n = d;
  if (n.startsWith("254")) n = n.slice(3); else if (n.startsWith("0")) n = n.slice(1);
  return /^[17]\d{8}$/.test(n) ? `+254${n}` : null;
}
