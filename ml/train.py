"""Train an egg detector and export it for the app.
Run on Google Colab (free GPU):   pip install ultralytics   then   python train.py --data data.yaml
"""
import argparse
from ultralytics import YOLO

ap = argparse.ArgumentParser()
ap.add_argument("--data", default="data.yaml")
ap.add_argument("--model", default="yolov8n.pt", help="yolov8n.pt is small and fast enough for phones; yolov8s.pt is more accurate but slower")
ap.add_argument("--epochs", type=int, default=100)
ap.add_argument("--imgsz", type=int, default=640)
ap.add_argument("--batch", type=int, default=16)
a = ap.parse_args()

model = YOLO(a.model)
model.train(data=a.data, epochs=a.epochs, imgsz=a.imgsz, batch=a.batch, patience=25, project="runs", name="egg",
            hsv_h=0.02, hsv_s=0.6, hsv_v=0.5, degrees=15, fliplr=0.5, flipud=0.5, mosaic=1.0, scale=0.5)  # lighting / angle variety
m = model.val(split="val")
print(f"\nVALIDATION  precision={m.box.mp:.3f}  recall={m.box.mr:.3f}  mAP50={m.box.map50:.3f}  mAP50-95={m.box.map:.3f}")
path = model.export(format="onnx", imgsz=a.imgsz, opset=12, simplify=True, dynamic=False)  # standard [1, 5, 8400] output the app expects
print("\nExported:", path, "\nCopy it to public/models/egg-detector.onnx and add public/models/model.json (see model.example.json).")
