// Rubik's Cube solver: Herbert Kociemba's two-phase algorithm, written from
// scratch in this session (no copied solver code). The cube model and move
// definitions follow the kit's own cube.mjs (the generator, the checker and
// the kit's solvers share it): faces U=0, R=1, F=2, D=3, L=4, B=5; a move is
// face*3 + power (0 = quarter turn clockwise, 1 = half turn, 2 = quarter
// turn counter-clockwise), 18 moves in all, each counting one in the
// half-turn metric.
//
// Phase 1 drives the cube into the subgroup G1 (all corners and edges
// oriented, the four middle-layer edges in the middle layer) using the
// coordinates twist (3^7 = 2187), flip (2^11 = 2048) and slice (C(12,4) =
// 495). Phase 2 solves inside G1 using corner permutation (8! = 40320),
// the permutation of the eight U/D edges (8! = 40320) and the permutation of
// the four slice edges (4! = 24). Both phases are IDA* with pruning tables
// built by breadth-first search at startup. The search is branch-and-bound
// on the total length and is budgeted by a fixed node count, never by the
// clock, so two runs answer byte for byte the same.


// ---------------------------------------------------------------- cube model

const FACES = 'URFDLB';

// The six face turns as cubie permutations and orientation changes
// (the kit's cube.mjs BASIC table: cp/co for the 8 corners, ep/eo for the
// 12 edges; applying a turn m to a cube is new[ to ] = old[ m.cp[to] ] with
// the orientation delta m.co[to] / m.eo[to] added).
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// Corner facelets (kit's cube.mjs): CORNER_FACELET[i] is the three facelet
// indices of corner position i, in the order its colours are named.
const f = (face: string, n: number) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

export const moveName = (m: number) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

export function parseFacelets(s: string) {
  const str = s.trim();
  if (!/^[URFDLB]{54}$/.test(str)) return null;
  for (let i = 0; i < 6; i++) if (str[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array(8); const co = new Array(8);
  const ep = new Array(12); const eo = new Array(12);
  const seenC = new Set(); const seenE = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && str[CORNER_FACELET[i][ori]] !== 'U' && str[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = str[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = str[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === str[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j); cp[i] = j; co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = str[EDGE_FACELET[i][0]]; const b = str[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j); ep[i] = j; eo[i] = o;
  }
  return { cp, co, ep, eo };
}

// Apply one basic face turn (face 0..5) to cubie arrays, in place.
function applyFace(cp: number[], co: number[], ep: number[], eo: number[], face: number) {
  const m = BASIC[face];
  const ncp = new Array(8); const nco = new Array(8);
  const nep = new Array(12); const neo = new Array(12);
  for (let to = 0; to < 8; to++) { const from = m.cp[to]; ncp[to] = cp[from]; nco[to] = (co[from] + m.co[to]) % 3; }
  for (let to = 0; to < 12; to++) { const from = m.ep[to]; nep[to] = ep[from]; neo[to] = (eo[from] + m.eo[to]) % 2; }
  for (let i = 0; i < 8; i++) { cp[i] = ncp[i]; co[i] = nco[i]; }
  for (let i = 0; i < 12; i++) { ep[i] = nep[i]; eo[i] = neo[i]; }
}

// Apply move m (0..17) to cubie arrays, in place.
function applyMove(cp: number[], co: number[], ep: number[], eo: number[], m: number) {
  const face = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) applyFace(cp, co, ep, eo, face);
}

export function applyMovesToFacelets(facelets: string, moves: number[]): string {
  const c = parseFacelets(facelets);
  if (!c) return '';
  for (const m of moves) applyMove(c.cp, c.co, c.ep, c.eo, m);
  return toFacelets(c.cp, c.co, c.ep, c.eo);
}

function toFacelets(cp: number[], co: number[], ep: number[], eo: number[]): string {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + co[i]) % 3]] = CORNER_COLOR[cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + eo[i]) % 2]] = EDGE_COLOR[ep[i]][n];
  return out.join('');
}

// ---------------------------------------------------------------- coordinates

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
// Binomial coefficients C[n][k] for n <= 12.
const C: number[][] = [];
for (let n = 0; n <= 12; n++) { C.push(new Array(13).fill(0)); C[n][0] = 1; for (let k = 1; k <= n; k++) C[n][k] = C[n - 1][k - 1] + C[n - 1][k]; }

