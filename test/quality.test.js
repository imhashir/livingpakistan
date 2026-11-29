// @vitest-environment happy-dom
// Quality tiers (web/src/quality.js, PR #2 / 79bf537): mode parsing, device placement, the governor.
import { describe, it, expect, beforeEach } from 'vitest';
import fc from 'fast-check';
import { TIERS, MODES, requestedMode, saveMode, guessTier, Governor } from '../web/src/quality.js';

const ORDER = ['low', 'medium', 'high'];
const setSearch = (q) => history.replaceState(null, '', q ? `/?${q}` : '/');
beforeEach(() => { localStorage.clear(); setSearch(''); });

describe('requestedMode', () => {
  it('only ever yields low | auto | high, and the URL beats the saved choice beats auto', () => {
    fc.assert(fc.property(fc.option(fc.oneof(fc.constantFrom(...MODES, 'medium', 'HIGH', ''), fc.string())), fc.option(fc.oneof(fc.constantFrom(...MODES, 'medium'), fc.string())), (url, saved) => {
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

describe('guessTier', () => {
  const device = fc.record({
    gpu: fc.oneof(fc.constantFrom('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))', 'llvmpipe', 'Mali-G52', 'Adreno (TM) 640', 'Intel(R) UHD Graphics 620', 'NVIDIA GeForce RTX 4090', 'Apple M2', ''), fc.string()),
    tv: fc.boolean(), memory: fc.option(fc.constantFrom(0.25, 0.5, 1, 2, 4, 8)), cores: fc.option(fc.integer({ min: 1, max: 32 })),
    maxTexture: fc.constantFrom(2048, 4096, 8192, 16384),
  });
  it('is a tier; software GL, TVs, ≤2 GB and small textures always get low; more capability never lowers the tier', () => {
    fc.assert(fc.property(device, (d) => {
      const { tier, reasons } = guessTier(d);
      expect(ORDER).toContain(tier);
      if (/SwiftShader|llvmpipe/.test(d.gpu) || d.tv || (d.memory != null && d.memory <= 2) || d.maxTexture < 4096) expect(tier).toBe('low');
      if (tier !== 'high') expect(reasons.length).toBeGreaterThan(0);
      // monotone in memory and cores
      const more = guessTier({ ...d, memory: d.memory == null ? null : 8, cores: d.cores == null ? null : 32 });
      expect(ORDER.indexOf(more.tier)).toBeGreaterThanOrEqual(ORDER.indexOf(tier));
    }), { numRuns: 1000 });
  });
});

describe('Governor', () => {
  it('only moves between real tiers, keeps scale in [0.6, 1], and never auto-returns to a tier it left for being slow', () => {
    fc.assert(fc.property(fc.constantFrom(...ORDER), fc.array(fc.oneof(fc.double({ min: 5, max: 120, noNaN: true }), fc.constant(500)), { maxLength: 3000 }), (start, frames) => {
      const changes = [];
      const g = new Governor({ start, onChange: (t, s, why) => changes.push([t, s, why]) });
      g.holdUntil = 0; g.hold = () => { g.samples.length = 0; }; // no wall-clock holds in a test
      const failed = new Set();
      let prev = start;
      for (const ms of frames) {
        const before = g.tier;
        g.sample(ms);
        if (g.tier !== before) {
          if (ORDER.indexOf(g.tier) < ORDER.indexOf(before)) failed.add(before);
          else expect(failed.has(g.tier)).toBe(false);
          expect(Math.abs(ORDER.indexOf(g.tier) - ORDER.indexOf(before))).toBe(1); // one step at a time
        }
        expect(ORDER).toContain(g.tier);
        expect(g.scale).toBeGreaterThanOrEqual(0.6 - 1e-12); expect(g.scale).toBeLessThanOrEqual(1);
        if (g.scale < 1) expect(g.tier).toBe('low'); // the extra downscale exists only below low
        prev = g.tier;
      }
      return prev != null;
    }), { numRuns: 300 });
  });

  it('a gap (> 400 ms: tab switch, idle) is never counted as a slow frame', () => {
    const g = new Governor({ start: 'high', onChange: () => { throw new Error('should not change'); } });
    g.holdUntil = 0;
    for (let i = 0; i < 5000; i++) g.sample(i % 2 ? 500 : 16);
    expect(g.tier).toBe('high');
  });

  it('tiers are ordered: lower tiers never draw more pixels or bigger shadows', () => {
    for (let i = 1; i < ORDER.length; i++) {
      const a = TIERS[ORDER[i - 1]], b = TIERS[ORDER[i]];
      expect(a.pixelRatioCap).toBeLessThanOrEqual(b.pixelRatioCap);
      expect(a.maxPixels).toBeLessThanOrEqual(b.maxPixels);
      expect(a.shadowSize).toBeLessThanOrEqual(b.shadowSize);
      expect(a.ambientFps).toBeLessThanOrEqual(b.ambientFps);
    }
  });
});
