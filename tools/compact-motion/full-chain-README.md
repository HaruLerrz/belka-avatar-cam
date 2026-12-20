# Full-chain ONNX feasibility proof

This is an isolated proof using the existing CPU CPython3.11/Torch2.14.1 runtime, existing SHA-verified `.cache/compact-motion/deps`, existing official five human checkpoints, and one fixed **public** neutral photo (`289c5d37...`). It does not install packages, download, copy a runtime, read a private photo/video, start a camera/audio/UI, or change production workers.

The seven exported graphs are appearance, motion, stitching, eye retarget, lip retarget, warping and generator. Stitch/eye/lip come from the same official fifth checkpoint. All exports use standard ONNX opset20/IR10, including the actual network's two5D GridSample operations. Tiny operators and appearance-only probes were insufficient; this proof executes the complete model chain.

Use the existing CPU runtime executable with `-I -B -u -X utf8`:

    python tools/compact-motion/full-chain-proof.py --output <new-owned-folder> --frames 1
    python tools/compact-motion/full-chain-ort.py --proof <same-folder> --frames 1
    python tools/compact-motion/full-chain-proof.py --output <same-folder> --resume --frames 3
    python tools/compact-motion/full-chain-ort.py --proof <same-folder> --frames 3

The owned root is `artifacts/local/compact-motion-full-chain`. A700,000,000-byte guard counts the proof plus these tool sources before writes; no second full graph set is stored. Model export first uses one neutral reference, then adds only two further states. Module export/import and local outputs are compared separately from the final independent engine.

`full-chain-ort.py` does **not import Torch**. It starts from the original public PNG and actual478 points, independently runs affine crop/OpenCV preprocessing, ORT appearance/motion, NumPy head-pose/keypoint math, ORT eye/lip/stitch/warping/generator, then raw512 and NumPy/OpenCV paste-back720. Torch arrays are loaded only after inference for comparison; no Torch-generated feature/keypoint/driving tensor is fed into ORT. Source keypoint translation intentionally preserves the old reference's XY-only convention while driven points include XYZ translation. The three numerical cases are neutral, subject-left turn plus blink.7, and mouth target.10; they exercise every network, not a personal motion driver.

The actual FP32 CPU3-frame proof passed: max RGB difference1/255, mean absolute RGB differences0.00003560,0.00004705,0.00004959. Hot inference took12.599,11.317,9.277seconds excluding session load/source caching. This does not show a CPU speed advantage. The original FP32 seven graphs measured642,810,303bytes, larger than the522,320,239-byte checkpoint set.

## FP16 storage, FP32 computation

After CPU and separate DirectML readers closed, `full-chain-fp16-storage.py --proof <folder> --replace` verified each unique generated graph's SHA/inode/link count, physically unlinked that one file, then wrote its replacement. It never modifies `.pth` weights or a runtime. The original graph bytes are **retired**, not secretly retained; `fp32-export-evidence.json` and `fp16-storage-evidence.json` preserve the original hashes, sizes and measurements. Re-export from the unchanged checkpoints remains possible.

Only floating initializer weights are stored asFLOAT16 and immediately Cast toFLOAT. All actual network operators/inputs/outputs remainFP32. Small scalar/shape constants and float Constant-node data are left alone. Nonfinite/overflowing weights, links, modified files and out-of-scope paths are refused. The replacement is lossy and is not CPU half-precision inference.

Seven graphs fell to321,782,067bytes. The measured peak proof size was676,417,100bytes, below700MB. CPU3-frame recheck passed the predeclared numerical gate; RGB maximum difference2/255 and mean absolute differences0.056803,0.054281,0.056273 against Torch. Float relative L2 was approximately0.00036–0.00038, so this is **not lossless** or strict1e-4 tensor equality. CPU hot frame times13.329,11.583,10.646seconds exclude loading/cache and are measurements, not a throughput guarantee.

Use a fresh label to preserve earlier evidence:

    python tools/compact-motion/full-chain-ort.py --proof <folder> --frames 3 --label fp16-storage-cpu
    python tools/compact-motion/full-chain-manifest.py --proof <folder>
    python tools/compact-motion/full-chain-test.py

`model-manifest.json` is portable: seven role/file/byte/SHA/input/output bindings, original official checkpoint hashes, source revision, opset and storage convention. It contains no public download URL claim, user image, host-specific path, runtime executable or cached tensor. This is a model artifact contract, not an installed product.

CPU and DirectML provider evidence is kept separate. DirectML needs sequential sessions, memory-pattern settings and real provider checks;5D GridSample may fall back to CPU. A provider name alone does not prove every node ran on GPU. The root's independent DML probe owns those checks and outputs; this tool never relabels CPU timing as GPU acceptance. Mac/CoreML, meeting receiver/camera, whole photo workflows and human naturalness are outside this numerical/model-size proof.
