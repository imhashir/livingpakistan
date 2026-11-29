// @vitest-environment happy-dom
// Smaller fixes from the history, each as a property over its inputs.
import { describe, it, expect, vi, afterEach } from 'vitest';
import fc from 'fast-check';
import * as THREE from 'three';
import { fakeApp } from './fake-app.js';

const { Guide } = await import('../web/src/ui/guide.js');
const { Stage } = await import('../web/src/scene/stage.js');
const { instrument } = await import('../web/src/analytics.js');
afterEach(() => { vi.restoreAllMocks(); delete window.gtag; localStorage.clear(); });

describe('welcome shown once (b7b8d2b)', () => {
  it('any stored value counts as seen; a deep link or ?guide=0 never auto-opens it', () => {
    fc.assert(fc.property(fc.option(fc.string()), fc.constantFrom('', '?guide=0', '?x=1'), fc.constantFrom('', '#', '#lens=gold', '#d=PK101'), (stored, search, hash) => {
      localStorage.clear();
      if (stored != null) localStorage.setItem('livingpakistan.welcome.v1', stored);
      history.replaceState(null, '', `/${search}${hash}`);
      const show = Guide.prototype.shouldAutoShow.call({});
      const want = stored == null && search !== '?guide=0' && location.hash.length <= 1;
      expect(show).toBe(want);
    }), { numRuns: 300 });
  });
  it('markSeen() makes shouldAutoShow() false from then on', () => {
    history.replaceState(null, '', '/');
    expect(Guide.prototype.shouldAutoShow.call({})).toBe(true);
    Guide.prototype.markSeen.call({});
    expect(Guide.prototype.shouldAutoShow.call({})).toBe(false);
  });
});

describe('reduced motion (M-17, 975deb2)', () => {
  const fakeStage = () => ({ controls: { target: new THREE.Vector3() }, camera: { position: new THREE.Vector3(0, 1500, 1350) }, wake() {} });
  const flight = fc.record({ x: fc.double({ min: -1000, max: 1000, noNaN: true }), z: fc.double({ min: -1000, max: 1000, noNaN: true }),
    distance: fc.double({ min: 40, max: 3200, noNaN: true }), tilt: fc.double({ min: 0, max: 1.4, noNaN: true }), duration: fc.double({ min: 0.1, max: 10, noNaN: true }) });
  it('with prefers-reduced-motion every flight is a ≤ 0.35 s straight cut; without, it keeps its duration and arcs ≤ 900', () => {
    for (const reduce of [true, false]) {
      vi.spyOn(window, 'matchMedia').mockImplementation((q) => ({ matches: reduce && /reduce/.test(q), addEventListener() {}, removeEventListener() {} }));
      fc.assert(fc.property(flight, (f) => {
        const s = fakeStage();
        Stage.prototype.flyTo.call(s, [f.x, 0, f.z], { distance: f.distance, tilt: f.tilt, duration: f.duration });
        if (reduce) { expect(s.flight.duration).toBeLessThanOrEqual(0.35); expect(s.flight.lift).toBe(0); }
        else { expect(s.flight.duration).toBe(f.duration); expect(s.flight.lift).toBeLessThanOrEqual(900); expect(s.flight.lift).toBeGreaterThanOrEqual(0); }
        // the flight ends exactly where it was asked to look from
        expect(s.flight.toPos.distanceTo(s.flight.tgt)).toBeCloseTo(f.distance, 6);
      }), { numRuns: 200 });
      vi.restoreAllMocks();
    }
  });
});

describe('analytics: the app moving is not a person clicking (0b41d7d, a1497ea)', () => {
  it('Home reports one home_reset and none of the ~22 layer/lens/mood calls it makes; a person\'s own calls are reported', () => {
    fc.assert(fc.property(fc.array(fc.constantFrom('reset', 'layer', 'lens', 'mood'), { maxLength: 12 }), (acts) => {
      const events = []; window.gtag = (...a) => { if (a[0] === 'event') events.push(a[1]); };
      const app = fakeApp();
      const base = { setLayer() {}, setLens() {}, setMood() {}, home() {} };
      Object.assign(app, base, { resetView() { for (let i = 0; i < 22; i++) this.setLayer('rivers', i % 2); this.setLens('elevation'); this.setMood('day'); this.home(); } });
      document.querySelector('.intro')?.remove();
      instrument(app);
      let want = [];
      for (const a of acts) {
        if (a === 'reset') { app.resetView(); want.push('home_reset'); }
        if (a === 'layer') { app.setLayer('canals', true); want.push('layer_toggle'); }
        if (a === 'lens') { app.setLens('gold'); want.push('lens_change'); }
        if (a === 'mood') { app.setMood('night'); want.push('mood_change'); }
      }
      expect(events).toEqual(want);
    }), { numRuns: 200 });
  });
});
