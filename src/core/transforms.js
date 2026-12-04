// Layer 1: Strictly isolated Classic vs. Alpha Fault Thermal Vein transforms + fast bitmask MRV solver.
// Imports strictly from Layer 0 (core/houses.js, core/prng.js). Zero upward/circular imports; inline.mjs safe.
// CD-WF3-09: NEVER apply Classic band/stack/transpose shuffles to Thermal Vein boards.
// Thermal Vein uses strictly the 2-automorphism M_alpha stabilizer {identity, 180-deg} x 9! relabeling.

import {
  CELL_BOX,
  CELL_COL,
  CELL_COUNT,
  CELL_ROW,
  IS_VEIN_CELL,
  isVeinMode,
  rotate180,
} from './houses.js';
import { createRng } from './prng.js';

const ALL_MASK = 0x1ff;
const D_BIT = new Uint16Array(10);
for (let d = 1; d <= 9; d++) D_BIT[d] = 1 << (d - 1);

const POP9 = new Uint8Array(512);
const LSB9 = new Uint8Array(512);
for (let m = 1; m < 512; m++) {
  POP9[m] = POP9[m >> 1] + (m & 1);
  let b = 0;
  while (((m >> b) & 1) === 0) b++;
  LSB9[m] = b + 1;
}

function asRng(rngOrSeed) {
  if (rngOrSeed && typeof rngOrSeed.nextInt === 'function') return rngOrSeed;
  if (typeof rngOrSeed === 'function') {
    return {
      next: rngOrSeed,
      nextInt(max) {
        const n = Math.floor(max);
        return n <= 1 ? 0 : Math.floor(rngOrSeed() * n);
      },
    };
  }
  return createRng(rngOrSeed === undefined ? 1 : rngOrSeed);
}

function makeShuffled(arr, rng) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = rng.nextInt(i + 1);
    const t = out[i];
    out[i] = out[j];
    out[j] = t;
  }
  return out;
}

// Full Classic Sudoku symmetry group: transpose x bands x within-band rows x stacks x within-stack cols x 9! digits.
export function transformClassicDetailed(gridInput, rngOrSeed) {
  const rng = asRng(rngOrSeed);
  const transposed = rng.nextInt(2) === 1;
  const bandOrder = makeShuffled([0, 1, 2], rng);
  const stackOrder = makeShuffled([0, 1, 2], rng);
  const rowMap = new Uint8Array(9);
  const colMap = new Uint8Array(9);

  for (let b = 0; b < 3; b++) {
    const innerR = makeShuffled([0, 1, 2], rng);
    const dstBand = bandOrder[b] * 3;
    for (let i = 0; i < 3; i++) rowMap[b * 3 + i] = dstBand + innerR[i];
  }
  for (let s = 0; s < 3; s++) {
    const innerC = makeShuffled([0, 1, 2], rng);
    const dstStack = stackOrder[s] * 3;
    for (let i = 0; i < 3; i++) colMap[s * 3 + i] = dstStack + innerC[i];
  }

  const permDigits = makeShuffled([1, 2, 3, 4, 5, 6, 7, 8, 9], rng);
  const digitMap = new Uint8Array(10);
  for (let d = 1; d <= 9; d++) digitMap[d] = permDigits[d - 1];

  const out = new Uint8Array(CELL_COUNT);
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      const v = gridInput[r * 9 + c] | 0;
      if (v === 0) continue;
      const nr = rowMap[r];
      const nc = colMap[c];
      const dst = transposed ? (nc * 9 + nr) : (nr * 9 + nc);
      out[dst] = digitMap[v];
    }
  }
  return { grid: out, digitMap, transposed, rotated180: false };
}

export function transformClassic(gridInput, rngOrSeed) {
  return transformClassicDetailed(gridInput, rngOrSeed).grid;
}

// Strict 2-automorphism M_alpha stabilizer: {identity, 180-deg rotation} x 9! digit relabeling.
// Preserves exact M_alpha cell coordinates & 4 symmetric Row/Col bridges (r1, r7, c1, c7).
export function transformAlphaVeinDetailed(gridInput, rngOrSeed) {
  const rng = asRng(rngOrSeed);
  const rotated180 = rng.nextInt(2) === 1;
  const permDigits = makeShuffled([1, 2, 3, 4, 5, 6, 7, 8, 9], rng);
  const digitMap = new Uint8Array(10);
  for (let d = 1; d <= 9; d++) digitMap[d] = permDigits[d - 1];

  const out = new Uint8Array(CELL_COUNT);
  for (let i = 0; i < CELL_COUNT; i++) {
    const v = gridInput[i] | 0;
    if (v === 0) continue;
    const dst = rotated180 ? rotate180(i) : i;
    out[dst] = digitMap[v];
  }
  return { grid: out, digitMap, transposed: false, rotated180 };
}

