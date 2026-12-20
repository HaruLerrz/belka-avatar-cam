# Offline neutral human motion proof

Current visual status: the user REJECTED the earlier GPUv2 blink as too fake.
That proof and its USER-REJECTION.json remain negative evidence. The no-blink
bank is preserved separately. The user then viewed short-B and said it was much
better; recipe lp-neutral-bank-v2b adopts that timing as a new candidate. This
relative improvement is not blanket naturalness or integrated-GUI acceptance.

Development-only proof; no product integration, UI, camera, meeting receiver, network, model
download or external generation service. It imports only the pinned official
LivePortrait core wrapper, camera math and paste-back functions. It never imports
FaceAnalysis, InsightFace, the stock Cropper/pipeline, XPose or Gradio.

Source is pinned to 9b294b3d0536135442ea73cb01e6cb3ca7029dd3. Five official human
weights are verified by exact bytes and SHA-256 before loading. Source must be
a clean exact Git checkout, or supplied with a complete per-file source receipt.
prepare-assets.* is owned separately and prepares the isolated environment/cache.

Input landmarks.json contains width, height, source_sha256 and landmarks:
468/478 normalized MediaPipe {x,y,z?} points. Root's exporter provides source
provenance and baseline blendshapes too. The runner checks image/hash/dimensions,
open-eye geometry and a small lip-gap ratio. It does not claim a reliable automatic
smile detector: the source must also be visually confirmed neutral/closed-mouth.

The crop adapter uses the actual face oval, eye axis, a 2.3 square scale and
-0.125 vertical offset; it records both affine transforms and the 16:9 viewport.
MediaPipe vertical/horizontal eye distances are passed explicitly to the learned
eye retargeter. No 203-point indices are applied to a MediaPipe array. This scalar
equivalence is a hypothesis; real output must confirm full closure and no drift.

Run the 8-frame CPU FP32 preflight first, using the prepared Python executable:
  python tools/offline-neutral-motion/proof.py --phase preflight --device cpu
    --source-root <official-source> --source-receipt <source-receipt.json>
    --models-root <models-root> --image <canonical-neutral.png>
    --landmarks <landmarks.json> --output artifacts/local/neutral-motion-proof/cpu-NEW

Then render with --phase render --device cpu (or the authorized preparation-only
--device cuda), passing --cpu-preflight <cpu-NEW/evidence.json> and a NEW output
directory. Existing output directories are refused; no prior results are deleted.

Control version v2-two-closed-sample-blink: total blink event0.5s, exactly2 fully
closed sampledframes (333ms at6FPS), with per-run code snapshots. The original
CPU8 used v1, whose full96-frame plan had3 closed samples perblink (CPU8 itself
rendered only8 selected indices). It is core compatibility/timing evidence for v2,
not an assertion the visual control timing is identical.

96 frames / 16 seconds / 6 FPS:
- neutral opening; blink with two fully closed sampled frames;
- small 6-degree nod and return;
- separate image-left / image-right eye gaze, with small accompanying head yaw;
- second held blink; neutral ending.

Source appearance/keypoint features are computed once. Every output frame clones
the original source expression; smile, wink, eyebrow, lip variations and lip
retargeting remain off. Learned eye/stitching effects can still affect appearance,
so "zero lip controls" is not a guarantee the synthesized mouth stays neutral.
Breathing is not implemented or claimed.

Outputs include source/landmarks/provenance, source crop, paste-back mask, raw
512x512 generated crops, actual 320x180 output PNGs, selected full-size frames,
controls, per-frame timings/memory, contact sheet, and CPU-encoded VP9 WebM.
No CUDA/Torch is needed to decode the resulting video. Failures and partial frames
are retained with traceback. Success is named generated-awaiting-review, never
naturalness-pass. Review identity, neutral mouth, lid closure, gaze, head motion,
hair/neck/background seams at actual output size before any product claim.

Pure tests:
  python -m unittest discover -s tools/offline-neutral-motion -p test_*.py

Official source/MIT + InsightFace exception:
https://github.com/KlingAIResearch/LivePortrait/blob/9b294b3d0536135442ea73cb01e6cb3ca7029dd3/LICENSE
Official control formulas:
https://github.com/KlingAIResearch/LivePortrait/blob/9b294b3d0536135442ea73cb01e6cb3ca7029dd3/src/gradio_pipeline.py

## PNG motion-bank worker

bank.py is the fixed-argument local preparation worker. Required inputs:
--source-root, --source-receipt, --models-root, --input-root, --image,
--landmarks, --source-id, --source-sha256, --output-root, --output.
--models-receipt defaults to models-root/../models-receipt.json.
--device auto chooses CUDA when available and otherwise CPU; explicit cpu/cuda
are supported. MPS preparation is not enabled or verified.

The application must fix all resource/work-root paths itself. Canonical PNG and
landmarks resolve inside input-root; a fresh output child resolves inside
output-root. Hash/dimension/model/source mismatches fail closed. No model download,
stock FaceAnalysis, GUI, camera, subprocess or encoder is launched by this worker.
The application may cancel only its worker; atomic evidence and partial images
remain. Each new job must use a fresh output directory.

Stdout contains only NDJSON:
- progress: event, stage, message, progress0..1; rendering adds clip/frame counts.
- complete: event, absolute packPath/manifestPath/evidencePath, sourceId/sourceSha256.
- failed: event, code, message; exit1 and no complete event.
Argument errors exit2. Library diagnostics go to stderr.
Complete means verified artifact generation, not visual or product acceptance.

