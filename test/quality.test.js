// @vitest-environment happy-dom
// Quality tiers (web/src/quality.js, PR #2 / 79bf537, sharpness fix): mode parsing, device placement,
// the pixel-ratio rule, the governor.
import { describe, it, expect, beforeEach } from 'vitest';
import fc from 'fast-check';
import { TIERS, LADDER, MODES, RETRY_MS, requestedMode, saveMode, guessTier, pixelRatioFor, Governor } from '../web/src/quality.js';

const ORDER = LADDER;
const setSearch = (q) => history.replaceState(null, '', q ? `/?${q}` : '/');
beforeEach(() => { localStorage.clear(); setSearch(''); });

describe('requestedMode', () => {
  it('only ever yields low | medium | auto | high, and the URL beats the saved choice beats auto', () => {
    fc.assert(fc.property(fc.option(fc.oneof(fc.constantFrom(...MODES, 'high-lite', 'HIGH', ''), fc.string())), fc.option(fc.oneof(fc.constantFrom(...MODES, 'high-lite'), fc.string())), (url, saved) => {
      localStorage.clear();
      if (saved != null) localStorage.setItem('livingpakistan.quality', saved);
      setSearch(url != null ? `quality=${encodeURIComponent(url)}` : '');
      const r = requestedMode();
      expect(MODES).toContain(r.mode);
      if (MODES.includes(url)) expect(r).toEqual({ mode: url, fromUrl: true });
      else if (MODES.includes(saved)) expect(r).toEqual({ mode: saved, fromUrl: false });
      else expect(r).toEqual({ mode: 'auto', fromUrl: false });
    }), { numRuns: 400 });
  });

  it('saveMode round-trips through requestedMode; auto clears the saved choice', () => {
    for (const m of MODES) { saveMode(m); expect(requestedMode().mode).toBe(m); }
    saveMode('auto'); expect(localStorage.getItem('livingpakistan.quality')).toBe(null);
  });
});

const APPLE = ['ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)', 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Pro, Unspecified Version)', 'Apple GPU', 'Apple M2'];
const SOFTWARE = ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))', 'llvmpipe', 'Apple Software Renderer'];

describe('guessTier', () => {
  const device = fc.record({
    gpu: fc.oneof(fc.constantFrom(...SOFTWARE, ...APPLE, 'Mali-G52', 'Adreno (TM) 640', 'Intel(R) UHD Graphics 620', 'ANGLE (Intel Inc., ANGLE Metal Renderer: Intel(R) UHD Graphics 630, Unspecified Version)', 'NVIDIA GeForce RTX 4090', ''), fc.string()),
    tv: fc.boolean(), memory: fc.option(fc.constantFrom(0.25, 0.5, 1, 2, 4, 8)), cores: fc.option(fc.integer({ min: 1, max: 32 })),
    maxTexture: fc.constantFrom(2048, 4096, 8192, 16384),
  });
  const isApple = (g) => /\bApple\b/.test(g) && !/Software/.test(g);
  it('is a tier; software GL, TVs, ≤2 GB and small textures get low unless it is an Apple GPU; more capability never lowers the tier', () => {
    fc.assert(fc.property(device, (d) => {
      const { tier, reasons, floor } = guessTier(d);
      expect(['low', 'medium', 'high']).toContain(tier);
      if (/SwiftShader|llvmpipe|Software/.test(d.gpu)) expect(tier).toBe('low');
      else if (isApple(d.gpu)) expect(ORDER.indexOf(tier)).toBeGreaterThanOrEqual(ORDER.indexOf('medium'));
      else if (d.tv || (d.memory != null && d.memory <= 2) || d.maxTexture < 4096) expect(tier).toBe('low');
      if (tier !== 'high') expect(reasons.length).toBeGreaterThan(0);
      // the governor's floor: low only for devices that were already judged weak, never for Apple GPUs
      expect(ORDER.indexOf(floor)).toBeLessThanOrEqual(ORDER.indexOf(tier));
      if (isApple(d.gpu) || tier === 'high') expect(floor).toBe('medium');
      if (tier === 'low') expect(floor).toBe('low');
      // monotone in memory and cores
      const more = guessTier({ ...d, memory: d.memory == null ? null : 8, cores: d.cores == null ? null : 32 });
      expect(ORDER.indexOf(more.tier)).toBeGreaterThanOrEqual(ORDER.indexOf(tier));
    }), { numRuns: 1000 });
  });

  it('Apple silicon in Chrome (Metal ANGLE) and Safari starts high, and never lower than medium', () => {
    for (const gpu of APPLE) {
      expect(guessTier({ gpu, tv: false, memory: 8, cores: 8, maxTexture: 16384 })).toMatchObject({ tier: 'high', floor: 'medium' });
      expect(guessTier({ gpu, tv: false, memory: 2, cores: 4, maxTexture: 16384 })).toMatchObject({ tier: 'medium', floor: 'medium' });
    }
    expect(guessTier({ gpu: SOFTWARE[0], tv: false, memory: 8, cores: 8, maxTexture: 8192 })).toMatchObject({ tier: 'low', floor: 'low' });
  });
});