export function permToIndex(p: number[], n: number): number {
  let idx = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++;
    idx = idx * (n - i) + c;
  }
  return idx;
}

export function indexToPerm(idx: number, n: number, p: number[]) {
  const used = new Array(n).fill(false);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    let c = (idx / f) | 0;
    idx %= f;
    let k = -1;
    for (let j = 0; j < n; j++) if (!used[j]) { if (c === 0) { k = j; break; } c--; }
    p[i] = k; used[k] = true;
  }
}

export function twistOf(co: number[]): number {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + co[i];
  return t;
}
function twistToCo(t: number, co: number[]) {
  for (let i = 6; i >= 0; i--) { co[i] = t % 3; t = (t / 3) | 0; }
  let s = 0; for (let i = 0; i < 7; i++) s += co[i];
  co[7] = (3 - (s % 3)) % 3;
}
export function flipOf(eo: number[]): number {
  let f = 0;
  for (let i = 0; i < 11; i++) f = f * 2 + eo[i];
  return f;
}
function flipToEo(f: number, eo: number[]) {
  for (let i = 10; i >= 0; i--) { eo[i] = f & 1; f >>= 1; }
  let s = 0; for (let i = 0; i < 11; i++) s += eo[i];
  eo[11] = s % 2;
}
// Combination index of the four slots holding a slice edge (edges 8..11).
export function sliceOf(ep: number[]): number {
  let idx = 0; let k = 0;
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) { idx += C[i][k + 1]; k++; }
  return idx;
}

// All six coordinates of a cubie state (exported for testing).
export function cubeCoords(cp: number[], co: number[], ep: number[], eo: number[]) {
  return {
    twist: twistOf(co),
    flip: flipOf(eo),
    slice: sliceOf(ep),
    cp: permToIndex(cp, 8),
    ep: permToIndex(ep.slice(0, 8), 8),
    sl16: permToIndex(ep.slice(8, 12).map((e) => e - 8), 4),
  };
}
function sliceToSlots(s: number, slots: number[]) {
  // Decode: for j = 3..0, the largest p with C[p][j+1] <= s.
  let k = 0;
  for (let j = 3; j >= 0; j--) {
    let p = j;
    while (p + 1 < 12 && C[p + 1][j + 1] <= s) p++;
    slots[k++] = p;
    s -= C[p][j + 1];
  }
  slots.sort((a, b) => a - b);
}

// ---------------------------------------------------------------- move tables

const N_TWIST = 2187, N_FLIP = 2048, N_SLICE = 495;
const N_CP = 40320, N_EP = 40320, N_SLICE16 = 24;

// Phase-2 moves (the ten turns inside G1), as 18-move numbers.
const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16]; // U U2 U' D D2 D' R2 L2 F2 B2

