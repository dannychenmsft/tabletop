# Coordination handoff

Updated: 2026-12-05 ~2:10 PM Pacific. Historical-source attempts diagnosed;
current candidate regression passes. No publication by this coordinator.

## Restart rule
Heartbeat `continue-galactic-alliance` ACTIVE, relative five-hour interval.
Rearmed FIRST at this restart (~1:51 PM Pacific Dec5; next ~6:51 PM Dec5).
After a quota/usage stall, update SAME timer five hours from restart BEFORE reading
handoff or implementing. Never fixed daily; ordinary messages do not reset it.
App automation updates require `destination: "thread"`.

## Current game and candidate
- Selected PixiJS/TypeScript in `proto-web/`; canonical `shared-data/`; Godot historical.
  16 maps / 14 themes, 9 layouts (1P–4P), fixed60Hz, independent multi-touch.
- Source d3f267b: Sandbox Breach CTF, breachable Link Walls, flag chasing outside hub,
  four Patch Bots; direct player-count buttons and numbered map jump.
- Fix3efbe38 / candidate b49e8fa: completed3P scores now save and reload.
  Focused scores20/20 and TypeScript PASS; full510/510 (13 files,152.39s) PASS.
  Shared-data validation PASS:16maps, all baseline/stress spawn routes reachable.
  `docs/RELEASE-CANDIDATE.md`; `docs/verification/2026-12-05-release-candidate-tests.json`.
- Existing sites: https://seajhawk.github.io/TTDefense/ and
  https://seajhawk.github.io/tabletop/ ; repo https://github.com/seajhawk/tabletop.
  Remote main last checked Dec5~8:58AM=d3f267b; no current-CDN claim from old snapshots.

## Current PWA verification
- Candidate b49e8fa: synthetic identity59/59 PASS (25.401s), classic36/36 PASS (9.489s).
  Chrome158.0.8127.108; all7 browser exits0 with acknowledged Browser.close, no force.
- Synthetic old-id→omitted-id transition uses SAME current game, not old released code.
  Three fresh-process offline launches have exact200/fromServiceWorker/cache-storage/Bcache.
  Legacy remains installed; scoped requires explicit install; scoped survives legacy removal.
  Sentinel + unknown-map score bytes retained; no real score-UI claim from this scenario.
- Both identities uninstalled and exact unknown-ID errors observed. Final cleanup:
  7 names/5 profiles, zero matching shortcuts or owned Chrome processes; profiles retained.
  Raw `docs/verification/2026-12-05-candidate-*.json`; guides `docs/PWA-IDENTITY-MIGRATION.md`
  and `docs/PWA-DESKTOP-VERIFICATION.md`. Earlier passes/failures retained separately.
- Helpers syntax +7 invalid-mode guards PASS. PWA core tests included in510 suite.
  Browser scenarios130 remain Nov22 evidence. Production worker already drains bodies.

## Historical-source attempt (UNVERIFIED upgrade)
- `--historical-migration`: old successful deployed source e6966cf/run45082893920
  rebuilt independently against b49e8fa at /tabletop/, own workers/generators each.
  Original artifact API lists no downloadable bytes: reconstruction, NOT original binary.
- Canonical LF archives; nonregular Git entries rejected before extraction; locked deps
  reused after matching manifests/locks. Read-only provenance audit286 comparisons PASS.
- HTTP/1 attempt26.801s and HTTP/2 attempt26.422s FAILED at25s old-worker readiness:
  game booted; worker installing; no controller/cache. H2 metrics23 requests, ALPN h2.
  Neither reached installation, score seeding or update; no migration/retention proof.
- Each owned Chrome exited0 normally; nothing installed; both fixtures explicitly stopped.
  `docs/PWA-HISTORICAL-UPGRADE.md`; `docs/verification/2026-12-05-historical-*` evidence.
- HTTP2 optional flags: server `--historical-h2`; runner `--historical-h2-cert <cert>`.
  Only isolated loopback TLS, process-specific CA and owned Chrome SPKI exception.
  Keys/profiles/logs stay ignored `.tasks/`; no system trust or worker/cache modifications.
- One synthetic regression caught an overbroad transport guard before any browser launch;
  restricted to historical mode, then59/59 PASS. Failed helper run stays in `.tasks/`.

## Other evidence and limits
- Nov23 benchmark samples predate current game: e6966cf + local PWA fixes.
  `docs/PERFORMANCE-CYBER-VOLCANO-BIO.md`, `docs/PERFORMANCE-BOSS-STRONG.md`.
  RTX3060 at phone viewport/DPR2 is not a physical phone/thermal measurement.
- Unverified: historical installed-app migration, normal install dialogs, other browsers,
  physical multi-touch/DPI/thermal behavior and native packaging. No paid Foundry calls.

## Workers and next actions
- No running worker, Chrome or fixture server. Sonnet exec77109/84492 completed two helpers;
  logs `.tasks/claude-historical-implementation.log`, `.tasks/claude-historical-h2.log`.
1. If pursuing historical upgrade: bounded worker-network trace or compatible previously
   installed test profile; never patch old worker/prefill cache to manufacture a pass.
2. Target-device playtest: real multi-touch, DPI comfort and sustained thermal performance.
3. Review local release packet including3P scores; publish only with explicit authorization.