describe('pixelRatioFor', () => {
  const vp = fc.record({ dpr: fc.constantFrom(0.5, 0.75, 1, 1.25, 1.5, 2, 2.625, 3), w: fc.integer({ min: 320, max: 5120 }), h: fc.integer({ min: 240, max: 2880 }), scale: fc.double({ min: 0.3, max: 1, noNaN: true }) });
  it('never renders below one CSS pixel (or the device ratio if that is < 1), whatever the tier, size or scale', () => {
    fc.assert(fc.property(fc.constantFrom(...ORDER), vp, (t, { dpr, w, h, scale }) => {
      const pr = pixelRatioFor(TIERS[t], dpr, w, h, scale);
      expect(pr).toBeGreaterThanOrEqual(Math.min(dpr, 1));
      expect(pr).toBeLessThanOrEqual(Math.max(Math.min(dpr, TIERS[t].pixelRatioCap), Math.min(dpr, 1)) + 1e-12);
      if (dpr >= 1) { expect(Math.round(w * pr)).toBeGreaterThanOrEqual(w); expect(Math.round(h * pr)).toBeGreaterThanOrEqual(h); }
    }), { numRuns: 2000 });
  });

  it('measured viewports: low is 1×, medium keeps ~1.5× on retina laptops, high is unchanged at 2×', () => {
    const at = (t, dpr, w, h) => +pixelRatioFor(TIERS[t], dpr, w, h).toFixed(4);
    for (const [w, h] of [[1440, 900], [1512, 982], [1728, 1117], [1920, 1080]]) {
      expect(at('low', 2, w, h)).toBe(1);
      expect(at('medium', 2, w, h)).toBe(1.5);
      expect(at('high-lite', 2, w, h)).toBe(2);
      expect(at('high', 2, w, h)).toBe(2);
      expect(at('low', 1, w, h)).toBe(1);
    }
    expect(Math.round(1440 * at('medium', 2, 1440, 900))).toBe(2160); // not 1.26 / 1821×1138 any more
    expect(at('high', 3, 390, 844)).toBe(2);
    // only a > 4K render target is trimmed on medium, and never under 1×
    expect(at('medium', 2, 3008, 1692)).toBeCloseTo(Math.sqrt(3840 * 2160 / (3008 * 1692)), 3);
    expect(at('medium', 1, 3840, 2160)).toBe(1);
  });
});

