#!/usr/bin/env node
// Build-time puzzle harvester, packer, and CI verifier for Central Avenue Sudoku (hsg-sudoku).
// Implements:
//   - Knuth Algorithm X / Dancing Links (DLX) exact-cover solver (324 Classic / 333 Thermal Vein cols)
//   - Constructive M_alpha-bridge carving + stall-to-Hard/Expert escalation
//   - Canonical minlex deduplication (exact 2-automorphism Vein; branch-and-bound Classic)
//   - 270-bit Base-1000 triplet packing (45 URL-safe Base64 chars/seed -> 22.54 KB for 513 seeds)
//   - CLI modes:
//       node tools/verify-puzzles.mjs --benchmark [N]   (empirical N-trial carving benchmark, default 100)
//       node tools/verify-puzzles.mjs --harvest         (harvest, verify, and pack 513 seeds into src/data/seeds-packed.js)
//       node tools/verify-puzzles.mjs --m4              (M4-TOOLBOX-SWEET-SPOT: 12+ showcase puzzles & 500-date Daily sweep)
//       node tools/verify-puzzles.mjs                   (full CI verification gate on src/data/seeds-packed.js)

import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

import {
  CELL_BOX,
  CELL_COL,
  CELL_COUNT,
  CELL_ROW,
  IS_VEIN_CELL,
  M_ALPHA_BRIDGES,
  M_ALPHA_CELLS_SORTED,
  M_ALPHA_CENTER_CELL,
  cellIndex,
  isVeinMode,
  rotate180,
} from '../src/core/houses.js';
import { createRng } from '../src/core/prng.js';
import {
  ALL_DIGITS_MASK,
  DIGIT_BIT,
  POPCOUNT,
  applyHintStep,
  derivedValidMask,
  getSmartHint,
} from '../src/core/human-solver.js';
import { solveHuman } from './human-solver-batch.mjs';
import {
  countSolutionsMvr,
  solveMvr,
  transformAlphaVein,
  transformClassic,
  transformSeed,
} from '../src/core/transforms.js';
import {
  addDaysToDateKey,
  computeDailyStreak,
  diffDateKeysUtc,
  resolveDailyEdition,
} from '../src/core/daily.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PACKED_PATH = path.join(ROOT, 'src', 'data', 'seeds-packed.js');

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const B64_VAL = new Int8Array(128).fill(-1);
for (let i = 0; i < 64; i++) B64_VAL[B64.charCodeAt(i)] = i;

export function encodeSeed270(grid) {
  let out = '';
  for (let g = 0; g < 9; g++) {
    const base = g * 9;
    const t0 = grid[base] * 100 + grid[base + 1] * 10 + grid[base + 2];
    const t1 = grid[base + 3] * 100 + grid[base + 4] * 10 + grid[base + 5];
    const t2 = grid[base + 6] * 100 + grid[base + 7] * 10 + grid[base + 8];
    const w = (t0 << 20) | (t1 << 10) | t2;
    out += B64[(w >>> 24) & 63]
      + B64[(w >>> 18) & 63]
      + B64[(w >>> 12) & 63]
      + B64[(w >>> 6) & 63]
      + B64[w & 63];
  }
  return out;
}

export function decodeSeed270(str, out = null) {
  if (str.length !== 45) throw new Error(`Expected 45-char packed seed, got ${str.length}`);
  const grid = out || new Uint8Array(CELL_COUNT);
  for (let g = 0; g < 9; g++) {
    const s = g * 5;
    const w = (B64_VAL[str.charCodeAt(s)] << 24)
      | (B64_VAL[str.charCodeAt(s + 1)] << 18)
      | (B64_VAL[str.charCodeAt(s + 2)] << 12)
      | (B64_VAL[str.charCodeAt(s + 3)] << 6)
      | B64_VAL[str.charCodeAt(s + 4)];
    const t0 = (w >>> 20) & 0x3ff;
    const t1 = (w >>> 10) & 0x3ff;
    const t2 = w & 0x3ff;
    const base = g * 9;
    grid[base] = (t0 / 100) | 0;
    grid[base + 1] = ((t0 / 10) | 0) % 10;
    grid[base + 2] = t0 % 10;
    grid[base + 3] = (t1 / 100) | 0;
    grid[base + 4] = ((t1 / 10) | 0) % 10;
    grid[base + 5] = t1 % 10;
    grid[base + 6] = (t2 / 100) | 0;
    grid[base + 7] = ((t2 / 10) | 0) % 10;
    grid[base + 8] = t2 % 10;
  }
  return grid;
}

// ============================================================================
// Knuth Algorithm X / Dancing Links (DLX) Exact-Cover Solver (324 / 333 cols)
// ============================================================================

const DLX_MAX_NODES = 4200;
const dlxL = new Int32Array(DLX_MAX_NODES);
const dlxR = new Int32Array(DLX_MAX_NODES);
const dlxU = new Int32Array(DLX_MAX_NODES);
const dlxD = new Int32Array(DLX_MAX_NODES);
const dlxC = new Int32Array(DLX_MAX_NODES);
const dlxS = new Int32Array(340);
const dlxRowCell = new Int16Array(DLX_MAX_NODES);
const dlxRowDigit = new Int8Array(DLX_MAX_NODES);
const dlxSolStack = new Int32Array(CELL_COUNT);

function dlxCover(c) {
  dlxR[dlxL[c]] = dlxR[c];
  dlxL[dlxR[c]] = dlxL[c];
  for (let i = dlxD[c]; i !== c; i = dlxD[i]) {
    for (let j = dlxR[i]; j !== i; j = dlxR[j]) {
      dlxU[dlxD[j]] = dlxU[j];
      dlxD[dlxU[j]] = dlxD[j];
      dlxS[dlxC[j]]--;
    }
  }
}

function dlxUncover(c) {
  for (let i = dlxU[c]; i !== c; i = dlxU[i]) {
    for (let j = dlxL[i]; j !== i; j = dlxL[j]) {
      dlxS[dlxC[j]]++;
      dlxU[dlxD[j]] = j;
      dlxD[dlxU[j]] = j;
    }
  }
  dlxR[dlxL[c]] = c;
  dlxL[dlxR[c]] = c;
}

export function countSolutionsDlx(gridInput, mode = 'classic', limit = 2) {
  const vein = isVeinMode(mode);
  const numCols = vein ? 333 : 324;

  // Validate initial clues for conflicts via fast bitmasks
  const rowU = new Uint16Array(9);
  const colU = new Uint16Array(9);
  const boxU = new Uint16Array(9);
  let veinU = 0;

  for (let i = 0; i < CELL_COUNT; i++) {
    const v = gridInput[i] | 0;
    if (v === 0) continue;
    if (v < 1 || v > 9) return { count: 0, solution: null };
    const bit = DIGIT_BIT[v];
    const r = CELL_ROW[i];
    const c = CELL_COL[i];
    const b = CELL_BOX[i];
    if ((rowU[r] & bit) || (colU[c] & bit) || (boxU[b] & bit)) return { count: 0, solution: null };
    if (vein && IS_VEIN_CELL[i] === 1) {
      if (veinU & bit) return { count: 0, solution: null };
      veinU |= bit;
    }
    rowU[r] |= bit;
    colU[c] |= bit;
    boxU[b] |= bit;
  }

  // Initialize header row 0..numCols
  for (let i = 0; i <= numCols; i++) {
    dlxL[i] = i - 1;
    dlxR[i] = i + 1;
    dlxU[i] = i;
    dlxD[i] = i;
    dlxC[i] = i;
    dlxS[i] = 0;
  }
  dlxL[0] = numCols;
  dlxR[numCols] = 0;

  let nextNode = numCols + 1;
  const colsTmp = new Int32Array(5);

  const addRow = (cell, digit) => {
    const r = CELL_ROW[cell];
    const c = CELL_COL[cell];
    const b = CELL_BOX[cell];
    const d0 = digit - 1;
    colsTmp[0] = 1 + cell;
    colsTmp[1] = 1 + 81 + r * 9 + d0;
    colsTmp[2] = 1 + 162 + c * 9 + d0;
    colsTmp[3] = 1 + 243 + b * 9 + d0;
    let nCols = 4;
    if (vein && IS_VEIN_CELL[cell] === 1) {
      colsTmp[4] = 1 + 324 + d0;
      nCols = 5;
    }
    const first = nextNode;
    for (let k = 0; k < nCols; k++) {
      const col = colsTmp[k];
      const idx = nextNode++;
      dlxC[idx] = col;
      dlxRowCell[idx] = cell;
      dlxRowDigit[idx] = digit;
      dlxU[idx] = dlxU[col];
      dlxD[idx] = col;
      dlxD[dlxU[col]] = idx;
      dlxU[col] = idx;
      dlxS[col]++;
      dlxL[idx] = k === 0 ? first + nCols - 1 : idx - 1;
      dlxR[idx] = k === nCols - 1 ? first : idx + 1;
    }
  };

  for (let cell = 0; cell < CELL_COUNT; cell++) {
    const v = gridInput[cell] | 0;
    if (v !== 0) {
      addRow(cell, v);
      continue;
    }
    const r = CELL_ROW[cell];
    const c = CELL_COL[cell];
    const b = CELL_BOX[cell];
    let used = rowU[r] | colU[c] | boxU[b];
    if (vein && IS_VEIN_CELL[cell] === 1) used |= veinU;
    const avail = ALL_DIGITS_MASK & ~used;
    if (avail === 0) return { count: 0, solution: null };
    for (let d = 1; d <= 9; d++) {
      if (avail & DIGIT_BIT[d]) addRow(cell, d);
    }
  }

  let count = 0;
  let solution = null;

  function search(depth) {
    if (dlxR[0] === 0) {
      count++;
      if (count === 1) {
        solution = new Uint8Array(CELL_COUNT);
        for (let k = 0; k < depth; k++) {
          const n = dlxSolStack[k];
          solution[dlxRowCell[n]] = dlxRowDigit[n];
        }
      }
      return;
    }

    // Choose column with minimum size S (MRV)
    let bestCol = dlxR[0];
    let bestS = dlxS[bestCol];
    for (let c = dlxR[bestCol]; c !== 0; c = dlxR[c]) {
      const sc = dlxS[c];
      if (sc < bestS) {
        bestS = sc;
        bestCol = c;
        if (sc <= 1) break;
      }
    }
    if (bestS === 0) return;

    dlxCover(bestCol);
    for (let r = dlxD[bestCol]; r !== bestCol; r = dlxD[r]) {
      dlxSolStack[depth] = r;
      for (let j = dlxR[r]; j !== r; j = dlxR[j]) dlxCover(dlxC[j]);
      search(depth + 1);
      for (let j = dlxL[r]; j !== r; j = dlxL[j]) dlxUncover(dlxC[j]);
      if (count >= limit) break;
    }
    dlxUncover(bestCol);
  }

  search(0);
  return { count, solution };
}

// ============================================================================
// Canonical Minlex Deduplication (Exact Vein 2-Aut & Branch-and-Bound Classic)
// ============================================================================

function relabelFirstAppearance(grid) {
  const map = new Uint8Array(10);
  let next = 1;
  let out = '';
  for (let i = 0; i < CELL_COUNT; i++) {
    const v = grid[i];
    if (v === 0) { out += '0'; continue; }
    let m = map[v];
    if (m === 0) { m = next++; map[v] = m; }
    out += String(m);
  }
  return out;
}

const PERM3 = [
  [0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0],
];