function buildMoveTables() {
  const twistMove = new Uint16Array(18 * N_TWIST);
  const flipMove = new Uint16Array(18 * N_FLIP);
  const sliceMove = new Uint16Array(18 * N_SLICE);
  const cpMove = new Uint16Array(10 * N_CP);
  const epMove = new Uint16Array(10 * N_EP);
  const sl16Move = new Uint8Array(10 * N_SLICE16);
  const cp = [0, 1, 2, 3, 4, 5, 6, 7]; const co = new Array(8).fill(0);
  const ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]; const eo = new Array(12).fill(0);
  const co2 = new Array(8); const eo2 = new Array(12); const cp2 = new Array(8); const ep2 = new Array(12);
  const slots = new Array(4);
  for (let m = 0; m < 18; m++) {
    // twist
    for (let t = 0; t < N_TWIST; t++) {
      twistToCo(t, co2);
      for (let i = 0; i < 8; i++) { cp2[i] = i; }
      // apply move m to the orientation only: newCo[to] = (co[m.cp[to]] + m.co[to]) % 3
      const mm = BASIC[(m / 3) | 0];
      const times = (m % 3) + 1;
      let cur = co2.slice();
      for (let k = 0; k < times; k++) {
        const nxt = new Array(8);
        for (let to = 0; to < 8; to++) nxt[to] = (cur[mm.cp[to]] + mm.co[to]) % 3;
        cur = nxt;
      }
      twistMove[m * N_TWIST + t] = twistOf(cur);
    }
    // flip
    for (let f = 0; f < N_FLIP; f++) {
      flipToEo(f, eo2);
      const mm = BASIC[(m / 3) | 0];
      const times = (m % 3) + 1;
      let cur = eo2.slice();
      for (let k = 0; k < times; k++) {
        const nxt = new Array(12);
        for (let to = 0; to < 12; to++) nxt[to] = (cur[mm.ep[to]] + mm.eo[to]) % 2;
        cur = nxt;
      }
      flipMove[m * N_FLIP + f] = flipOf(cur);
    }
    // slice
    for (let s = 0; s < N_SLICE; s++) {
      sliceToSlots(s, slots);
      const inSlice = new Array(12).fill(false);
      for (const p of slots) inSlice[p] = true;
      const mm = BASIC[(m / 3) | 0];
      const times = (m % 3) + 1;
      let cur = inSlice;
      for (let k = 0; k < times; k++) {
        const nxt = new Array(12).fill(false);
        for (let to = 0; to < 12; to++) if (cur[mm.ep[to]]) nxt[to] = true;
        cur = nxt;
      }
      // encode: positions holding a slice edge
      let idx = 0; let kk = 0;
      for (let i = 0; i < 12; i++) if (cur[i]) { idx += C[i][kk + 1]; kk++; }
      sliceMove[m * N_SLICE + s] = idx;
    }
  }
  // Phase-2 tables, for the ten G1 moves only. The edge tables must apply
  // the move to a FULL 12-edge array: a quarter turn of R, L, F or B moves
  // a middle edge into a U/D slot, so the eight U/D edges alone do not
  // close under the move. (Applying the quarter turn to the 8-array reads
  // past its end and writes garbage into the tables.)
  const p2 = new Array(8); const e8 = new Array(8); const s4 = new Array(4);
  const ep12 = new Array(12); const nxt12 = new Array(12);
  for (let mi = 0; mi < 10; mi++) {
    const m = P2_MOVES[mi];
    const mm = BASIC[(m / 3) | 0];
    const times = (m % 3) + 1;
    for (let c = 0; c < N_CP; c++) {
      indexToPerm(c, 8, p2);
      let cur = p2.slice();
      for (let k = 0; k < times; k++) {
        const nxt = new Array(8);
        for (let to = 0; to < 8; to++) nxt[to] = cur[mm.cp[to]];
        cur = nxt;
      }
      cpMove[mi * N_CP + c] = permToIndex(cur, 8);
    }
    for (let e = 0; e < N_EP; e++) {
      indexToPerm(e, 8, e8);
      for (let i = 0; i < 8; i++) ep12[i] = e8[i];
      for (let i = 8; i < 12; i++) ep12[i] = i;
      for (let k = 0; k < times; k++) {
        for (let to = 0; to < 12; to++) nxt12[to] = ep12[mm.ep[to]];
        for (let to = 0; to < 12; to++) ep12[to] = nxt12[to];
      }
      epMove[mi * N_EP + e] = permToIndex(ep12.slice(0, 8), 8);
    }
    for (let s = 0; s < N_SLICE16; s++) {
      indexToPerm(s, 4, s4);
      for (let i = 0; i < 8; i++) ep12[i] = i;
      for (let i = 0; i < 4; i++) ep12[8 + i] = s4[i] + 8;
      for (let k = 0; k < times; k++) {
        for (let to = 0; to < 12; to++) nxt12[to] = ep12[mm.ep[to]];
        for (let to = 0; to < 12; to++) ep12[to] = nxt12[to];
      }
      sl16Move[mi * N_SLICE16 + s] = permToIndex(ep12.slice(8, 12).map((x) => x - 8), 4);
    }
  }
  return { twistMove, flipMove, sliceMove, cpMove, epMove, sl16Move };
}

function buildPrune(moveTable: Uint16Array | Uint8Array, n: number, nMoves: number, start = 0): Int8Array {
  const prune = new Int8Array(n).fill(-1);
  prune[start] = 0;
  const queue = new Int32Array(n);
  let head = 0, tail = 1;
  queue[0] = start;
  while (head < tail) {
    const c = queue[head++];
    const d = prune[c];
    for (let m = 0; m < nMoves; m++) {
      const nc = moveTable[m * n + c];
      if (prune[nc] < 0) { prune[nc] = d + 1; queue[tail++] = nc; }
    }
  }
  return prune;
}

