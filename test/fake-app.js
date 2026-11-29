// A stand-in App for driving UI modules under happy-dom: real data, recorded no-op actions.
// Any method the modules call that is not defined here is a recorded no-op too.
import { data } from './helpers.js';

export function fakeApp(extra = {}) {
  const calls = [];
  const atlas = data('atlas'), layers = data('layers'), world = data('world'), cells = data('cells');
  const rec = (name) => (...a) => { calls.push([name, ...a]); return undefined; };
  const flight = (name) => (...a) => { calls.push([name, ...a]); return Promise.resolve(); };
  const hud = document.createElement('div'); document.body.append(hud);
  const sites = layers.sites;
  const base = {
    calls, hud, atlas, districts: atlas.districts, data: { atlas, layers, world, cells, sources: data('sources') },
    sites: { sites, byId: new Map(sites.map((s) => [s.id, s])), worldPos: (s) => ({ x: s.xy[0], y: 0, z: s.xy[1] }), setFocus: rec('sites.setFocus') },
    board: { mapToWorld: (x, y) => [x, y], heightAt: () => 0, setHighlight: rec('board.setHighlight') },
    stage: { flyTo: flight('stage.flyTo'), controls: { target: { x: 0, y: 0, z: 0 } }, camera: { position: { x: 0, y: 0, z: 0 } } },
    lens: { current: 'elevation' }, mobile: { on: false }, ui: {},
    lines: { focusCorridor: rec('lines.focusCorridor'), setTreatyView: rec('lines.setTreatyView') },
    eras: { hide: rec('eras.hide'), show: rec('eras.show'), setEra: rec('eras.setEra') },
    flood: { hide: rec('flood.hide'), show: rec('flood.show') },
    flyToSite: flight('flyToSite'), flyToDistrict: flight('flyToDistrict'), flyToCell: flight('flyToCell'),
    sourceTitle: (s) => s,
    ...extra,
  };
  return new Proxy(base, {
    get(t, k) {
      if (k in t || typeof k === 'symbol') return t[k];
      return rec(String(k)); // setLens, setMood, setLayer, select, focusOn, resetView, home, toast, …
    },
  });
}
