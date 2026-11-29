// A glowing boundary traced around a set of hexes — the footprint of a city,
// a district or a peak — so a tour can show which one it means.
//
// Framing a subject with the camera is not enough: cities sit close enough
// together that a move between two of them reads as a drift, and a peak is
// easy to lose among its neighbours. Outlining the ground it stands on says
// "this one" without covering the landscape the tour flew there to show.
import * as THREE from 'three';
import { requestRender } from './frame.js';
import { edgeEnds } from '../hex.js';
import { ribbon } from './borders.js';

const WIDTH = 2.6;

export class Outline {
  constructor(board, scene) {
    this.board = board;
    this.uniforms = { uTime: { value: 0 }, uFade: { value: 0 } };
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, toneMapped: false,
      vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uTime; uniform float uFade;
        void main(){
          // a slow breath so the edge reads as live rather than painted on
          float pulse = 0.72 + 0.28 * sin(uTime * 2.6);
          // ice, matching the HUD chrome; it separates from the warm gold of
          // the wonder rings and era beams and reads on grass, sand and snow
          vec3 ice = vec3(0.50, 0.91, 1.0);
          gl_FragColor = vec4(ice * 2.5 * pulse * uFade, pulse * uFade);
        }`,
    }));
    this.mesh.visible = false;
    this.mesh.renderOrder = 24;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  /** The cell nearest a world point. Called once per tour step, so a scan is fine. */
  cellAt(wx, wz) {
    let best = -1, bd = Infinity;
    for (const c of this.board.cells) {
      const [x, z] = this.board.worldXZ(c);
      const d = (x - wx) ** 2 + (z - wz) ** 2;
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }

  /** A cell and its ring of neighbours — the footprint used for a point subject. */
  rosette(cell) { return [cell, ...this.board.grid.neighbours(cell)]; }

  /** Trace the perimeter of `cells`: every edge whose neighbour is outside the set. */
  show(cells) {
    const set = cells instanceof Set ? cells : new Set(cells);
    if (!set.size) return this.hide();
    const b = this.board, R = b.grid.radius * 0.985;
    const segs = [];
    for (const c of set) {
      const [x, z] = b.worldXZ(c);
      for (let d = 0; d < 6; d++) {
        const nb = b.grid.neighbour(c, d);
        if (nb >= 0 && set.has(nb)) continue; // interior edge
        segs.push([...edgeEnds(x, z, R, d), b.topY(c) + 0.9]);
      }
    }
    this.mesh.geometry.dispose();
    this.mesh.geometry = ribbon(segs, WIDTH);
    this.mesh.visible = true;
    this._shownAt = null; // faded in on the next tick
    requestRender({ shadows: false });
  }

  hide() { this.mesh.visible = false; this.uniforms.uFade.value = 0; requestRender({ shadows: false }); }

  /** `t` drives the breathing pulse (ambient clock), `rt` the fade-in (real time). True while fading. */
  tick(t, rt = t) {
    if (!this.mesh.visible) return false;
    if (this._shownAt == null) this._shownAt = rt;
    this.uniforms.uTime.value = t;
    this.uniforms.uFade.value = Math.min(1, (rt - this._shownAt) / 0.45);
    return this.uniforms.uFade.value < 1;
  }
}
