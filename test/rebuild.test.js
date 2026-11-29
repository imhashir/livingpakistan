// @vitest-environment happy-dom
// 79bf537: a relief change used to duplicate every map pin and leak the old ribbons, borders and
// markers. Property: after any sequence of relief changes the scene holds exactly what a fresh build
// holds, and every geometry taken out of it was disposed.
// Also M-24 (975deb2): a city with no census figure gets no "—" population pill.
import { describe, it, expect, beforeAll } from 'vitest';
import fc from 'fast-check';
import { data, THREE } from './helpers.js';

beforeAll(() => {
  // happy-dom has no 2D canvas; the emoji pin textures only need the calls to exist
  const noop = () => {}, g = new Proxy({}, { get: (t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop: noop }) : t[k] ?? noop), set: (t, k, v) => { t[k] = v; return true; } });
  HTMLCanvasElement.prototype.getContext = () => g;
});

const census = (root) => { let objects = 0; const geos = new Set(); root.traverse((o) => { objects++; if (o.geometry) geos.add(o.geometry); }); return { objects, geometries: geos.size }; };

describe('relief rebuilds', () => {
  it('Board + Borders + Lines + Sites: same scene after any sequence of relief changes, old geometries disposed', async () => {
    const { Board } = await import('../web/src/scene/board.js');
    const { Borders } = await import('../web/src/scene/borders.js');
    const { Lines } = await import('../web/src/scene/lines.js');
    const { Sites } = await import('../web/src/scene/sites.js');
    const scene = new THREE.Scene(), atlas = data('atlas'), layers = data('layers');
    const board = new Board(data('world'), scene);
    const borders = new Borders(board, atlas.districts, scene), lines = new Lines(board, layers, scene), sites = new Sites(board, layers, atlas, scene);
    board.onExaggeration = () => { borders.build(); lines.rebuild(); sites.build(); };
    const fresh = census(scene);
    const live = new Set(); const disposed = new Set();
    const track = () => scene.traverse((o) => { if (o.geometry && !live.has(o.geometry)) { live.add(o.geometry); o.geometry.addEventListener('dispose', () => disposed.add(o.geometry)); } });
    track();
    fc.assert(fc.property(fc.array(fc.integer({ min: 2, max: 60 }).map((h) => h / 2), { minLength: 1, maxLength: 4 }), (exs) => {
      for (const ex of exs) { board.setExaggeration(ex); track(); }
      expect(census(scene)).toEqual(fresh);
      const inScene = new Set(); scene.traverse((o) => o.geometry && inScene.add(o.geometry));
      for (const g of live) if (!inScene.has(g) && g !== board.mesh.geometry && g !== board.peaks.geometry) expect(disposed.has(g)).toBe(true);
    }), { numRuns: 6 });
    // one banner per city, however many rebuilds
    expect(sites.banners.length).toBe(layers.sites.filter((s) => s.kind === 'city').length);
    expect(document.querySelectorAll('.banner').length).toBeLessThanOrEqual(sites.banners.length);
    // M-24
    for (const o of sites.banners) {
      const pill = o.element.querySelector('.banner-pop');
      if (o.userData.site.pop) expect(pill?.textContent).toBeTruthy(); else expect(pill).toBe(null);
    }
  });
});
