# Coordination handoff

Checked: 2026-12-24. Controller implementation complete; final browser checks/publish in progress.

## Current objective and authorization
- User chose independent Xbox grid cursors and upright player panels.
- Normal startup must detect A-to-join and adapt to 1-4 controllers during untouched
  setup only. After building/economy/wave activity, keep player count/slots stable.
- Touch/mouse remain supported. Optional `?controllers=4` forces a four-player setup.
- User authorized committing/pushing completed changes and publishing GitHub Pages.
- `origin`: https://github.com/dannychenmsft/tabletop.git (default push destination).
  `upstream`: https://github.com/seajhawk/tabletop.git. Starting HEAD equals fork main.
- Pages enabled with `build_type: workflow`; existing Actions permission enabled.
  Target https://dannychenmsft.github.io/tabletop/; no controller changes pushed yet.

## Active ownership and tools
- Worker `2a45171c-a9a5-47be-862e-b9b0fde80fb1` (Claude Opus 5.5) completed input/UI,
  tests/docs and the immediate-focus-cancel + untouched-roster-compaction fixes.
- Fleet worker `0df4b17c-993a-45d2-9dd4-389bdd2d9bcc` (Claude Opus 5.5): remaining
  browser tower actions, map/summary controls and pointer coexistence; no source edits.
- Coordinator: integration, launcher, documentation, browser checks and publishing.
- Standalone Claude/agy absent. Portable checksum-verified Node22.24.0 installed at
  `.tools\node-v22.24.0-win-x64`; prefix PATH for npm commands. Locked npm ci completed.
- Browser-only Playwright installed in ignored `.tools\browser`; Edge159.0.4402.55
  isolated headless launch + WebGL2 PASS. No user browser/profile touched.
- Owned attached shells: `controller-dev` at http://127.0.0.1:5173/ and
  `controller-preview-direct` at http://127.0.0.1:5174/tabletop/. Stop after checks.
- `scripts\start-web.ps1` now resolves portable Node if npm is absent; optional
  `-Controllers` opens `/?controllers=4`. Parse, flag-argument and real startup PASS.

## Controller verification
- Post-fix typecheck and Pages-base build PASS. Targeted Vitest input/layout/gamepad:
  192/192 PASS (37 input,134 layout,21 gamepad); full suite passed before last two fixes.
- Browser:37/37 checks PASS on Edge159,1366x768, actual ticker with synthetic pads.
  Auto1-4P, sparse device IDs, independent wallets, contested placement, sharing,
  settings, disconnect/rejoin, middle/all lobby disconnect and simultaneous wave input.
- Synthetic blur/focus with ZERO intervening unfocused ticks suppresses held A.
  Screenshot inspected: upright docks, board and HUD clear. No browser errors.
- Production `/tabletop/` startup PASS; four joins/no builds, assets load, worker
  active at `/tabletop/ga-sw.js` with correct scope. Raw `.tasks/controller-*-smoke.json`
  and `.tasks/controller-smoke-local.json`; these are synthetic, not hardware proof.

## Current game and previous evidence
- PixiJS/TypeScript web stack; canonical `shared-data`; Godot historical.
  16 maps /14 themes; fixed60Hz. Nine existing layouts plus four upright laptop layouts.
- Baseline includes Sandbox Breach CTF, Link Walls, flag chase and four Patch Bots.
  Three-player score fix: old full510/510 PASS (Dec5,152.39s), shared-data validation PASS.
  Release packet `docs/RELEASE-CANDIDATE.md`; not verification of new controller code.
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
  or physical-phone/thermal certification. No paid Foundry invocation.

## Restart rule
Existing heartbeat `continue-galactic-alliance`: relative five-hour interval, last
recorded rearm Dec6~4:55AM Pacific. Current automation state not inspected here.
After an actual quota stall, rearm SAME timer five hours from restart FIRST using
the app (`destination: "thread"`). Never daily; ordinary messages do not reset it.

## Next actions
1. Collect fleet browser result; resolve any concrete failures.
2. Commit/push authorized fork update, verify Actions deploy and live controller URL.
3. Stop owned helpers; record final results and physical four-controller playtest gap.
