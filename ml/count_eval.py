"""Measure COUNTING accuracy on photos the model has never seen (your TEST split). Do this before trusting the scanner.
python count_eval.py --weights runs/egg/weights/best.pt --images dataset/test/images --labels dataset/test/labels
Name photos with a tag prefix (e.g. dim_001.jpg, bright_014.jpg, overlap_007.jpg) to get accuracy per condition.
"""
import argparse, collections, pathlib, statistics
from ultralytics import YOLO

ap = argparse.ArgumentParser()
ap.add_argument("--weights", required=True); ap.add_argument("--images", required=True); ap.add_argument("--labels", required=True)
ap.add_argument("--conf", type=float, default=0.35); ap.add_argument("--iou", type=float, default=0.5)
a = ap.parse_args()

model = YOLO(a.weights)
rows = []
for img in sorted(pathlib.Path(a.images).glob("*")):
    if img.suffix.lower() not in {".jpg", ".jpeg", ".png", ".webp"}: continue
    lab = pathlib.Path(a.labels) / (img.stem + ".txt")
    truth = len([l for l in lab.read_text().splitlines() if l.strip()]) if lab.exists() else 0
    pred = len(model.predict(str(img), conf=a.conf, iou=a.iou, verbose=False)[0].boxes)
    rows.append((img.name, truth, pred))
if not rows: raise SystemExit("No images found.")

def report(title, rs):
    err = [p - t for _, t, p in rs]
    print(f"{title}: n={len(rs)}  exact={100*sum(e==0 for e in err)/len(err):.0f}%  within±1={100*sum(abs(e)<=1 for e in err)/len(err):.0f}%  "
          f"MAE={statistics.mean(abs(e) for e in err):.2f} eggs  bias={statistics.mean(err):+.2f} (negative = undercounts)")
report("ALL PHOTOS", rows)
groups = collections.defaultdict(list)
for r in rows: groups[r[0].split("_")[0]].append(r)
if len(groups) > 1:
    for g, rs in sorted(groups.items()): report(f"  {g}", rs)
print("\nWorst 10 photos (file, real, predicted):")
for n, t, p in sorted(rows, key=lambda r: -abs(r[2] - r[1]))[:10]: print(f"  {n}: {t} vs {p}")
print("\nSuggested rule: only rely on the camera count if 'within±1' is at least 95% on your own test photos; otherwise keep using it as a helper with manual correction.")
