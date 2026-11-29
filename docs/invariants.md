# Invariants: what the atlas silently relies on

Branch `feat/perf-slim-tests-invariants`, off `main` @ `c578f72`. November 2026.

Each invariant below was found by reading the code and the data it consumes, then either **proved**
or **refuted** by a test in `test/` (run with `npm test`). "Proved (exhaustive)" means the test
checks every element of a finite set — every one of the 14,274 hexes, 160 districts, 418 sites or
24 lenses in the shipped bundle — so for this data the check *is* the proof. "Property" means a
fast-check property over generated inputs (a strong test, not a proof). A few have a short written
proof where the code makes them true by construction.

Counterexamples are listed, not hidden. Where one was a real bug and safe to fix, it was fixed in
this branch, and the test now pins the fixed behaviour.

## Summary

| | Count |
|---|---:|
| Invariants catalogued (rows below) | 50 |
| Hold — proved exhaustively over the finite grid / shipped data | 21 |
| Hold — proved by a short argument (P1, P2), also tested | 2 |
| Hold — checked by fast-check properties over generated inputs | 18 |
| Hold — checked in a real browser (F1–F3, T6) | 4 |
| Hold — single deterministic test (T4) | 1 |
| **Refuted (counterexample found)** | **4** (I-D2, I-R3, L5, W1) |

Of the four counterexamples: **one was a real bug, fixed here** (W1, welcome re-shown for an empty
stored value); **two are legitimate data exceptions**, now pinned by name (I-D2 hexless Karachi
districts, I-R3 Hafizabad edge tie); **one was a too-strong claim** about float arithmetic (L5).
A fifth counterexample was found in this branch's own new code before it shipped (the fast pick
missed exactly horizontal rays, §2) and fixed.

## 1. Hex grid (`web/src/hex.js`)

Pointy-top hexes, odd-r offset rows, radius R = 10 km, 117 × 122 = 14,274 hexes.

| ID | Invariant | Status | Test |
|---|---|---|---|
| H1 | `index(colRow(i)) = i` and `colRow` stays in range, for every hex | Proved (exhaustive) | `hex.test.js` |
| H2 | `cellAt(center(i)) = i` for every hex | Proved (exhaustive) | `hex.test.js` |
| H3 | Every point strictly inside a hex's inscribed circle maps to that hex | Property (5,000 points) | `hex.test.js` |
| H4 | `cellAt` returns the nearest centre (Voronoi): no neighbouring centre is closer | Property (5,000 points) | `hex.test.js` |
| H5 | `cellAt = colRowAt` inside the grid, `-1` outside | Property | `hex.test.js` |
| H6 | Neighbour symmetry: `j ∈ N(i) ⇔ i ∈ N(j)`; no self-loops; no duplicates | Proved (exhaustive) | `hex.test.js` |
| H7 | Every neighbour is exactly √3·R away; interior hexes have exactly 6 | Proved (exhaustive) | `hex.test.js` |
| H8 | The ring is complete: every hex √3·R away is listed | Proved (exhaustive) | `hex.test.js` |
| H9 | `hex.js` agrees with the pipeline's Python `HexGrid` (`cell_at`, numpy `cells_at`, `neighbours`, centres) — the data was binned with one, the browser looks up with the other | Proved on all centres, corners and edge midpoints of every 7th hex + 20,000 random points; neighbours and centres exhaustive | `pipeline-parity.test.js` |

Axial/cube coordinates exist only inside `colRowAt` (the cube-rounding step); there is no stored
axial or cube form to round-trip, so H2–H5 are the round-trip properties that matter.

## 2. Picking (`Board.pick`, new in this branch)

| ID | Invariant | Status | Test |
|---|---|---|---|
| P1 | `board.pick(ray)` returns the same hex and hit point as three's full `intersectObject(board.mesh)` | Property (1,200 random rays at relief 1–30) + 1,600 camera rays from 4 views + 12,000 ad-hoc rays | `pick.test.js` |
| P2 | A ray that never enters the slab `FLOOR ≤ y ≤ maxTop` hits nothing | Proved by construction; tested | `pick.test.js` |

**Why P1 holds** (short proof). Each prism is a 6-sided cylinder of circumradius ≤ 0.985 R
centred on its hex, so its footprint lies inside its hex. A ray can only hit a prism while
`FLOOR ≤ y ≤ maxTop` (its vertical extent) and while its footprint is over the grid. `pick` walks
that stretch of the ray's ground track in steps ≤ 2 km and takes each sample's hex and its six
neighbours. Any hit point lies within 1 km of a sample; a point within 1 km of a hex is inside it
or one of its neighbours (the inradius is 8.66 km), so every prism the ray hits is a candidate.
Each candidate gets exactly the per-instance test three runs, and the nearest hit wins.