// Breadth-first search over a COMBINED coordinate (a * nB + b): the
// combined table is a strictly stronger heuristic than either projection
// alone, which is what makes the phase-1 and phase-2 searches affordable.
// Built at run time (the entry carries code, not precomputed tables).
function buildCombinedPrune(moveA: Uint16Array | Uint8Array, nA: number, moveB: Uint16Array | Uint8Array, nB: number, nMoves: number, start = 0): Int8Array {
  const N = nA * nB;
  const prune = new Int8Array(N).fill(-1);
  prune[start] = 0;
  const queue = new Int32Array(N);
  let head = 0, tail = 1;
  queue[0] = start;
  while (head < tail) {
    const c = queue[head++];
    const d = prune[c];
    const a = (c / nB) | 0, b = c % nB;
    for (let m = 0; m < nMoves; m++) {
      const nc = moveA[m * nA + a] * nB + moveB[m * nB + b];
      if (prune[nc] < 0) { prune[nc] = d + 1; queue[tail++] = nc; }
    }
  }
  return prune;
}

// Move-order pruning: after a move on face f, the next move's face g is
// allowed unless g == f, or g is the opposite face of f and g < f (the
// canonical order U-then-D, R-then-L, F-then-B; opposite moves commute, so
// one order covers both). This is the same order the scramble generator
// uses, so no optimal solution is lost.
const OPP = [3, 4, 5, 0, 1, 2];
const NEXT_MOVES: number[][] = [];
for (let m = 0; m < 18; m++) {
  const f = (m / 3) | 0;
  const list: number[] = [];
  for (let g = 0; g < 18; g++) {
    const gf = (g / 3) | 0;
    if (gf === f) continue;
    if (OPP[gf] === f && gf < f) continue;
    list.push(g);
  }
  NEXT_MOVES.push(list);
}
const NEXT_MOVES2: number[][] = [];
for (let mi = 0; mi < 10; mi++) {
  const m = P2_MOVES[mi];
  const f = (m / 3) | 0;
  const list: number[] = [];
  for (let gj = 0; gj < 10; gj++) {
    const g = P2_MOVES[gj];
    const gf = (g / 3) | 0;
    if (gf === f) continue;
    if (OPP[gf] === f && gf < f) continue;
    list.push(gj);
  }
  NEXT_MOVES2.push(list);
}

// ---------------------------------------------------------------- search

export interface Tables {
  twistMove: Uint16Array; flipMove: Uint16Array; sliceMove: Uint16Array;
  cpMove: Uint16Array; epMove: Uint16Array; sl16Move: Uint8Array;
  twistPrune: Int8Array; flipPrune: Int8Array; slicePrune: Int8Array;
  cpPrune: Int8Array; epPrune: Int8Array; sl16Prune: Int8Array;
  // Combined pruning tables (stronger heuristics), built at run time by
  // breadth-first search in initTables; never null.
  twistFlipPrune: Int8Array;
  cpSlicePrune: Int8Array;
  epSlicePrune: Int8Array;
  twistSlicePrune: Int8Array;
  flipSlicePrune: Int8Array;
}

export function initTables(): Tables {
  const t = buildMoveTables();
  // Combined pruning tables, built at run time by breadth-first search (the
  // entry carries code, not precomputed tables — the competition caps the
  // repository at 1 MiB). Same parameters as rubiks-work/gen-tables.mjs:
  // phase-1 pairs over 18 moves, phase-2 pairs over the 10 G1 moves, and
  // the slice pairs start at the solved slice coordinate 494.
  const twistFlipPrune = buildCombinedPrune(t.twistMove, N_TWIST, t.flipMove, N_FLIP, 18);
  const cpSlicePrune = buildCombinedPrune(t.cpMove, N_CP, t.sl16Move, N_SLICE16, 10);
  const epSlicePrune = buildCombinedPrune(t.epMove, N_EP, t.sl16Move, N_SLICE16, 10);
  const twistSlicePrune = buildCombinedPrune(t.twistMove, N_TWIST, t.sliceMove, N_SLICE, 18, 494);
  const flipSlicePrune = buildCombinedPrune(t.flipMove, N_FLIP, t.sliceMove, N_SLICE, 18, 494);
  return {
    ...t,
    twistPrune: buildPrune(t.twistMove, N_TWIST, 18),
    flipPrune: buildPrune(t.flipMove, N_FLIP, 18),
    // The solved slice coordinate is 494 (the slice edges in slots
    // 8,9,10,11), not 0: the breadth-first search must start there, or the
    // table measures distance to a state where the middle edges sit in the
    // U layer and phase 1 aims at the wrong subgroup.
    slicePrune: buildPrune(t.sliceMove, N_SLICE, 18, 494),
    cpPrune: buildPrune(t.cpMove, N_CP, 10),
    epPrune: buildPrune(t.epMove, N_EP, 10),
    sl16Prune: buildPrune(t.sl16Move, N_SLICE16, 10),
    twistFlipPrune,
    cpSlicePrune,
    epSlicePrune,
    twistSlicePrune,
    flipSlicePrune,
  };
}

