# Scene framing UI proof

Run `node tools/scene-framing-ui-proof/run.mjs --check` for syntax only, or `--execute` for the hidden isolated Electron proof.

The tool bundles the current production renderer source and actual frame editor, frame-view geometry, two-PNG parser, canvas normalizer and straight-RGBA codecs into its own ignored evidence directory. It records the production source fingerprint, individual source SHA pins and private bundle SHA. It never writes `dist`.

The photo analyzer, main bridge, scene storage and neural generation are explicit mocks. The mock generation response reuses public motion images with a source-bound structural response; it does not produce or certify new neural frames. Product main/preload, the user app, file dialogs, clipboard, OS shortcuts, physical media and model installation are not run. WebGL is explicitly unavailable. Only a loopback HTTP server is allowed. Synthetic pointer capture is stubbed so DOM pointer events exercise the actual editor without OS input.

The focused checks cover:

- A new photo opens the editor before canonical baking; drag, arrows, zoom and reset update the live crop.
- Opaque 16:9, opaque 4:3 and genuinely transparent PNG originals retain their bytes and dimensions in the mocked storage.
- Cancel retains the previous canonical and avatar.
- A real public transparent-person/CC0-room pair remains separate, uses the actual shared viewport and reaches preparation as F/B. The canonical composite is checked pixel-for-pixel against those prepared layers.
- Scene references survive pending generation, avatar commit, the new `{motionBundle, scene}` backup response and reopening the original full scene.
- Expansion forwards `sceneId` as the fourth repair argument with the body-layer goal. No cloud upload occurs.

The fixed readonly restoration bank is `artifacts/local/native-motion-proof/layered-long-hair-20261205T1854Z/foreground-bank`, source SHA `3ec8d04702798201155634f02628deae9250557bb6b602e1262b443d226a021e`. Its parent F/B PNGs are public licensed photographic QA. They are separate source photographs, not fine-hair ground truth, same-light photography or natural-webcam acceptance. No private portrait is read.

Evidence is written under `artifacts/local/scene-framing-ui-proof/`. Two cropped hidden captures show a wide scene window and the 720-pixel-wide layout scrolled to its actions. Each PNG is bounded below 750 KB. A fresh Temp profile is inventoried without links and removed per file only within its exact owned directory (64 MiB / 4,000-entry guard); unexpected files retain the profile. Earlier failed fixture attempts remain recorded and do not count as passes.

This is source-snapshot UI and data-flow acceptance. It does not certify the final packaged build, real backend persistence, neural quality, foreground lighting, camera devices, meeting receiver or macOS execution. Backend storage/project contracts and real neural proofs have separate owners and evidence.
