# Coordination handoff

Checked: 2026-12-06 ~9:53 AM Pacific. Touch work saved in6a7afd9; tree clean,
Chrome unchanged. Physical-device playtest is next; no new verification run needed.

## Restart rule
Heartbeat `continue-galactic-alliance` ACTIVE, relative five-hour interval.
Last rearmed FIRST after quota restart ~4:55 AM Pacific Dec6. Normal scheduled
check-ins retain the existing five-hour cadence; use the app for its current due time.
After a quota/usage stall, update SAME timer five hours from restart BEFORE reading
handoff or implementing. Never fixed daily; ordinary messages do not reset it.
App automation updates require `destination: "thread"`.

## Current game and candidate
- PixiJS/TypeScript in `proto-web/`; canonical `shared-data/`; Godot historical.
  16 maps /14 themes,9 layouts (1P–4P), fixed60Hz and independent multi-touch.
- Game source d3f267b includes Sandbox Breach CTF, breachable Link Walls, flag chase
  outside hub,4 Patch Bots, player-count buttons and numbered map jump.
- Fix3efbe38 / candidate b49e8fa: completed3P scores now save/reload.
  Scores20/20 +TypeScript PASS; full510/510 (13 files,152.39s) PASS.
  Shared-data16-map baseline/stress spawn validation PASS. No subsequent gameplay edits.
- Current production tree at a1db709 is unchanged from b49e8fa; release packet
  `docs/RELEASE-CANDIDATE.md`. Raw full-suite result `2026-12-05-release-candidate-tests.json`.
- Existing sites: https://seajhawk.github.io/TTDefense/ and
  https://seajhawk.github.io/tabletop/ ; repo https://github.com/seajhawk/tabletop.
  Remote main last checked Dec5~8:58AM=d3f267b; old snapshots are not current-CDN evidence.

## New touch verification (December6)
- `scripts/touch-browser-smoke.js`: CDP touch through actual browser PointerEvents;
  own context/page, bounded cleanup, serviceworkers blocked, loopback-only requests.
- Chrome158.0.8127.108:1280x800/DPR1 all9 layouts,1494/1494 assertions,
  43 cases PASS /2 SKIP,36.649s. 390x844/DPR2 phone1P/2P +edges3P/4P,
  649/649 assertions,19 PASS /1 SKIP,16.279s. Skips:1P default-wallet funds race.
- Independent contacts up to4; observed browser IDs/capture, crossing ownership,
  contested-cell winner-only debit, cancellation/fresh gesture, no scroll/zoom drift.
  No page/console/network errors; both contexts/CDP sessions closed; fixture stopped.
- Layout/reset use debug setup callbacks; blur is synthetic. Default map only.
  No digitizer/physical DPI/thermal/OS-focus proof. maxTouchPoints=1 is emulation metadata.
- Portrait3P/4P slots26.2x25.6 CSSpx: flag for comfort testing, not a hardware verdict.
  Phone-layout slots~63–69x62–67 CSSpx. No production UI changes.
- Syntax +7 invalid-option guards PASS (zero browser access). Independent code/evidence
  review passed; exact CDP release probe selects legacy S1 after S2 does not release.
- Guide/checklist `docs/TOUCH-PLAYTEST.md`; raw `docs/verification/2026-12-06-touch-*.json`.
  Provenance pins source trees, helper/result hashes and fixture versions.

## PWA evidence and closed investigation
- Latest helper regression on77ea1e7: synthetic59/59 PASS (16.599s),classic36/36
  PASS (4.830s). All7 browser exits0, acknowledged close, no force; clean install cleanup.
- Synthetic identity transition uses SAME current game. Three cold launches have exact
  200/fromServiceWorker/cache-storage/B-cache evidence; explicit scoped install survives
  legacy uninstall. Sentinel/unknown-map score bytes retained; no historical score proof.
  Reports `docs/PWA-IDENTITY-MIGRATION.md`, `docs/PWA-DESKTOP-VERIFICATION.md`.
- Historical e6966cf source reconstruction at /tabletop/ failed old-worker install over
  HTTP1 andHTTP2. Original deployed artifact unavailable. Native upgrade remains UNVERIFIED.
- Opt-in worker trace located fourth fetch (RenderTargetSystem) sent/noheaders24.53s;
  first3 got200/h2 and declared bytes but no loadingFinished. Cause not proven.
  No install, clean detach/Chrome exit0/shutdown. `docs/PWA-HISTORICAL-UPGRADE.md`.
  Do not repeat same setup; need different browser version or previously installed profile.
- Browser lifecycle130 remains Nov22 evidence. Current worker already drains bodies.

## Other evidence and next actions
- Nov23 benchmark samples predate current gameplay (e6966cf +local PWA fixes):
  `docs/PERFORMANCE-CYBER-VOLCANO-BIO.md`, `docs/PERFORMANCE-BOSS-STRONG.md`.
  RTX3060 phone viewport/DPR2 is not a phone/thermal measurement.
- No running delegates, owned contexts or fixture servers. Sonnet exec30983 completed;
  log `.tasks/claude-touch-browser-smoke.log`. No paid Foundry invocation.
1. Run physical checklist on target device:2/3/4 fingers,OS cancellation,DPI comfort,
   sustained20-minute game. Device connection/capability was not inspected.
2. Review release packet including3P scores; publish only with explicit authorization.
3. Pursue historical validation only with new conditions; keep its unverified scope clear.
   With unchanged code/browser and no new hardware results, keep routine check-ins quiet.