// Compute canonical minlex key over all 2*9!*band*row*stack*col symmetries for Classic
// or exact {id, rotate180} x 9! for Thermal Vein.
export function canonicalMinlex(gridInput, mode = 'classic') {
  if (isVeinMode(mode)) {
    const a = relabelFirstAppearance(gridInput);
    const rot = new Uint8Array(CELL_COUNT);
    for (let i = 0; i < CELL_COUNT; i++) rot[rotate180(i)] = gridInput[i];
    const b = relabelFirstAppearance(rot);
    return a < b ? a : b;
  }

  // Classic exact minlex via branch-and-bound on row-major first-appearance lexicographical order.
  // For each orientation (normal & transpose), try every choice of top row r0 (9 choices),
  // minimize the top row's 3-stack x 3-col ordering via greedy canonical col mapping, then
  // branch over remaining band/row permutations.
  let best = null;
  const transposed = new Uint8Array(CELL_COUNT);
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) transposed[c * 9 + r] = gridInput[r * 9 + c];
  }

  const orientations = [gridInput, transposed];
  const rowBuf = new Uint8Array(9);
  const mapArr = new Uint8Array(10);

  for (let oi = 0; oi < 2; oi++) {
    const g = orientations[oi];
    // Pre-rank rows by clue count (ascending -> minimal 0s first means FEWEST clues in row 0? Wait: '0' < '1',
    // so MORE 0s at the start of row 0 produces lexicographically SMALLER strings!)
    let maxZerosInRow = -1;
    for (let r = 0; r < 9; r++) {
      let z = 0;
      for (let c = 0; c < 9; c++) if (g[r * 9 + c] === 0) z++;
      if (z > maxZerosInRow) maxZerosInRow = z;
    }

    for (let r0 = 0; r0 < 9; r0++) {
      let z = 0;
      for (let c = 0; c < 9; c++) if (g[r0 * 9 + c] === 0) z++;
      if (z < maxZerosInRow) continue; // Exact pruning: any row with fewer 0s cannot beat a row with more 0s in row 0!

      const b0 = (r0 / 3) | 0;
      const otherBands = [0, 1, 2].filter((b) => b !== b0);
      const otherInB0 = [b0 * 3, b0 * 3 + 1, b0 * 3 + 2].filter((r) => r !== r0);

      // Compute minimal row-0 column orderings across all 6 stack perms x 6^3 col perms (1296 total, pruned on stack bits)
      const stackZeros = [0, 0, 0];
      for (let s = 0; s < 3; s++) {
        for (let k = 0; k < 3; k++) if (g[r0 * 9 + s * 3 + k] === 0) stackZeros[s]++;
      }
      // Best stack order puts stacks with most zeros first; collect all tied optimal stack orders
      let bestRow0Score = -1;
      const bestColOrders = [];
      for (let sp = 0; sp < 6; sp++) {
        const sOrd = PERM3[sp];
        const score = stackZeros[sOrd[0]] * 16 + stackZeros[sOrd[1]] * 4 + stackZeros[sOrd[2]];
        if (score < bestRow0Score) continue;
        // Within each stack, put zeros first (canonical minimal row-0 mask)
        const sCols = [[], [], []];
        for (let si = 0; si < 3; si++) {
          const s = sOrd[si];
          const zs = [];
          const nzs = [];
          for (let k = 0; k < 3; k++) {
            const col = s * 3 + k;
            if (g[r0 * 9 + col] === 0) zs.push(col);
            else nzs.push(col);
          }
          // Generate permutations preserving zeros-before-nonzeros (at most 6 per stack, usually 1-2!)
          const permsOf = (arr) => {
            if (arr.length <= 1) return [arr];
            if (arr.length === 2) return [[arr[0], arr[1]], [arr[1], arr[0]]];
            return PERM3.map((p) => [arr[p[0]], arr[p[1]], arr[p[2]]]);
          };
          for (const zp of permsOf(zs)) {
            for (const np of permsOf(nzs)) {
              sCols[si].push([...zp, ...np]);
            }
          }
        }
        if (score > bestRow0Score) {
          bestRow0Score = score;
          bestColOrders.length = 0;
        }
        for (const c0 of sCols[0]) {
          for (const c1 of sCols[1]) {
            for (const c2 of sCols[2]) {
              bestColOrders.push([...c0, ...c1, ...c2]);
            }
          }
        }
      }

      // Evaluate row orders for each minimal col order with early row-by-row lexicographical pruning
      const b0Pairs = [[otherInB0[0], otherInB0[1]], [otherInB0[1], otherInB0[0]]];
      const bandPairs = [[otherBands[0], otherBands[1]], [otherBands[1], otherBands[0]]];

      for (let ci = 0; ci < bestColOrders.length; ci++) {
        const cols = bestColOrders[ci];
        // Build row 0 digits & initial digit map
        mapArr.fill(0);
        let nextD0 = 1;
        let s0 = '';
        for (let k = 0; k < 9; k++) {
          const v = g[r0 * 9 + cols[k]];
          if (v === 0) s0 += '0';
          else {
            let m = mapArr[v];
            if (m === 0) { m = nextD0++; mapArr[v] = m; }
            s0 += String(m);
          }
        }
        if (best !== null && s0 > best.slice(0, 9)) continue;

        for (let bp0 = 0; bp0 < 2; bp0++) {
          const r1 = b0Pairs[bp0][0];
          const r2 = b0Pairs[bp0][1];
          const map1 = Uint8Array.from(mapArr);
          let nextD1 = nextD0;
          let s012 = s0;
          for (const rr of [r1, r2]) {
            for (let k = 0; k < 9; k++) {
              const v = g[rr * 9 + cols[k]];
              if (v === 0) s012 += '0';
              else {
                let m = map1[v];
                if (m === 0) { m = nextD1++; map1[v] = m; }
                s012 += String(m);
              }
            }
          }
          if (best !== null && s012 > best.slice(0, 27)) continue;

          for (let bpi = 0; bpi < 2; bpi++) {
            const bandA = bandPairs[bpi][0];
            const bandB = bandPairs[bpi][1];
            for (let pa = 0; pa < 6; pa++) {
              const mapA = Uint8Array.from(map1);
              let nextDA = nextD1;
              let sA = s012;
              for (let ri = 0; ri < 3; ri++) {
                const rr = bandA * 3 + PERM3[pa][ri];
                for (let k = 0; k < 9; k++) {
                  const v = g[rr * 9 + cols[k]];
                  if (v === 0) sA += '0';
                  else {
                    let m = mapA[v];
                    if (m === 0) { m = nextDA++; mapA[v] = m; }
                    sA += String(m);
                  }
                }
              }
              if (best !== null && sA > best.slice(0, 54)) continue;

              for (let pb = 0; pb < 6; pb++) {
                const mapB = Uint8Array.from(mapA);
                let nextDB = nextDA;
                let full = sA;
                for (let ri = 0; ri < 3; ri++) {
                  const rr = bandB * 3 + PERM3[pb][ri];
                  for (let k = 0; k < 9; k++) {
                    const v = g[rr * 9 + cols[k]];
                    if (v === 0) full += '0';
                    else {
                      let m = mapB[v];
                      if (m === 0) { m = nextDB++; mapB[v] = m; }
                      full += String(m);
                    }
                  }
                }
                if (best === null || full < best) best = full;
              }
            }
          }
        }
      }
    }
  }
  void rowBuf;
  return best;
}

// ============================================================================
// Solved Grid Generation & Constructive M_alpha-Bridge Carving
// ============================================================================

const BRIDGE_LINE_CELLS = (() => {
  const s = new Set(M_ALPHA_CELLS_SORTED);
  for (const br of M_ALPHA_BRIDGES) {
    for (let k = 0; k < 9; k++) {
      const idx = br.kind === 'row' ? cellIndex(br.unitIndex, k) : cellIndex(k, br.unitIndex);
      s.add(idx);
    }
  }
  return Array.from(s);
})();

const BRIDGE_LINE_SET = new Set(BRIDGE_LINE_CELLS);

// Strictly non-bridge M_alpha cells: (3,6)=33, (4,4)=40, (5,2)=47 (disjoint from r1, r7, c1, c7 bridges).
const NON_BRIDGE_VEIN_CELLS = Object.freeze([cellIndex(3, 6), cellIndex(4, 4), cellIndex(5, 2)]);