motion.zip has exactly6 flat files: motion.json, source.png, idle.png, nod.png,
look-left.png, look-right.png. The original source.png bytes are copied exactly.
Each opaque320x180 atlas uses8 columns and row-major cells, with exact ceil rows.
All first/last frames and unused padding share one generated neutral RGBA8 anchor.
12FPS periods: idle8s/97frames, nod3s/37frames, look-left/right2.5s/31frames.
The last frame repeats the neutral anchor; loop period=(frame_count-1)/fps.
Decoded source+atlases and compressed ZIP are checked against the shared contract.

Current idle has coherent head/gaze micro-motion and the new short-B candidate:
250ms close70/plateau20/open160, at most1 fullyclosed12FPS sourceframe per event.
At4–8FPS some blinks may be missed; the hold is never lengthened to guarantee
visibility. No smile, wink, eyebrow or lip-expression offsets are applied.
Breathing is not implemented. Earlier no-blink and rejected long-blink artifacts
remain separate and immutable.
The root-owned parser independently checks the ZIP; Python validation is not
claimed as a TypeScript/Electron import pass. Ordinary atlas playback performs
no neural inference and needs neither Python nor CUDA.

blink_variants.py is a separate developer-only preview generator, not the GUI
bank worker. It makes two4s/12FPS videos from the same static neural baseline:
A no blink, B250ms close-fast/reopen-slower with one83ms fullyclosed sourceframe.
It saves raw eye/cheek/mouth drift diagnostics and awaits user review. This preview
script alone uses a short-lived CPU FFmpeg encoder; bank.py never launches it.

update_blink_bank.py is a developer-only derivative tool. It preserves a verified
no-blink bank, copies source/nod/look PNG bytes unchanged, and rerenders only the
four idle cells touched by the short-B pulse. It writes a NEW recipe/directory/ZIP,
checks unchanged cells and all neutral endpoints/padding, and records the user's
relative feedback plus pending integrated visual acceptance. It is not a GUI
worker, and no prior candidate is overwritten.

Current local evidence:
- CPU8 core compatibility: cpu-20261204T171332Z (v1 timing snapshot retained).
- Long-hold GPUv2: render-gpu-v2-20261204T171929Z, explicitly USER-REJECTED blink.
- Short A/B: blink-AB-20261204T173501Z, user said B was much better.
- No-blink bank: bank-no-blink-20261204T173614Z/output, historical baseline.
- New short-B bank: bank-short-b-20261204T174532Z, recipe lp-neutral-bank-v2b.
Each lives under ignored artifacts/local/neutral-motion-proof. Cross-platform
camera use, whole-program integration and overall naturalness are distinct gates.

Isolated built-renderer integration fixture (developer-only):
renderer-fixture-main.cjs starts two NEW hidden software-rendered Electron windows,
serving a frozen snapshot of dist/renderer. It never loads product main/preload.
renderer-fixture-preload.cjs implements the complete mocked bridge; permission
requests are denied, external requests cancelled, and all device/generation/setup
methods are forbidden or explicitly mocked. No desktop input or user app is used.
renderer-fixture-bootstrap.js controls the monotonic clock and interval callbacks,
records the actual drawImage rectangles and hashes the actual preview canvas RGBA.
This proves time-based selection and integration, not real-time throughput.

After building the app, run the installed Electron executable with the fixture
main path, a NEW ignored output directory, and an existing short-B bank directory.
On Windows use Start-Process -WindowStyle Hidden -Wait and remove the child-shell
ELECTRON_RUN_AS_NODE environment variable first. Example argument list:
  tools/offline-neutral-motion/renderer-fixture-main.cjs
  artifacts/local/neutral-motion-proof/renderer-NEW-UTC
  artifacts/local/neutral-motion-proof/bank-short-b-20261204T174532Z
Do not run `electron .`: that launches the product main and is outside this test.
Once evidence.json says passed, CPU-only previews can be encoded with:
  python tools/offline-neutral-motion/renderer-fixture-encode.py <fixture-output>
The encoder uses existing FFmpeg/FFprobe, no download, no device or GPU codec.

Frozen-build renderer evidence: renderer-final-20261204T180741Z, 280/280 checks,
258 actual canvas samples, exact PNG-atlas RGBA/source rectangles, DOM and keyboard
four-action routing, 4/8FPS equal elapsed timing, epoch reset, preview/output epoch
synchronization, and export-motion DOM listener to mock bridge. Actual source
neutral-expression analysis ran locally; no mesh fallback or media access occurred.
The two16s software films are actual renderer canvas PNG sequences, with documented
epoch resets at the common neutral anchor between action segments. The build bytes
are copied and hashed inside the evidence directory; any later rebuild is distinct.

renderer-fixture-20261204T180503Z preserves the first failed final-boundary assertion:
all pixel checks passed, but it incorrectly demanded zero attempted permission or
external requests. System AdGuard injection attempted four external URLs, all denied;
Chromium background-sync permission check was denied. The revised receipt explicitly
records those denied attempts rather than disabling the system tool or hiding them.
These fixture passes do not establish product-main IPC, OS camera/meeting receiver behavior,
real-time scheduling performance, or overall naturalness acceptance.
