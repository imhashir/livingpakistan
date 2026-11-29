// web/src/hex.js says it "mirrors pipeline/common.py HexGrid exactly". The pipeline assigned every
// data value to a hex with HexGrid.cells_at (numpy) and cell_at; the browser looks hexes up with
// HexGrid.cellAt. Property: they agree on every input. Skipped where no Python 3 is installed.
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import fc from 'fast-check';
import { HexGrid } from '../web/src/hex.js';
import { data, ROOT } from './helpers.js';

const venv = path.join(ROOT, '.venv/bin/python');
const PY = fs.existsSync(venv) ? venv : 'python3';
const hasPy = spawnSync(PY, ['-c', 'import pipeline.common'], { cwd: ROOT }).status === 0;
const hasNumpy = hasPy && spawnSync(PY, ['-c', 'import numpy'], { cwd: ROOT }).status === 0;
const grid = new HexGrid(data('world').grid);

function python(code, input) {
  const r = spawnSync(PY, ['-c', code], { cwd: ROOT, input: JSON.stringify(input), maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(r.stderr.toString());
  return JSON.parse(r.stdout.toString());
}
const PRELUDE = `import json, sys
from pipeline.common import HexGrid
g = HexGrid(${grid.radius}, ${grid.cols}, ${grid.rows})
inp = json.load(sys.stdin)
`;

// random points over the grid, plus the nastiest ones: exact centres, corners and edge midpoints
const points = fc.sample(fc.tuple(fc.double({ min: -30, max: 2050, noNaN: true }), fc.double({ min: -30, max: 1850, noNaN: true })), 20000);
for (let i = 0; i < grid.size; i += 7) {
  const [x, y] = grid.center(i);
  points.push([x, y]);
  for (let k = 0; k < 6; k++) { const a = (Math.PI / 3) * k + Math.PI / 6; points.push([x + grid.radius * Math.cos(a), y + grid.radius * Math.sin(a)]); }
  points.push([x + (Math.sqrt(3) / 2) * grid.radius, y]);
}

describe.skipIf(!hasPy)('pipeline parity (Python HexGrid)', () => {
  it('cell_at(x, y) === cellAt(x, y) on random points, centres, corners and edge midpoints', () => {
    const py = python(PRELUDE + 'print(json.dumps([g.cell_at(x, y) for x, y in inp]))', points);
    const bad = points.filter(([x, y], k) => grid.cellAt(x, y) !== py[k]);
    expect(bad).toEqual([]);
  });
  it.skipIf(!hasNumpy)('cells_at (numpy, used to build the data) agrees too', () => {
    const py = python(PRELUDE + 'import numpy as np\na = np.array(inp, dtype=float)\nprint(json.dumps(g.cells_at(a[:, 0], a[:, 1]).tolist()))', points);
    expect(points.filter(([x, y], k) => grid.cellAt(x, y) !== py[k])).toEqual([]);
  });
  it('neighbours(i) and centres agree for every hex (exhaustive)', () => {
    const py = python(PRELUDE + 'print(json.dumps([[g.neighbours(i), g.center_of(i)] for i in range(g.size)]))', null);
    for (let i = 0; i < grid.size; i++) {
      expect(grid.neighbours(i)).toEqual(py[i][0]);
      expect(grid.center(i)).toEqual(py[i][1]);
    }
  });
});