// Generate a complete random solved 9x9 grid (Classic or 10-house Thermal Vein M_alpha).
function generateSolvedGrid(mode, rng) {
  const vein = isVeinMode(mode);
  const grid = new Uint8Array(CELL_COUNT);
  const rowU = new Uint16Array(9);
  const colU = new Uint16Array(9);
  const boxU = new Uint16Array(9);
  let veinU = 0;

  if (vein) {
    // Seed all 9 M_alpha cells with a random permutation of 1..9 (0 conflicts since |Vein ∩ Box|=1)
    const digits = rng.shuffled([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    for (let k = 0; k < 9; k++) {
      const idx = M_ALPHA_CELLS_SORTED[k];
      const d = digits[k];
      const bit = DIGIT_BIT[d];
      grid[idx] = d;
      rowU[CELL_ROW[idx]] |= bit;
      colU[CELL_COL[idx]] |= bit;
      boxU[CELL_BOX[idx]] |= bit;
      veinU |= bit;
    }
  } else {
    // Seed 3 disjoint diagonal boxes (Boxes 0, 4, 8)
    for (const b of [0, 4, 8]) {
      const digits = rng.shuffled([1, 2, 3, 4, 5, 6, 7, 8, 9]);
      const br = ((b / 3) | 0) * 3;
      const bc = (b % 3) * 3;
      let p = 0;
      for (let dr = 0; dr < 3; dr++) {
        for (let dc = 0; dc < 3; dc++) {
          const idx = cellIndex(br + dr, bc + dc);
          const d = digits[p++];
          const bit = DIGIT_BIT[d];
          grid[idx] = d;
          rowU[CELL_ROW[idx]] |= bit;
          colU[CELL_COL[idx]] |= bit;
          boxU[b] |= bit;
        }
      }
    }
  }

  const empties = [];
  for (let i = 0; i < CELL_COUNT; i++) if (grid[i] === 0) empties.push(i);
  const dOrder = rng.shuffled([1, 2, 3, 4, 5, 6, 7, 8, 9]);

  function fill(depth) {
    if (depth === empties.length) return true;
    let bestPos = depth;
    let bestMask = 0;
    let bestCnt = 10;
    for (let i = depth; i < empties.length; i++) {
      const idx = empties[i];
      let used = rowU[CELL_ROW[idx]] | colU[CELL_COL[idx]] | boxU[CELL_BOX[idx]];
      if (vein && IS_VEIN_CELL[idx] === 1) used |= veinU;
      const avail = ALL_DIGITS_MASK & ~used;
      if (avail === 0) return false;
      const cnt = POPCOUNT[avail];
      if (cnt < bestCnt) {
        bestCnt = cnt;
        bestMask = avail;
        bestPos = i;
        if (cnt === 1) break;
      }
    }
    const cell = empties[bestPos];
    empties[bestPos] = empties[depth];
    empties[depth] = cell;
    const r = CELL_ROW[cell];
    const c = CELL_COL[cell];
    const b = CELL_BOX[cell];
    const isV = vein && IS_VEIN_CELL[cell] === 1;
    const offset = rng.nextInt(9);
    for (let k = 0; k < 9; k++) {
      const d = dOrder[(k + offset) % 9];
      const bit = DIGIT_BIT[d];
      if (!(bestMask & bit)) continue;
      grid[cell] = d;
      rowU[r] |= bit;
      colU[c] |= bit;
      boxU[b] |= bit;
      if (isV) veinU |= bit;
      if (fill(depth + 1)) return true;
      grid[cell] = 0;
      rowU[r] &= ~bit;
      colU[c] &= ~bit;
      boxU[b] &= ~bit;
      if (isV) veinU &= ~bit;
    }
    empties[depth] = empties[bestPos];
    empties[bestPos] = cell;
    return false;
  }

  fill(0);
  return grid;
}

// Find an alternating 4-cell Classic swap rectangle in solved grid S that touches M_alpha
// in an odd count (1 or 3 corners) so removing those 4 clues immediately breaks Classic uniqueness
// while M_alpha preserves 10-house uniqueness!
function findVeinDeadlyRect(sol, rng) {
  const vCells = rng.shuffled(M_ALPHA_CELLS_SORTED);
  for (const c1 of vCells) {
    const r1 = CELL_ROW[c1];
    const col1 = CELL_COL[c1];
    const a = sol[c1];
    for (let col2 = 0; col2 < 9; col2++) {
      if (col2 === col1) continue;
      const c2 = r1 * 9 + col2;
      const b = sol[c2];
      // Find r2 where sol[r2, col1] === b and sol[r2, col2] === a
      for (let r2 = 0; r2 < 9; r2++) {
        if (r2 === r1) continue;
        const c3 = r2 * 9 + col1;
        const c4 = r2 * 9 + col2;
        if (sol[c3] === b && sol[c4] === a) {
          const inVein = IS_VEIN_CELL[c1] + IS_VEIN_CELL[c2] + IS_VEIN_CELL[c3] + IS_VEIN_CELL[c4];
          if (inVein === 1 || inVein === 3) return [c1, c2, c3, c4];
        }
      }
    }
  }
  return null;
}

// Trim trivial post-crux singles (> 22) and lift Turn-1 singles while strictly preserving
// maxTier, True Vein Necessity (classic >= 2 && vein === 1), and tier-scaled Vein minimums.
function trimPostCruxAndPace(gridInput, sol, mode, baseRes, rng) {
  const vein = isVeinMode(mode);
  const targetTier = baseRes.maxTier;
  if (targetTier < 2) return { grid: gridInput, res: baseRes };
  const minT1 = targetTier === 2 ? 3 : 2;
  const minVeinTier = targetTier === 4 ? 3 : 2;
  const maxGivens = targetTier === 2 ? 40 : (targetTier === 3 ? 38 : 37);

  let curRes = baseRes;
  if (curRes.postCruxSingles <= 20 && curRes.turn1Singles >= minT1 && (!vein || (curRes.veinSteps >= 2 && curRes.maxVeinTier >= minVeinTier))) {
    return { grid: gridInput, res: curRes };
  }

  const g = Uint8Array.from(gridInput);
  const empties = [];
  for (let i = 0; i < CELL_COUNT; i++) {
    if (g[i] === 0 && (!vein || !IS_VEIN_CELL[i])) empties.push(i);
  }
  const order = rng.shuffled(empties);

  for (let k = 0; k < order.length; k++) {
    if (curRes.givenCount >= maxGivens) break;
    const needPc = curRes.postCruxSingles > 20;
    const needT1 = curRes.turn1Singles < minT1;
    if (!needPc && !needT1) break;

    const idx = order[k];
    g[idx] = sol[idx];
    if (vein && countSolutionsMvr(g, 'classic', 2) < 2) {
      g[idx] = 0;
      continue;
    }
    const nxt = solveHuman(g, mode);
    const keepVein = !vein || (nxt.veinSteps >= 2 && nxt.maxVeinTier >= minVeinTier);
    if (
      nxt.solved &&
      nxt.maxTier === targetTier &&
      keepVein &&
      ((needPc && nxt.postCruxSingles < curRes.postCruxSingles) ||
        (needT1 && nxt.turn1Singles > curRes.turn1Singles && nxt.postCruxSingles <= Math.max(22, curRes.postCruxSingles)))
    ) {
      curRes = nxt;
    } else {
      g[idx] = 0;
    }
  }
  return { grid: g, res: curRes };
}

// Constructive carving of a minimal puzzle (Classic or M_alpha-bridge-first Thermal Vein).
// Optionally returns intermediate / escalated boards when a minimal puzzle stalls above T4!
function carveTrial(mode, rng, opts = {}) {
  const vein = isVeinMode(mode);
  const sol = generateSolvedGrid(mode, rng);
  const grid = Uint8Array.from(sol);
  let givens = CELL_COUNT;

  const order = [];
  const used = new Uint8Array(CELL_COUNT);

  if (vein) {
    // 1. Constructive M_alpha deadly rectangle first (forces classicSolutions >= 2 cleanly)
    const rect = findVeinDeadlyRect(sol, rng);
    if (rect) {
      for (const idx of rect) {
        if (!used[idx]) { order.push(idx); used[idx] = 1; }
      }
    }
    // 2. Remaining M_alpha cells
    for (const idx of rng.shuffled(M_ALPHA_CELLS_SORTED)) {
      if (!used[idx]) { order.push(idx); used[idx] = 1; }
    }
    // 3. Bridge lines (r1, r7, c1, c7) to maximize Vein<->Line & Vein-Bridged Wing yield
    const bridgeOnly = BRIDGE_LINE_CELLS.filter((idx) => !used[idx]);
    for (const idx of rng.shuffled(bridgeOnly)) {
      order.push(idx);
      used[idx] = 1;
    }
    // 4. Remaining outer cells
    const rest = [];
    for (let i = 0; i < CELL_COUNT; i++) if (!used[i]) rest.push(i);
    for (const idx of rng.shuffled(rest)) order.push(idx);
  } else {
    const all = [];
    for (let i = 0; i < CELL_COUNT; i++) all.push(i);
    for (const idx of rng.shuffled(all)) order.push(idx);
  }

  // Carve down to a minimal unique puzzle (optionally pausing at targetClues for Easy/Medium variety)
  const minClues = opts.minClues || 17;
  for (let i = 0; i < order.length && givens > minClues; i++) {
    const idx = order[i];
    const saved = grid[idx];
    grid[idx] = 0;
    if (countSolutionsMvr(grid, mode, 2) === 1) {
      givens--;
    } else {
      grid[idx] = saved;
    }
  }

  // Fast < 0.1 ms filter for True Vein Necessity BEFORE invoking human-solver
  if (vein && countSolutionsMvr(grid, 'classic', 2) < 2) {
    return { sol, minimal: grid, classicFiltered: true, candidates: [] };
  }

  const candidates = [];
  const wanted = opts.wantedTiers || null; // optional Set of tier numbers {1,2,3,4}
  const pushPaced = (gBuf, res, source) => {
    if (wanted && !wanted.has(res.maxTier)) return;
    if (res.maxTier >= 2 && opts.pacePostCrux !== false) {
      const paced = trimPostCruxAndPace(gBuf, sol, mode, res, rng);
      candidates.push({ grid: paced.grid, res: paced.res, source });
    } else {
      candidates.push({ grid: Uint8Array.from(gBuf), res, source });
    }
  };
  const baseRes = solveHuman(grid, mode);
  if (baseRes.solved) {
    pushPaced(grid, baseRes, 'minimal');
  } else if (opts.escalateStalled !== false) {
    // Stall-to-Hard/Expert escalation: add 1 strategic clue back to stalled minimal board!
    // In Vein mode, try non-M_alpha outer clues first so M_alpha stays sparse & classic >= 2 holds.
    const emptyOuter = [];
    const emptyBridge = [];
    const emptyVein = [];
    for (let i = 0; i < CELL_COUNT; i++) {
      if (grid[i] !== 0) continue;
      if (IS_VEIN_CELL[i]) emptyVein.push(i);
      else if (BRIDGE_LINE_SET.has(i)) emptyBridge.push(i);
      else emptyOuter.push(i);
    }
    const probeOrder = vein
      ? [...rng.shuffled(emptyOuter), ...rng.shuffled(emptyBridge), ...rng.shuffled(emptyVein)]
      : rng.shuffled([...emptyOuter, ...emptyBridge, ...emptyVein]);

    const maxTries = opts.maxEscalateTries || 18;
    const seenTiers = new Set();
    for (let k = 0; k < Math.min(maxTries, probeOrder.length); k++) {
      const idx = probeOrder[k];
      grid[idx] = sol[idx];
      if (!vein || countSolutionsMvr(grid, 'classic', 2) >= 2) {
        const res1 = solveHuman(grid, mode);
        if (res1.solved && !seenTiers.has(`${res1.maxTier}:${res1.maxVeinTier}`)) {
          seenTiers.add(`${res1.maxTier}:${res1.maxVeinTier}`);
          pushPaced(grid, res1, 'escalate1');
        }
      }
      grid[idx] = 0;
    }

    // If still no T3/T4 hit and deep escalation requested, try 2-clue escalation on 8 pairs
    if (opts.deepEscalate && !candidates.some((c) => c.res.maxTier >= 3)) {
      const lim = Math.min(8, probeOrder.length);
      for (let a = 0; a < lim; a++) {
        const ia = probeOrder[a];
        grid[ia] = sol[ia];
        for (let b = a + 1; b < lim; b++) {
          const ib = probeOrder[b];
          grid[ib] = sol[ib];
          if (!vein || countSolutionsMvr(grid, 'classic', 2) >= 2) {
            const res2 = solveHuman(grid, mode);
            if (res2.solved && res2.maxTier >= 3 && !seenTiers.has(`${res2.maxTier}:${res2.maxVeinTier}`)) {
              seenTiers.add(`${res2.maxTier}:${res2.maxVeinTier}`);
              pushPaced(grid, res2, 'escalate2');
            }
          }
          grid[ib] = 0;
        }
        grid[ia] = 0;
      }
    }
  }

  return { sol, minimal: grid, classicFiltered: false, candidates };
}

// ============================================================================
// Tier Acceptance Rules & Section 2.5 Bounded Relaxation Ladder
// ============================================================================

const TIER_MAP = { easy: 1, medium: 2, hard: 3, expert: 4 };

function matchesTierContract(res, mode, tierName, ladderStep = 0) {
  if (!res || !res.solved) return false;
  const vein = isVeinMode(mode);
  const tierNum = TIER_MAP[tierName];
  if (res.maxTier !== tierNum) return false;

  // Turn-1 singles minimums (wf-1/CONTRACT.md Section 2; ladder step 2 relaxes Expert Vein only)
  const minT1 = tierNum === 1 ? 4 : (tierNum === 2 ? 3 : 2);
  if (tierNum === 4 && vein && ladderStep >= 2) {
    // Ladder step 2 relaxes >= 1 Turn-1 Single strictly on Expert Thermal Vein
  } else if (res.turn1Singles < minT1) {
    return false;
  }

  // Anti-slog post-crux cap (<= 22 hard; ladder step 1 relaxes Expert to <= 26)
  const maxPostCrux = (tierNum === 4 && ladderStep >= 1) ? 26 : 22;
  if (tierNum >= 2 && res.postCruxSingles > maxPostCrux) return false;

  // Thermal Vein mandatory Vein step & tier-scaled Vein minimums (NEVER relaxed!)
  if (vein) {
    if (tierNum === 1 && res.veinSteps < 1) return false;
    if (tierNum === 2 && (res.veinSteps < 2 || res.maxVeinTier < 2)) return false;
    if (tierNum === 3 && (res.veinSteps < 2 || res.maxVeinTier < 2)) return false;
    if (tierNum === 4 && (res.veinSteps < 2 || res.maxVeinTier < 3)) return false;
  }

  return true;
}

// Check full zero-note Stage-3 Hint convergence (0 -> 81/81 with zero repeated identical hints).
export function verifyZeroNoteHintConvergence(gridInput, mode, expectedMaxTier, expectedSolution) {
  const grid = Uint8Array.from(gridInput);
  const manualNotes = new Uint16Array(CELL_COUNT);
  const hintElim = new Uint16Array(CELL_COUNT);
  const seenKeys = new Set();
  const hintLatencies = [];
  let steps = 0;

  while (steps < 400) {
    let empties = 0;
    for (let i = 0; i < CELL_COUNT; i++) if (grid[i] === 0) empties++;
    if (empties === 0) break;

    const t0 = performance.now();
    const hint = getSmartHint({ grid, manualNotes, hintEliminatedMask: hintElim, mode });
    hintLatencies.push(performance.now() - t0);

    if (hint.stage0Kind !== 'ok') {
      return { ok: false, reason: `Stage-0 ${hint.stage0Kind} at step ${steps}: ${hint.summary}`, steps, hintLatencies };
    }
    if (hint.tier > expectedMaxTier) {
      return { ok: false, reason: `Hint tier ${hint.tier} exceeded seed tier ${expectedMaxTier} (${hint.technique})`, steps, hintLatencies };
    }

    const sig = hint.kind === 'placement'
      ? `P:${hint.technique}:${hint.placements.map((p) => `${p.cell}=${p.digit}`).join(',')}`
      : `E:${hint.technique}:${hint.eliminations.map((e) => `${e.cell}-${e.mask}`).join(',')}`;
    if (seenKeys.has(sig)) {
      return { ok: false, reason: `Repeated identical hint loop at step ${steps}: ${sig}`, steps, hintLatencies };
    }
    seenKeys.add(sig);

    // Verify targeted 2-4 proof notes bound on eliminations (never an 81-cell dump)
    if (hint.kind === 'elimination' && hint.stage3.seedProofNotes.length > 4) {
      return { ok: false, reason: `seedProofNotes exceeded 4 (${hint.stage3.seedProofNotes.length})`, steps, hintLatencies };
    }

    const delta = applyHintStep({ grid, manualNotes, hintEliminatedMask: hintElim, hint, pureNewsprint: false });
    if (!delta.applied) {
      return { ok: false, reason: `applyHintStep made no progress at step ${steps} (${sig})`, steps, hintLatencies };
    }
    steps++;
  }

  for (let i = 0; i < CELL_COUNT; i++) {
    if (grid[i] !== expectedSolution[i]) {
      return { ok: false, reason: `Solution mismatch at cell ${i}: got ${grid[i]} expected ${expectedSolution[i]}`, steps, hintLatencies };
    }
  }
  return { ok: true, steps, hintLatencies };
}

// ============================================================================
// Curated Seed #513: Rung-4 Intro Easy M_alpha ("Alpha Fault Primer")
// (4,4) empty & immediate Turn-1 Thermal Vein Single, classic>=2 && vein===1.
// ============================================================================

function harvestIntroAlphaSeed(rng) {
  for (let attempt = 0; attempt < 2000; attempt++) {
    const sol = generateSolvedGrid('vein', rng);
    const grid = Uint8Array.from(sol);
    // Keep 8 of 9 M_alpha cells as givens, leaving center hub (4,4)=40 empty!
    grid[M_ALPHA_CENTER_CELL] = 0;

    // Also try removing a classic swap rectangle touching (4,4) first (excluding other M_alpha cells)
    const r0 = 4;
    const c0 = 4;
    const a = sol[M_ALPHA_CENTER_CELL];
    let rect = null;
    for (let c2 = 0; c2 < 9 && !rect; c2++) {
      if (c2 === c0 || IS_VEIN_CELL[r0 * 9 + c2]) continue;
      const b = sol[r0 * 9 + c2];
      for (let r2 = 0; r2 < 9; r2++) {
        if (r2 === r0 || IS_VEIN_CELL[r2 * 9 + c0] || IS_VEIN_CELL[r2 * 9 + c2]) continue;
        if (sol[r2 * 9 + c0] === b && sol[r2 * 9 + c2] === a) {
          rect = [r0 * 9 + c2, r2 * 9 + c0, r2 * 9 + c2];
          break;
        }
      }
    }
    if (!rect) continue;
    for (const idx of rect) grid[idx] = 0;

    // Carve remaining non-M_alpha cells down to ~36-40 givens (friendly Easy intro!)
    const nonVein = [];
    for (let i = 0; i < CELL_COUNT; i++) {
      if (!IS_VEIN_CELL[i] && grid[i] !== 0) nonVein.push(i);
    }
    let givens = CELL_COUNT - 4;
    const targetGivens = 36 + rng.nextInt(5);
    for (const idx of rng.shuffled(nonVein)) {
      if (givens <= targetGivens) break;
      const saved = grid[idx];
      grid[idx] = 0;
      if (countSolutionsMvr(grid, 'vein', 2) === 1) givens--;
      else grid[idx] = saved;
    }

    // Verify (4,4) is NOT a Classic Naked Single, IS a Vein Full House, and True Vein Necessity holds!
    if (POPCOUNT[derivedValidMask(grid, M_ALPHA_CENTER_CELL, 'classic')] < 2) continue;
    if (POPCOUNT[derivedValidMask(grid, M_ALPHA_CENTER_CELL, 'vein')] !== 1) continue;
    const dlxC = countSolutionsDlx(grid, 'classic', 2);
    if (dlxC.count < 2) continue;
    const dlxV = countSolutionsDlx(grid, 'vein', 2);
    if (dlxV.count !== 1) continue;

    const res = solveHuman(grid, 'vein');
    if (!res.solved || res.maxTier !== 1 || res.veinSteps < 1 || res.turn1Singles < 4) continue;

    const conv = verifyZeroNoteHintConvergence(grid, 'vein', 1, dlxV.solution);
    if (!conv.ok) continue;

    return { grid, res, solution: dlxV.solution };
  }
  throw new Error('Failed to harvest Seed #513 Alpha Fault Primer');
}

// ============================================================================
// Mode 1: --benchmark [N] (Wave-1 First Gate Empirical Yield Calibration)
// ============================================================================

function runBenchmark(trials = 100) {
  console.log(`=== Wave-1 Constructive-Carving Benchmark (${trials} trials/mode) ===`);
  const rng = createRng('hsg-sudoku|w1-b02|benchmark-100');

  for (const mode of ['classic', 'vein']) {
    const t0 = performance.now();
    let classicFiltered = 0;
    let minimalSolved = 0;
    let minimalStalled = 0;
    const tierHits = { easy: 0, medium: 0, hard: 0, expert: 0 };
    const tierStrict = { easy: 0, medium: 0, hard: 0, expert: 0 };
    const tierLadder1 = { expert: 0 };
    const tierLadder2 = { expert: 0 };
    const postCruxList = [];
    const maxVeinTiers = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 };

    for (let i = 0; i < trials; i++) {
      const tr = carveTrial(mode, rng, { escalateStalled: true, maxEscalateTries: 18, deepEscalate: true });
      if (tr.classicFiltered) { classicFiltered++; continue; }
      if (tr.candidates.some((c) => c.source === 'minimal')) minimalSolved++;
      else minimalStalled++;

      for (const cand of tr.candidates) {
        const r = cand.res;
        const tName = ['', 'easy', 'medium', 'hard', 'expert'][r.maxTier];
        if (!tName) continue;
        tierHits[tName]++;
        maxVeinTiers[r.maxVeinTier] = (maxVeinTiers[r.maxVeinTier] || 0) + 1;
        if (r.maxTier >= 2) postCruxList.push(r.postCruxSingles);
        if (matchesTierContract(r, mode, tName, 0)) tierStrict[tName]++;
        if (tName === 'expert' && matchesTierContract(r, mode, 'expert', 1)) tierLadder1.expert++;
        if (tName === 'expert' && matchesTierContract(r, mode, 'expert', 2)) tierLadder2.expert++;
      }
    }

    const ms = performance.now() - t0;
    postCruxList.sort((a, b) => a - b);
    const p50 = postCruxList.length ? postCruxList[(postCruxList.length * 0.5) | 0] : 0;
    const p90 = postCruxList.length ? postCruxList[(postCruxList.length * 0.9) | 0] : 0;
    const maxPc = postCruxList.length ? postCruxList[postCruxList.length - 1] : 0;

    console.log(
      `[${mode.toUpperCase()}] ${trials} trials in ${ms.toFixed(0)} ms (${(ms / trials).toFixed(2)} ms/trial)`
      + ` | classicFiltered=${classicFiltered} minimalSolved=${minimalSolved} minimalStalled=${minimalStalled}`,
    );
    console.log(`  raw tier hits:    ${JSON.stringify(tierHits)}`);
    console.log(`  contract strict:  ${JSON.stringify(tierStrict)}`);
    if (mode === 'vein') {
      console.log(`  maxVeinTier dist: ${JSON.stringify(maxVeinTiers)}`);
      console.log(`  expert ladder:    step0=${tierStrict.expert} step1(pc<=26)=${tierLadder1.expert} step2(noT1)=${tierLadder2.expert}`);
    } else {
      console.log(`  expert ladder:    step0=${tierStrict.expert} step1(pc<=26)=${tierLadder1.expert}`);
    }
    console.log(`  postCruxSingles:  p50=${p50} p90=${p90} max=${maxPc} (n=${postCruxList.length})`);
  }
}

// ============================================================================
// Mode 2: --harvest (Harvest, Verify & Pack 513 Seeds into src/data/seeds-packed.js)
// ============================================================================

function checkTenPermInvariance(grid, mode, baseRes, rng) {
  for (let p = 0; p < 10; p++) {
    const perm = transformSeed(grid, mode, rng);
    if (isVeinMode(mode)) {
      // Assert M_alpha cell coordinates preserved under 180-deg / identity
      let origClues = 0;
      let permClues = 0;
      for (const vc of M_ALPHA_CELLS_SORTED) {
        if (grid[vc] !== 0) origClues++;
        if (perm[vc] !== 0) permClues++;
      }
      if (origClues !== permClues) return false;
    }
    const r = solveHuman(perm, mode);
    if (
      r.solved !== baseRes.solved ||
      r.maxTier !== baseRes.maxTier ||
      r.maxVeinTier !== baseRes.maxVeinTier ||
      r.veinSteps !== baseRes.veinSteps ||
      r.turn1Singles !== baseRes.turn1Singles ||
      r.postCruxSingles !== baseRes.postCruxSingles
    ) {
      return false;
    }
  }
  return true;
}

export function canonicalSolutionKey(sol, mode = 'classic') {
  if (isVeinMode(mode)) {
    return canonicalMinlex(sol, 'vein');
  }
  return relabelFirstAppearance(sol);
}

export function gridHamming(a, b) {
  let diff = 0;
  for (let i = 0; i < CELL_COUNT; i++) {
    if (a[i] !== b[i]) diff++;
  }
  return diff;
}

function minPairwiseHamming(grid, bucketGrids, mode) {
  let minD = CELL_COUNT;
  const vein = isVeinMode(mode);
  let rot = null;
  if (vein) {
    rot = new Uint8Array(CELL_COUNT);
    for (let i = 0; i < CELL_COUNT; i++) rot[rotate180(i)] = grid[i];
  }
  for (let k = 0; k < bucketGrids.length; k++) {
    const other = bucketGrids[k];
    const d1 = gridHamming(grid, other);
    if (d1 < minD) minD = d1;
    if (vein) {
      const d2 = gridHamming(rot, other);
      if (d2 < minD) minD = d2;
    }
  }
  return minD;
}

const MIN_BUCKET_HAMMING = 6; // Enforce zero pairs with Hamming diff <= 5 within any bucket

function tryAcceptSeed(grid, mode, tierName, res, dedup, bucketGrids, rng, ladderStep) {
  if (!matchesTierContract(res, mode, tierName, ladderStep)) return null;

  const key = canonicalMinlex(grid, mode);
  if (dedup.seenMinlex.has(key)) return null;

  // Reject near-duplicate clue patterns (Hamming diff <= 5) within the same bucket
  if (bucketGrids && minPairwiseHamming(grid, bucketGrids, mode) < MIN_BUCKET_HAMMING) return null;

  // Independent DLX exact-cover uniqueness & True Vein Necessity proof
  const dlxMain = countSolutionsDlx(grid, mode, 2);
  if (dlxMain.count !== 1) return null;

  // Enforce at most 1 harvested seed per underlying canonical solved grid across the entire bank (W6-S6-08)
  const modeSolKey = canonicalSolutionKey(dlxMain.solution, mode);
  const globalSolKey = relabelFirstAppearance(dlxMain.solution);
  if (dedup.seenModeSolutions.has(modeSolKey) || dedup.seenGlobalSolutions.has(globalSolKey)) return null;

  if (isVeinMode(mode)) {
    const dlxClassic = countSolutionsDlx(grid, 'classic', 2);
    if (dlxClassic.count < 2) return null;
  }

  // Zero-note Stage-3 Hint convergence (0 -> 81/81, zero repeated hints)
  const conv = verifyZeroNoteHintConvergence(grid, mode, TIER_MAP[tierName], dlxMain.solution);
  if (!conv.ok) return null;

  // 10-permutation invariance check
  if (!checkTenPermInvariance(grid, mode, res, rng)) return null;

  dedup.seenMinlex.add(key);
  dedup.seenModeSolutions.add(modeSolKey);
  dedup.seenGlobalSolutions.add(globalSolKey);
  if (bucketGrids) bucketGrids.push(Uint8Array.from(grid));
  return encodeSeed270(grid);
}

// Add clues back to a higher-tier minimal puzzle to harvest at most ONE clean Easy or Medium seed per solved grid.
function tryRelaxCluesForLowerTiers(sol, minimal, mode, buckets, bucketGridsByTier, targetPerTier, dedup, rng, ladderStep) {
  const vein = isVeinMode(mode);
  const needEasy = buckets.easy.length < targetPerTier;
  const needMed = buckets.medium.length < targetPerTier;
  if (!needEasy && !needMed) return false;

  const grid = Uint8Array.from(minimal);
  const empties = [];
  for (let i = 0; i < CELL_COUNT; i++) {
    if (grid[i] === 0 && (!vein || (!IS_VEIN_CELL[i] && !BRIDGE_LINE_SET.has(i)))) empties.push(i);
  }
  const bridgeEmpties = [];
  if (vein) {
    for (let i = 0; i < CELL_COUNT; i++) {
      if (grid[i] === 0 && !IS_VEIN_CELL[i] && BRIDGE_LINE_SET.has(i)) bridgeEmpties.push(i);
    }
  }
  // W6-S3-04: On 50-75% (~66%) of vein.medium seeds, allow restoring 1-2 strictly non-bridge M_alpha givens
  // ((3,6)=33, (4,4)=40, (5,2)=47) while protecting the 4 symmetric bridge lines (r1, r7, c1, c7).
  const wantNonBridgeVein = vein && needMed && (buckets.medium.length % 3 !== 0);
  const targetNonBridge = wantNonBridgeVein ? (1 + (buckets.medium.length & 1)) : 0;
  if (targetNonBridge > 0) {
    let restoredVein = 0;
    for (const vc of rng.shuffled(NON_BRIDGE_VEIN_CELLS)) {
      if (restoredVein >= targetNonBridge) break;
      if (grid[vc] !== 0) { restoredVein++; continue; }
      grid[vc] = sol[vc];
      if (countSolutionsMvr(grid, 'classic', 2) >= 2) {
        restoredVein++;
      } else {
        grid[vc] = 0;
      }
    }
  }
  // Keep bridge M_alpha cells and bridge lines sparse while adding outer clues so Medium Vein keeps Vein<->Line Locked Candidates!
  const addOrder = [...rng.shuffled(empties), ...rng.shuffled(bridgeEmpties)];

  for (let step = 0; step < Math.min(22, addOrder.length); step++) {
    const idx = addOrder[step];
    grid[idx] = sol[idx];
    if (vein && countSolutionsMvr(grid, 'classic', 2) < 2) {
      grid[idx] = 0;
      continue;
    }
    const res = solveHuman(grid, mode);
    if (!res.solved) continue;
    if (res.maxTier === 2 && buckets.medium.length < targetPerTier) {
      if (!vein || (res.veinSteps >= 2 && res.maxVeinTier >= 2 && res.turn1Singles >= 3)) {
        const paced = trimPostCruxAndPace(grid, sol, mode, res, rng);
        if (wantNonBridgeVein) {
          let curV = 0;
          for (const vc of NON_BRIDGE_VEIN_CELLS) if (paced.grid[vc] !== 0) curV++;
          if (curV < targetNonBridge) {
            const g2 = Uint8Array.from(paced.grid);
            let r2 = paced.res;
            for (const vc of rng.shuffled(NON_BRIDGE_VEIN_CELLS)) {
              if (curV >= targetNonBridge) break;
              if (g2[vc] !== 0) continue;
              g2[vc] = sol[vc];
              if (countSolutionsMvr(g2, 'classic', 2) < 2) { g2[vc] = 0; continue; }
              const nxt = solveHuman(g2, mode);
              if (nxt.solved && nxt.maxTier === 2 && nxt.veinSteps >= 2 && nxt.maxVeinTier >= 2 && nxt.turn1Singles >= 3 && nxt.postCruxSingles <= 22) {
                r2 = nxt;
                curV++;
              } else {
                g2[vc] = 0;
              }
            }
            paced.grid = g2;
            paced.res = r2;
          }
        }
        const packed = tryAcceptSeed(paced.grid, mode, 'medium', paced.res, dedup, bucketGridsByTier.medium, rng, ladderStep);
        // W6-S6-08: strictly <= 1 seed per underlying solved grid — stop relaxing immediately on accept!
        if (packed) { buckets.medium.push(packed); return true; }
      }
    } else if (res.maxTier === 1 && buckets.easy.length < targetPerTier) {
      const packed = tryAcceptSeed(grid, mode, 'easy', res, dedup, bucketGridsByTier.easy, rng, ladderStep);
      if (packed) { buckets.easy.push(packed); return true; }
    }
  }
  return false;
}

function writePackedSeedsFile(banks, introPacked, ladderStep) {
  const counts = {
    classic: {
      easy: banks.classic.easy.length,
      medium: banks.classic.medium.length,
      hard: banks.classic.hard.length,
      expert: banks.classic.expert.length,
    },
    vein: {
      easy: banks.vein.easy.length,
      medium: banks.vein.medium.length,
      hard: banks.vein.hard.length,
      expert: banks.vein.expert.length,
    },
    intro: 1,
  };
  const totalSeeds = counts.classic.easy + counts.classic.medium + counts.classic.hard + counts.classic.expert
    + counts.vein.easy + counts.vein.medium + counts.vein.hard + counts.vein.expert + 1;

  const lines = [
    '// Layer 1: 270-bit Base-1000 triplet packed canonical seed bank (45 URL-safe Base64 chars/seed).',
    '// GENERATED by tools/verify-puzzles.mjs --harvest — verified DLX unique, True Vein Necessity,',
    '// 10-permutation solver invariant, minlex deduplicated, and 100% zero-note Stage-3 Hint convergent.',
    '// Zero stored solutions (decoded + transformed + MRV-solved synchronously in < 2.0 ms).',
    '',
    'const B64 = \'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_\';',
    'const B64_VAL = new Int8Array(128).fill(-1);',
    'for (let i = 0; i < 64; i++) B64_VAL[B64.charCodeAt(i)] = i;',
    '',
    'export const SEED_CHARS = 45;',
    'export const SEED_MODES = Object.freeze([\'classic\', \'vein\']);',
    'export const SEED_TIERS = Object.freeze([\'easy\', \'medium\', \'hard\', \'expert\']);',
    'export const INTRO_ALPHA_SEED_ID = \'intro-alpha-v1\';',
    '',
    `export const SEED_BANK_META = Object.freeze({`,
    `  version: 1,`,
    `  seedChars: 45,`,
    `  totalSeeds: ${totalSeeds},`,
    `  relaxationLadderStep: ${ladderStep},`,
    `  counts: Object.freeze({`,
    `    classic: Object.freeze(${JSON.stringify(counts.classic)}),`,
    `    vein: Object.freeze(${JSON.stringify(counts.vein)}),`,
    `    intro: 1,`,
    `  }),`,
    '});',
    '',
    'export const PACKED_BANKS = Object.freeze({',
    '  classic: Object.freeze({',
    `    easy: '${banks.classic.easy.join('')}',`,
    `    medium: '${banks.classic.medium.join('')}',`,
    `    hard: '${banks.classic.hard.join('')}',`,
    `    expert: '${banks.classic.expert.join('')}',`,
    '  }),',
    '  vein: Object.freeze({',
    `    easy: '${banks.vein.easy.join('')}',`,
    `    medium: '${banks.vein.medium.join('')}',`,
    `    hard: '${banks.vein.hard.join('')}',`,
    `    expert: '${banks.vein.expert.join('')}',`,
    '  }),',
    '});',
    '',
    `export const PACKED_INTRO_ALPHA = '${introPacked}';`,
    '',
    'export function encodeSeed(grid) {',
    '  let out = \'\';',
    '  for (let g = 0; g < 9; g++) {',
    '    const base = g * 9;',
    '    const t0 = grid[base] * 100 + grid[base + 1] * 10 + grid[base + 2];',
    '    const t1 = grid[base + 3] * 100 + grid[base + 4] * 10 + grid[base + 5];',
    '    const t2 = grid[base + 6] * 100 + grid[base + 7] * 10 + grid[base + 8];',
    '    const w = (t0 << 20) | (t1 << 10) | t2;',
    '    out += B64[(w >>> 24) & 63] + B64[(w >>> 18) & 63] + B64[(w >>> 12) & 63] + B64[(w >>> 6) & 63] + B64[w & 63];',
    '  }',
    '  return out;',
    '}',
    '',
    'export function decodeSeed(packed45, outGrid = null) {',
    '  if (typeof packed45 !== \'string\' || packed45.length !== 45) {',
    '    throw new Error(`Invalid packed seed length: ${packed45 ? packed45.length : 0}`);',
    '  }',
    '  const grid = outGrid || new Uint8Array(81);',
    '  for (let g = 0; g < 9; g++) {',
    '    const s = g * 5;',
    '    const w = (B64_VAL[packed45.charCodeAt(s)] << 24)',
    '      | (B64_VAL[packed45.charCodeAt(s + 1)] << 18)',
    '      | (B64_VAL[packed45.charCodeAt(s + 2)] << 12)',
    '      | (B64_VAL[packed45.charCodeAt(s + 3)] << 6)',
    '      | B64_VAL[packed45.charCodeAt(s + 4)];',
    '    const t0 = (w >>> 20) & 0x3ff;',
    '    const t1 = (w >>> 10) & 0x3ff;',
    '    const t2 = w & 0x3ff;',
    '    const base = g * 9;',
    '    grid[base] = (t0 / 100) | 0;',
    '    grid[base + 1] = ((t0 / 10) | 0) % 10;',
    '    grid[base + 2] = t0 % 10;',
    '    grid[base + 3] = (t1 / 100) | 0;',
    '    grid[base + 4] = ((t1 / 10) | 0) % 10;',
    '    grid[base + 5] = t1 % 10;',
    '    grid[base + 6] = (t2 / 100) | 0;',
    '    grid[base + 7] = ((t2 / 10) | 0) % 10;',
    '    grid[base + 8] = t2 % 10;',
    '  }',
    '  return grid;',
    '}',
    '',
    'function normalizeModeKey(mode) {',
    '  return (mode === \'vein\' || mode === \'thermal_vein\' || mode === true) ? \'vein\' : \'classic\';',
    '}',
    '',
    'export function getSeedCount(mode, tier) {',
    '  const bank = PACKED_BANKS[normalizeModeKey(mode)];',
    '  const raw = bank && bank[tier];',
    '  return raw ? (raw.length / 45) | 0 : 0;',
    '}',
    '',
    'export function getPackedSeedString(mode, tier, index) {',
    '  const bank = PACKED_BANKS[normalizeModeKey(mode)];',
    '  const raw = bank && bank[tier];',
    '  if (!raw) throw new Error(`Unknown seed bucket: ${mode}/${tier}`);',
    '  const count = (raw.length / 45) | 0;',
    '  const safeIdx = ((index % count) + count) % count;',
    '  return raw.slice(safeIdx * 45, (safeIdx + 1) * 45);',
    '}',
    '',
    'export function decodeBankSeed(mode, tier, index, outGrid = null) {',
    '  return decodeSeed(getPackedSeedString(mode, tier, index), outGrid);',
    '}',
    '',
    'export function decodeIntroAlphaSeed(outGrid = null) {',
    '  return decodeSeed(PACKED_INTRO_ALPHA, outGrid);',
    '}',
    '',
  ];

  fs.mkdirSync(path.dirname(PACKED_PATH), { recursive: true });
  fs.writeFileSync(PACKED_PATH, lines.join('\n'), 'utf8');
  return { totalSeeds, bytes: fs.statSync(PACKED_PATH).size, counts };
}

function runHarvest() {
  const tStart = performance.now();
  const targetPerTier = 64;
  const banks = {
    classic: { easy: [], medium: [], hard: [], expert: [] },
    vein: { easy: [], medium: [], hard: [], expert: [] },
  };
  const bankGrids = {
    classic: { easy: [], medium: [], hard: [], expert: [] },
    vein: { easy: [], medium: [], hard: [], expert: [] },
  };
  let ladderStep = 0;

  // Global & per-mode solved-grid deduplication ensures strictly <= 1 seed per underlying solved grid (513/513)
  const seenGlobalSolutions = new Set();

  // 1. Harvest Seed #513 ("Alpha Fault Primer") first
  const introRng = createRng('hsg-sudoku|w1-b02|intro-alpha-513');
  const intro = harvestIntroAlphaSeed(introRng);
  const introPacked = encodeSeed270(intro.grid);
  seenGlobalSolutions.add(relabelFirstAppearance(intro.solution));
  const veinDedup = {
    seenMinlex: new Set([canonicalMinlex(intro.grid, 'vein')]),
    seenModeSolutions: new Set([canonicalSolutionKey(intro.solution, 'vein')]),
    seenGlobalSolutions,
  };
  console.log(`[INTRO #513] Harvested Alpha Fault Primer: givens=${intro.res.givenCount} turn1=${intro.res.turn1Singles} veinSteps=${intro.res.veinSteps}`);

  // 2. Harvest Classic (4 tiers x 64)
  {
    const rng = createRng('hsg-sudoku|w1-b02|harvest-classic');
    const classicDedup = {
      seenMinlex: new Set(),
      seenModeSolutions: new Set(),
      seenGlobalSolutions,
    };
    const b = banks.classic;
    const bg = bankGrids.classic;
    let trials = 0;
    const maxTrials = 18000;
    while (
      trials < maxTrials &&
      (b.easy.length < targetPerTier || b.medium.length < targetPerTier ||
        b.hard.length < targetPerTier || b.expert.length < targetPerTier)
    ) {
      trials++;
      const wanted = new Set();
      if (b.easy.length < targetPerTier) wanted.add(1);
      if (b.medium.length < targetPerTier) wanted.add(2);
      if (b.hard.length < targetPerTier) wanted.add(3);
      if (b.expert.length < targetPerTier) wanted.add(4);
      const needExpertOnly = b.hard.length >= targetPerTier && b.expert.length < targetPerTier;
      const tr = carveTrial('classic', rng, {
        wantedTiers: wanted,
        escalateStalled: b.hard.length < targetPerTier || b.expert.length < targetPerTier || b.medium.length < targetPerTier,
        maxEscalateTries: needExpertOnly ? 26 : 16,
        deepEscalate: needExpertOnly,
      });

      // Strictly at most 1 accepted seed per solved grid (prioritizing rarest/highest tier first)
      const sortedCands = tr.candidates.slice().sort((a, c) => c.res.maxTier - a.res.maxTier);
      let acceptedFromTrial = false;
      for (const cand of sortedCands) {
        const tName = ['', 'easy', 'medium', 'hard', 'expert'][cand.res.maxTier];
        if (!tName || b[tName].length >= targetPerTier) continue;
        const packed = tryAcceptSeed(cand.grid, 'classic', tName, cand.res, classicDedup, bg[tName], rng, ladderStep);
        if (packed) {
          b[tName].push(packed);
          acceptedFromTrial = true;
          break;
        }
      }

      if (!acceptedFromTrial && (b.easy.length < targetPerTier || b.medium.length < targetPerTier)) {
        tryRelaxCluesForLowerTiers(tr.sol, tr.minimal, 'classic', b, bg, targetPerTier, classicDedup, rng, ladderStep);
      }

      if (trials % 500 === 0) {
        console.log(`  [CLASSIC] trial=${trials} counts=${JSON.stringify({ e: b.easy.length, m: b.medium.length, h: b.hard.length, x: b.expert.length })} (${((performance.now() - tStart) / 1000).toFixed(1)}s)`);
      }
    }
    console.log(`[CLASSIC] Done in ${trials} trials: ${JSON.stringify({ e: b.easy.length, m: b.medium.length, h: b.hard.length, x: b.expert.length })}`);
  }

  // 3. Harvest Thermal Vein M_alpha (4 tiers x 64, applying Section 2.5 bounded ladder ONLY if Expert Vein starves)
  {
    const rng = createRng('hsg-sudoku|w1-b02|harvest-vein');
    const b = banks.vein;
    const bg = bankGrids.vein;
    let trials = 0;
    const maxTrials = 25000;
    while (
      trials < maxTrials &&
      (b.easy.length < targetPerTier || b.medium.length < targetPerTier ||
        b.hard.length < targetPerTier || b.expert.length < targetPerTier)
    ) {
      trials++;
      // Escalate Section 2.5 relaxation ladder strictly in order ONLY if Expert Vein starves
      if (b.easy.length >= targetPerTier && b.medium.length >= targetPerTier && b.hard.length >= targetPerTier) {
        if (ladderStep === 0 && trials > 6000 && b.expert.length < 24) {
          ladderStep = 1;
          console.log('  [VEIN] Section 2.5 Ladder Step 1 activated: Expert post-crux cap <= 26');
        } else if (ladderStep === 1 && trials > 12000 && b.expert.length < 32) {
          ladderStep = 2;
          console.log('  [VEIN] Section 2.5 Ladder Step 2 activated: relax Expert Vein Turn-1 single min');
        } else if (ladderStep >= 2 && trials > 18000 && b.expert.length >= 32) {
          ladderStep = 3;
          console.log(`  [VEIN] Section 2.5 Ladder Step 3 activated: accepting ${b.expert.length} Expert Vein base seeds`);
          break;
        }
      }

      const wanted = new Set();
      if (b.easy.length < targetPerTier) wanted.add(1);
      if (b.medium.length < targetPerTier) wanted.add(2);
      if (b.hard.length < targetPerTier) wanted.add(3);
      if (b.expert.length < targetPerTier) wanted.add(4);
      const needHardOrExp = b.hard.length < targetPerTier || b.expert.length < targetPerTier;
      const needExpertOnly = b.hard.length >= targetPerTier && b.expert.length < targetPerTier;
      const tr = carveTrial('vein', rng, {
        wantedTiers: wanted,
        escalateStalled: needHardOrExp || b.medium.length < targetPerTier,
        maxEscalateTries: needExpertOnly ? 30 : 20,
        deepEscalate: needExpertOnly,
      });
      if (tr.classicFiltered) continue;

      // Strictly at most 1 accepted seed per solved grid (prioritizing rarest/highest tier first)
      const sortedCands = tr.candidates.slice().sort((a, c) => c.res.maxTier - a.res.maxTier);
      let acceptedFromTrial = false;
      for (const cand of sortedCands) {
        const tName = ['', 'easy', 'medium', 'hard', 'expert'][cand.res.maxTier];
        if (!tName || b[tName].length >= targetPerTier) continue;
        const packed = tryAcceptSeed(cand.grid, 'vein', tName, cand.res, veinDedup, bg[tName], rng, ladderStep);
        if (packed) {
          b[tName].push(packed);
          acceptedFromTrial = true;
          break;
        }
      }

      if (!acceptedFromTrial && (b.easy.length < targetPerTier || b.medium.length < targetPerTier)) {
        tryRelaxCluesForLowerTiers(tr.sol, tr.minimal, 'vein', b, bg, targetPerTier, veinDedup, rng, ladderStep);
      }

      if (trials % 500 === 0) {
        console.log(`  [VEIN] trial=${trials} ladder=${ladderStep} counts=${JSON.stringify({ e: b.easy.length, m: b.medium.length, h: b.hard.length, x: b.expert.length })} (${((performance.now() - tStart) / 1000).toFixed(1)}s)`);
      }
    }
    console.log(`[VEIN] Done in ${trials} trials (ladder=${ladderStep}): ${JSON.stringify({ e: b.easy.length, m: b.medium.length, h: b.hard.length, x: b.expert.length })}`);
  }

  const outInfo = writePackedSeedsFile(banks, introPacked, ladderStep);
  console.log(`Wrote ${PACKED_PATH}: ${outInfo.totalSeeds} seeds, ${(outInfo.bytes / 1024).toFixed(2)} KB raw (${((performance.now() - tStart) / 1000).toFixed(1)}s total)`);
}

// ============================================================================
// Mode 3: Default CI Verification Gate (npm run sim)
// ============================================================================

export async function runVerifyGate() {
  const t0 = performance.now();
  const failures = [];

  if (!fs.existsSync(PACKED_PATH)) {
    return { ok: false, failures: ['src/data/seeds-packed.js missing (run --harvest first)'], telemetry: {} };
  }

  const fileBytes = fs.statSync(PACKED_PATH).size;
  if (fileBytes > 27 * 1024) {
    failures.push(`src/data/seeds-packed.js is ${(fileBytes / 1024).toFixed(2)} KB > 27.00 KB hard ceiling`);
  }

  const mod = await import(`file://${PACKED_PATH.replace(/\\/g, '/')}?t=${Date.now()}`);
  const {
    PACKED_BANKS,
    PACKED_INTRO_ALPHA,
    SEED_BANK_META,
    SEED_MODES,
    SEED_TIERS,
    decodeSeed,
    encodeSeed,
  } = mod;

  const ladderStep = SEED_BANK_META.relaxationLadderStep || 0;
  const permRng = createRng('hsg-sudoku|w1-b02|verify-10perm');
  const seenClassic = new Set();
  const seenVein = new Set();
  const seenSolutionsAll = new Set();
  const seenSolutionsClassic = new Set();
  const seenSolutionsVein = new Set();
  const bucketGrids = Object.create(null);
  const bucketSolutions = Object.create(null);
  const techniqueTotals = Object.create(null);
  const allDecodeSolveMs = [];
  const allHintLatMs = [];
  let totalChecked = 0;
  let classicChecked = 0;
  let veinChecked = 0;
  let minBucketHamming = CELL_COUNT;

  // Brief JIT warmup so decode+transform+MRV timing reflects steady-state runtime latency
  for (let w = 0; w < 6; w++) {
    const wg = decodeSeed(PACKED_INTRO_ALPHA);
    solveMvr(transformSeed(wg, 'vein', permRng), 'vein');
  }

  const checkOneSeed = (label, packed45, mode, tierName, isIntro = false) => {
    totalChecked++;
    if (packed45.length !== 45) {
      failures.push(`${label}: packed length ${packed45.length} !== 45`);
      return;
    }

    // Decode + transform + MRV solve latency
    const ds0 = performance.now();
    const grid = decodeSeed(packed45);
    const transformed = transformSeed(grid, mode, permRng);
    const mvrSol = solveMvr(transformed, mode);
    const dsMs = performance.now() - ds0;
    allDecodeSolveMs.push(dsMs);
    if (!mvrSol) {
      failures.push(`${label}: solveMvr failed on transformed board`);
      return;
    }

    // Roundtrip encode check
    if (encodeSeed(grid) !== packed45) {
      failures.push(`${label}: Base-1000 encodeSeed(decodeSeed(s)) roundtrip mismatch`);
      return;
    }

    // Canonical minlex deduplication
    const minlex = canonicalMinlex(grid, mode);
    const seen = isVeinMode(mode) ? seenVein : seenClassic;
    if (seen.has(minlex)) {
      failures.push(`${label}: duplicate minlex isomorphic seed detected`);
      return;
    }
    seen.add(minlex);

    // DLX exact-cover uniqueness === 1 + True Vein Necessity
    const dlxMain = countSolutionsDlx(grid, mode, 2);
    if (dlxMain.count !== 1) {
      failures.push(`${label}: DLX uniqueness failed (solutions=${dlxMain.count})`);
      return;
    }
    if (isVeinMode(mode)) {
      veinChecked++;
      const dlxC = countSolutionsDlx(grid, 'classic', 2);
      if (dlxC.count < 2) {
        failures.push(`${label}: True Vein Necessity failed (classicSolutions=${dlxC.count} < 2)`);
        return;
      }
    } else {
      classicChecked++;
    }

    // W6-S6-08: Solved-grid uniqueness gate (zero same-solution clone clusters across the 513-seed bank)
    const globalSolKey = relabelFirstAppearance(dlxMain.solution);
    const modeSolKey = canonicalSolutionKey(dlxMain.solution, mode);
    const modeSolSet = isVeinMode(mode) ? seenSolutionsVein : seenSolutionsClassic;
    if (seenSolutionsAll.has(globalSolKey)) {
      failures.push(`${label}: duplicate underlying solved grid across 513-seed bank`);
    } else {
      seenSolutionsAll.add(globalSolKey);
    }
    if (modeSolSet.has(modeSolKey)) {
      failures.push(`${label}: duplicate canonical solved grid in ${mode} mode`);
    } else {
      modeSolSet.add(modeSolKey);
    }
    if (!isIntro) {
      const bKey = `${mode}/${tierName}`;
      if (!bucketSolutions[bKey]) bucketSolutions[bKey] = new Set();
      if (!bucketGrids[bKey]) bucketGrids[bKey] = [];
      bucketSolutions[bKey].add(modeSolKey);
      bucketGrids[bKey].push(Uint8Array.from(grid));
    }

    // Special check for Seed #513 Alpha Fault Primer
    if (isIntro) {
      if (grid[M_ALPHA_CENTER_CELL] !== 0) {
        failures.push(`${label}: Seed #513 must leave center hub (4,4) empty`);
      }
      if (POPCOUNT[derivedValidMask(grid, M_ALPHA_CENTER_CELL, 'classic')] < 2) {
        failures.push(`${label}: Seed #513 (4,4) must NOT be a Classic-only single`);
      }
      if (POPCOUNT[derivedValidMask(grid, M_ALPHA_CENTER_CELL, 'vein')] !== 1) {
        failures.push(`${label}: Seed #513 (4,4) must be an immediate Turn-1 Thermal Vein single`);
      }
    }

    // Fixed-point human solver grading & contract bounds
    const res = solveHuman(grid, mode);
    if (!matchesTierContract(res, mode, tierName, ladderStep)) {
      failures.push(`${label}: failed tier ${tierName} contract (solved=${res.solved} tier=${res.maxTier} veinTier=${res.maxVeinTier} veinSteps=${res.veinSteps} t1=${res.turn1Singles} pc=${res.postCruxSingles})`);
      return;
    }
    for (const [tech, cnt] of Object.entries(res.techniquesUsed)) {
      techniqueTotals[tech] = (techniqueTotals[tech] || 0) + cnt;
    }

    // 10-permutation invariance check
    if (!checkTenPermInvariance(grid, mode, res, permRng)) {
      failures.push(`${label}: failed 10-permutation solver invariance`);
      return;
    }

    // Zero-note Stage-3 Hint convergence (0 -> 81/81, zero repeated hints)
    const conv = verifyZeroNoteHintConvergence(grid, mode, TIER_MAP[tierName], dlxMain.solution);
    if (!conv.ok) {
      failures.push(`${label}: zero-note Hint convergence failed: ${conv.reason}`);
      return;
    }
    for (let i = 0; i < conv.hintLatencies.length; i++) allHintLatMs.push(conv.hintLatencies[i]);
  };

  // Verify Seed #513 first
  checkOneSeed('intro#513', PACKED_INTRO_ALPHA, 'vein', 'easy', true);

  // Verify all 8 mode x tier buckets
  for (const mode of SEED_MODES) {
    for (const tier of SEED_TIERS) {
      const raw = PACKED_BANKS[mode][tier];
      const count = (raw.length / 45) | 0;
      const minExpected = (mode === 'vein' && tier === 'expert' && ladderStep >= 3) ? 32 : 64;
      if (raw.length % 45 !== 0 || count < minExpected) {
        failures.push(`${mode}/${tier}: expected >= ${minExpected} seeds (45 chars each), got ${count}`);
      }
      for (let i = 0; i < count; i++) {
        checkOneSeed(`${mode}/${tier}#${i}`, raw.slice(i * 45, (i + 1) * 45), mode, tier, false);
      }
    }
  }

  if (seenSolutionsAll.size !== totalChecked) {
    failures.push(`uniqueSolvedGrids ${seenSolutionsAll.size} !== ${totalChecked} (same-solution clone clusters detected)`);
  }
  if (seenSolutionsClassic.size !== classicChecked) {
    failures.push(`uniqueSolvedClassic ${seenSolutionsClassic.size} !== ${classicChecked}`);
  }
  if (seenSolutionsVein.size !== veinChecked) {
    failures.push(`uniqueSolvedVein ${seenSolutionsVein.size} !== ${veinChecked}`);
  }

  for (const mode of SEED_MODES) {
    for (const tier of SEED_TIERS) {
      const bKey = `${mode}/${tier}`;
      const grids = bucketGrids[bKey] || [];
      const sols = bucketSolutions[bKey] || new Set();
      if (sols.size !== grids.length) {
        failures.push(`${bKey}: only ${sols.size}/${grids.length} distinct solved grids`);
      }
      const vein = isVeinMode(mode);
      const rot = vein ? new Uint8Array(CELL_COUNT) : null;
      for (let i = 0; i < grids.length; i++) {
        for (let j = i + 1; j < grids.length; j++) {
          let d = gridHamming(grids[i], grids[j]);
          if (vein) {
            for (let k = 0; k < CELL_COUNT; k++) rot[rotate180(k)] = grids[j][k];
            const dRot = gridHamming(grids[i], rot);
            if (dRot < d) d = dRot;
          }
          if (d < minBucketHamming) minBucketHamming = d;
          if (d < MIN_BUCKET_HAMMING) {
            failures.push(`${bKey}: near-duplicate pair #${i}/#${j} (Hamming diff=${d} < ${MIN_BUCKET_HAMMING})`);
          }
        }
      }
    }
  }

  allDecodeSolveMs.sort((a, b) => a - b);
  allHintLatMs.sort((a, b) => a - b);
  const p95DecodeSolve = allDecodeSolveMs.length ? allDecodeSolveMs[(allDecodeSolveMs.length * 0.95) | 0] : 0;
  const maxDecodeSolve = allDecodeSolveMs.length ? allDecodeSolveMs[allDecodeSolveMs.length - 1] : 0;
  const p95Hint = allHintLatMs.length ? allHintLatMs[(allHintLatMs.length * 0.95) | 0] : 0;
  const maxHint = allHintLatMs.length ? allHintLatMs[allHintLatMs.length - 1] : 0;

  if (p95Hint > 8.0) {
    failures.push(`Smart Hint p95 latency ${p95Hint.toFixed(2)} ms exceeds 8.0 ms ceiling`);
  }

  const elapsedMs = performance.now() - t0;
  return {
    ok: failures.length === 0,
    failures,
    telemetry: {
      totalChecked,
      fileBytes,
      ladderStep,
      uniqueClassic: seenClassic.size,
      uniqueVein: seenVein.size,
      uniqueSolvedGrids: seenSolutionsAll.size,
      uniqueSolvedClassic: seenSolutionsClassic.size,
      uniqueSolvedVein: seenSolutionsVein.size,
      minBucketHamming,
      p95DecodeSolveMs: Number(p95DecodeSolve.toFixed(3)),
      maxDecodeSolveMs: Number(maxDecodeSolve.toFixed(3)),
      p95HintMs: Number(p95Hint.toFixed(3)),
      maxHintMs: Number(maxHint.toFixed(3)),
      techniqueTotals,
      elapsedMs: Number(elapsedMs.toFixed(1)),
    },
  };
}

// ============================================================================
// Mode 4: --m4 (W1-S4-03 M4-TOOLBOX-SWEET-SPOT: 12+ Showcase Puzzles & 500-Date Daily Sweep)
// ============================================================================

const M4_BANNED_TECH_RE = /unique_rect|ur_|bug|nishio|guess|bifurc|forcing/i;

function pickShowcaseSeedIndex(packedStr, mode, tierName, predicate) {
  const count = (packedStr.length / 45) | 0;
  for (let i = 0; i < count; i++) {
    const grid = decodeSeed270(packedStr.slice(i * 45, (i + 1) * 45));
    const res = solveHuman(grid, mode);
    if (res.solved && res.maxTier === TIER_MAP[tierName] && (!predicate || predicate(res))) {
      return { index: i, grid, res, matched: true };
    }
  }
  const fallback = decodeSeed270(packedStr.slice(0, 45));
  return { index: 0, grid: fallback, res: solveHuman(fallback, mode), matched: false };
}

export async function runM4SweetSpot(options = {}) {
  const t0 = performance.now();
  const failures = [];
  const startDate = options.startDate || '2026-10-19';
  const sweepDays = Math.max(64, Number(options.sweepDays) || 500);

  if (!fs.existsSync(PACKED_PATH)) {
    return { ok: false, failures: ['src/data/seeds-packed.js missing (run --harvest first)'], telemetry: {} };
  }

  const mod = await import(`file://${PACKED_PATH.replace(/\\/g, '/')}?t=${Date.now()}`);
  const {
    PACKED_BANKS,
    PACKED_INTRO_ALPHA,
    SEED_BANK_META,
    SEED_MODES,
    SEED_TIERS,
    decodeBankSeed,
    decodeIntroAlphaSeed,
    getSeedCount,
  } = mod;

  const ladderStep = SEED_BANK_META.relaxationLadderStep || 0;
  const permRng = createRng('hsg-sudoku|w4-b02|m4-sweet-spot');
  const showcaseResults = [];
  const allHintLatMs = [];

  const verifyShowcaseBoard = (label, grid, mode, tierName, opts = {}) => {
    const vein = isVeinMode(mode);
    const dlxMain = countSolutionsDlx(grid, mode, 2);
    if (dlxMain.count !== 1) {
      failures.push(`showcase[${label}]: DLX uniqueness failed (solutions=${dlxMain.count})`);
      return;
    }
    const mvrSol = solveMvr(grid, mode);
    if (!mvrSol || gridHamming(mvrSol, dlxMain.solution) !== 0) {
      failures.push(`showcase[${label}]: solveMvr solution diverged from DLX`);
      return;
    }
    let classicSolutions = 1;
    if (vein) {
      const dlxC = countSolutionsDlx(grid, 'classic', 2);
      classicSolutions = dlxC.count;
      if (classicSolutions < 2) {
        failures.push(`showcase[${label}]: True Vein Necessity failed (classicSolutions=${classicSolutions} < 2)`);
        return;
      }
    }
    const res = solveHuman(grid, mode);
    if (!matchesTierContract(res, mode, tierName, ladderStep)) {
      failures.push(
        `showcase[${label}]: tier ${tierName} contract failed (solved=${res.solved} maxTier=${res.maxTier} veinSteps=${res.veinSteps} maxVeinTier=${res.maxVeinTier} t1=${res.turn1Singles} pc=${res.postCruxSingles})`,
      );
      return;
    }
    for (const tech of Object.keys(res.techniquesUsed)) {
      if (M4_BANNED_TECH_RE.test(tech)) {
        failures.push(`showcase[${label}]: banned technique leaked (${tech})`);
      }
    }
    if (opts.isIntro) {
      if (grid[M_ALPHA_CENTER_CELL] !== 0) failures.push(`showcase[${label}]: (4,4) must be empty`);
      if (POPCOUNT[derivedValidMask(grid, M_ALPHA_CENTER_CELL, 'classic')] < 2) {
        failures.push(`showcase[${label}]: (4,4) must not be a Classic-only single`);
      }
      if (POPCOUNT[derivedValidMask(grid, M_ALPHA_CENTER_CELL, 'vein')] !== 1) {
        failures.push(`showcase[${label}]: (4,4) must be an immediate Vein Turn-1 single`);
      }
    }
    if (!checkTenPermInvariance(grid, mode, res, permRng)) {
      failures.push(`showcase[${label}]: 10-permutation invariance failed`);
      return;
    }
    const conv = verifyZeroNoteHintConvergence(grid, mode, TIER_MAP[tierName], dlxMain.solution);
    if (!conv.ok) {
      failures.push(`showcase[${label}]: zero-note Stage-3 Hint convergence failed (${conv.reason})`);
      return;
    }
    for (let i = 0; i < conv.hintLatencies.length; i++) allHintLatMs.push(conv.hintLatencies[i]);
    showcaseResults.push({
      label,
      mode,
      tier: tierName,
      givens: res.givenCount,
      turn1Singles: res.turn1Singles,
      postCruxSingles: res.postCruxSingles,
      veinSteps: res.veinSteps,
      maxVeinTier: res.maxVeinTier,
      classicSolutions,
      hintSteps: conv.steps,
      techniques: Object.keys(res.techniquesUsed),
    });
  };

  // 1. Showcase #01: Curated Rung-4 Intro #513 ("Alpha Fault Primer")
  verifyShowcaseBoard('intro#513-alpha-primer', decodeIntroAlphaSeed(), 'vein', 'easy', { isIntro: true });

  // 2. Showcases #02..#05: 4 Classic Tier Benchmarks (Easy / Medium / Hard / Expert)
  const classicPredicates = {
    easy: (r) => r.turn1Singles >= 4,
    medium: (r) => Object.keys(r.techniquesUsed).some((k) => k.startsWith('locked_') || k.includes('pair')),
    hard: (r) => Object.keys(r.techniquesUsed).some((k) => /x_wing|skyscraper|kite|triple|quad/.test(k)),
    expert: (r) => Object.keys(r.techniquesUsed).some((k) => /wing|swordfish|empty_rectangle|coloring/.test(k)),
  };
  for (const tier of SEED_TIERS) {
    const picked = pickShowcaseSeedIndex(PACKED_BANKS.classic[tier], 'classic', tier, classicPredicates[tier]);
    if (!picked.matched) failures.push(`showcase[classic-${tier}]: no bank seed matched showcase technique predicate`);
    verifyShowcaseBoard(`classic-${tier}#${picked.index}`, picked.grid, 'classic', tier);
  }

  // 3. Showcases #06..#09: 4 Thermal Vein M_alpha Benchmarks proving Vein<->Line Locked Candidates & Vein-Bridged Wings
  const veinPredicates = {
    easy: (r) => r.veinSteps >= 1,
    medium: (r) => Object.keys(r.techniquesUsed).some((k) => k.includes('vein') && (k.includes('locked') || k.includes('pair'))),
    hard: (r) => r.maxVeinTier >= 3 && r.veinSteps >= 2,
    expert: (r) => r.maxVeinTier === 4 && r.veinSteps >= 2,
  };
  for (const tier of SEED_TIERS) {
    const picked = pickShowcaseSeedIndex(PACKED_BANKS.vein[tier], 'vein', tier, veinPredicates[tier]);
    if (!picked.matched) failures.push(`showcase[vein-${tier}]: no bank seed matched showcase Vein technique predicate`);
    verifyShowcaseBoard(`vein-${tier}#${picked.index}`, picked.grid, 'vein', tier);
  }

  // 4. Showcases #10..#13: 4 Daily Stress Boards across DST Spring-Forward, DST Fall-Back, Year-Rollover & Leap Day
  const dailyStressSpecs = [
    { label: 'daily-dst-spring-2026-03-08-classic-expert', dateKey: '2026-03-08', mode: 'classic' },
    { label: 'daily-dst-fall-2026-11-01-vein-expert', dateKey: '2026-11-01', mode: 'vein' },
    { label: 'daily-year-rollover-2027-01-01-classic-hard', dateKey: '2027-01-01', mode: 'classic' },
    { label: 'daily-leap-day-2028-02-29-vein-medium', dateKey: '2028-02-29', mode: 'vein' },
  ];
  for (const spec of dailyStressSpecs) {
    const ed = resolveDailyEdition(spec.dateKey, spec.mode, null, getSeedCount(spec.mode, 'easy'));
    const bankSize = getSeedCount(ed.mode, ed.tier);
    const resolved = resolveDailyEdition(spec.dateKey, spec.mode, null, bankSize);
    const g1 = transformSeed(decodeBankSeed(resolved.mode, resolved.tier, resolved.seedIdx), resolved.mode, resolved.transformSeed);
    const g2 = transformSeed(decodeBankSeed(resolved.mode, resolved.tier, resolved.seedIdx), resolved.mode, resolved.transformSeed);
    if (gridHamming(g1, g2) !== 0) {
      failures.push(`showcase[${spec.label}]: non-deterministic Daily board materialization`);
    }
    verifyShowcaseBoard(spec.label, g1, resolved.mode, resolved.tier);
  }

  if (showcaseResults.length < 12) {
    failures.push(`Expected >= 12 verified showcase puzzles, got ${showcaseResults.length}`);
  }

  // 5. 500-Consecutive-Date Daily Sweep (covering DST fall-back/spring-forward, year rollovers & 2028-02-29 leap day)
  const dateKeys = new Array(sweepDays);
  for (let i = 0; i < sweepDays; i++) {
    dateKeys[i] = addDaysToDateKey(startDate, i);
  }
  const endDate = dateKeys[dateKeys.length - 1];

  // Verify exact +1 UTC calendar day steps across all DST/year/leap-day rollovers
  const requiredBoundaryDates = ['2026-11-01', '2026-12-31', '2027-01-01', '2027-03-14', '2027-11-07', '2027-12-31', '2028-01-01', '2028-02-28', '2028-02-29', '2028-03-01'];
  const dateSet = new Set(dateKeys);
  if (startDate === '2026-10-19' && sweepDays >= 500) {
    for (const bd of requiredBoundaryDates) {
      if (!dateSet.has(bd)) failures.push(`500-date sweep missed required rollover boundary date ${bd}`);
    }
  }
  for (let i = 1; i < dateKeys.length; i++) {
    const diff = diffDateKeysUtc(dateKeys[i - 1], dateKeys[i]);
    if (diff !== 1) failures.push(`Calendar discontinuity ${dateKeys[i - 1]} -> ${dateKeys[i]} (diff=${diff})`);
  }
  const fullStreak = computeDailyStreak(dateKeys, endDate);
  if (fullStreak.currentStreak !== sweepDays || fullStreak.bestStreak !== sweepDays) {
    failures.push(`UTC streak check failed across ${sweepDays} consecutive days: got ${JSON.stringify(fullStreak)}`);
  }

  // Verify 64-day non-repeating sliding-window seed bijection across ALL 8 (mode, tier) buckets
  let totalResolvedEditions = 0;
  let epochWindowsChecked = 0;
  for (const mode of SEED_MODES) {
    for (const tier of SEED_TIERS) {
      const bankSize = getSeedCount(mode, tier);
      const seq = new Int32Array(sweepDays);
      const ids = new Set();
      for (let i = 0; i < sweepDays; i++) {
        const ed = resolveDailyEdition(dateKeys[i], mode, tier, bankSize);
        const edAgain = resolveDailyEdition(dateKeys[i], mode, tier, bankSize);
        if (ed.seedIdx !== edAgain.seedIdx || ed.transformSeed !== edAgain.transformSeed) {
          failures.push(`Non-deterministic Daily resolution for ${mode}/${tier}/${dateKeys[i]}`);
        }
        seq[i] = ed.seedIdx;
        ids.add(ed.puzzleInstanceId);
        totalResolvedEditions++;
      }
      if (ids.size !== sweepDays) {
        failures.push(`${mode}/${tier}: expected ${sweepDays} unique puzzleInstanceIds, got ${ids.size}`);
      }
      for (let start = 0; start <= sweepDays - bankSize; start++) {
        const windowSet = new Set();
        for (let k = 0; k < bankSize; k++) windowSet.add(seq[start + k]);
        epochWindowsChecked++;
        if (windowSet.size !== bankSize) {
          failures.push(`${mode}/${tier}: 64-day window starting ${dateKeys[start]} repeated structural seed (${windowSet.size}/${bankSize} unique)`);
          break;
        }
      }
    }
  }

  // Verify all 500 Featured Classic + 500 Featured Thermal Vein materialized boards (1,000 boards total)
  const seenBoardClassic = new Set();
  const seenBoardVein = new Set();
  const featuredTierCounts = { easy: 0, medium: 0, hard: 0, expert: 0 };
  let boardsVerified = 0;
  let maxPostCruxSeen = 0;

  for (let i = 0; i < sweepDays; i++) {
    const dk = dateKeys[i];
    for (const mode of SEED_MODES) {
      const ed = resolveDailyEdition(dk, mode, null, 64);
      if (mode === 'classic') featuredTierCounts[ed.tier]++;
      const bankSize = getSeedCount(ed.mode, ed.tier);
      const edFull = bankSize === 64 ? ed : resolveDailyEdition(dk, mode, null, bankSize);
      const base = decodeBankSeed(edFull.mode, edFull.tier, edFull.seedIdx);
      const board = transformSeed(base, edFull.mode, edFull.transformSeed);
      const boardKey = encodeSeed270(board);
      const boardSet = mode === 'vein' ? seenBoardVein : seenBoardClassic;
      if (boardSet.has(boardKey)) {
        failures.push(`500-date sweep: duplicate transformed ${mode} Daily board on ${dk}`);
      } else {
        boardSet.add(boardKey);
      }

      const dlxMain = countSolutionsDlx(board, mode, 2);
      if (dlxMain.count !== 1) {
        failures.push(`500-date sweep ${mode}/${dk}: DLX uniqueness failed (solutions=${dlxMain.count})`);
        continue;
      }
      if (mode === 'vein') {
        const dlxC = countSolutionsDlx(board, 'classic', 2);
        if (dlxC.count < 2) {
          failures.push(`500-date sweep vein/${dk}: True Vein Necessity failed (classicSolutions=${dlxC.count})`);
          continue;
        }
      }
      const res = solveHuman(board, mode);
      if (!matchesTierContract(res, mode, edFull.tier, ladderStep)) {
        failures.push(`500-date sweep ${mode}/${dk}/${edFull.tier}: solver contract mismatch (tier=${res.maxTier}, pc=${res.postCruxSingles})`);
        continue;
      }
      if (res.maxTier >= 2 && res.postCruxSingles > maxPostCruxSeen) maxPostCruxSeen = res.postCruxSingles;
      for (const tech of Object.keys(res.techniquesUsed)) {
        if (M4_BANNED_TECH_RE.test(tech)) {
          failures.push(`500-date sweep ${mode}/${dk}: banned technique leaked (${tech})`);
        }
      }
      const conv = verifyZeroNoteHintConvergence(board, mode, TIER_MAP[edFull.tier], dlxMain.solution);
      if (!conv.ok) {
        failures.push(`500-date sweep ${mode}/${dk}: Solver-Hint parity failed (${conv.reason})`);
        continue;
      }
      for (let k = 0; k < conv.hintLatencies.length; k++) allHintLatMs.push(conv.hintLatencies[k]);
      boardsVerified++;
    }
  }

  allHintLatMs.sort((a, b) => a - b);
  const p95Hint = allHintLatMs.length ? allHintLatMs[(allHintLatMs.length * 0.95) | 0] : 0;
  const maxHint = allHintLatMs.length ? allHintLatMs[allHintLatMs.length - 1] : 0;
  const elapsedMs = performance.now() - t0;

  return {
    ok: failures.length === 0,
    failures,
    telemetry: {
      startDate,
      endDate,
      sweepDays,
      showcaseCount: showcaseResults.length,
      showcases: showcaseResults,
      totalResolvedEditions,
      epochWindowsChecked,
      boardsVerified,
      uniqueBoardsClassic: seenBoardClassic.size,
      uniqueBoardsVein: seenBoardVein.size,
      featuredTierCounts,
      streakVerified: fullStreak.currentStreak,
      maxPostCruxSeen,
      p95HintMs: Number(p95Hint.toFixed(3)),
      maxHintMs: Number(maxHint.toFixed(3)),
      elapsedMs: Number(elapsedMs.toFixed(1)),
    },
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  if (args.includes('--benchmark')) {
    const idx = args.indexOf('--benchmark');
    const n = Number(args[idx + 1]) || 100;
    runBenchmark(n);
  } else if (args.includes('--harvest')) {
    runHarvest();
  } else if (args.includes('--m4')) {
    const res = await runM4SweetSpot();
    if (!res.ok) {
      for (const f of res.failures.slice(0, 20)) console.error(`FAIL: ${f}`);
      console.error(`FAIL verify-puzzles --m4 (${res.failures.length} failure(s))`);
      process.exit(1);
    }
    const t = res.telemetry;
    console.log(
      `OK verify-puzzles --m4 (${(t.elapsedMs / 1000).toFixed(2)} s): showcases=${t.showcaseCount} (>=12)`
      + ` | sweep=${t.sweepDays}d (${t.startDate}..${t.endDate}, streak=${t.streakVerified}d)`
      + ` | resolved=${t.totalResolvedEditions} (epochWindows=${t.epochWindowsChecked}, 0 repeats)`
      + ` | boards=${t.boardsVerified} (classic=${t.uniqueBoardsClassic}, vein=${t.uniqueBoardsVein})`
      + ` | maxPostCrux=${t.maxPostCruxSeen}<=22 | hint p95=${t.p95HintMs}ms max=${t.maxHintMs}ms`,
    );
  } else {
    const res = await runVerifyGate();
    if (!res.ok) {
      for (const f of res.failures.slice(0, 20)) console.error(`FAIL: ${f}`);
      console.error(`FAIL verify-puzzles (${res.failures.length} failure(s))`);
      process.exit(1);
    }
    const t = res.telemetry;
    console.log(
      `OK verify-puzzles (${(t.elapsedMs / 1000).toFixed(2)} s): seeds=${t.totalChecked} (${(t.fileBytes / 1024).toFixed(2)} KB <= 27 KB)`
      + ` | unique=${t.uniqueClassic} classic + ${t.uniqueVein} vein`
      + ` | solved=${t.uniqueSolvedGrids}/${t.totalChecked} (${t.uniqueSolvedClassic} classic + ${t.uniqueSolvedVein} vein) | minHamming=${t.minBucketHamming}`
      + ` | ladder=${t.ladderStep}`
      + ` | decode+xform+MRV p95=${t.p95DecodeSolveMs}ms max=${t.maxDecodeSolveMs}ms`
      + ` | hint p95=${t.p95HintMs}ms max=${t.maxHintMs}ms`
      + ` | techniques=${Object.keys(t.techniqueTotals).length}`,
    );
  }
}