**Counterexample found while writing this (fixed before it shipped).** The first version of the
fast pick clipped the walk to the slab only. An exactly horizontal ray inside the slab has an
unbounded stretch, so the walk divided by infinity and missed every prism. fast-check found it
(ray origin `(0,0,0)`, direction `(−1,0,0)`): the reference hit hex 7077, the fast pick nothing.
The walk is now also clipped to the grid's extent.

## 3. Hexes, districts and provinces (data)

| ID | Invariant | Status | Test |
|---|---|---|---|
| I-D1 | Every Pakistani hex (`owner ≥ 0`) belongs to exactly one district, and that district's `cells` lists it; the lists are disjoint and cover all 3,409 Pakistani hexes | Proved (exhaustive) | `invariants.test.js` |
| I-D2 | Every district owns at least one hex | **Counterexample**: Central Karachi and West Karachi own none | `invariants.test.js` |
| I-D3 | Every district is in one of the 7 provinces/territories; pcodes are unique; a province's districts share its pcode prefix; the province table's district count, population and area equal its districts' | Proved (exhaustive) | `invariants.test.js` |
| I-D4 | Pakistani hexes are dry land (`water = 0`); foreign hexes (`owner = −2`) name a country | Proved (exhaustive) | `invariants.test.js` |

**I-D2, legitimate exception.** Central and West Karachi (and their neighbours) are smaller than a
20 km-wide hex; the hex centres fell in East/South/Korangi/Malir. Their people are still on the map
(they are counted in neighbouring hexes, see I-T4) and both districts work in the Explorer, Duel and
search (a selection highlights no hexes, a fly-to uses the district centroid). The test pins exactly
these two names, so a third hexless district fails it.

## 4. Totals (data)

| ID | Invariant | Status | Test |
|---|---|---|---|
| I-T1 | District populations sum *exactly* to `nation.pop_all_districts` (247,404,669); the Census 2023 ones to `nation.pop_census2023` (241,499,431); only AJK and GB use the WorldPop 2025 model | Proved (exhaustive, exact) | `invariants.test.js` |
| I-T2 | Each national yield (food, production, gold, trade, science, culture) is the sum of the district yields | Proved (exhaustive) | `invariants.test.js` |
| I-T3 | District areas (876,141 km²) are within 1.5 % of the hex tiling's area (3,409 × 259.8 = 885,684 km²) | Proved (exact numbers; 1.08 % apart) | `invariants.test.js` |
| I-T4 | Hex populations exist on exactly the Pakistani hexes; their total (245,249,479) is within 1 % of the district total | Proved (0.87 % apart) | `invariants.test.js` |
| I-T5 | Per hex: mean elevation ≤ peak elevation; flood share in 0–100 %; land-cover shares sum to ≤ 102 % (integer rounding of 10 classes) | Proved (exhaustive) | `invariants.test.js` |

