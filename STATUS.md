# Coordination handoff

Updated: 2026-12-05 ~4:00 AM Pacific. Native PWA identity verification complete;
three-player score persistence fixed locally. No publication by this coordinator.

## Restart rule
Heartbeat `continue-galactic-alliance` ACTIVE, relative five-hour interval.
Rearmed FIRST at this restart (~3:49 AM Pacific Dec5; next ~8:49 AM Dec5).
After a quota/usage stall, update SAME timer five hours from restart BEFORE reading
handoff or implementing. Never fixed daily; ordinary messages do not reset it.
App automation updates require `destination: "thread"`.

## Current game
- Selected PixiJS/TypeScript in `proto-web/`; canonical `shared-data/`; Godot historical.
  16 maps / 14 themes, 9 layouts (1P–4P), fixed 60 Hz and independent multi-touch.
- Game source d3f267b: Sandbox Breach CTF, breachable Link Walls, flag chasing outside
  hub, four Patch Bots; direct player-count buttons and numbered map jump.
- New local commit `3efbe38`: best scores now accept/save/load 3P alongside 1/2/4P.
  Regression covers completed 3P save, independent reload and invalid player counts.
  Focused scores 20/20 PASS; TypeScript check PASS (Dec5 ~3:57AM).
  Logs `.tasks/3p-scores-test.log`, `.tasks/3p-scores-typecheck.log`.
- Existing sites: https://seajhawk.github.io/TTDefense/ and
  https://seajhawk.github.io/tabletop/ . Repo https://github.com/seajhawk/tabletop (`main`).
  Nov24 manifest snapshots omitted id; no current deployment claim from those snapshots.

## PWA evidence and limits
- `scripts/pwa-desktop-smoke.mjs --identity-migration`: synthetic old id:"./" to
  omitted-id transition on SAME game; unique test names and isolated owned profile.
  Mode also required on `scripts/pwa-smoke-server.mjs --desktop-smoke`.
- Dec5 ~3:53AM: identity 59/59 PASS; ~3:55AM: classic 36/36 PASS. Chrome158.0.8127.108.
  Fixtures built from d3f267b BEFORE score fix;30 files each. All 7 browser exits code 0,
  acknowledged Browser.close; no forced kills or transport-release fallback in passes.
- Legacy remained installed after update/restart; scoped absent until explicit install.
  Both coexisted; scoped survived legacy uninstall. Three fresh-process offline cases
  proved exact launched-document200/fromServiceWorker/cache-storage/Bcache responses.
  Sentinel + synthetic unknown-map score payload retained; no real score-UI claim.
- Both identities uninstalled with exact unknown-ID errors. Cleanup audit:11 names,
  8 profiles, zero matching shortcuts/owned Chrome processes. Profiles retained in `.tasks/`.
- Reports: `docs/PWA-IDENTITY-MIGRATION.md`, `docs/PWA-DESKTOP-VERIFICATION.md`.
  Raw passes, failed attempts, recovery and cleanup: `docs/verification/2026-12-05-*`.
- Fixed capture ordering, separated offline cases into cold processes, and made shutdown
  evidence explicit. Normal shutdown requires actual exit0 and no force; pipe release
  is recorded separately. Work120s+cleanup20s for identity; classic75s+15s.
- Syntax and3 invalid-flag guards PASS;11 JSON artifacts parse and18 local links resolve;
  public manifest snapshot SHA matches; independent code/evidence review clear.
- Historical PWA core tests47/47 and browser scenarios130 PASS on Nov22 source, not
  rerun here. Scope-isolated caches and body-draining installer remain in production code.
- Still unverified: historical released-binary migration, normal install dialogs,
  other browsers, physical multi-touch/DPI/thermal behavior. No paid Foundry invocation.

## Historical benchmark evidence
- Harness `scripts/benchmark-browser.js`; guide `docs/BENCHMARKING.md`.
  Nov23 harness175/175 PASS; samples were e6966cf + local PWA fixes, not current game.
- Cyber/Volcano/Bio valid30s samples with20 real tier2 towers and150-enemy floor;
  report `docs/PERFORMANCE-CYBER-VOLCANO-BIO.md`, raw `docs/benchmarks/2026-11-23-theater-*.json`.
  EMP/chain, geysers and mutation/split/net-regen coverage measured; call evidence is
  not applied damage, and net HP recovery is not gross regeneration.
- Strong boss fixture: Mars/Keep reached phase2; report `docs/PERFORMANCE-BOSS-STRONG.md`.
  Desktop RTX3060 at phone viewport/DPR2, not physical phone/thermal evidence.

## Workers and next actions
- No running delegates, native browsers or fixture servers. Sonnet implemented bounded
  tasks; Opus handled shutdown diagnosis. Verbose CLI logs stay ignored under `.tasks/`.
1. Verify a true historical released-build installation updating to the current build;
   keep it isolated and preserve ordinary user apps. Synthetic proof is already complete.
2. Target-device playtest: real multi-touch, DPI comfort and sustained thermal performance.
3. Prepare a release diff/notes including 3P scores; publish only with explicit authorization.
