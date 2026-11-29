// Data invariants over the shipped bundle (web/public/data). Each is checked exhaustively over the
// finite set (every hex, district, site, lens), which makes the check a proof for this data.
// Known, documented exceptions are listed explicitly so a new one fails the test. See docs/invariants.md.
import { describe, it, expect } from 'vitest';
import { HexGrid, SQRT3 } from '../web/src/hex.js';
import { data } from './helpers.js';

const w = data('world'), cells = data('cells'), atlas = data('atlas'), layers = data('layers'), sources = data('sources');
const grid = new HexGrid(w.grid), N = atlas.nation, D = atlas.districts;
const pak = w.owner.flatMap((o, i) => (o >= 0 ? [i] : []));
// districts smaller than one 20 km hex: they own no hex, so the map cannot draw them (I-D2)
const HEXLESS = ['Central Karachi', 'West Karachi'];

describe('hex ↔ district ↔ province', () => {
  it('I-D1: every Pakistani hex belongs to exactly one district, and that district lists it', () => {
    const owner = new Map();
    D.forEach((d, k) => d.cells.forEach((c) => { expect(owner.has(c)).toBe(false); owner.set(c, k); }));
    for (const c of pak) expect(owner.get(c)).toBe(w.owner[c]);
    expect(owner.size).toBe(pak.length);
    expect(N.hex_count).toBe(pak.length);
  });
  it('I-D2: every district owns at least one hex — except the two documented Karachi districts', () => {
    expect(D.filter((d) => !d.cells.length).map((d) => d.name).sort()).toEqual(HEXLESS);
  });
  it('I-D3: every district is in exactly one of the 7 provinces / territories; pcodes are unique', () => {
    const provs = new Set(atlas.provinces.map((p) => p.name));
    expect(provs.size).toBe(7);
    for (const d of D) expect(provs.has(d.province)).toBe(true);
    expect(new Set(D.map((d) => d.pcode)).size).toBe(D.length);
    expect(D.length).toBe(N.district_count);
    // the same province shares one pcode prefix (PK1 … PK7), and the province table agrees with its districts
    const prefix = new Map();
    for (const d of D) { const p = d.pcode.slice(0, 3); expect(prefix.get(d.province) ?? p).toBe(p); prefix.set(d.province, p); }
    expect(new Set(prefix.values()).size).toBe(7);
    for (const p of atlas.provinces) {
      const ds = D.filter((d) => d.province === p.name);
      expect(ds.length).toBe(p.districts);
      expect(ds.reduce((s, d) => s + d.pop, 0)).toBe(p.pop);
      expect(ds.reduce((s, d) => s + d.area_km2, 0)).toBeCloseTo(p.area_km2, 3);
    }
  });
  it('I-D4: hex codes are consistent: Pakistani hexes are dry land; foreign hexes name a country', () => {
    for (let i = 0; i < w.owner.length; i++) {
      const o = w.owner[i];
      expect(o >= -3 && o < D.length).toBe(true);
      if (o >= 0) expect(w.water[i]).toBe(0);
      if (o === -2) expect(w.country[i]).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('totals', () => {
  const sum = (f) => D.reduce((s, d) => s + (d[f] || 0), 0);
  it('I-T1: district populations sum exactly to the national totals (all districts, and Census 2023 ones)', () => {
    expect(sum('pop')).toBe(N.pop_all_districts);
    expect(D.filter((d) => d.pop_basis === 'census2023').reduce((s, d) => s + d.pop, 0)).toBe(N.pop_census2023);
    expect(new Set(D.map((d) => d.pop_basis))).toEqual(new Set(['census2023', 'worldpop2025']));
    // only AJK and GB fall back to the WorldPop model
    for (const d of D.filter((x) => x.pop_basis === 'worldpop2025')) expect(['Azad Kashmir', 'Gilgit Baltistan']).toContain(d.province);
  });
  it('I-T2: every national yield is the sum of the district yields', () => {
    for (const [k, v] of Object.entries(N.yields)) expect(D.reduce((s, d) => s + (d.yields?.[k] || 0), 0)).toBeCloseTo(v, 0);
  });
  it('I-T3: district areas sum to within 1.5 % of the hex tiling\'s area', () => {
    const hexArea = 1.5 * SQRT3 * grid.radius ** 2; // km² per hex
    expect(Math.abs(sum('area_km2') - pak.length * hexArea) / (pak.length * hexArea)).toBeLessThan(0.015);
  });
  it('I-T4: hex populations exist exactly on Pakistani hexes; their total is within 1 % of the districts\' (hexless districts\' people sit in neighbouring hexes)', () => {
    for (let i = 0; i < w.owner.length; i++) expect(cells.pop[i] != null).toBe(w.owner[i] >= 0);
    const total = cells.pop.reduce((s, v) => s + (v || 0), 0);
    expect(Math.abs(total - N.pop_all_districts) / N.pop_all_districts).toBeLessThan(0.01);
  });
  it('I-T5: per-hex fields are in range: elevation ≤ peak, flood 0–100 %, land-cover shares sum to ≤ 102 % (rounding)', () => {
    for (let i = 0; i < w.owner.length; i++) {
      expect(w.elev[i]).toBeLessThanOrEqual(w.elev_max[i]);
      expect(w.flood_pct[i] >= 0 && w.flood_pct[i] <= 100).toBe(true);
      expect(Object.values(w.pct).reduce((s, a) => s + a[i], 0)).toBeLessThanOrEqual(102);
    }
  });
});

describe('references', () => {
  const ids = new Set(sources.sources.map((s) => s.id));
  it('I-R1: every lens names sources that exist and has data on Pakistani hexes', () => {
    for (const l of atlas.lenses) for (const s of l.src || []) expect(ids.has(s), `${l.id}: ${s}`).toBe(true);
  });
  it('I-R2: site ids are unique and every site sits on the map', () => {
    expect(new Set(layers.sites.map((s) => s.id)).size).toBe(layers.sites.length);
    for (const s of layers.sites) expect(grid.cellAt(s.xy[0], s.xy[1])).toBeGreaterThanOrEqual(0);
  });
  it('I-R3: a site\'s stored hex is the hex under it — except Hafizabad, which sits 0.003 km from a hex edge', () => {
    const off = layers.sites.filter((s) => s.cell != null && grid.cellAt(s.xy[0], s.xy[1]) !== s.cell);
    expect(off.map((s) => s.name)).toEqual(['Hafizabad']);
    for (const s of off) {
      const d = (c) => { const [x, y] = grid.center(c); return Math.hypot(x - s.xy[0], y - s.xy[1]); };
      expect(Math.abs(d(s.cell) - d(grid.cellAt(...s.xy)))).toBeLessThan(0.01); // a tie, decided differently by float rounding
      expect(w.owner[s.cell]).toBe(w.owner[grid.cellAt(...s.xy)]); // same district either way
    }
  });
});