**Caveat on I-T4.** Per district, hex populations do *not* add up to the district's: East Karachi's
hexes hold 10.6 M against its own 3.9 M, because the hexless Karachi districts' people sit in its
hexes. Only the national total is an invariant; the per-district sum is not, and nothing in the app
relies on it (the inspector shows the district's own figure).

## 5. References (data)

| ID | Invariant | Status | Test |
|---|---|---|---|
| I-R1 | Every lens's `src` ids exist in `sources.json` | Proved (exhaustive) | `invariants.test.js` |
| I-R2 | Site ids are unique; every site is on the grid | Proved (exhaustive) | `invariants.test.js` |
| I-R3 | A site's stored `cell` is the hex under its `xy` | **Counterexample**: Hafizabad (stored 5932, under it 5931) | `invariants.test.js` |

**I-R3, harmless.** Hafizabad's `xy` is 8.9416 km from one centre and 8.9389 km from the other: a tie
at a hex edge, decided differently by the pipeline's rounding of `xy` to 2 decimals. Both hexes are
in Hafizabad district, and `cell` is only used to highlight a hex in the Explorer and the era
beams. The test pins it as the single exception.

## 6. Lenses and colour scales (`web/src/ui/lenses.js`)

| ID | Invariant | Status | Test |
|---|---|---|---|
| L1 | The cached `valueAt` equals the uncached lookup, every lens × every hex | Proved (exhaustive: 24 × 14,274) | `lenses.test.js` |
| L2 | After any sequence of lens switches, the board's colours equal a cold engine painting the last lens (bit-identical, tiles and peaks) | Property (25 sequences of ≤ 14 switches, exercising the 8-entry paint cache's eviction) | `lenses.test.js` |
| L3 | Continuous scales are monotone: a larger value never maps to a smaller ramp position; `lo ≤ hi` | Proved (exhaustive over each lens's sorted values) | `lenses.test.js` |
| L4 | `rampColor(stops, t)` stays within the two stops it interpolates and clamps outside [0, 1] | Property (500 random ramps) | `lenses.test.js` |
| L5 | `rampColor` returns each stop exactly at `t = i/n` | **Refuted (too strong)**: true only to float rounding (`a + (b − a)·1 ≠ b` by an ulp). The test now asserts < 1e-12 | `lenses.test.js` |
| L6 | Category legends count every coloured hex exactly once | Proved (exhaustive) | `lenses.test.js` |

## 7. Tours (`web/src/ui/tours.js`, `tourchip.*`)

| ID | Invariant | Status | Test |
|---|---|---|---|
| T1 | While a tour is active, the step index stays in `[0, steps.length)`; `body.touring` is set exactly while a tour runs; `cinema` never outlives it | Property (40 random sequences of next / prev / pause / wait, all 7 tours) | `tours.test.js` |
| T2 | Within one stop, progress is monotone, in [0, 1], and frozen while paused | Property (same runs) | `tours.test.js` |
| T3 | With no input, a tour shows stops 0, 1, …, n−1 in order and then ends | Proved (exhaustive over the 7 tours) | `tours.test.js` |
| T4 | Play all wraps from the last tour to the first and runs until stopped; `stop()` clears `cinema` and `loopAll` | Tested | `tours.test.js` |
| T5 | `tour_complete` is sent once per arrival at a last stop, never for another stop, with the tour's name | Property (30 random runs); fails on the pre-27a06aa code | `tours.test.js` |
| T6 | The phone tour badge is hidden unless the phone layout is on and a tour is playing | CSS: proved by a scan of every `.tc-chip` display rule; browser: e2e | `static.test.js`, `test/e2e` |

## 8. URL hash, quality tiers, motion, analytics

| ID | Invariant | Status | Test |
|---|---|---|---|
| U1 | `restore(save(view))` gives back the lens, mood and district/site; the default view leaves no hash | Property (300 views) | `hash.test.js` |
| U2 | Saving the hash keeps `history.state` (the phone's Back entry, M-04) | Property | `hash.test.js` |
| U3 | A hand-edited or stale hash never throws and never selects something that does not exist | Property (300 random hashes) | `hash.test.js` |
| Q1 | `requestedMode()` yields only `low | auto | high`; URL beats saved beats auto | Property (400) | `quality.test.js` |
| Q2 | `guessTier`: software GL, TVs, ≤ 2 GB RAM and small max-texture always get `low`; more memory/cores never lowers the tier | Property (1,000 devices) | `quality.test.js` |
| Q3 | Governor: moves one tier at a time, never auto-returns to a tier it left for being slow, keeps the extra downscale in [0.6, 1] and only below `low` | Property (300 frame-time traces of ≤ 3,000 frames) | `quality.test.js` |
| Q4 | Tiers are ordered: a lower tier never has a higher pixel-ratio cap, pixel budget, shadow size or ambient rate | Proved (exhaustive over 3 tiers) | `quality.test.js` |
| M1 | Under `prefers-reduced-motion`, every flight is a ≤ 0.35 s straight cut; otherwise it keeps its duration and arcs ≤ 900; it always ends `distance` from its target | Property (200 flights each way) | `ui-fixes.test.js` |
| A1 | Home reports one `home_reset` and none of the ~22 layer/lens/mood calls it makes; a person's own calls are each reported | Property (200 action sequences) | `ui-fixes.test.js` |
| W1 | Any stored welcome value counts as seen; a deep link or `?guide=0` never auto-opens it | **Counterexample (fixed)**: an empty stored string brought the welcome back | `ui-fixes.test.js` |
| R1 | After any sequence of relief changes the scene holds exactly what a fresh build holds, and every replaced geometry was disposed | Property (6 sequences of ≤ 4 changes) | `rebuild.test.js` |

**W1, fixed.** `Guide.shouldAutoShow` read `if (localStorage.getItem(KEY)) return false` under the
comment "any stored value counts as seen". An empty string is a stored value but falsy, so it showed
the welcome again. Nothing in the app writes `''` (it writes `'seen'`), so no visitor was affected;
the check is now `!= null`, matching its comment.

## 9. On-demand rendering (`web/src/scene/stage.js`)

Checked in Chromium (`npm run test:e2e`), because it needs a real WebGL loop:

| ID | Invariant | Status |
|---|---|---|
| F1 | A still map draws no frames (low tier rests) | e2e |
| F2 | A lens, mood, camera, quality (both ways), selection-highlight and relief change, and a tour step, each draw at least one frame | e2e |
| F3 | The home view's labels are decluttered to a handful and never overlap; on phones every visible label is on screen (M-12) | e2e |

## Not proved, and why

- **Visual equivalence of the compacted prism/peak geometry.** Not proved, but measured: ten
  views (5 × desktop and phone, high tier, deterministic capture clock) are pixel-identical to
  `main`, against a main-vs-main control that is also 0 %. An earlier version also dropped the
  peaks' downward bases; the same comparison caught it moving 0.05–0.18 % of pixels (the bases
  cast into the shadow map), and that change was reverted. See `docs/perf-and-verification.md`.
- **Shader output.** Nothing here reasons about GLSL.
- **Real devices.** As in the earlier audits, everything ran on SwiftShader in headless Chromium.