class Budget {
  nodes = 0;
  limit: number;
  constructor(limit: number) { this.limit = limit; }
  tick(): boolean { return ++this.nodes <= this.limit; }
}

export interface SolveResult {
  moves: number[]; // 18-move numbers
  nodes: number;
  found: boolean;
  p1Tried: number;
  p2Calls: number;
  p2Found: number;
}

// Simplify a move list: merge adjacent same-face moves (powers add mod 4)
// and same-face moves separated only by a move on the opposite face (they
// commute, so they can be brought together and merged).
export function simplify(moves: number[]): number[] {
  const pow = (m: number) => (m % 3) + 1; // quarter turns clockwise
  const mk = (face: number, p: number) => face * 3 + (p === 1 ? 0 : p === 2 ? 1 : 2);
  let list = moves.slice();
  let changed = true;
  while (changed) {
    changed = false;
    // adjacent same face
    for (let i = 0; i + 1 < list.length; i++) {
      if (((list[i] / 3) | 0) === ((list[i + 1] / 3) | 0)) {
        const p = (pow(list[i]) + pow(list[i + 1])) % 4;
        if (p === 0) list.splice(i, 2);
        else list.splice(i, 2, mk((list[i] / 3) | 0, p));
        changed = true;
        break;
      }
    }
    if (changed) continue;
    // same face with only an opposite-face move between
    for (let i = 0; i + 2 < list.length; i++) {
      const fa = (list[i] / 3) | 0, fb = (list[i + 1] / 3) | 0, fc = (list[i + 2] / 3) | 0;
      if (fa === fc && OPP[fb] === fa) {
        const p = (pow(list[i]) + pow(list[i + 2])) % 4;
        if (p === 0) list.splice(i, 3, list[i + 1]);
        else list.splice(i, 3, list[i + 1], mk(fa, p));
        changed = true;
        break;
      }
    }
  }
  return list;
}

