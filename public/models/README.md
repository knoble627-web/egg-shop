# Egg model folder
The scanner looks for `/models/model.json`. While that file is missing the app runs in tap-to-count mode.
To install a trained model: copy `best.onnx` here as `egg-detector.onnx`, copy `model.example.json` to `model.json`
(set the version), commit and push. See `ml/README.md` for the whole training workflow.
