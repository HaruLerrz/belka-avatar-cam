# Full-scene canonical canvas smoke

`node tools/scene-view-proof/run.mjs --check` checks syntax; `--execute` runs one hidden, nonfocusable Electron browser using the actual `canonicalBodyLayerScene`, legacy normalizer and core scene-view geometry.

The readonly photographic fixture is the existing public transparent portrait plus independent CC0 room in `artifacts/local/native-motion-proof/layered-long-hair-20261205T1854Z/`. Original attribution and transforms are recorded in that folder's `inputs.json` and the referenced `artifacts/local/layered-input-qa/` receipts. It is technical QA, not evidence of matching lighting, matting ground truth or naturalness. Additional4:3/wide colored markers are synthetic.

The proof checks legacy16:9 byte preservation; whole4:3/wide contain fitting; shared layer alignment; genuinely transparent foreground padding; fully opaque edge-extended background padding; rejection of an opaque fake foreground; runtime top/bottom crop differences without changing model-canvas pixels; and unchanged source files. Padding is an internal safe border, not recovered or generated room content. Runtime view must always use `sceneOutputRect` so it does not select this border.

No private image, production app, neural model, device, OS input, driver or network download is used. The browser receives only loopback assets, denies permissions and blocks every external request. The output is a small JSON receipt and one contact PNG in ignored `artifacts/local/scene-view-proof/`; no source photo or full model/runtime copy is made. Its exact fresh Temp profile is inventoried without links and removed per file within its own64MiB/4000-entry bound.

This validates canonical canvas and crop geometry, not the final renderer, neural motion quality, output camera or platform acceptance. The core `scene-view.test.ts` covers rounding, normalized-view mapping, bounds, determinism and invalid inputs separately. Existing baked model bundles without `scene.modelSpace='full-scene-v1'` must retain their legacy interpretation.
