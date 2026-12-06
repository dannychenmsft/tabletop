# Three-player score persistence — local release candidate

Game candidate: `b49e8fa3612959c0515fcfa488ca6ccb8a8cd3c1`, containing fix `3efbe38`.
Remote `main` was `d3f267b21945bd022f2098647a29d7982a7f74de` when checked on
December 5, 2026. [Baseline commit](https://github.com/seajhawk/tabletop/commit/d3f267b21945bd022f2098647a29d7982a7f74de).

## Player-visible change

Completed three-player matches now save their best scores, and those records reload
when the game is reopened. Previously the layout supported three players but the
score system accepted only one, two, or four, so three-player results were rejected.

The storage schema remains version 1. Existing one-, two-, and four-player records
retain their keys. The production diff is one accepted player count in `scores.ts`;
the accompanying tests cover saving, independent reloading, isolation, and invalid counts.

```powershell
git diff d3f267b b49e8fa -- proto-web shared-data .github
```

## Verification

- Focused score tests: **20/20 passed**; TypeScript check passed on December 5.
- Full candidate suite: **510/510 passed across 13 files** in 152.39 seconds.
  [Recorded results](verification/2026-12-05-release-candidate-tests.json).
- Shared-data validation: **16 maps**, all spawn routes reachable with baseline and
  stress-tower placement. Validation also checks the canonical roster and wave data.
- Native PWA install and synthetic identity checks: **36/36 + 59/59 passed** on
  candidate `b49e8fa`, with clean browser exits and installation cleanup. These do
  not directly exercise a three-player match. [Evidence and scope](PWA-IDENTITY-MIGRATION.md).
- [Historical-source upgrade](PWA-HISTORICAL-UPGRADE.md) remains unverified: both
  HTTP/1 and HTTP/2 attempts stalled before the old worker finished installing.
- [Browser touch regression](TOUCH-PLAYTEST.md): 43 cases passed across all nine
  layouts at 1280×800/DPR1; 19 passed across four layouts at 390×844/DPR2.
  Three inapplicable one-player funds cases were explicitly skipped. This uses
  emulated touch, synthetic blur, and setup callbacks; physical comfort is unverified.

## Release constraints

This is a local candidate. Pushing `main` triggers the Pages workflow; publication
requires the user's explicit authorization. Physical multi-touch, target-device DPI
and thermal performance, and ordinary browser install dialogs remain unverified.

A rollback to the old score code would ignore three-player records; a later save by
that old code can omit them from storage. Prefer a forward fix if a persistence issue
is discovered after release.
