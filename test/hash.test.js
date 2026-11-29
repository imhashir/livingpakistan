// @vitest-environment happy-dom
// Shareable URL state (App._saveHash / _restoreHash in web/src/app.js): lens, mood, district or site.
// Also M-04 (975deb2): saving the hash must keep history.state, which marks the phone's Back entry.
import { describe, it, expect, vi, afterEach } from 'vitest';
import fc from 'fast-check';
import { data } from './helpers.js';

const { App, DEFAULT_LENS } = await import('../web/src/app.js');
const atlas = data('atlas'), sites = data('layers').sites;
const lensIds = atlas.lenses.map((l) => l.id);
afterEach(() => vi.useRealTimers());

function fake() {
  const f = {
    lens: { current: DEFAULT_LENS }, mood: 'day', selection: null, districts: atlas.districts,
    sites: { byId: new Map(sites.map((s) => [s.id, s])) },
    districtIndex: (p) => atlas.districts.findIndex((d) => d.pcode === p),
    setLens(id) { this.lens.current = id; }, setMood(m) { this.mood = m; }, select(s) { this.selection = s; },
    flyToDistrict() {}, flyToSite() {},
  };
  f._saveHash = App.prototype._saveHash; f._restoreHash = App.prototype._restoreHash;
  return f;
}

const view = fc.record({
  lens: fc.constantFrom(...lensIds), mood: fc.constantFrom('day', 'golden', 'night'),
  sel: fc.oneof(fc.constant(null), fc.integer({ min: 0, max: atlas.districts.length - 1 }).map((d) => ({ district: d })),
    fc.constantFrom(...sites).map((site) => ({ site }))),
});

describe('URL hash state', () => {
  it('restore(save(view)) is the same view, and defaults leave no trace', () => {
    vi.useFakeTimers();
    fc.assert(fc.property(view, (v) => {
      history.replaceState(null, '', '/');
      const a = fake(); a.lens.current = v.lens; a.mood = v.mood; a.selection = v.sel;
      a._saveHash(); vi.advanceTimersByTime(250);
      const h = location.hash;
      if (v.lens === DEFAULT_LENS && v.mood === 'day' && !v.sel) expect(h).toBe('');
      const b = fake(); b._restoreHash();
      expect(b.lens.current).toBe(v.lens);
      expect(b.mood).toBe(v.mood);
      if (v.sel?.district != null) expect(b.selection).toEqual({ district: v.sel.district });
      else if (v.sel?.site) expect(b.selection.site.id).toBe(v.sel.site.id);
      else expect(b.selection).toBe(null);
    }), { numRuns: 300 });
  });

  it('saving the hash keeps history.state (M-04)', () => {
    vi.useFakeTimers();
    fc.assert(fc.property(view, fc.oneof(fc.constant(null), fc.dictionary(fc.string(), fc.jsonValue())), (v, state) => {
      history.replaceState(state, '', '/');
      const a = fake(); a.lens.current = v.lens; a.mood = v.mood; a.selection = v.sel;
      a._saveHash(); vi.advanceTimersByTime(250);
      expect(history.state).toEqual(state);
    }), { numRuns: 100 });
  });

  it('a hand-edited or stale hash never throws and never selects something that does not exist', () => {
    fc.assert(fc.property(fc.dictionary(fc.constantFrom('lens', 'mood', 'd', 'site', 'x'), fc.string(), { maxKeys: 4 }), (p) => {
      history.replaceState(null, '', '/#' + new URLSearchParams(p).toString());
      const b = fake(); b._restoreHash();
      if (b.selection?.district != null) expect(atlas.districts[b.selection.district]).toBeTruthy();
      if (b.selection?.site) expect(sites).toContain(b.selection.site);
    }), { numRuns: 300 });
  });
});
