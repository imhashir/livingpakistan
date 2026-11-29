// Node microbenchmarks for the CPU-side hot paths, more precise than timing them in a browser:
// data decode, board construction, hex picking (ray → hex), lens recompute and grid lookups.
//
//   node scripts/perf/micro.mjs                         # this checkout's web/src + web/public/data
//   node scripts/perf/micro.mjs --root /tmp/lp-main     # another checkout (e.g. a worktree of main)
//   node scripts/perf/micro.mjs --out docs/perf-micro-after.json
//
// Every case runs the same deterministic inputs; each is repeated until ~1 s has passed and
// reports the median per-iteration time. A checksum of the results guards against "faster
// because it computes something else".
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const HERE = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const ROOT = path.resolve(opt('root', HERE));
const OUT = opt('out', null);
const BUDGET = +opt('ms', 1000);
const src = (p) => pathToFileURL(path.join(ROOT, 'web/src', p)).href;
const THREE = await import(pathToFileURL(path.join(HERE, 'node_modules/three/build/three.module.js')).href);

// ---- data, through the app's own loader when it can run in Node
const dataDir = path.join(ROOT, 'web/public/data');
const raw = {};
for (const f of fs.readdirSync(dataDir)) raw[f] = fs.readFileSync(path.join(dataDir, f));
async function loadData() {
  const dataMod = await import(src('data.js'));
  if (dataMod.decodeAll) return dataMod.decodeAll((name) => raw[name]);
  const { files } = JSON.parse(raw['manifest.json']);
  return Object.fromEntries(files.map((f) => [f, JSON.parse(raw[`${f}.json`])]));
}

function bench(name, fn, { budget = BUDGET, min = 5 } = {}) {
  fn(); // warm
  const times = []; let out; const t0 = performance.now();
  while (times.length < min || performance.now() - t0 < budget) {
    const t = performance.now(); out = fn(); times.push(performance.now() - t);
    if (times.length > 5000) break;
  }
  times.sort((a, b) => a - b);
  const r = { name, iters: times.length, medianMs: +times[times.length >> 1].toFixed(4), p10Ms: +times[Math.floor(times.length * 0.1)].toFixed(4), checksum: out };
  process.stderr.write(`${name.padEnd(34)} ${String(r.medianMs).padStart(10)} ms  (n=${r.iters}) ${out ?? ''}\n`);
  return r;
}

const results = { root: ROOT, date: new Date().toISOString(), node: process.version, cases: [] };
const add = (r) => results.cases.push(r);

{ // decode: bytes on disk → the objects the app works with
  const dataMod = await import(src('data.js'));
  add(bench('data: decode all files', () => {
    if (dataMod.decodeAll) { const d = dataMod.decodeAll((n) => raw[n]); return Object.keys(d).length; }
    const { files } = JSON.parse(raw['manifest.json']);
    return files.map((f) => JSON.parse(raw[`${f}.json`])).length;
  }));
}
const data = await loadData();
const { HexGrid } = await import(src('hex.js'));
const { Board } = await import(src('scene/board.js'));
const { LensEngine } = await import(src('ui/lenses.js'));

const scene = () => new THREE.Scene();
add(bench('board: construct', () => new Board(data.world, scene()).cells.length, { budget: 2000 }));
const board = new Board(data.world, scene());
add(bench('board: setExaggeration', () => { board.setExaggeration(board.exaggeration === 12 ? 14 : 12); return board.cells.length; }));
board.setExaggeration(12);

// ---- picking: the home view, 300 fixed screen points
const cam = new THREE.PerspectiveCamera(38, 1440 / 900, 2, 20000);
{
  const [cx, cz] = board.mapToWorld(990, 980), dist = 2350, tilt = 0.62, az = -0.12;
  cam.position.set(cx + dist * Math.sin(tilt) * Math.sin(az), dist * Math.cos(tilt), cz + dist * Math.sin(tilt) * Math.cos(az));
  cam.lookAt(cx, 0, cz); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
}
const close = cam.clone();
{
  const [x, z] = board.mapToWorld(1300, 600); // over the north, close and tilted (tall prisms occlude)
  close.position.set(x + 200, 260, z + 320); close.lookAt(x, 30, z); close.updateMatrixWorld();
}
const pts = []; for (let i = 0; i < 300; i++) pts.push(new THREE.Vector2(((i * 0.618034) % 1) * 1.8 - 0.9, ((i * 0.381966) % 1) * 1.8 - 0.9));
const rc = new THREE.Raycaster();
const pickAll = (c) => { let s = 0; for (let i = 0; i < pts.length; i++) { rc.setFromCamera(pts[i], c); const h = board.pick(rc); s = (s + ((h?.cell ?? -1) + 2) * (i + 1)) % 1000000007; } return s; };
add({ ...bench('pick: 300 rays, home view', () => pickAll(cam)), perCall: true });
add({ ...bench('pick: 300 rays, close tilted', () => pickAll(close)), perCall: true });

// ---- lenses: every lens computed and painted (no legend: there is no DOM here)
const app = { data, board, ui: {}, sourceTitle: (s) => s };
const lens = new LensEngine(app);
const ids = data.atlas.lenses.map((l) => l.id);
const colSum = () => { const a = board.mesh.instanceColor.array; let s = 0; for (let i = 0; i < a.length; i += 7) s += a[i]; return +s.toFixed(3); };
add(bench(`lens: apply all ${ids.length} lenses`, () => { for (const id of ids) lens.apply(id); return colSum(); }));
add(bench('lens: apply density (one, cold cache)', () => { lens._cache?.clear?.(); lens.apply('density'); return colSum(); }));
add(bench('lens: apply density (one, warm)', () => { lens.apply('density'); return colSum(); }));
add(bench('lens: valueAt over all hexes', () => { const l = data.atlas.lenses.find((x) => x.id === 'literacy'); let s = 0; for (let c = 0; c < data.world.owner.length; c++) { const v = lens.valueAt(l, c); if (v != null) s += v; } return +s.toFixed(2); }));

// ---- grid
const grid = new HexGrid(data.world.grid);
add(bench('grid: cellAt ×100k', () => { let s = 0; for (let i = 0; i < 100000; i++) s += grid.cellAt((i * 7.31) % 2000, (i * 3.17) % 1800); return s; }));
add(bench('grid: neighbours of every hex', () => { let s = 0; for (let i = 0; i < grid.size; i++) s += grid.neighbours(i).length; return s; }));

if (OUT) { fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true }); fs.writeFileSync(OUT, JSON.stringify(results, null, 1)); process.stderr.write(`wrote ${OUT}\n`); }
