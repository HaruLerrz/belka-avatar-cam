# Native camera v4 worker

`native_worker.py` is independent of the immutable five human-core workers and of the v3 addon. It verifies those core file hashes, loads the same official source/models, and never downloads, opens a camera/audio/UI, starts a child process, or changes a runtime or an existing bank.

Run with the already installed runtime Python (CPU or CUDA explicitly):

    python -I -B -u -X utf8 tools/native-motion/native_worker.py
      --core-root <runtime/tools>
      --source-root <runtime/source> --source-receipt <runtime/source-receipt.json>
      --models-root <runtime/models> --models-receipt <runtime/models-receipt.json>
      --input-root <owned-input> --image <owned-input/source.png>
      --landmarks <owned-input/landmarks.json>
      --source-id <bound-id> --source-sha256 <exact-source-PNG-SHA256>
      --output-root <owned-job> --output <fresh-owned-job/output>
      --device cuda --threads 4 --phase proof

Both input files must be regular, below input-root, and free of reparse ancestors. The source is an opaque bounded PNG with genuine source-bound468/478 normalized MediaPipe points. No invented landmarks or base motion bundle is used. `--device cpu` uses the same CPU route; MPS/automatic fallback is not implemented.

`--phase proof` writes the original native source viewport, neural-neutral native viewport, left/right/nod peaks, closed/half eyes, two tiny settled poses, two mouth targets, raw512 counterparts, masks, contact and evidence. This is at most10 actual neural frames and **not** a completed delivery bank or a naturalness acceptance. No complete motion ZIP is produced in this phase.

`--phase generate` is the default. It produces `motion.zip` with exactly:

- `motion.json`, `source.png`, `neutral.png`
- `idle.png`, `nod.png`, `look-left.png`, `look-right.png`, `speaking.png`

The native image path is raw neural512 -> original-size `paste_back` -> original16:9 viewport at1280x720. It never creates or enlarges a320x180 intermediate. For an exact1280x720 source the source anchor preserves its pixels without resampling. Other source aspect ratios use the unchanged core's original viewport and one direct native resample; source.png always preserves the canonical input bytes.

The default anchor is `--neutral-anchor neural`, selected after reviewing both native anchors: all head/eye/mouth states use the same raw512 pasted-back neutral reconstruction, avoiding a source-to-neural appearance jump. `--neutral-anchor source` remains an explicit proof/debug comparison only. Neither choice changes source.png. Both native anchor PNGs are kept in the output for comparison.

Bundle contract: schema1.0.0, kind `belka-motion-bundle`, frame1280x720, recipe `lp-native-camera-v4`, composition `{mode:'native-patches-v1',neutral:{file:'neutral.png',sha256:<PNG-byte-SHA>},direction_semantics:'subject-relative'}`. Top-level `neutral_frame_sha256` is full neutral RGBA SHA. Every clip has `region:{x,y,width,height}` and its own `neutral_frame_sha256` for that neutral RGBA crop. Atlas cell size is region size. First/last/padding cells exactly equal the neutral crop. Cropping is computed from the union of actual changed pixels, not an assumed whole-frame resize.

Idle is six12FPS states: neutral, closed1, half.531, tiny poseA, tiny poseB, neutral. These are state resources; no regular blink timing is baked. The player schedules them. Manual nod/left/right are17@8FPS (2seconds). Left/right are **the person's own** left/right: legacy yaw sign, opposite eyeX sign. Speaking is49@12FPS, manually toggled, source-photo-relative cap.10/delta.04, with all head/gaze/blink/smile controls zero. Neural mouth/lowerface and eyelids are pasted through separate fixed feather masks, with every pixel outside each mask exactly preserved. No teeth painting or added texture is used; the neural model may still reconstruct teeth/oral appearance incorrectly, so proof needs human review.

Limits are inherited, not raised: total decoded source+neutral+all padded atlases <=96MiB; each PNG <=32MiB encoded; atlas <=16MiPixels and dimension<=16384; finalZIP <=32MiB. Unknown output folders are never reused or deleted. JSONL progress is on stdout; model messages go to stderr. Completion is `{event:'complete',packPath:<absolute-motion.zip>,sourceId,sourceSha256,...}` only after verified generation; proof completion has `packPath:null`.

Tiny checks (no models):

    python -I -B -X utf8 tools/native-motion/test_native.py

`export-landmarks.mjs` is a separate, hidden, local-only proof utility currently pinned to the reviewed b74 source. It uses existing MediaPipe/WASM files and returns genuine478 points; it never enters a product or a camera. `--check` starts no browser.

