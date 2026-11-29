// @vitest-environment happy-dom
// Tours (web/src/ui/tours.js) driven by random user actions against the real tour scripts.
// Bugs this would have caught: 27a06aa (tour_complete fired on every step), 0cc5838 (Play all
// must wrap from the last tour to the first, and every way out must clear cinema).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fc from 'fast-check';
import { fakeApp } from './fake-app.js';

const { Tours } = await import('../web/src/ui/tours.js');
const { instrument } = await import('../web/src/analytics.js');

beforeEach(() => { vi.useFakeTimers(); document.body.className = ''; });
afterEach(() => { vi.useRealTimers(); delete window.gtag; });

const flush = async (ms) => { await vi.advanceTimersByTimeAsync(ms); };

const action = fc.oneof(
  fc.record({ kind: fc.constant('wait'), ms: fc.integer({ min: 0, max: 12000 }) }),
  fc.constant({ kind: 'next' }), fc.constant({ kind: 'prev' }), fc.constant({ kind: 'pause' }),
);

describe('Tours', () => {
  it('index stays in bounds, progress only grows within a stop, pause freezes it, the end of a tour stops it', async () => {
    await fc.assert(fc.asyncProperty(fc.integer({ min: 0, max: 6 }), fc.array(action, { maxLength: 25 }), async (k, acts) => {
      document.body.innerHTML = '';
      const app = fakeApp(), T = new Tours(app);
      const prog = []; const orig = T.chip.progress.bind(T.chip);
      T.chip.progress = (f) => { prog.push([T.active?.i, T.active?.token, f, T.paused]); orig(f); };
      T.run(k); await flush(0);
      const n = T.tours[k].steps.length;
      for (const a of acts) {
        if (!T.active) break;
        if (a.kind === 'wait') await flush(a.ms);
        else if (a.kind === 'next') { T.next(); await flush(0); }
        else if (a.kind === 'prev') { T.prev(); await flush(0); }
        else T.togglePause();
        if (T.active) {
          expect(T.active.i).toBeGreaterThanOrEqual(0);
          expect(T.active.i).toBeLessThan(n);
          expect(document.body.classList.contains('touring')).toBe(true);
        } else {
          expect(document.body.classList.contains('touring')).toBe(false);
          expect(document.body.classList.contains('cinema')).toBe(false);
        }
      }
      // within one shown stop (same token), progress is monotone, in [0, 1], and still while paused
      for (let i = 1; i < prog.length; i++) {
        const [, tokA, fa, pausedA] = prog[i - 1], [, tokB, fb] = prog[i];
        expect(fb).toBeGreaterThanOrEqual(0); expect(fb).toBeLessThanOrEqual(1);
        if (tokA === tokB && fb !== 0) { expect(fb).toBeGreaterThanOrEqual(fa); if (pausedA && prog[i][3]) expect(fb).toBe(fa); }
      }
      T.stop(false);
    }), { numRuns: 40 });
  });

  it('with no input a tour plays every stop in order, then ends', async () => {
    for (let k = 0; k < 7; k++) {
      document.body.innerHTML = '';
      const T = new Tours(fakeApp()), seen = [];
      const show = T.show.bind(T); T.show = (i) => { seen.push(i); return show(i); };
      T.run(k);
      await flush(15 * 13000);
      const n = T.tours[k].steps.length;
      expect(seen).toEqual([...Array(n + 1).keys()]); // 0 … n-1, then n ends it
      expect(T.active).toBe(null);
    }
  });

  it('Play all wraps from the last tour to the first, and stop() always clears cinema', async () => {
    document.body.innerHTML = '';
    const T = new Tours(fakeApp()), order = [];
    const run = T.run.bind(T); T.run = (k) => { order.push(k); return run(k); };
    T.loopAll = true; T.loopAt = 5; document.body.classList.add('cinema'); T.run(5);
    await flush(40 * 13000);
    expect(order.slice(0, 4)).toEqual([5, 6, 0, 1]);
    expect(T.active).not.toBe(null); // forever, until stopped
    T.stop(false);
    expect(document.body.classList.contains('cinema')).toBe(false);
    expect(T.loopAll).toBe(false);
  });

  it('tour_complete is sent once per arrival at a last stop, never for other stops, with the tour name (27a06aa)', async () => {
    await fc.assert(fc.asyncProperty(fc.integer({ min: 0, max: 6 }), fc.array(fc.constantFrom('next', 'prev', 'wait'), { maxLength: 20 }), async (k, acts) => {
      document.body.innerHTML = '';
      const events = []; window.gtag = (...a) => { if (a[0] === 'event') events.push(a); };
      const app = fakeApp(); const T = new Tours(app); app.tours = T;
      instrument(app);
      let lastArrivals = 0; const n = T.tours[k].steps.length;
      const show = T.show; T.show = function (i) { if (i === n - 1) lastArrivals++; return show.call(this, i); };
      app.tours.run(k); await flush(0);
      for (const a of acts) { if (!T.active) break; if (a === 'next') T.next(); else if (a === 'prev') T.prev(); else await flush(9000); await flush(0); }
      const done = events.filter((e) => e[1] === 'tour_complete');
      expect(done.length).toBe(lastArrivals);
      for (const e of done) expect(e[2].tour_name).toBe(T.tours[k].title);
      T.stop(false);
    }), { numRuns: 30 });
  });
});
