# Render sharpness fix (medium / low looked soft and blocky after PR #2)

PR #2 (79bf537) gave medium a 2 MP budget and low a 0.9 MP one. On a retina laptop that meant medium
at 1.26× (1440×900 css → 1821×1138) and low at 0.84×, *below one CSS pixel* (1214×758), upscaled by the
browser. And the FPS governor could put an Apple GPU on medium or low, never to come back. High was never affected.

## What changed
- **Never below 1 CSS px**: `pixelRatioFor()` (quality.js), used by `Stage._applyPixelRatio`, floors the
  pixel ratio at `min(devicePixelRatio, 1)` after cap, budget and scale.
- **Medium keeps ~1.5×**: the 2 MP budget is now 4K (3840×2160), so 1440×900 @2 → 2160×1350.
  Medium also multisamples the scene target (4× MSAA, only while pr < 2). Low and high draw exactly as before.
  For that, OutputPass no longer swaps buffers, so the scene always renders into `composer.readBuffer`
  and only that one target needs samples.
- **Governor** (auto only): ladder `low < medium < high-lite < high`. `high-lite` is high's resolution with
  medium's effects (2048² shadows, no bloom, 30 fps ambient), so effects are shed before resolution.
  - It samples only frames drawn while something moves, not idle ambient frames.
  - A rung it left is retried after 60 s, then 120 s, … up to 10 min, if frames are clearly fast.
  - Floor: `medium` for Apple GPUs and anything guessed high. `low` only for software GL and devices
    already judged weak.
- `?quality=medium` pins medium. The high preset (`?quality=high` / ⚙ High) is unchanged:
  2×, no pixel budget, 4096² shadows, bloom, ambient every frame, no MSAA.

## Measured (1440×900 css, Chrome + SwiftShader)

| tier | DPR | before (d7c0f1d) | after |
|---|---|---|---|
| low | 2 | 0.8433 → 1214×758 | 1 → 1440×900 |
| medium | 2 | 1.2649 → 1821×1138 | 1.5 → 2160×1350, 4× MSAA |
| high | 2 | 2 → 2880×1800 | 2 → 2880×1800 (pixel-identical crops to 3a67605) |
| low | 1 | 0.8433 → 1214×758 | 1 → 1440×900 |
| medium / high | 1 | 1 → 1440×900 | 1 → 1440×900 (medium with MSAA) |

Spoofed Apple M2 at DPR 2 (`auto`): the tier holds at high through 20 s of idle. With the camera moving at
~276 ms frames it goes high → high-lite (pr 2) → medium (pr 1.5, MSAA) and stays there.

Cost (perf-bench orbit, median frame ms; SwiftShader is CPU rasterization, so this is an upper bound
on fill and MSAA cost; run-to-run noise is about ±10–20%):
- low: +9% at 1440×900. +58% on a 1080p TV (0.92 → 2.07 MP).
- medium @2×: +29% without MSAA. With MSAA, +175% on SwiftShader, and the GPU estimate goes from 122 → 257 MB.
- high: unchanged (−2…+9% across runs, same buffers and memory).
On tile-based GPUs (Apple, Mali, Adreno) MSAA resolves on chip and costs far less than that.

Composites: `previews/sharpfix-0*.png` (previous 3a67605 | before | after, per tier, with 4× nearest crops).
