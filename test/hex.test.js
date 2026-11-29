// Hex grid math (web/src/hex.js): pointy-top, odd-r offset rows, radius R.
// Invariants are proved by exhaustive checks over the real 117 × 122 grid where the set is finite,
// and by fast-check properties for the continuous parts (points inside a hex).
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { HexGrid, SQRT3, ODD_RING, EVEN_RING } from '../web/src/hex.js';
import { data } from './helpers.js';

const grid = new HexGrid(data('world').grid);
const R = grid.radius, INRADIUS = (SQRT3 / 2) * R;
const all = Array.from({ length: grid.size }, (_, i) => i);

describe('HexGrid', () => {
  it('index ↔ (col, row) is a bijection on the grid (exhaustive)', () => {
    for (const i of all) {
      const [c, r] = grid.colRow(i);
      expect(c >= 0 && c < grid.cols && r >= 0 && r < grid.rows).toBe(true);
      expect(grid.index(c, r)).toBe(i);
    }
  });

  it('cellAt(center(i)) === i for every hex (exhaustive)', () => {
    for (const i of all) expect(grid.cellAt(...grid.center(i))).toBe(i);
  });

  it('any point strictly inside a hex\'s inscribed circle maps back to that hex', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: grid.size - 1 }), fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
      fc.double({ min: 0, max: 0.999, noNaN: true }), (i, a, k) => {
        const [x, y] = grid.center(i);
        return grid.cellAt(x + Math.cos(a) * k * INRADIUS, y + Math.sin(a) * k * INRADIUS) === i;
      }), { numRuns: 5000 });
  });

  it('cellAt picks the nearest centre (Voronoi property) for random points', () => {
    fc.assert(fc.property(fc.double({ min: 0, max: grid.cols * SQRT3 * R, noNaN: true }), fc.double({ min: 0, max: grid.rows * 1.5 * R, noNaN: true }), (x, y) => {
      const [c, r] = grid.colRowAt(x, y);
      const d0 = (cc, rr) => Math.hypot(x - SQRT3 * R * (cc + 0.5 * (rr & 1)), y - 1.5 * R * rr);
      const mine = d0(c, r);
      const ring = (r & 1) ? ODD_RING : EVEN_RING;
      // no neighbouring centre is closer (ties on an edge are allowed either way)
      return ring.every(([dc, dr]) => d0(c + dc, r + dr) >= mine - 1e-9);
    }), { numRuns: 5000 });
  });

  it('cellAt agrees with colRowAt inside the grid and is -1 outside', () => {
    fc.assert(fc.property(fc.double({ min: -200, max: 2400, noNaN: true }), fc.double({ min: -200, max: 2100, noNaN: true }), (x, y) => {
      const [c, r] = grid.colRowAt(x, y), inside = c >= 0 && c < grid.cols && r >= 0 && r < grid.rows;
      return grid.cellAt(x, y) === (inside ? grid.index(c, r) : -1);
    }), { numRuns: 5000 });
  });

  it('neighbours: symmetric, distinct, never self, exactly √3·R apart, 6 for interior hexes (exhaustive)', () => {
    const sets = all.map((i) => new Set(grid.neighbours(i)));
    for (const i of all) {
      const ns = grid.neighbours(i);
      expect(new Set(ns).size).toBe(ns.length);
      expect(ns.includes(i)).toBe(false);
      const [c, r] = grid.colRow(i);
      const interior = c > 0 && c < grid.cols - 1 && r > 0 && r < grid.rows - 1;
      if (interior) expect(ns.length).toBe(6); else expect(ns.length).toBeLessThanOrEqual(6);
      const [x, y] = grid.center(i);
      for (const j of ns) {
        expect(sets[j].has(i)).toBe(true);
        const [x2, y2] = grid.center(j);
        expect(Math.abs(Math.hypot(x2 - x, y2 - y) - SQRT3 * R)).toBeLessThan(1e-9);
      }
    }
  });

  it('every hex whose centre is √3·R away is a neighbour (the ring is complete)', () => {
    for (const i of all) {
      const [c, r] = grid.colRow(i), [x, y] = grid.center(i), ns = new Set(grid.neighbours(i));
      for (let dr = -1; dr <= 1; dr++) for (let dc = -2; dc <= 2; dc++) {
        const cc = c + dc, rr = r + dr;
        if (cc < 0 || cc >= grid.cols || rr < 0 || rr >= grid.rows || (dc === 0 && dr === 0)) continue;
        const j = grid.index(cc, rr), [x2, y2] = grid.center(j);
        if (Math.abs(Math.hypot(x2 - x, y2 - y) - SQRT3 * R) < 1e-6) expect(ns.has(j)).toBe(true);
      }
    }
  });
});

describe('HexGrid.adjacency', () => {
  it('entry i*6+d is neighbour(i, d), and its non-negative entries are neighbours(i) in order (exhaustive)', () => {
    const adj = grid.adjacency;
    expect(adj.length).toBe(grid.size * 6);
    for (const i of all) {
      for (let d = 0; d < 6; d++) expect(adj[i * 6 + d]).toBe(grid.neighbour(i, d));
      expect([...adj.subarray(i * 6, i * 6 + 6)].filter((j) => j >= 0)).toEqual(grid.neighbours(i));
    }
  });
});
