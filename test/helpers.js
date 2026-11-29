// Shared fixtures: the shipped data bundle, loaded once per test file.
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';

export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
export const DATA_DIR = path.join(ROOT, 'web/public/data');

const cache = new Map();
export function data(name) {
  if (!cache.has(name)) cache.set(name, JSON.parse(fs.readFileSync(path.join(DATA_DIR, `${name}.json`), 'utf8')));
  return cache.get(name);
}

let board = null;
/** One Board built from the real world.json (no renderer needed). */
export async function realBoard() {
  if (!board) {
    const { Board } = await import('../web/src/scene/board.js');
    board = new Board(data('world'), new THREE.Scene());
  }
  return board;
}

export { THREE };
