// Builds a Pascal VOC XML annotation (one class) that Roboflow accepts. Boxes are [x1,y1,x2,y2] in pixels of the uploaded image.
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

export function toVoc(filename: string, w: number, h: number, boxes: number[][], label = "egg"): string {
  const objs = boxes.flatMap(([a, b, c, d]) => {
    const x1 = Math.max(1, Math.round(Math.min(a, c))), x2 = Math.min(w, Math.round(Math.max(a, c)));
    const y1 = Math.max(1, Math.round(Math.min(b, d))), y2 = Math.min(h, Math.round(Math.max(b, d)));
    if (![x1, y1, x2, y2].every(Number.isFinite) || x2 - x1 < 4 || y2 - y1 < 4) return [];
    return [`<object><name>${esc(label)}</name><pose>Unspecified</pose><truncated>0</truncated><difficult>0</difficult><bndbox><xmin>${x1}</xmin><ymin>${y1}</ymin><xmax>${x2}</xmax><ymax>${y2}</ymax></bndbox></object>`];
  });
  return `<annotation><folder>eggshop</folder><filename>${esc(filename)}</filename><size><width>${w}</width><height>${h}</height><depth>3</depth></size><segmented>0</segmented>${objs.join("")}</annotation>`;
}
