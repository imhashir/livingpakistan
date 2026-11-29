// LensEngine (web/src/ui/lenses.js): per-lens values, colour scales and the paint cache.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { LensEngine, rampColor } from '../web/src/ui/lenses.js';
import { realBoard, data, THREE } from './helpers.js';

const board = await realBoard();
const D = { world: data('world'), cells: data('cells'), atlas: data('atlas') };
const lenses = D.atlas.lenses;
const fresh = () => new LensEngine({ data: D, board, ui: {} });

// the pre-cache implementation of a lens value, kept here as the reference
const get = (obj, p) => p.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
function referenceValue(lens, cell) {
  const o = D.world.owner[cell];
  if (o < 0) return null;
  if (lens.level === 'hex') return lens.field.startsWith('cells.') ? D.cells[lens.field.slice(6)][cell] : get(D.world, lens.field)?.[cell] ?? null;
  if (lens.level === 'district') return get(D.atlas.districts[o], lens.field) ?? null;
  return null;
}
const colours = () => [board.mesh.instanceColor.array.slice(), board.peaks.instanceColor.array.slice(), board.uniforms.uLens.value, board.peakUniforms.uDim.value];

describe('LensEngine', () => {
  it('valueAt equals the uncached lookup for every lens and every hex (exhaustive)', () => {
    const L = fresh();
    for (const lens of lenses) for (let c = 0; c < D.world.owner.length; c++) expect(L.valueAt(lens, c)).toBe(referenceValue(lens, c));
  });

  it('any sequence of lens switches paints the same colours as a cold engine painting the last lens', () => {
    const ids = lenses.map((l) => l.id);
    const L = fresh();
    fc.assert(fc.property(fc.array(fc.constantFrom(...ids), { minLength: 1, maxLength: 14 }), (seq) => {
      for (const id of seq) L.apply(id);
      const got = colours();
      fresh().apply(seq[seq.length - 1]);
      const want = colours();
      expect(Buffer.compare(Buffer.from(got[0].buffer), Buffer.from(want[0].buffer))).toBe(0);
      expect(Buffer.compare(Buffer.from(got[1].buffer), Buffer.from(want[1].buffer))).toBe(0);
      expect(got.slice(2)).toEqual(want.slice(2));
    }), { numRuns: 25 });
  });

  it('continuous scales are monotone: a larger value never maps to a smaller ramp position', () => {
    const L = fresh();
    for (const lens of lenses.filter((l) => l.level !== 'none' && l.scale !== 'cat')) {
      const sc = L.scaleFor(lens);
      const vs = sc.vals; // sorted ascending
      for (let i = 1; i < vs.length; i++) expect(sc.norm(vs[i])).toBeGreaterThanOrEqual(sc.norm(vs[i - 1]));
      expect(sc.lo).toBeLessThanOrEqual(sc.hi);
    }
  });

  // Not exact: at t = i/n the lerp computes a + (b − a)·1, which can differ from b by an ulp.
  it('rampColor: reaches each stop (to float rounding), stays in the hull of its two stops, clamps outside [0, 1]', () => {
    fc.assert(fc.property(fc.array(fc.integer({ min: 0, max: 0xffffff }), { minLength: 2, maxLength: 8 }), fc.double({ min: -1, max: 2, noNaN: true }), (hexes, t) => {
      const stops = hexes.map((h) => '#' + h.toString(16).padStart(6, '0'));
      const n = stops.length - 1, cs = stops.map((s) => new THREE.Color(s));
      for (let i = 0; i <= n; i++) {
        const c = rampColor(stops, i / n);
        for (const ch of ['r', 'g', 'b']) expect(Math.abs(c[ch] - cs[i][ch])).toBeLessThan(1e-12);
      }
      const k = Math.min(1, Math.max(0, t)), i = Math.min(n - 1, Math.floor(k * n)), c = rampColor(stops, t);
      for (const ch of ['r', 'g', 'b']) {
        expect(c[ch]).toBeGreaterThanOrEqual(Math.min(cs[i][ch], cs[i + 1][ch]) - 1e-12);
        expect(c[ch]).toBeLessThanOrEqual(Math.max(cs[i][ch], cs[i + 1][ch]) + 1e-12);
      }
      expect(rampColor(stops, t).equals(rampColor(stops, k))).toBe(true);
    }), { numRuns: 500 });
  });

  it('rampColor writes into `out` without changing the result', () => {
    const out = new THREE.Color(), stops = ['#000000', '#ff8800', '#ffffff'];
    for (let t = 0; t <= 1; t += 0.05) expect(rampColor(stops, t, out).equals(rampColor(stops, t))).toBe(true);
  });

  it('category lenses count every coloured hex once', () => {
    const L = fresh();
    for (const lens of lenses.filter((l) => l.scale === 'cat')) {
      const sc = L.scaleFor(lens);
      const n = D.world.owner.reduce((s, _, c) => s + (L.valueAt(lens, c) != null ? 1 : 0), 0);
      expect(Object.values(sc.counts).reduce((a, b) => a + b, 0)).toBe(n);
    }
  });
});