## Bounded mouth calibration (debug only)

`--phase calibrate` renders the same neutral plus only four targets .07/.10/.13/.16 (five neural calls total). Normal `generate` still enforces its source-photo policy; the debug gate alone permits targets up to .20. It does not produce a bank/ZIP, select a new normal policy, or change a recipe automatically. Each raw result is saved as raw512 and native720, then compared with both the current local mouth mask and a wider mouth/lowerface mask. No teeth are painted, removed or classified.

For a completed calibration, `inspect-mouth.py --calibration <folder> --bank <exact-current-bank> --landmarks <this-photo-478.json>` reconstructs the current bank's actual authored peak and makes native face/mouth contacts without inference. The source SHA must match. `measure-mouth.mjs --calibration <folder> --bank <same-bank>` measures at most16 already generated PNGs with the existing local MediaPipe model in a hidden, local-only browser; it never opens a camera/audio or downloads. Then run the inspector again with `--report` for actual pixel gap13-14 divided by width61-291, using width-1/height-1 coordinates. Measured output ratios are distinguished from input targets. The model's oral/teeth appearance still needs human review; a gap number is not a realism score.


## Optional idle expression lookup

`--phase expression` prepares `expression.json` and `expression.png` only. The source-bound sidecar uses `lp-expression-v2`, binds the complete neutral RGBA and `base_idle_sha256`, and declares a 12-cell 4x3 native-region atlas. Rows use fixed source-relative smile controls 0/.25/.60; columns retain the existing blink states 0/.25/.531/.7. Row 0 is copied byte-for-byte from trusted idle cells 0/5/2/6; only rows 1/2 need 8 new neural calls. The negative row uses the official slider lower bound; it reduces corner lift but cannot neutralize every broad smile. These are expression controls, not emotion detection.

Required app-provided context is `--base-neutral`, its RGBA SHA, `--base-idle`, its PNG SHA, `--base-idle-region x y width height`, `--base-idle-columns`, and `--available-decoded-bytes`. Coordinator and worker reject insufficient remaining 96 MiB budget before inference. No model or runtime download is added. The pinned upstream `update_delta_new_smile` edits source-relative 21x3 expression coefficients before stitching and neural decoding; it is not a 2D mouth stretch.

The player uses the selected row only while idle, including its matching blink states, and suppresses automatic idle head microposes during a selected expression. Manual head actions, aiming and talking use existing original-expression clips, then restore the selected row when idle resumes. No expression image is crossfaded over a different head pose. Missing optional material retains the preference with effective level 0. Existing 12-file/32 MiB ZIP/96 MiB decoded caps remain unchanged.


Optional v1 reuse flags are `--base-expression <PNG> --base-expression-sha256 <SHA> --base-expression-region x y width height`, all present or all absent. The v1 input must be opaque4x3, within the trusted idle ROI; its original row must exactly match the bound idle crops. Reuse keeps the expression ROI unchanged and copies all first12cells in RGBA order, then appends four negative-smile/blink cells. The sidecar remains the same eight fields; reuse provenance is retained in evidence, not a user-authored manifest field.


## Full baked expression profile

`--phase profile --expression-profile-level 1|2|3 --base-bundle-sha256 <key> --base-neutral-sha256 <RGBA-SHA>` creates one complete7-clip bank with fixed biases+.25/+.60/-.30. It requires `--with-look-control --with-look-camera`, a neural neutral anchor, and the existing foreground decoded reserve. Parent keys are the app's canonical immutable bundle digest and full neutral RGBA hash, not a user-entered path. No old neutral PNG is accepted for this phase.

The profile bias is an independent trusted channel. It is added to the same source expression clone as bounded18D lip motion before one stitching/warping/decoding pass; their shared keypoints intentionally sum. Legacy explicit-smile mix guards remain, and scalar lip retargeting/pouting/pursing are incompatible with a baked profile. Neutral, blink, manual head, speech and camera-facing eye frames all use the same bias; local eye/mouth composites use the new biased neutral, and gaze overlays use its biased head cells. Closed anchors are exact copies of that neutral.

The source remains the original opaque composite. The output has normal7clips and no idle-expression atlas, with `preparation.expression_profile={version:'lp-expression-profile-v1',level,base_bundle_sha256,base_neutral_sha256}`. Main validates source/model/recipe/parent binding before converting once from the original true foreground/background; it does not infer raw neural frames from clipped old FG. Each bank retains the96MiB decoded/32MiB ZIP limits. Runtime bank selection and family persistence are separate app responsibilities; this worker never switches an installed avatar or opens a camera.
