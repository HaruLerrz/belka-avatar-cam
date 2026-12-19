# Preferences UI proof

Run `node tools/preferences-ui-proof/run.mjs --check` or `--execute` from the repo.

The execute mode bundles the real renderer/controller source into fresh hidden windows and drives DOM events only. It checks all output settings, global shortcut disable/legacy migration, invalid FPS, controller pin/eyes/hold/target, pointer cancellation, main DOM reload, controller recreation and preference-read failure. The persistent bridge is an explicit in-memory test double across renderer lifecycles; production disk storage is a separate test boundary.

No product main/preload, real shortcut registration, photo/model input, media device, meeting receiver, network except loopback, or user profile is loaded. A bounded owned Temp profile is removed after the owned Electron process exits; evidence is kept under ignored `artifacts/local/preferences-ui-proof`.

`--expression-edge` runs only the later no-atlas effective-expression display and current-session shortcut-disable/write-failure edges, with two small hidden screenshots. It does not repeat the full preference lifecycle suite or render any expression atlas.

`--race` runs one focused actual-DOM shortcut test: delay the enabled save/reply, queue a later disable, then release the ordered commits. The final mocked registration and saved preference must both remain disabled; it also checks the source-bound generation guard on shortcut-input focus. No full lifecycle or expression-edge suite is repeated.
