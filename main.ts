// Rubik's Cube solver entry for make.fun's rubiks-cube-solver-01-run-20261206.
// Reads /input/<id>/cube.txt for i001..i010, solves each cube with the
// two-phase solver in solver.ts, and writes /output/<id>/solution.txt.
//
// The whole set shares one node budget (work, never the clock): a fixed
// number of search nodes per cube with the unused remainder rolling over
// to the later cubes, so two runs answer byte for byte the same. No clock
// reads, no randomness, no environment reads beyond the two directories.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { initTables, solveCube, moveName } from './solver.ts';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// One wall budget of 60 s for the set; the search is node-budgeted, so the
// wall only depends on the machine's node rate. These numbers keep a run
// around a third of the wall on this machine (see rubiks-work/notes): the
// depth-12 phase-1 enumeration typically uses ~8M nodes a cube, and the
// caps below only bind on harder cubes.
const TOTAL_NODES = 200000000;
const PER_CUBE_CAP = 20000000;

const tables = initTables();
let remaining = TOTAL_NODES;
for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8');
  const cap = Math.min(PER_CUBE_CAP, remaining);
  const { moves, nodes, found } = solveCube(facelets, tables, cap);
  remaining -= nodes;
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), (found ? moves.map(moveName).join(' ') : '') + '\n');
}
