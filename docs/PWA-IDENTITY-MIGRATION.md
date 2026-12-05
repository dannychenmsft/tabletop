# Installed PWA identity transition

## Candidate regression — December 5 afternoon

**59/59 passed** in 25.401 seconds on candidate `b49e8fa`, including the three-player
score fix, after adding the historical-source modes to the harness.
[Result](verification/2026-12-05-candidate-identity-migration.json).
All five owned Chrome processes acknowledged close and exited with code 0 without
forced kills. The three cold launches retained direct B-cache navigation evidence.
The basic install scenario also passed [36/36](verification/2026-12-05-candidate-desktop-pwa-classic.json).
[Cleanup](verification/2026-12-05-candidate-pwa-cleanup.json) found no owned shortcuts
or processes. These remain synthetic same-game tests; [historical-source attempts](PWA-HISTORICAL-UPGRADE.md)
stalled before the old worker installed and do not establish an upgrade.

## Verified on December 5, 2026

**59/59 checks passed** at about 3:53 AM Pacific in Windows Chrome 158.0.8127.108.
The run took 22.15 seconds on game source `d3f267b`, before the subsequent three-player
score fix. Each fixture contained 30 cached files: A version `c43d505b7746695a`,
B version `b9af64b726e0a71e`. [Complete result](verification/2026-12-05-identity-migration.json).

| Observed stage | Legacy identity installed | Scoped identity installed |
| --- | --- | --- |
| A updated to B, then Chrome restarted | Yes | No |
| Scoped app explicitly installed | Yes | Yes |
| Legacy app uninstalled | No | Yes |
| Final cleanup | No | No |

- Each of three offline launch cases used a fresh Chrome process on the same isolated
  profile: scoped app, legacy app, then scoped app after legacy removal.
- Every launched document returned HTTP 200 with `fromServiceWorker: true`,
  `serviceWorkerResponseSource: "cache-storage"`, and B's exact versioned cache name.
  The fixture server remained unreachable throughout those launches.
- The localStorage sentinel and synthetic payload at the game's score-storage key
  remained byte-for-byte intact. The payload uses an unknown map key; this proves
  storage retention, not score calculation, display, or a completed-game save.
- The final scoped window had new target IDs. Both uninstalls were confirmed by
  Chrome's exact unknown-manifest-ID error for the requested identity.
- All five owned Chrome processes acknowledged `Browser.close` and exited with code 0.
  No forced kill or transport-release fallback was needed. Zero recorded errors or page issues.

[Cleanup audit](verification/2026-12-05-pwa-shortcut-cleanup.json) found zero remaining
test shortcuts or owned Chrome processes across the successful runs and earlier attempts.
The unchanged classic scenario also passed [36/36 checks](verification/2026-12-05-desktop-pwa-classic.json).

The corrected identity required a separate explicit installation in this observation.
This establishes synthetic manual replacement and coexistence, not automatic migration
of historical released builds or ordinary users' installations.

## Scope

The `--identity-migration` smoke mode tests a synthetic transition on the current
game: fixture A uses the old manifest `id: "./"`; fixture B omits `id`. Both run at
`/TTDefense/` on loopback in a new, isolated Chrome profile. Unique Legacy and Scoped
names keep their Windows shortcuts distinct. This is not an old released binary
or an existing user's installation.

Chrome treats a changed manifest identity as a separate app; when `id` is omitted,
the browser derives it from `start_url`. The helper verifies Chrome's actual
computed identities before installing anything. See
[Chrome's manifest identity guidance](https://developer.chrome.com/docs/capabilities/pwa-manifest-id).

Chrome also documents an explicit migration mechanism using `migrate_from`, a new
explicit `id`, and authorization from `/.well-known/web-app-origin-association`.
That mechanism is not configured or exercised here. See
[Chrome's migration guidance](https://developer.chrome.com/docs/modern-web-guidance/guides/pwa/migrate-web-app-origin).

## Earlier attempts

- [November 24 attempt](verification/2026-11-24-identity-capture-failure.json):
  49 checks passed, three failed because launch navigation responses were not captured.
  Both identities coexisted, storage checks passed, and both were uninstalled. This
  attempt does not prove the required service-worker response provenance.
- [December 5 attempt](verification/2026-12-05-identity-close-failure.json):
  stopped after updating A to B because the first Chrome process did not exit within
  the close deadline. Cleanup could not reopen that profile immediately.
  [Recovery](verification/2026-12-05-identity-recovery.json) later confirmed both
  exact identities absent and its owned browser exited with code 0; a filesystem
  check found the two leftover test shortcuts removed.
- Further December 5 attempts exposed an [app-readiness timeout](verification/2026-12-05-identity-boot-failure.json),
  a [paused-page network reply dependency](verification/2026-12-05-identity-network-failure.json),
  and another [shutdown stall](verification/2026-12-05-identity-close-retry.json).
  Their cleanup checks passed; their full runs did not.
- The [03:50 AM Pacific run](verification/2026-12-05-identity-warm-capture-failure.json)
  passed 50/52 checks, including the first cold scoped launch's exact B Cache Storage
  response. Later launches in the same process missed navigation events. All three
  browsers exited with code 0 after acknowledged `Browser.close`, without force or
  transport release. The missed navigation checks remained failures.

The harness now sends network recording commands before resuming a paused app,
without waiting for a renderer reply that may itself require resume. Shutdown records
the `Browser.close` result, process exit code/signal, and whether closing both owned
pipe handles was necessary. Unknown/nonzero exits and forced termination cannot pass
the normal-shutdown check. Profiles remain under ignored `.tasks/` for diagnosis.

## Public manifest snapshot

Both `/TTDefense/` and `/tabletop/` returned HTTP 200 with no `id`, `start_url: "./"`,
and `scope: "./"` at 2026-11-24 07:06 UTC. Their response bytes shared SHA-256
`45cbb39d8247af394bc50e93df60e3be3956a3234b54f96b84f6e69f26c78a08`.
This is a dated HTTP observation, not evidence about installed users or today's
deployment. [Snapshot metadata](verification/2026-11-24-public-manifests.json),
[captured response bytes](verification/2026-11-24-public-manifest.webmanifest).

## Reproduce

```powershell
# Separate terminals, using the existing locked dependencies.
node scripts/pwa-smoke-server.mjs --desktop-smoke --identity-migration
node scripts/pwa-desktop-smoke.mjs --shutdown-fixture-for-offline --identity-migration --base TTDefense
```

The fixture builds only the `/TTDefense/` variant under ignored `.tasks/`, leaving
`proto-web/dist` untouched. It expires after ten minutes. The runner has a 120-second
work budget and a 20-second cleanup budget, retains diagnostic profiles/results, and
uses only owned Chrome processes with an inherited CDP pipe. It requires an explicit
scoped installation after proving that identity absent, and a fresh offline window
with B Cache Storage navigation after removing the legacy test identity.
Each offline case starts a separate browser process; no reload substitutes for launch evidence.

Real installation dialogs, historical released-version migration, other browsers,
and target-device touch/DPI/thermal behavior remain outside this test.