export function solveCube(facelets: string, tables: Tables, nodeLimit: number, maxPhase1Depth = 12): SolveResult {
  const cube = parseFacelets(facelets);
  if (!cube) return { moves: [], nodes: 0, found: false, p1Tried: 0, p2Calls: 0, p2Found: 0 };
  const budget = new Budget(nodeLimit);
  const { twistMove, flipMove, sliceMove, cpMove, epMove, sl16Move } = tables;
  const { twistFlipPrune, cpSlicePrune, epSlicePrune, twistSlicePrune, flipSlicePrune } = tables;
  // Heuristics: the combined tables when present (strictly stronger), else
  // the maxima of the separate tables. Phase 1 takes the max of the three
  // pairwise tables (twist-flip, twist-slice, flip-slice).
  const h1 = (tw: number, fl: number, sl: number) => twistFlipPrune && twistSlicePrune && flipSlicePrune
    ? Math.max(twistFlipPrune[tw * 2048 + fl], twistSlicePrune[tw * 495 + sl], flipSlicePrune[fl * 495 + sl])
    : Math.max(twistPrune[tw], flipPrune[fl], slicePrune[sl]);
  const h2f = (cp: number, ep: number, sl: number) => cpSlicePrune && epSlicePrune
    ? Math.max(cpSlicePrune[cp * 24 + sl], epSlicePrune[ep * 24 + sl])
    : Math.max(cpPrune[cp], epPrune[ep], sl16Prune[sl]);
  const { twistPrune, flipPrune, slicePrune, cpPrune, epPrune, sl16Prune } = tables;

  const initTwist = twistOf(cube.co);
  const initFlip = flipOf(cube.eo);
  const initSlice = sliceOf(cube.ep);

  let best: number[] | null = null;
  let bestLen = 23; // accept totals up to 22 first (the baseline's cap)
  let aborted = false;
  let p1Tried = 0;
  let p2Calls = 0;
  let p2Found = 0;

  // Phase-2 IDA*: shortest solution for a G1 state (cp, ep, sl16) within
  // maxDepth, or null. Phase-2 moves are the ten G1 turns.
  const p2Path = new Array(20);
  function dfs2(cp: number, ep: number, sl: number, depth: number, maxDepth: number, lastMi: number): number {
    if (!budget.tick()) { aborted = true; return -1; }
    const h = h2f(cp, ep, sl);
    if (h === 0) return depth;
    if (depth + h > maxDepth) return -1;
    const nexts = lastMi < 0 ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] : NEXT_MOVES2[lastMi];
    for (const mi of nexts) {
      p2Path[depth] = mi;
      const r = dfs2(cpMove[mi * N_CP + cp], epMove[mi * N_EP + ep], sl16Move[mi * N_SLICE16 + sl], depth + 1, maxDepth, mi);
      if (r >= 0) return r;
      if (aborted) return -1;
    }
    return -1;
  }
  function searchPhase2(cp: number, ep: number, sl: number, maxDepth: number): number[] | null {
    const h0 = h2f(cp, ep, sl);
    for (let lim = h0; lim <= maxDepth; lim++) {
      const r = dfs2(cp, ep, sl, 0, lim, -1);
      if (r >= 0) return p2Path.slice(0, r).map((mi) => P2_MOVES[mi]);
      if (aborted) return null;
    }
    return null;
  }

  // Phase-1 DFS for one depth limit: enumerates G1 states at exactly that
  // depth and tries phase 2 on each.
  const p1Path = new Array(13);
  function dfs1(tw: number, fl: number, sl: number, depth: number, maxDepth: number, lastM: number) {
    if (!budget.tick()) { aborted = true; return; }
    const h = h1(tw, fl, sl);
    if (h === 0) {
      if (depth === maxDepth && depth > 0) tryPhase2(depth);
      return;
    }
    if (depth + h > maxDepth) return;
    const nexts = lastM < 0 ? [...Array(18).keys()] : NEXT_MOVES[lastM];
    for (const m of nexts) {
      p1Path[depth] = m;
      dfs1(twistMove[m * N_TWIST + tw], flipMove[m * N_FLIP + fl], sliceMove[m * N_SLICE + sl], depth + 1, maxDepth, m);
      if (aborted) return;
    }
  }

  function tryPhase2(d1: number) {
    p1Tried++;
    // Coordinates of the cube after the phase-1 moves.
    const cp = cube.cp.slice(); const co = cube.co.slice();
    const ep = cube.ep.slice(); const eo = cube.eo.slice();
    for (let i = 0; i < d1; i++) applyMove(cp, co, ep, eo, p1Path[i]);
    const cpIdx = permToIndex(cp, 8);
    const epIdx = permToIndex(ep.slice(0, 8), 8);
    const slIdx = permToIndex(ep.slice(8, 12).map((e) => e - 8), 4);
    const h2 = h2f(cpIdx, epIdx, slIdx);
    if (d1 + h2 >= bestLen) return; // cannot beat the current best
    const maxD2 = Math.min(18, bestLen - d1 - 1);
    if (maxD2 < h2) return;
    p2Calls++;
    const p2 = searchPhase2(cpIdx, epIdx, slIdx, maxD2);
    if (p2 === null) return;
    p2Found++;
    const total = d1 + p2.length;
    if (total < bestLen) {
      bestLen = total;
      best = simplify([...p1Path.slice(0, d1), ...p2]);
      bestLen = best.length; // simplification can only shorten
    }
  }

  // The cube may already be in G1 (a pure U/D scramble has twist, flip and
  // slice all solved): try phase 2 with no phase-1 moves first, since the
  // deepening loop below only tries G1 states at depth >= 1.
  if (initTwist === 0 && initFlip === 0 && initSlice === 494) tryPhase2(0);

  // Iterative deepening on phase 1: short phase-1 solutions first.
  for (let d = 1; d <= maxPhase1Depth; d++) {
    dfs1(initTwist, initFlip, initSlice, 0, d, -1);
    if (aborted) break;
  }
  return { moves: best ?? [], nodes: budget.nodes, found: best !== null, p1Tried, p2Calls, p2Found };
}
