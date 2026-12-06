# Touch verification and target-device playtest

Browser emulation was verified on December 6, 2026. **Physical-session rows remain NOT RUN.**
The intended targets are a 16-inch 2-in-1 and a 32-inch+ table display; connection status was not inspected.
No physical multi-touch, DPI-comfort or target-device thermal result is established here. The current game has
9 layouts (1P–4P) and 16 maps; the manual matrix is representative, not exhaustive.

## 1. Emulated regression (not hardware)

Chrome **158.0.8127.108**, game source `a1db709` (production tree unchanged from candidate `b49e8fa`):

| Viewport / DPR | Layouts | Assertions | Cases | Duration |
| --- | --- | --- | --- | --- |
| 1280×800 / 1 | All 9 | **1,494/1,494 passed** | 43 passed, 2 skipped | 36.649s |
| 390×844 / 2 | 1P phone, 2P phone, 3P edges, 4P edges | **649/649 passed** | 19 passed, 1 skipped | 16.279s |

The skipped cases are the last-credit race on the one-player layouts: their default
wallet cannot supply two individually affordable turrets whose combined cost exceeds
the wallet. No wallets were altered to force a test. Page errors, console errors,
blocked requests and unexpected HTTP responses were all zero. Both owned contexts
and CDP sessions closed successfully; the fixture was explicitly stopped.
[Landscape evidence](verification/2026-12-06-touch-landscape-attempt1.json),
[portrait evidence](verification/2026-12-06-touch-portrait-attempt1.json),
[source and helper hashes](verification/2026-12-06-touch-provenance.json), and
[seven invalid-option guards](verification/2026-12-06-touch-option-guards.json).

Trusted browser pointer events included four independent contacts, retained start-dock
ownership through crossings, exact winner-only wallet debits on contested placement,
cancellation and subsequent fresh gestures. `navigator.maxTouchPoints` reported 1 in
these emulated contexts despite the injected contacts; it is not a hardware capability
measurement. The focus case uses a synthetic DOM blur, not OS focus loss.

At the portrait viewport, 3P/4P edge slots measured **26.2×25.6 CSS px** and cells
10.36 CSS px. Phone-layout slots measured about 63–69×62–67 CSS px. These are
geometry observations for a future comfort test, not a physical usability verdict.

`scripts/touch-browser-smoke.js` drives a real Chromium page with Chrome DevTools Protocol `Input.dispatchTouchEvent`, so
events travel through the browser's own touch → trusted `PointerEvent` path into `src/inputDom.ts` and `InputController`.
It is **emulation**: no digitiser, palm rejection, OS gestures, real focus loss, DPI feel, thermals or GPU load.

Parent/coordinator runs it (not an implementation worker): start `node scripts/pwa-smoke-server.mjs`, then Playwright MCP
`browser_run_code_unsafe` with `{ filename: "scripts/touch-browser-smoke.js" }`. The helper needs the page only to reach the browser; it
opens its own context (`hasTouch`, service workers blocked, loopback-only requests), page and CDP session, and always closes them.
Run the two profiles separately (the script takes `options`; unknown options are rejected):

| Run | options |
|---|---|
| Desktop, all 9 layouts | `{ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 }` |
| Phone-sized, relevant subset | `{ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, layouts: ['2p-phone','1p-phone','3p-edges','4p-edges'] }` |

Other options: `url` (default `http://127.0.0.1:4187/`, loopback http with explicit port), `layouts`, `cases`
(`multi`, `samecell`, `cancel`, `focus`, `funds`). ~90 s deadline plus 5 s bounded cleanup.

Cases per layout: independent simultaneous drags from every active dock with swapped mid-gesture destinations and exact
owner/tower/wallet results; two drags on the same cell released back to back (one placement, one charge); CDP `touchCancel` after a
multi-drag then a fresh gesture; **synthetic** window `blur` while fingers are held (labelled separately, not OS focus loss); and,
only when default wallets allow it, two same-player drags that are each affordable but jointly over budget.

