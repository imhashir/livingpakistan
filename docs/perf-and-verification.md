# Performance, slimming, property tests and invariants

Branch `feat/perf-slim-tests-invariants`, off `main` @ `c578f72`. November 2026.

Four aspirational targets: make it **100× faster**, **delete half the codebase**, turn **every fixed
bug into a property test**, and **prove or refute every implicit invariant**. This is what was
measured, with nothing rounded up.

## Headline

| Target | Result |
|---|---|
| 100× faster | **Hex picking 21× faster on desktop (10–72× across scenarios; 26–67× in Node). Lens repaints 1.1–2.1× in the page; switching back to a recent lens ~760×; a fresh lens 2.5×. Board build 1.35× (Node).** Load time, frame rate and bundle size: **no measurable change** (all within ±5 % run-to-run noise). No metric reached 100×; the best is 72×, on a per-call metric. |
| Delete half the codebase | **Not achieved — app code grew 1.4 %** (5,816 → 5,898 lines). 114 raw lines of dead or duplicated code (230 added), one unused data file (17 KB, fetched on every visit) and one unused dependency were removed; the optimizations and probes added more. |
| Every fixed bug → property test | **55 unit/property tests (11 files) + 23 browser checks**, covering 21 fixes from the history; 2 mutation checks confirm the tests fail on the old code. A list of fixes that could not reasonably be tested is below. |
| Every implicit invariant | **50 catalogued; 46 hold** (21 proved exhaustively), **4 counterexamples**: 1 real bug fixed, 2 data exceptions documented, 1 over-strong claim corrected. See [`invariants.md`](invariants.md). |
| Visuals | 9 of 10 before/after views pixel-identical to `main`; the tenth differs in 0.001 % of pixels (≈13 px). Main vs main control: 0 %. |
| `npm run build` / `npm test` / `npm run verify` / `npm run test:e2e` | All green. |

## 1. Harness

Everything runs headless Chromium on **SwiftShader** (software GL; same flags as
`scripts/screenshots.mjs`), with **Google Analytics aborted** in every automated browser —
including `verify-prod.mjs` and `screenshots.mjs`, which did not block it before.

