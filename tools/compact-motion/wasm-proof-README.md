# Tiny ONNX WASM CPU proof

Only these `wasm-proof-*` files own the independent runtime check. The exporter and tiny PyTorch reference generator have separate ownership. No product main, GUI, camera or microphone is involved.

1. After approval of the five pinned artifacts, run `python -B tools/compact-motion/wasm-proof-download.py`. It checks exact size/SHA, retains one flat cache under `.cache/compact-motion-wasm/ort-web-1.31.1`, and refuses unexpected content or a cache over 35,000,000 bytes. It does not download/extract an npm tarball.
2. Generate the small `manifest.json` and ONNX graphs under `artifacts/local/compact-motion/tinygraph-inputs-v1`. Each case contains `name`, `modelFile`, `feeds`, `expected`, `atol`, and `rtol`; tensors contain `shape`, `dtype: float32`, and flattened `data`. The expected output must come from actual PyTorch CPU operations. Combined graph/data budget is 1 MB.
3. Run `node tools/compact-motion/wasm-proof-run.mjs`. Optional `--graphs DIR` and `--out NEWDIR` must remain inside the dedicated local artifact roots. It loads only the pinned local WASM backend, selects one CPU thread, blocks network fetches, executes each graph, and compares actual outputs numerically. It writes a small manifest snapshot and evidence, without copying runtime/model files.

All output directories are fresh and prior failures are retained. A PASS does not establish LivePortrait exportability, INT8 visual quality, browser/Mac integration, low-end CPU speed or camera compatibility.
