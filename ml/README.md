# Training the egg counter (no coding experience needed)

The app's scanner needs a model trained on **your** eggs. This takes about half a day of work (mostly drawing boxes) and costs nothing.
Until a model is installed the scanner works in tap-to-count mode.

## 1. Collect photos (in the app: Training photos, owner only)
250-400 photos. Full trays, half and nearly empty trays, loose eggs, several trays together, every size and colour you sell, daylight / shop light / evening,
from above and at slight angles, eggs touching. About a third should be hard cases. Name nothing; the app handles it.

## 2. Get the photos onto your computer
Supabase dashboard > Storage > training-images > your business folder > select all > Download.
(Or use `download_photos.py` with your service key kept on your own computer only.)

## 3. Label them (draw a box around every egg you can see)
Free tools: Roboflow (roboflow.com, free plan; projects there are public), CVAT (cvat.ai) or Label Studio (runs on your computer, fully private).
- One class only: `egg`. Box every individual egg, including partly hidden ones that are mostly visible. Do not box eggs you cannot see.
- Be consistent: it matters more than anything else.
- Split about 70% train / 20% valid / 10% test. Keep photos of the same tray in the SAME split, otherwise results look better than they are.
- Export in **YOLOv8** format, unzip into `ml/dataset/`.

## 4. Train (Google Colab, free GPU)
1. colab.research.google.com > New notebook > Runtime > Change runtime type > T4 GPU.
2. Upload the `ml` folder (with `dataset/`) to Colab, then run in cells:
   ```
   !pip install ultralytics
   %cd ml
   !python train.py --data data.yaml --epochs 100
   ```
3. Download `runs/egg/weights/best.onnx` (or `best.pt`, then run train.py's export).

## 5. Test honestly before trusting it
```
python count_eval.py --weights runs/egg/weights/best.pt --images dataset/test/images --labels dataset/test/labels
```
Look at "within ±1". Aim for 95%+ on photos the model has never seen, in your real shop conditions. If it is lower, add more photos of the failing cases
(see the "Worst 10" list), label them, and train again. Write the result down with the date.

## 6. Install it
1. Copy `best.onnx` to `public/models/egg-detector.onnx`.
2. Copy `public/models/model.example.json` to `public/models/model.json`, set a new `version` (1.0.0, 1.1.0 ...). The version is stored with every scan.
3. Commit and push. The scanner now shows "Egg detector ready".

## Limits (be honest with staff)
- A camera cannot see eggs under other eggs or hidden by the tray edge. Use the "Hidden eggs" control and rescan from another angle.
- Always glance at the count: tap wrong boxes to remove them and tap missed eggs to add them.
- Stock never changes from a scan. Sales deduct only when confirmed; stock counts need approval.
- Retrain when you start selling a new egg type, packaging, or lighting.

---
# Option B: cloud counter with Roboflow (counts today, no training needed to start)
The app can send a captured photo to Roboflow's hosted API through its own server route (`/api/count-eggs`). The Roboflow key never reaches the phone.
1. Free account at roboflow.com. Settings > API keys > copy your key.
2. Pick a model: universe.roboflow.com > search "egg counter" > open a model > note its **Model ID** (`project/version`). Use "Try this model" with YOUR tray photos first.
   Check the licence and judge accuracy yourself; public models were trained on other people's eggs and trays.
3. Set on the server (Netlify environment variables): `ROBOFLOW_API_KEY` and `ROBOFLOW_MODEL_ID` (optional: `ROBOFLOW_CONFIDENCE`, `ROBOFLOW_OVERLAP`, `ROBOFLOW_CLASSES`).
4. Redeploy. The scanner shows "Cloud egg counter is on". It counts after you tap Capture (not live), because every call uses Roboflow credits.
A locally installed model (Option A) always takes priority over the cloud counter.
You can also label and train your own model inside Roboflow's website instead of Colab, then use that model's ID here.
Notes: photos leave the device to Roboflow; calls are billed in credits per image; keep a credit limit in the Roboflow dashboard.

---
# Option C: Claude AI counter (no training, uses your ANTHROPIC_API_KEY)
The scanner can ask Claude to find and count the eggs in each captured photo (`/api/count-eggs-ai`). It needs no training, but it is an estimate:
vision models can miscount crowded or overlapping eggs, and the marker positions are approximate. Staff always check and correct before confirming.
Set `COUNTER_ENGINE=roboflow` to prefer the Roboflow model when both are on; otherwise Claude is the default. Each photo costs a small amount of Anthropic credit; set a monthly limit in the Anthropic console.
