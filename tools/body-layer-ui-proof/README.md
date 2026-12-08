# Body-layer UI proof

Run `node tools/body-layer-ui-proof/run.mjs --check` for syntax only, or `--execute` for a hidden isolated Electron fixture.

The fixture bundles the current renderer source into its own ignored evidence directory. It records the production source fingerprint, focused source SHA pins and private bundle SHA. The photo-analysis module is explicitly mocked; model preparation, installation, file dialogs, clipboard and OS shortcuts are mocked. It does not load product main/preload, start the user app, open media devices, download or run ML. This is not final-dist or visual-naturalness acceptance.

Actual production code verifies the two-PNG parser, common-cover canvas normalization, three-step AI card, preview pair, original-avatar cancellation, new-backup ownership, source-bound layers, progress, generation cancellation/retry without flattening, and content versus runtime error routing. A 1536x1024 same-coordinate marker regression checks alignment; a different aspect must reject.

The final case reads the exact completed long-hair FGv2 bank without copies and uses the production straight-RGBA PNG decoder. WebGL is explicitly unavailable to verify static foreground/background composition and continued native head control. The photographed braid/CC0-room QA is not fine-hair ground truth or a natural-camera acceptance.

Evidence lives under `artifacts/local/body-layer-ui-proof/`. Two cropped hidden UI captures total less than 1 MB and contain only the AI card or synthetic pair, never the restored private D5 portrait. A fresh bounded temporary Electron profile is removed only after a no-link inventory; unknown/special entries retain it. Earlier failed fixture attempts remain evidence and are never counted as passing.
