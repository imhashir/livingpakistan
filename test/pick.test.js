// Board.pick walks the ray's footprint instead of raycasting every prism (perf, this PR).
// Property: it returns exactly what three's full InstancedMesh raycast returns, for any ray and relief.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { realBoard, THREE } from './helpers.js';

const board = await realBoard();
const reference = (rc) => { const h = rc.intersectObject(board.mesh, false)[0]; return h ? { cell: board.cells[h.instanceId], point: h.point } : null; };

const ray = fc.record({
  ox: fc.double({ min: -1300, max: 1300, noNaN: true }), oy: fc.double({ min: -20, max: 3000, noNaN: true }), oz: fc.double({ min: -1200, max: 1200, noNaN: true }),
  tx: fc.double({ min: -1100, max: 1100, noNaN: true }), ty: fc.double({ min: -10, max: 120, noNaN: true }), tz: fc.double({ min: -1000, max: 1000, noNaN: true }),
});

describe('Board.pick', () => {
  it('matches intersectObject for random rays at random relief', () => {
    const rc = new THREE.Raycaster();
    fc.assert(fc.property(fc.constantFrom(1, 4, 12, 22, 30), fc.array(ray, { minLength: 20, maxLength: 20 }), (ex, rays) => {
      if (board.exaggeration !== ex) board.setExaggeration(ex);
      for (const r of rays) {
        const o = new THREE.Vector3(r.ox, r.oy, r.oz), d = new THREE.Vector3(r.tx, r.ty, r.tz).sub(o);
        if (d.lengthSq() < 1e-6) continue;
        rc.set(o, d.normalize());
        const a = reference(rc), b = board.pick(rc);
        expect(b?.cell ?? -1).toBe(a?.cell ?? -1);
        if (a) expect(b.point.distanceTo(a.point)).toBeLessThan(1e-9);
      }
    }), { numRuns: 60 });
    board.setExaggeration(12);
  });

  it('matches for the camera rays of a real view (grazing, near-horizontal and straight-down)', () => {
    const rc = new THREE.Raycaster(), cam = new THREE.PerspectiveCamera(38, 16 / 9, 2, 20000);
    for (const [px, py, pz, tx, tz] of [[0, 1800, 1400, 0, 0], [400, 60, 900, 300, 200], [-200, 3000, -100, -200, -101], [900, 25, -300, -500, 100]]) {
      cam.position.set(px, py, pz); cam.lookAt(tx, 0, tz); cam.updateMatrixWorld();
      for (let i = 0; i < 400; i++) {
        rc.setFromCamera(new THREE.Vector2(((i * 0.618) % 1) * 2 - 1, ((i * 0.382) % 1) * 2 - 1), cam);
        expect(board.pick(rc)?.cell ?? -1).toBe(reference(rc)?.cell ?? -1);
      }
    }
  });

  it('a ray that never enters the slab under the tallest prism hits nothing', () => {
    const rc = new THREE.Raycaster(new THREE.Vector3(0, board.maxTop + 5, 0), new THREE.Vector3(1, 0.01, 0).normalize());
    expect(board.pick(rc)).toBe(null);
    expect(reference(rc)).toBe(null);
  });
});
