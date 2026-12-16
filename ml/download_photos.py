"""Download the training photos you uploaded in the app. Needs:  pip install supabase
Set SUPABASE_URL and SUPABASE_SERVICE_KEY on YOUR computer only (the service key is secret: never put it in the app or on GitHub).
python download_photos.py <business_id> dataset_raw
"""
import os, sys, pathlib
from supabase import create_client
biz, out = sys.argv[1], pathlib.Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
sb = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SERVICE_KEY"]); bucket = sb.storage.from_("training-images")
n = 0
while True:
    files = bucket.list(biz, {"limit": 100, "offset": n})
    if not files: break
    for f in files:
        (out / f["name"]).write_bytes(bucket.download(f"{biz}/{f['name']}")); n += 1
print(f"Downloaded {n} photos to {out}")
