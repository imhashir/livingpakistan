// Pointy-top hex grid, odd-r offset layout — mirrors pipeline/common.py HexGrid exactly.
export const SQRT3 = Math.sqrt(3);

// neighbour offsets [dcol, drow] for odd and even rows (odd-r layout)
export const ODD_RING = [[1, 0], [1, 1], [0, 1], [-1, 0], [0, -1], [1, -1]];
export const EVEN_RING = [[1, 0], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1]];

// Corner angles (degrees, y-down map space) of the edge shared with neighbour direction E, SE, SW, W, NW, NE.
export const EDGE = [[-30, 30], [30, 90], [90, 150], [150, 210], [210, 270], [270, 330]];

/** The two end points of the edge of a hex centred at (x, z), circumradius R, facing direction dir. */
export function edgeEnds(x, z, R, dir) {
  const [a0, a1] = EDGE[dir];
  return [[x + R * Math.cos(a0 * Math.PI / 180), z + R * Math.sin(a0 * Math.PI / 180)],
    [x + R * Math.cos(a1 * Math.PI / 180), z + R * Math.sin(a1 * Math.PI / 180)]];
}

export class HexGrid {
  constructor({ radius, cols, rows }) {
    this.radius = radius; this.cols = cols; this.rows = rows; this.size = cols * rows;
  }
  colRow(i) { return [i % this.cols, Math.floor(i / this.cols)]; }
  index(c, r) { return r * this.cols + c; }
  center(i) {
    const c = i % this.cols, r = (i / this.cols) | 0;
    return [SQRT3 * this.radius * (c + 0.5 * (r & 1)), 1.5 * this.radius * r];
  }
  /** Offset [col, row] of the hex containing map point (x, y), even outside the grid. */
  colRowAt(x, y) {
    const q = (SQRT3 / 3 * x - y / 3) / this.radius, rr = (2 / 3 * y) / this.radius;
    let cx = q, cz = rr, cy = -cx - cz;
    let rx = Math.round(cx), ry = Math.round(cy), rz = Math.round(cz);
    const dx = Math.abs(rx - cx), dy = Math.abs(ry - cy), dz = Math.abs(rz - cz);
    if (dx > dy && dx > dz) rx = -ry - rz; else if (dy <= dz) rz = -rx - ry;
    const row = rz;
    return [rx + (row - (row & 1)) / 2, row];
  }
  cellAt(x, y) {
    const [col, row] = this.colRowAt(x, y);
    return col >= 0 && col < this.cols && row >= 0 && row < this.rows ? this.index(col, row) : -1;
  }
  /** The neighbour of hex i in direction dir (0..5: E, SE, SW, W, NW, NE), or -1 off the grid. */
  neighbour(i, dir) {
    const [c, r] = this.colRow(i), [dc, dr] = ((r & 1) ? ODD_RING : EVEN_RING)[dir];
    const cc = c + dc, rr = r + dr;
    return cc >= 0 && cc < this.cols && rr >= 0 && rr < this.rows ? this.index(cc, rr) : -1;
  }
  /** Every hex's neighbours as one table: entry i*6+dir is neighbour(i, dir), or -1. Built once. */
  get adjacency() {
    if (!this._adj) {
      const a = this._adj = new Int32Array(this.size * 6);
      for (let i = 0; i < this.size; i++) for (let d = 0; d < 6; d++) a[i * 6 + d] = this.neighbour(i, d);
    }
    return this._adj;
  }
  neighbours(i) {
    const [c, r] = this.colRow(i);
    const out = [];
    for (const [dc, dr] of (r & 1) ? ODD_RING : EVEN_RING) {
      const cc = c + dc, rr = r + dr;
      if (cc >= 0 && cc < this.cols && rr >= 0 && rr < this.rows) out.push(this.index(cc, rr));
    }
    return out;
  }
}
