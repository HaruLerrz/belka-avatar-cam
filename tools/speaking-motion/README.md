# Manual speaking addon

This app-bound worker reuses a completed CPU/CUDA component runtime and its five
official models. It does not download components, edit the runtime or change the
three manual action clips. `speaking_math.py` is checked by a fixed SHA before
import; the five old core files are also checked before importing `HumanRenderer`.

The learned LivePortrait lip retargeter changes 3D implicit keypoints, followed
by neural warp/decode and the same photographic paste-back as the base bank.
There is no 2D mouth stretching, microphone capture, phoneme recognition or
audio synchronization. Speaking v3 uses a small, portrait-specific uneven mouth
cadence with **zero automatic head, body or gaze controls**. Smile,
eyebrow and wink controls remain zero. Both ends and every padding cell are exact
RGBA copies of the base bank's shared closed-mouth anchor.

CLI flags are `--core-root`, `--source-root`, `--source-receipt`, `--models-root`,
`--models-receipt`, `--input-root`, `--image`, `--landmarks`, `--source-id`,
`--source-sha256`, `--base-bank`, `--output-root`, `--output`, `--device cpu|cuda`
and optional `--threads 4`. Run with `-I -B -u -X utf8`. The output must be fresh
and contained in `output-root`; image/landmarks must stay inside `input-root`.

Default generation produces `speaking.png` (320x180 cells, 49 frames, 12 FPS,
8 columns, 7 rows), `speaking.json`, a replacement `idle.png` (193 frames,
16 seconds, 8 columns, 25 rows), `calm_idle.json`, `controls.json`, provenance and small source
snapshots. The sidecar binds source metadata, original base motion JSON SHA,
atlas SHA, neutral RGBA SHA and the manual `talk` action. The app verifies it and
replaces idle and merges the fifth speaking clip/atlas into the ordinary
seven-file motion bundle. Both sidecars stay outside the ZIP. Calm idle renders
only three learned eye states, copies the exact neutral anchor into 187/193
frames and reuses the eye states for two source-seeded, unevenly spaced short
blinks. Neural eyelid pixels are feathered onto the anchor; every pixel outside
the fixed eye mask is bit-identical. No still-photo pixels are stretched.
Playback does not run the model. The original runtime workers remain legacy
and are not rewritten.

JSONL emits `progress`, `complete` or `failed`. `complete` contains `atlasPath`,
`manifestPath`, `evidencePath`, `sourceId`, `sourceSha256` and
`neutralFrameSha256`, `idleAtlasPath` and `idleManifestPath`. The app owns the process, timeout, cancellation and job
cleanup. Do not read the worker's atomic evidence JSON while it is running on
Windows; monitor stdout and read evidence after child exit.

Normal speaking uses only its own closed-mouth photo baseline: the default
input target peak is `min(0.10, sourceLipRatio + 0.04)`. It does not use a personal
video, recording, speech timing or lighting-specific profile. The evidence
`lipCalibration` records the method, single-photo source, source baseline,
derived/resolved peak, cap, delta and whether a debug override was supplied.
These are retargeter input conditions, **not measured output mouth gaps** or a
claim that the model has reconstructed the person's real teeth.

Developer-only `--phase calibrate` produces a small ratio comparison contact
sheet. `--proof-preview` also saves frame PNGs and an animated GIF. Neither is
needed in the normal app flow. `--peak-ratio` is retained only as an explicit
debug override and is never passed by the app runner. MediaPipe's scalar lip-gap ratio
is an empirical adapter, not a claim that its points are the upstream 203-point
landmarks. Other photos still require visual review of the generated result.

Focused checks: `python -B -m unittest discover -s tools/speaking-motion`.
Contract tests use tiny temporary fixtures and the existing Pillow package;
they never load a model, run the product or open media devices.
