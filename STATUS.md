# Coordination handoff

Checked: 2026-12-24. Controller co-op and raster grid fix deployed to the fork.

## Grid rendering fix
- User reported diagonal grid artifacts. Generated geometry and local Edge rendering
  were clean; the laptop-specific artifact/driver cause was not reproduced.
- Grid now rasterizes to one transparent Canvas2D texture instead of GPU stroke meshes.
  Preserves geometry/colors, scales resolution (capped4x), disposes old textures on rebuild.
- TypeScript/Pages-base build and browser helper syntax PASS. `scripts/grid-browser-smoke.js`:
  nine layout/theme/DPR cases PASS; zero stray pixels/missing lines, alignment and disposal PASS.
- Browser screenshot clean. Source changes only rendering; simulation/input unchanged.
- Source `abadfae` live; Pages run51707401709 PASS (data, full tests, build, deploy).
  Live Edge repeats all9 cases PASS; evidence `docs/verification/2026-12-24-grid-browser.json`.

## Current objective and authorization
- User chose independent Xbox grid cursors and upright player panels.
- Normal startup detects A-to-join and adapts to 1-4 controllers during untouched
  setup only. After building/economy/wave activity, player count/slots stay stable.
- Touch/mouse remain supported. Optional `?controllers=4` forces a four-player setup.
- User authorized committing/pushing completed changes and publishing GitHub Pages.
- `origin`: https://github.com/dannychenmsft/tabletop.git (default push destination).
  `upstream`: https://github.com/seajhawk/tabletop.git. Main tracks the fork.
- Controller source `87f2b9f` is published at https://dannychenmsft.github.io/tabletop/.
  Pages workflow run51701289906 succeeded: data validation, full tests, build and deploy.
  A documentation-only follow-up does not change the deployed application.

## Active ownership and tools
- Both Claude Opus5.5 workers completed; no active delegates or owned browsers.
- Local fixture `grid-dev` stopped; live browser and owned contexts closed.
- Coordinator integrated, verified and published. No paid Foundry invocation.
- Standalone Claude/agy absent. Portable checksum-verified Node22.24.0 installed at
  `.tools\node-v22.24.0-win-x64`; prefix PATH for npm commands. Locked npm ci completed.
- Browser-only Playwright installed in ignored `.tools\browser`; Edge159.0.4402.55
  isolated headless launch + WebGL2 PASS. No user browser/profile touched.
- `scripts\start-web.ps1` now resolves portable Node if npm is absent; optional
  `-Controllers` opens `/?controllers=4`. Parse, flag-argument and real startup PASS.

## Controller verification
- Post-fix typecheck and Pages-base build PASS. Targeted Vitest input/layout/gamepad:
  192/192 PASS (37 input,134 layout,21 gamepad); final full suite PASS in GitHub Actions.
- Browser:37/37 checks PASS on Edge159,1366x768, actual ticker with synthetic pads.
  Auto1-4P, sparse device IDs, independent wallets, contested placement, sharing,
  settings, disconnect/rejoin, middle/all lobby disconnect and simultaneous wave input.
- Synthetic blur/focus with ZERO intervening unfocused ticks suppresses held A.
  Screenshot inspected: upright docks, board and HUD clear. No browser errors.
- Additional fleet browser52/52 PASS: upgrade/priority/repair/sell confirmation,
  map/summary navigation, mouse drag and simultaneous two-finger CDP touch with pads.
  Repair damage and terminal match state were setup bypasses, not simulated combat.
- Local production AND live Pages startup PASS: four joins/no builds, assets load,
  worker active at `/tabletop/ga-sw.js` with correct scope; no page/network errors.
- Evidence `docs/verification/2026-12-24-controller-browser.json`, pinned to source
  commit and hashes. Synthetic gamepads/focus, not physical Xbox/Bluetooth/OS proof.

## Current game and previous evidence
- PixiJS/TypeScript web stack; canonical `shared-data`; Godot historical.
  16 maps /14 themes; fixed60Hz. Nine existing layouts plus four upright laptop layouts.
- Earlier baseline/release evidence: `docs/RELEASE-CANDIDATE.md`.
- Dec6 emulated touch: Chrome158,1280x800/DPR1 all9 layouts,1494 assertions,
  43 PASS/2 SKIP; phone649 assertions,19 PASS/1 SKIP. Skips:1P wallet race.
  Physical digitizer/DPI/OS-focus unverified. `docs/TOUCH-PLAYTEST.md` and raw
  `docs/verification/2026-12-06-touch-*.json`. No new hardware evidence.
- PWA helper77ea1e7: synthetic59/59 and classic36/36 PASS, seven clean browser exits.
  Reports `docs/PWA-IDENTITY-MIGRATION.md`, `docs/PWA-DESKTOP-VERIFICATION.md`.
- Historical e6966cf upgrade remains UNVERIFIED: old worker reconstruction failed
  over HTTP1/HTTP2; original deployed artifact absent. Do not retry unchanged setup.
  See `docs/PWA-HISTORICAL-UPGRADE.md`; current worker already drains bodies.
- Nov23 performance samples predate current gameplay; no laptop/controller latency
  or physical-phone/thermal certification.

## Restart rule
Existing heartbeat `continue-galactic-alliance`: relative five-hour interval, last
recorded rearm Dec6~4:55AM Pacific. Current automation state not inspected here.
After an actual quota stall, rearm SAME timer five hours from restart FIRST using
the app (`destination: "thread"`). Never daily; ordinary messages do not reset it.

## Next actions
1. Load new build using Settings > Update app; confirm reported laptop artifact is gone.
2. Play with physical Xbox controllers; check Bluetooth/reconnection and OS-focus behavior.
3. Pursue historical PWA upgrade validation only under new conditions.