describe('Governor', () => {
  const make = (start, floor = 'low') => {
    let t = 0; const changes = [];
    const g = new Governor({ start, floor, onChange: (tier, why) => changes.push([tier, why]), now: () => t });
    g.holdUntil = 0;
    return { g, changes, advance: (ms) => { t += ms; }, run: (ms, n, moving = true) => { for (let i = 0; i < n; i++) { t += ms; g.sample(ms, moving); } } };
  };

  it('only moves one rung at a time, never below its floor, and retries a rung it left only after the cool-down', () => {
    fc.assert(fc.property(fc.constantFrom(...ORDER), fc.constantFrom(...ORDER), fc.array(fc.tuple(fc.oneof(fc.double({ min: 5, max: 120, noNaN: true }), fc.constant(500)), fc.boolean(), fc.nat(20000)), { maxLength: 3000 }), (start, floor, frames) => {
      const { g, advance } = make(start, floor);
      const fl = Math.min(ORDER.indexOf(floor), ORDER.indexOf(start));
      const until = new Map();
      for (const [ms, moving, idle] of frames) {
        const before = g.tier;
        advance(ms + (idle > 19000 ? idle * 10 : 0)); g.sample(ms, moving);
        if (g.tier !== before) {
          expect(moving).toBe(true);
          expect(Math.abs(ORDER.indexOf(g.tier) - ORDER.indexOf(before))).toBe(1);
          if (ORDER.indexOf(g.tier) < ORDER.indexOf(before)) until.set(before, g.failed.get(before).until);
          else expect(g.now()).toBeGreaterThanOrEqual(until.get(g.tier) ?? -Infinity);
        }
        expect(ORDER.indexOf(g.tier)).toBeGreaterThanOrEqual(fl);
      }
    }), { numRuns: 300 });
  });

  it('on a slow retina device starting at high it sheds effects (high-lite: pr 2, 2048² shadows, no bloom, 30 fps) before resolution, and stops at medium', () => {
    const { g, changes, run } = make('high', 'medium');
    for (let k = 0; k < 6; k++) { run(60, 45); g.holdUntil = 0; }
    expect(changes.map((c) => c[0])).toEqual(['high-lite', 'medium']);
    const lite = TIERS['high-lite'];
    expect([lite.pixelRatioCap, lite.maxPixels, lite.shadowSize, lite.bloom, lite.ambientFps, lite.cheap]).toEqual([2, Infinity, 2048, false, 30, false]);
    expect(pixelRatioFor(lite, 2, 1440, 900)).toBe(2);
    expect(g.tier).toBe('medium');
  });

  it('a weak device (floor low) can step all the way to low', () => {
    const { g, changes, run } = make('medium', 'low');
    run(60, 45);
    expect(changes.map((c) => c[0])).toEqual(['low']);
  });

  it('idle ambient frames are not sampled: only frames drawn while something moves count', () => {
    const { g, changes, run } = make('high', 'medium');
    run(60, 5000, false);
    expect(changes).toEqual([]); expect(g.samples.length).toBe(0);
    run(60, 45, true);
    expect(changes.map((c) => c[0])).toEqual(['high-lite']);
  });

  it('a rung left for being slow is retried after the cool-down if frames are clearly fast, and the cool-down doubles', () => {
    const { g, changes, run, advance } = make('high', 'medium');
    run(60, 45); g.holdUntil = 0; // high → high-lite
    run(10, 240); // fast, but still cooling down
    expect(g.tier).toBe('high-lite');
    advance(RETRY_MS); g.holdUntil = 0;
    run(10, 240);
    expect(g.tier).toBe('high');
    expect(changes.at(-1)[1]).toMatch(/retry/);
    g.holdUntil = 0; run(60, 45); // still too slow up there
    expect(g.tier).toBe('high-lite');
    expect(g.failed.get('high').cooldown).toBe(2 * RETRY_MS);
    advance(RETRY_MS); g.holdUntil = 0; run(10, 240);
    expect(g.tier).toBe('high-lite');
    advance(RETRY_MS); g.holdUntil = 0; run(10, 240);
    expect(g.tier).toBe('high');
  });

  it('a gap (> 400 ms: tab switch, idle) is never counted as a slow frame', () => {
    const g = new Governor({ start: 'high', onChange: () => { throw new Error('should not change'); } });
    g.holdUntil = 0;
    for (let i = 0; i < 5000; i++) g.sample(i % 2 ? 500 : 16);
    expect(g.tier).toBe('high');
  });

  it('rungs are ordered: lower rungs never draw more pixels, bigger shadows or more ambient frames', () => {
    for (let i = 1; i < ORDER.length; i++) {
      const a = TIERS[ORDER[i - 1]], b = TIERS[ORDER[i]];
      expect(a.pixelRatioCap).toBeLessThanOrEqual(b.pixelRatioCap);
      for (const [dpr, w, h] of [[1, 1920, 1080], [2, 1440, 900], [2, 2560, 1440], [3, 390, 844]]) expect(pixelRatioFor(a, dpr, w, h)).toBeLessThanOrEqual(pixelRatioFor(b, dpr, w, h));
      expect(a.shadowSize).toBeLessThanOrEqual(b.shadowSize);
      expect(a.ambientFps).toBeLessThanOrEqual(b.ambientFps);
    }
  });

  it('the high preset is the old high, untouched', () => {
    const { label, ...high } = TIERS.high;
    expect(high).toEqual({ name: 'high', pixelRatioCap: 2, maxPixels: Infinity, shadows: true, shadowSize: 4096, bloom: true, ambientFps: Infinity, cheap: false, msaa: 0 });
  });

  it('MSAA only on medium (always under 2×); high, its lite rung and low draw exactly as before', () => {
    expect(Object.fromEntries(ORDER.map((t) => [t, TIERS[t].msaa]))).toEqual({ low: 0, medium: 4, 'high-lite': 0, high: 0 });
    expect(TIERS.medium.pixelRatioCap).toBeLessThan(2);
  });
});
