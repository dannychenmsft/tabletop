# Historical-source PWA upgrade

Both HTTP/1 and HTTP/2 attempts failed before the old worker finished installing.
The historical-source upgrade remains **unverified**. No score-retention or migration
claim can be made from these runs.

## Provenance and scope

GitHub records a successful build and Pages deployment of
`e6966cf44eefc41adff1335d8ce5ac9849fa0bdf` on November 22, 2026.
[Deployment run](https://github.com/seajhawk/tabletop/actions/runs/45082893920).
The artifacts API lists no downloadable artifact for that run.
[Recorded deployment evidence](verification/2026-12-05-historical-deployment.json).

The test reconstructs that source and candidate `b49e8fa` from separate Git
archives. It cannot establish the original deployed bytes. The CI platform and build-time
version stamp can differ, and the test adds unique app names, document markers, and probe
assets. Each fixture must use its own source version's worker generator and template;
the old worker's installation and cache behavior must remain intact.

The historical workflow used `/tabletop/`. The old manifest declares `id: "./"` and
the worker uses the `ga-app-` cache family. The current candidate omits `id` and uses
a cache family scoped by deployment path. Package manifests and lockfiles match at
the two source commits, permitting reuse of the existing locked build toolchain.

## First local attempt — December 5

The old game booted, but its worker remained `installing`, with no active controller
and no cache, when the 25-second readiness bound expired. The run lasted 26.801 seconds.
Its 18 preliminary checks passed, but the run **failed**; it never reached installation,
score retention, or the upgrade. Server requests used HTTP/1. Transport is a hypothesis
to investigate, not an established cause of the failure.

[Raw failure and request metrics](verification/2026-12-05-historical-http1-failure.json),
[fixture provenance](verification/2026-12-05-historical-http1-fixture.json), and
[cleanup audit](verification/2026-12-05-historical-http1-cleanup.json).
Chrome acknowledged `Browser.close` and exited with code 0. Nothing was installed;
the fixture was shut down, and no owned shortcuts or Chrome processes remained.

Both fixtures built independently. A has 26 precached files and the original
`ga-app-` worker; B has 30 files and the current scoped worker. A read-only audit
passed 286 comparisons, including archive hashes, commit/tree identifiers, every
extracted file against its Git blob, and dependency-file hashes. Archives explicitly
disable `core.autocrlf`; dependency comparisons normalize CRLF while retaining raw
checkout hashes. Nonregular Git entries are rejected before extraction.

## HTTP/2 comparison

The second run used the same source commits and untouched worker templates, rebuilt
under fresh fixture and browser directories. It also stopped at the 25-second old-worker
readiness limit: `installing`, no controller, no cache. Total duration was 26.422 seconds,
with 19 preliminary checks passing. Server metrics record 23 HTTP/2 requests with
ALPN `h2`, all returning 200; completed asset GETs are included in the raw metrics.
Thus HTTP/2 alone did **not** resolve the observed stall. This is not a full causal
diagnosis, nor evidence that an already-installed historical app cannot upgrade.

[Raw HTTP/2 failure](verification/2026-12-05-historical-http2-failure.json) and
[fixture provenance](verification/2026-12-05-historical-http2-fixture.json).
Nothing was installed. Chrome acknowledged close and exited with code 0, and the
fixture was explicitly shut down afterward. Temporary profiles and fixture files
remain under ignored `.tasks/` for diagnosis.
[Final cleanup audit](verification/2026-12-05-candidate-pwa-cleanup.json) covers both
historical attempts and the subsequent regression runs: no owned shortcuts or processes.

This diagnostic serves only `127.0.0.1` with an ephemeral one-day certificate.
Node control requests use a process-specific `NODE_EXTRA_CA_CERTS`; owned Chrome
processes use an exception for that certificate's SPKI only. System trust and the
normal browser profile are unchanged. See [Node HTTP/2](https://nodejs.org/api/http2.html),
[Node certificate configuration](https://nodejs.org/api/cli.html#node_extra_ca_certsfile),
and [Chromium's SPKI verifier](https://chromium.googlesource.com/chromium/src/+/HEAD/services/network/ignore_errors_cert_verifier.h).

The old installer collects unconsumed responses before writing any cache. The current
installer already drains bodies; neither was changed for these tests. Do not patch
the historical worker or prefill its cache and call the result a historical-install pass.

## Worker trace — December 5 evening

An opt-in CDP observer (`--trace-historical-worker`) located the stalled request in
one fresh HTTP/2 attempt. The full run failed after **25.917 seconds**, with 19
preliminary checks passing. The worker was running and installing, with no cache or
controller. [Raw trace](verification/2026-12-05-historical-worker-trace.json) and
[fixture provenance](verification/2026-12-05-historical-worker-trace-fixture.json).

| Old precache position | Asset | Last worker network evidence |
| --- | --- | --- |
| 1 | BitmapFont JS | HTTP200/h2; 12,770 bytes observed; no `loadingFinished` |
| 2 | CanvasRenderer JS | HTTP200/h2; 17,915 bytes observed; no `loadingFinished` |
| 3 | Filter JS | HTTP200/h2; 904 bytes observed; no `loadingFinished` |
| 4 | RenderTargetSystem JS | Request sent; no response headers or bytes for 24.53s |

For the first three assets, observed bytes matched their declared and on-disk sizes.
That does not establish consumption of the response bodies by the worker. An additional
unmatched `loadingFinished` event had no URL; it is not a completed precache asset.
The stalled fourth fetch is now directly observed, rather than inferred from server
request order. The underlying browser scheduling or body-consumption cause remains
unproven, and no historical upgrade took place.

The observer did not pause execution, evaluate code in the worker, read response
bodies, change cache modes, or modify source. Network/Runtime/Log observation was
limited to the exact fixture worker. Detach, worker-event disable, and discovery
disable all succeeded; Chrome acknowledged close and exited0, with no installation.
[Cleanup audit](verification/2026-12-05-worker-trace-cleanup.json) found no owned
shortcuts or processes across this trace and the two subsequent regression runs.
DevTools observation can affect lifecycle/timing; this run did not measure those
effects. [Chrome's development guidance](https://developer.chrome.com/docs/workbox/improving-development-experience)
also distinguishes debugging configurations from ordinary lifecycle behavior.

The trace investigation is complete for this browser and fixture. Further validation
needs a materially different condition, such as a compatible previously installed
test profile or another browser version. Repeating the same failed setup adds little
evidence. Keep historical upgrade coverage explicitly unverified in the release packet.

After adding the observer, ordinary synthetic identity checks passed **59/59** in
16.599 seconds and classic install/offline checks passed **36/36** in 4.830 seconds.
The observer flag was absent in both. All seven browsers acknowledged close and
exited0; three synthetic cold launches retained direct B-cache navigation evidence.
[Regression summary and raw-log hashes](verification/2026-12-05-worker-trace-regressions.json).
Game sources are unchanged from the previously tested candidate; the helper's syntax
and both new invalid-flag guards also passed. Review corrected late-attachment teardown
and ensures domain-disable commands are attempted even after an enable reply times out.

## Reproduce locally

Use two terminals. For the HTTP/1 comparison:

```powershell
node scripts/pwa-smoke-server.mjs --desktop-smoke --historical-migration
node scripts/pwa-desktop-smoke.mjs --shutdown-fixture-for-offline --historical-migration
```

For HTTP/2, add `--historical-h2` to the server. Its ready line prints a public
`tls.certPath`. In the runner terminal, set `NODE_EXTRA_CA_CERTS` to that path for
this process, then run:

```powershell
node scripts/pwa-desktop-smoke.mjs --shutdown-fixture-for-offline --historical-migration --origin https://127.0.0.1:4187 --historical-h2-cert $env:NODE_EXTRA_CA_CERTS
```

Restore that process's previous environment value afterward. An early readiness
failure closes owned Chrome but leaves the fixture running until its ten-minute
limit or explicit `POST /__pwa_fixture__/shutdown`; the recorded attempts used
explicit shutdown. The original workers and full precache stay unchanged.
Add `--trace-historical-worker` only to a historical runner when worker diagnostics
are needed. It observes the initial legacy readiness wait only and does not relax
that wait or any later upgrade checks.

## Intended checks

- Complete the old worker's installation and cache before switching to the candidate.
- Load a valid seeded record (`orbital-crossing|medium|2`, score 4321) through the old
  game's `ScoreBook.bestFor`, then confirm it loads after update and cold launches.
- Activate the candidate through the old app's actual update controller; verify its
  new document, worker, cache, and computed installation identity.
- Preserve the old cache and retrieve its probe through the new worker's fallback.
- Explicitly install the scoped identity, verify separate cold offline launches,
  remove the legacy identity, and prove the scoped app still launches with retained data.
- Remove both owned test installations and audit their shortcuts and processes.

An HTTP/1 installation stall is a test result to diagnose. It must not be hidden by
patching the old worker, omitting assets, or manually populating its cache. The earlier
[synthetic identity test](PWA-IDENTITY-MIGRATION.md) is separate evidence and remains valid.