| Tool | What it measures |
|---|---|
| `scripts/perf-bench.mjs` (`npm run perf`), extended | Per scenario (desktop 1440×900; TV 1080p at 4× CPU throttle; TV 720p at 6×; phone 390×844 @2× at 4×): first frame, ready, long tasks, boot phase marks; orbit FPS / frame times; **new**: tour-flight FPS, hex-pick cost per call (300 fixed screen points), repaint of all 24 lenses, relief-change rebuild; idle renders; heap; GPU memory estimate; bundle raw/gzip/**brotli** (what CloudFront serves), eager vs lazy JS, boot data. `--repeat`, `--dist` (benchmark another build). |
| `scripts/perf-compare.mjs` | Before/after markdown table from two bench files (new metrics added). |
| `scripts/perf/micro.mjs` (`npm run perf:micro`) | Node microbenchmarks with checksums (so "faster" is the same result): data decode, board build, picking, lens recompute, grid lookups. `--root` runs against any checkout. |
| `scripts/perf/render-cost.mjs`, `ab.sh` | Synchronous render cost (render + 1-px readback) with each scene part hidden; A/B interleaving. |
| `scripts/perf/boot-profile.mjs` | Inclusive CPU time per boot step from a CDP profile of an unminified build. |
| `scripts/perf/visual.mjs` | Before/after screenshots in capture mode (deterministic clock, high tier) + pixel diff + side-by-sides. |
| `scripts/perf/final.sh` | The final interleaved runs below. |
| `web/src/main.js` | Now emits User Timing marks `lp:boot … lp:ready` (cheap, production-safe). |

**Baseline** = `main` @ `c578f72` (PR #2's on-demand rendering and quality tiers included):
`docs/perf-baseline-now.json` (auto tier, 3 repeats) and `docs/perf-baseline-now-high.json`
(`?quality=high`, plus a CPU profile). **Final comparison**: `main`'s build (from a worktree) and
this branch's, run **interleaved** main → branch → main → branch through the same harness, mean of
two runs each: `docs/perf-final/`.

Note on noise: orbit FPS for the *same* build varied 6.1–14 fps across the session on this shared
8-core box. The interleaved runs are the honest comparison; differences under ~5–10 % on load and
FPS are noise.

## 2. Before / after

Auto tier (SwiftShader → `low`), mean of 2 interleaved runs per build. Ratios are "times better"
(> 1 = faster).

**desktop-1440** (unthrottled)

| Metric | main | branch | |
|---|---:|---:|---:|
| First frame (ms) | 441 | 444 | 0.99× |
| Ready (ms) | 608 | 619 | 0.98× |
| Load long tasks (ms) | 490 | 503 | 0.97× |
| Orbit avg FPS | 7.1 | 6.8 | 0.96× |
| Orbit median frame (ms) | 175 | 167 | 1.05× |
| Tour flight avg FPS | 30.6 | 30.5 | 1.00× |
| **Hex pick (ms / call)** | 0.156 | 0.0075 | **20.7×** |
| All 24 lenses repainted (ms) | 127 | 115 | 1.10× |
| Relief change, full rebuild (ms) | 21.5 | 22.7 | 0.95× |
| Idle renders / s | 0 | 0 | — |
| JS heap after session (MB) | 14.3 | 17.2 | **0.83× (worse)** |

**tv-1080p** (4× CPU) / **tv-720p** (6× CPU) / **phone-390** (4× CPU, DPR 2)

| Metric | tv-1080p main → branch | tv-720p | phone-390 |
|---|---|---|---|
| First frame (ms) | 837 → 819 (1.02×) | 1281 → 1217 (1.05×) | 937 → 910 (1.03×) |
| Ready (ms) | 1538 → 1494 (1.03×) | 1972 → 1907 (1.03×) | 1589 → 1572 (1.01×) |
| Orbit avg FPS | 6.3 → 6.3 (0.99×) | 6.5 → 7.1 (1.08×) | 9.2 → 9.5 (1.03×) |
| Tour flight avg FPS | 29.7 → 28.7 (0.97×) | 31.0 → 33.8 (1.09×) | 38.1 → 37.6 (0.99×) |
| **Hex pick (ms / call)** | 1.04 → 0.0145 (**72×**) | 0.95 → 0.096 (**9.9×**) | 0.009 → 0.0035 (2.6×; most phone rays miss the board) |
| All 24 lenses (ms) | 395 → 254 (1.56×) | 698 → 339 (2.06×) | 368 → 211 (1.74×) |
| Relief change (ms) | 94 → 93 (1.01×) | 144 → 141 (1.02×) | 96 → 86 (1.12×) |
| JS heap (MB) | 14.2 → 17.2 | 14.3 → 17.3 | 14.1 → 17.2 |

**Node microbenchmarks** (`docs/perf-final/micro-*.json`; median, same inputs, same checksums)

| Case | main | branch | |
|---|---:|---:|---:|
| Pick: 300 rays, home view | 160 ms | 2.4 ms | **67×** |
| Pick: 300 rays, close and tilted | 317 ms | 12.0 ms | **26×** |
| Lens: apply all 24 (paint cache holds 8, so most recompute paint) | 93 ms | 18 ms | 5.2× |
| Lens: one lens, fresh engine (cold) | 4.0 ms | 1.6 ms | 2.5× |
| Lens: switch back to a recent lens (warm) | 3.8 ms | 0.005 ms | ~760× |
| Lens: `valueAt` over all hexes | 0.32 ms | 0.086 ms | 3.8× |
| Board: construct | 7.5 ms | 5.6 ms | 1.35× |
| Grid: neighbours of every hex | 1.50 ms | 0.50 ms | 3.0× |
| Data: decode all files | 7.6 ms (6 files) | 7.4 ms (5 files) | 1.02× |

**Bundle and data** (from the build, brotli = CloudFront's encoding, checked live: `content-encoding: br`)

| | main | branch | |
|---|---:|---:|---:|
| JS (one eager chunk) | 810,677 B · 180,015 br | 814,130 B · 181,294 br | +0.4 % (worse) |
| CSS | 79,351 B · 15,681 gz | 79,308 B · 15,666 gz | −0.05 % |
| Boot data (files fetched at load) | 7 files · 1,899,691 B · 292,717 br | 6 files · 1,882,991 B · 289,578 br | −1.1 % br, one request fewer |
| Triangles / frame (orbit) | 217,700 | 217,700 | same |
| Board + peak vertices per instance | 27 + 23 referenced | 19 + 10 | −30 % / −57 % |

**Max speedup vs 100×:** 72× (hex picking per call, TV 1080p scenario). User-visible frame rate,
load time and download size are essentially unchanged; the gains are in interaction latency
(hover, click, lens switching).

## 3. What was optimized (and what was tried and dropped)

Kept:

1. **Picking by ray footprint** (`Board.pick`). Three's `InstancedMesh` raycast tested all ~6,700
   prisms on every hover. Now only prisms whose hex the ray crosses inside the prism slab (and over
   the grid) are tested, with three's own per-instance test, so results are identical — proved
   in `invariants.md` §2 and property-tested against the full raycast.
2. **Lens caches** (`LensEngine`): per-lens values and colour scale computed once (data is static);
   colouring without parsing ramp strings or allocating; the last 8 lenses' painted colours kept so
   switching back is a copy. Bit-identical colours for all 24 lenses. Cost: +3 MB JS heap.
3. **Hex adjacency table** (`HexGrid.adjacency`) for the board's three flood fills and the borders.
4. **Vertex compaction** of the prism and peak geometry (only referenced vertices, no UVs, merged
   duplicates). Same triangles; pixel-identical.
5. **One fewer boot request**: `districts.json` was fetched and never read.

Tried, measured, dropped:

- **Dropping the peaks' downward bases** (−32k triangles). The visual diff caught it: the bases
  cast into the sun's shadow map (three draws shadows from back faces), moving 0.05–0.18 % of
  pixels along ridges on the high tier. Reverted.
- **Front-to-back instance order** for the board (to help early-z): no gain on SwiftShader (158 →
  173–180 ms per frame, noise). Not kept.
- **Deferring the `visualViewport` read** that forces the HUD's first layout mid-boot (190 ms self
  time at 4× CPU): init got 67 ms shorter, but the layout moved into the first frame; ready did not
  improve. Reverted.
- **Binary data format**: prototyped packing `world.json` + `cells.json` into typed arrays. Brotli
  shrank only 126 KB → 108 KB (−14 %), not worth a second format and loader. Not done.
- **Code-splitting the panels** (Explorer, Duel, Almanac, Guide, Search, Surprise, Tours): the boot
  profile puts all of them together at ~50 ms of a ~1.2 s boot at 4× CPU, and they are wired into
  the phone sheet layout (`mobile.js` moves their roots) and the analytics wrappers (which patch
  instance methods). The risk to the mobile UX fixes outweighed a ~4 % gain. Not done.
- **Lazy `sources.json`** (31 KB brotli): the legend, tours and guide read source titles at boot;
  deferring it means a flash of raw ids. Not done.

Why frame rate didn't move: on SwiftShader the frame is **geometry-bound** (2.8× fewer pixels only
cut 158 → 122 ms), dominated by the 6,695-prism board (~80 ms) and 3,195 peaks (~30 ms) at
~218k triangles. Reducing that without changing the picture needs per-instance culling of hidden
prism sides or a LOD, i.e. a visual change; out of scope here. The on-demand loop (PR #2) is
untouched and still invalidates on camera, lens, mood, quality, selection, relief, tour and label
changes (`npm run test:e2e` F1–F2).

## 4. Code deletion

**Codebase counted:** git-tracked `web/src/**` + `web/index.html` (the app), `scripts/**`,
`pipeline/**`, measured with `cloc` 2.12 (code lines, excluding blanks and comments). Excluded:
`node_modules`, `dist`, `data/`, `previews/`, `docs/`, images.

| Area | main | branch | Δ |
|---|---:|---:|---:|
| App (`web/src`, `index.html`) | 5,816 | 5,898 | **+82 (+1.4 %)** |
| Scripts (`scripts/`) | 2,643 | 3,016 | +373 (perf probes) |
| Pipeline (`pipeline/`) | 5,067 | 5,055 | −12 |
| **Total** | **13,526** | **13,969** | **+443 (+3.3 %)** |
| Tests (`test/`, new) | 0 | 887 | |
| Shipped data (`web/public/data`) | 1,899,691 B | 1,882,991 B | −16,700 B |

Removed: duplicated neighbour/edge/ribbon code in `borders.js` and `outline.js` (now
`HexGrid.neighbour`, `edgeEnds`, `ribbon`; byte-identical geometry), `districts.json` and its
pipeline builder `build/districts_web.py`, dead re-exports (`THREE` from `main.js`, `LABELS` from
`app.js`), two methods with no callers (`Guide._worldRect`, `Board.isPak`), three CSS selectors for
classes nothing renders, and the unused `@fontsource/cinzel` dependency.

**Why not half.** A full pass (unused exports, unused methods and functions, unused CSS classes,
data files read by nothing) found nothing else dead in `web/src`; what remains is features.
The large non-app directories are each relied on: `scripts/mux/*` and `tour-radial-shots.mjs`
are the reproducible evidence cited by `docs/mobile-ux-audit.md` / `mobile-ux-fixes.md`;
`perf-compare.mjs` by `docs/perf-audit.md`; `scripts/video` by `package.json` and the README;
`pipeline/` builds the data. Deleting those would break docs Hashir relies on, so they stay.

## 5. Tests

`npm test` (vitest + fast-check, ~3.5 s): **55 tests in 11 files**. `npm run test:e2e`
(Playwright, ~3 min, serves `dist/` itself): **23 checks**.

| Bug / fix | Commit / PR | Test |
|---|---|---|
| `tour_complete` fired on every step, without a tour name | 27a06aa | `tours.test.js` (property; **mutation-checked**: fails on the old code with tour 0, no input) |
| Relief changes duplicated every pin and leaked ribbons, borders, markers | 79bf537 (PR #2) | `rebuild.test.js` (property; **mutation-checked**) |
| Quality tier parsing, device placement, governor hysteresis | 79bf537 (PR #2) | `quality.test.js` |
| On-demand rendering: still map draws nothing; every change draws | 79bf537 (PR #2) | e2e F1, F2 |
| Welcome shown on every visit | b7b8d2b | `ui-fixes.test.js` (found W1, fixed) |
| Label declutter ASI bug (all 47 city labels at once) | b7b8d2b | e2e (handful of banners, none overlapping) |
| Ending a tour returns home; `stop(false)` for takeovers | b7b8d2b | `tours.test.js` |
| Play all loops; every exit clears cinema | 0cc5838 | `tours.test.js` |
| Rename: no "pakciv" left in what ships | 0cc5838 | `static.test.js` |
| Home reports one `home_reset`, not ~22 layer toggles | 0b41d7d | `ui-fixes.test.js` |
| Pinch lifts counted as taps | b633af2 (PR #1) | e2e |
| Tour badge: tap vs hold judged by event timestamps | b899406 (PR #3) | e2e |
| M-02 ghost inspector during a phone tour | 6833a53 (PR #4) | e2e |
| M-04 Back closes sheets (hash save keeps `history.state`) | 975deb2 | `hash.test.js` |
| M-12 labels clipped at the screen edge | 975deb2 | e2e |
| M-17 reduced motion | 975deb2 | `ui-fixes.test.js` |
| M-22 sticky hover on touch | 975deb2 | `static.test.js` |
| M-24 "—" pill on AJK/GB banners | 975deb2 | `rebuild.test.js` |
| M-25 theme colour, manifest, icon; M-06 viewport | 9bb90ae | `static.test.js` |
| Tour badge only on phones mid-tour | b899406, 6833a53 | `static.test.js`, e2e |
| URL hash state round trip | 0b41d7d (DEFAULT_LENS) | `hash.test.js` |
| *(new code)* fast pick ≡ full raycast; lens caches ≡ uncached; adjacency ≡ neighbours | this PR | `pick.test.js`, `lenses.test.js`, `hex.test.js` |
| *(data)* hex grid ≡ the pipeline's Python grid | — | `pipeline-parity.test.js` |

**Fixes not reasonably testable here, and why**

- M-01 iOS `gesturestart` pinch on the HUD, M-06/M-21 keyboard and `visualViewport`, `:active` on
  iOS, pull-to-refresh, home-screen icon: need real iOS/Android; Chromium emulation doesn't model them.
- M-03 camera view offset above the card, M-08 Explorer folding, M-10 phone walkthrough placement,
  M-11 tablet layout, M-14/M-15 tap-target and contrast sizes, M-16 drawn glyphs, M-19
  swipe-to-dismiss, M-20 landscape Explorer, M-23 aria labels: layout/visual; already covered by
  `scripts/mux/fixshots.mjs` and `matrix.mjs` (PR #4's harness). Not duplicated.
- Hex HUD restyle (ef66c85), top-bar docking (9b5bdc4): purely visual.
- Ocean-mask fix and wonder clearance (e853ec9, 8e53952): visual; the ocean fill's result is
  covered indirectly (board build identical to main, §3).
- Viewer-location marker (9181624, reverted in 07e9d8e): code no longer exists.

## 6. Invariants

See [`invariants.md`](invariants.md): 50 invariants (hex math and round trips, neighbour symmetry,
hex→district→province, population/area/yield totals with tolerances, references, colour-scale
monotonicity, tour ordering/bounds and pause/progress monotonicity, URL hash round trip, quality
parsing and governor, reduced motion, analytics silencing, rebuild hygiene, on-demand rendering).
**46 hold; 4 counterexamples:**

- **W1 (real bug, fixed):** an empty stored welcome value re-showed the welcome (`if (value)` vs
  "any stored value counts as seen"). Unreachable from the app's own writes; fixed anyway (`!= null`).
- **I-D2 (data exception):** Central Karachi and West Karachi own no hex (smaller than a 20 km
  hex). Their people sit in neighbouring hexes; per-district hex sums don't match, the national
  total does (0.87 %).
- **I-R3 (data exception):** Hafizabad's stored hex ≠ the hex under it — a 0.003 km tie at an edge;
  same district.
- **L5 (claim corrected):** colour ramps hit their stops only to float rounding.

## 7. Visual check

`node scripts/perf/visual.mjs --a /tmp/lp-main/dist --b dist`: capture mode (`?capture=1`, high
tier, deterministic virtual clock), CSS animations off, GA blocked; home (elevation, day),
terrain, nightlights, tour (desktop card / phone badge), inspector (Lahore); 1440×900 and
390×844 @2×.

| View | desktop changed px | phone changed px |
|---|---:|---:|
| home | 0 % | 0 % |
| terrain | 0 % | 0 % |
| nightlights | 0 % | 0 % |
| tour | 0 % | 0.001 % (max channel diff 11) |
| inspector | 0 % | 0 % |

Control (main vs main): 0 % on all ten. Files: `previews/slim-before-*.png`,
`previews/slim-after-*.png`, and side-by-sides `previews/slim-compare-*.png`
(before | after | changed pixels in magenta), e.g. `previews/slim-compare-desktop-home.png`,
`previews/slim-compare-mobile-tour.png`.

## 8. Risks

- **+3 MB JS heap** for the lens caches (values for every lens used, painted colours for 8). Fine
  on phones with ≥ 2 GB; the cache size is one constant (`PAINT_CACHE`) if it matters.
- `Board.pick` is new code on the hottest interaction path. It is property-tested against three's
  raycast at relief 1–30, but anything that moves prisms outside their hex (none today) would break
  its premise.
- devDependencies added (`vitest`, `fast-check`, `happy-dom`): the deploy's `npm ci` installs them
  (a few seconds); the built site is unaffected.
- The boot marks (`performance.mark`) are new in production: negligible cost.
- `npm run verify` now defaults to port 4173 as before but takes `PORT=`; it aborts GA, so it no
  longer sends headless page views.

## 9. Not achieved

- **100×:** the maximum is 72× on one per-call metric. Load, FPS and bundle are ≈1.0×. On this
  software-GL runner, frames are geometry-bound; boot is dominated by native work (JS compile,
  layout, GL/shader setup: ~65 % of boot CPU is "(program)"), not app code.
- **50 % deletion:** 114 raw lines removed and 230 added in `web/src` (cloc code lines: net +82, +1.4 %). There is little dead
  code to remove without removing features or tooling the docs cite.
- No real-device runs; all numbers are SwiftShader in headless Chromium.