export function transformAlphaVein(gridInput, rngOrSeed) {
  return transformAlphaVeinDetailed(gridInput, rngOrSeed).grid;
}

// Strict mode-isolated dispatch (never runs Classic shuffles on Thermal Vein).
export function transformSeed(gridInput, mode, rngOrSeed) {
  return isVeinMode(mode)
    ? transformAlphaVein(gridInput, rngOrSeed)
    : transformClassic(gridInput, rngOrSeed);
}

// Pre-allocated scratch buffers for synchronous < 0.2 ms MRV backtracking solver (zero runtime solution storage).
const mvrGrid = new Uint8Array(CELL_COUNT);
const mvrRow = new Uint16Array(9);
const mvrCol = new Uint16Array(9);
const mvrBox = new Uint16Array(9);
const mvrEmpty = new Uint8Array(CELL_COUNT);
const mvrFirstSol = new Uint8Array(CELL_COUNT);

function runMvrSearch(gridInput, mode, limit) {
  const vein = isVeinMode(mode);
  mvrRow.fill(0);
  mvrCol.fill(0);
  mvrBox.fill(0);
  let veinMask = 0;
  let emptyCount = 0;

  for (let i = 0; i < CELL_COUNT; i++) {
    const v = gridInput[i] | 0;
    mvrGrid[i] = v;
    if (v === 0) {
      mvrEmpty[emptyCount++] = i;
      continue;
    }
    if (v < 1 || v > 9) return 0;
    const bit = D_BIT[v];
    const r = CELL_ROW[i];
    const c = CELL_COL[i];
    const b = CELL_BOX[i];
    if ((mvrRow[r] & bit) || (mvrCol[c] & bit) || (mvrBox[b] & bit)) return 0;
    if (vein && IS_VEIN_CELL[i] === 1) {
      if (veinMask & bit) return 0;
      veinMask |= bit;
    }
    mvrRow[r] |= bit;
    mvrCol[c] |= bit;
    mvrBox[b] |= bit;
  }

  let solutions = 0;

  function dfs(depth) {
    if (depth === emptyCount) {
      if (solutions === 0) mvrFirstSol.set(mvrGrid);
      solutions++;
      return;
    }

    // MRV selection: pick remaining empty cell with fewest legal candidates
    let bestPos = depth;
    let bestMask = 0;
    let bestCount = 10;
    for (let i = depth; i < emptyCount; i++) {
      const idx = mvrEmpty[i];
      let used = mvrRow[CELL_ROW[idx]] | mvrCol[CELL_COL[idx]] | mvrBox[CELL_BOX[idx]];
      if (vein && IS_VEIN_CELL[idx] === 1) used |= veinMask;
      const avail = ALL_MASK & ~used;
      if (avail === 0) return;
      const cnt = POP9[avail];
      if (cnt < bestCount) {
        bestCount = cnt;
        bestMask = avail;
        bestPos = i;
        if (cnt === 1) break;
      }
    }

    const cell = mvrEmpty[bestPos];
    mvrEmpty[bestPos] = mvrEmpty[depth];
    mvrEmpty[depth] = cell;

    const r = CELL_ROW[cell];
    const c = CELL_COL[cell];
    const b = CELL_BOX[cell];
    const isV = vein && IS_VEIN_CELL[cell] === 1;

    let rem = bestMask;
    while (rem !== 0) {
      const d = LSB9[rem];
      const bit = D_BIT[d];
      rem &= ~bit;

      mvrGrid[cell] = d;
      mvrRow[r] |= bit;
      mvrCol[c] |= bit;
      mvrBox[b] |= bit;
      if (isV) veinMask |= bit;

      dfs(depth + 1);

      mvrGrid[cell] = 0;
      mvrRow[r] &= ~bit;
      mvrCol[c] &= ~bit;
      mvrBox[b] &= ~bit;
      if (isV) veinMask &= ~bit;

      if (solutions >= limit) break;
    }

    mvrEmpty[depth] = mvrEmpty[bestPos];
    mvrEmpty[bestPos] = cell;
  }

  dfs(0);
  return solutions;
}

// Synchronously solve a Classic or Thermal Vein board via bitmask MRV (returns Uint8Array(81) or null).
export function solveMvr(gridInput, mode = 'classic') {
  const n = runMvrSearch(gridInput, mode, 1);
  return n >= 1 ? Uint8Array.from(mvrFirstSol) : null;
}

// Count solutions up to `limit` (default 2) via bitmask MRV.
export function countSolutionsMvr(gridInput, mode = 'classic', limit = 2) {
  return runMvrSearch(gridInput, mode, limit);
}