Read the result as exact counts only (`counts`, `summary`, per-layout/per-case `status`, `failures`). `skipped` is reported, never
counted as pass. Layout switching and match reset use the settings callback through `__ga.input.hooks.button`
(`setupBypass` in the result): this is **not** a test of the layout buttons. CDP finger ids (101+) are not browser pointerIds;
the script maps them from observed pointerdown coordinates and also reports `releaseStrategy`, the CDP encoding that
released a single finger.
This Chrome build required the observed S1 release fallback. The preflight first
tries the public-schema S2 form, checks the exact released and remaining browser
pointer IDs, cancels all probe contacts, and then tries the legacy path if needed.
See the [CDP input schema](https://raw.githubusercontent.com/ChromeDevTools/devtools-protocol/master/pdl/domains/Input.pdl)
and [Chromium's input implementation](https://github.com/chromium/chromium/blob/main/content/browser/devtools/protocol/input_handler.cc).

Useful planning output (per layout, `geometry`): fit scale, CSS-pixel cell size, touch-lift distance in CSS px and cells
(`TOUCH_LIFT` is 60 world px, ghost sits toward the board from the finger, per rotated dock), dock slot CSS size, canvas CSS/pixel
size and DPR. Use these to judge finger comfort on real glass; they are not comfort evidence.

## 2. Physical session record (fill in; leave NOT RUN until done)

| Field | Value |
|---|---|
| Date / tester | |
| Device (16" 2-in-1 or 32"+ table) | |
| OS, scaling %, browser + version | |
| Reported DPR / CSS viewport / GPU | |
| Build (service-worker version) / URL | |
| Players (1–4) / layout / map | |
| Max simultaneous fingers observed | |

Checks (mark PASS / FAIL / NOT RUN with a short note):

| # | Check | Result |
|---|---|---|
| 1 | Two players drag at once from their own docks; ghosts stay with their owner | NOT RUN |
| 2 | Three simultaneous drags (3P layout) | NOT RUN |
| 3 | Four simultaneous drags (4P layout) | NOT RUN |
| 4 | Drag paths cross; ownership and ghosts stay correct; drops land on the intended cells | NOT RUN |
| 5 | Two players drop on the same cell almost together: one tower, one charge, no overlap | NOT RUN |
| 6 | Last-credit race: two affordable drags, one wallet; no negative credits | NOT RUN |
| 7 | Drag off-screen or off the board and release/cancel: no tower, no charge, no stuck ghost | NOT RUN |
| 8 | Real OS focus loss (alt-tab / notification / palm-edge swipe) with fingers held: drags cleared, match paused, next touch works | NOT RUN |
| 9 | Rotated docks readable and reachable from each seat (including corner docks); lift distance feels right | NOT RUN |
| 10 | No page scroll, zoom, text selection or browser gesture during play | NOT RUN |
| 11 | Ordinary 20-minute game, multiple players, no stuck input, missed drops or visible hitching | NOT RUN |
| 12 | Optional: existing benchmark on the same device (see below) | NOT RUN |

Representative manual matrix (not every combination): 2P opposing, one 3P layout, 4P edges and 4P corners on the table; 2P
and 1P on the 2-in-1 in both tabletop and phone-style orientation; two different maps (one with the six-turret dock).

Record on failure: layout id, map, active finger count, what was held, expected vs actual, and a phone video if possible.

## 3. Benchmarks (separate from emulation)

Sustained-performance numbers come from `scripts/benchmark-browser.js` (see `docs/BENCHMARKING.md`; stack comparison context in
`docs/COMPARISON.md`; earlier samples in `docs/PERFORMANCE.md`). Emulated-touch results must never be quoted as hardware or
performance evidence, and desktop benchmark runs are not a substitute for the sustained 20-minute physical game.
