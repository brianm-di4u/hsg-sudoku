#!/usr/bin/env node
// Wave-7 Targeted Seed-Bank Curator (W6-S3-05 / W6-S3-06 / CD-WF6-18).
// Default mode preserves verified buckets (classic/easy..expert, vein/easy..hard, intro#513) and
// re-curates vein/expert via harvestVeinExpertDiverse() (cruxProgress >= 0.25, maxVeinTier === 4 >= 56/64,
// vein_two_string_kite <= 42/64, vein_simple_coloring <= 36/64, higher Wings / Swordfish / Empty Rectangle).
// Pass --all to re-curate all curated buckets from scratch.
// Preserves 513/513 DLX-unique, 257/257 True Vein Necessity, 513/513 distinct canonical solved grids,
// minBucketHamming >= 25, ladder === 0, 10-perm invariance, and 100% zero-note Stage-3 Hint convergence.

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
  M_ALPHA_CELLS_SORTED,
  cellIndex,
  isVeinMode,
  rotate180,
} from '../src/core/houses.js';
import { createRng } from '../src/core/prng.js';
import { ALL_DIGITS_MASK, DIGIT_BIT, POPCOUNT } from '../src/core/human-solver.js';
import { countSolutionsMvr, transformSeed } from '../src/core/transforms.js';
import { solveHuman } from './human-solver-batch.mjs';
import {
  canonicalMinlex,
  canonicalSolutionKey,
  countSolutionsDlx,
  decodeSeed270,
  encodeSeed270,
  gridHamming,
  verifyZeroNoteHintConvergence,
} from './verify-puzzles.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PACKED_PATH = path.join(ROOT, 'src', 'data', 'seeds-packed.js');

const TARGET_PER_TIER = 64;
const MIN_HAMMING = 28;
const NON_BRIDGE_VEIN_CELLS = Object.freeze([cellIndex(3, 6), cellIndex(4, 4), cellIndex(5, 2)]);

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

function generateSolvedGrid(mode, rng) {
  const vein = isVeinMode(mode);
  const grid = new Uint8Array(CELL_COUNT);
  const rowU = new Uint16Array(9);
  const colU = new Uint16Array(9);
  const boxU = new Uint16Array(9);
  let veinU = 0;

  if (vein) {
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

function minPairwiseHamming(grid, bucketGrids, mode) {
  let minD = CELL_COUNT;
  const vein = isVeinMode(mode);
  const rot = vein ? new Uint8Array(CELL_COUNT) : null;
  if (vein) {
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

function checkTenPermInvariance(grid, mode, baseRes, rng) {
  for (let p = 0; p < 10; p++) {
    const perm = transformSeed(grid, mode, rng);
    if (isVeinMode(mode)) {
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
      r.solved !== baseRes.solved
      || r.maxTier !== baseRes.maxTier
      || r.maxVeinTier !== baseRes.maxVeinTier
      || r.veinSteps !== baseRes.veinSteps
      || r.turn1Singles !== baseRes.turn1Singles
      || r.postCruxSingles !== baseRes.postCruxSingles
    ) {
      return false;
    }
  }
  return true;
}

function verifyAndAccept(grid, mode, tierNum, res, dedup, bucketGrids, rng) {
  const key = canonicalMinlex(grid, mode);
  if (dedup.seenMinlex.has(key)) return null;
  if (minPairwiseHamming(grid, bucketGrids, mode) < MIN_HAMMING) return null;

  const dlxMain = countSolutionsDlx(grid, mode, 2);
  if (dlxMain.count !== 1) return null;

  const modeSolKey = canonicalSolutionKey(dlxMain.solution, mode);
  const globalSolKey = relabelFirstAppearance(dlxMain.solution);
  if (dedup.seenModeSolutions.has(modeSolKey) || dedup.seenGlobalSolutions.has(globalSolKey)) return null;

  if (isVeinMode(mode)) {
    const dlxC = countSolutionsDlx(grid, 'classic', 2);
    if (dlxC.count < 2) return null;
  }

  const conv = verifyZeroNoteHintConvergence(grid, mode, tierNum, dlxMain.solution);
  if (!conv.ok) return null;

  if (!checkTenPermInvariance(grid, mode, res, rng)) return null;

  dedup.seenMinlex.add(key);
  dedup.seenModeSolutions.add(modeSolKey);
  dedup.seenGlobalSolutions.add(globalSolKey);
  bucketGrids.push(Uint8Array.from(grid));
  return encodeSeed270(grid);
}

function smartTrimClassic(gridInput, sol, targetTier, maxPostCrux, minT1, maxGivens, baseRes, rng, keepFn = null, preferDropSky = false) {
  let curRes = baseRes;
  const g = Uint8Array.from(gridInput);
  for (let pass = 0; pass < 2; pass++) {
    let improved = false;
    const empties = [];
    for (let i = 0; i < CELL_COUNT; i++) if (g[i] === 0) empties.push(i);
    const order = rng.shuffled(empties);
    for (let k = 0; k < order.length; k++) {
      if (curRes.givenCount >= maxGivens) break;
      const curSky = curRes.techniquesUsed.skyscraper || 0;
      const needPc = curRes.postCruxSingles > maxPostCrux;
      const needT1 = curRes.turn1Singles < minT1;
      const wantSkyDrop = preferDropSky && curSky > 0;
      if (!needPc && !needT1 && !wantSkyDrop) return { grid: g, res: curRes };
      const idx = order[k];
      g[idx] = sol[idx];
      const nxt = solveHuman(g, 'classic');
      if (nxt.solved && nxt.maxTier === targetTier && (!keepFn || keepFn(nxt))) {
        const nxtSky = nxt.techniquesUsed.skyscraper || 0;
        const pcBetter = needPc && nxt.postCruxSingles < curRes.postCruxSingles;
        const t1Better = needT1 && nxt.turn1Singles > curRes.turn1Singles && nxt.postCruxSingles <= Math.max(maxPostCrux + 2, curRes.postCruxSingles);
        const skyBetter = wantSkyDrop && nxtSky < curSky && nxt.postCruxSingles <= Math.max(maxPostCrux, curRes.postCruxSingles);
        if (pcBetter || t1Better || skyBetter) {
          curRes = nxt;
          improved = true;
          continue;
        }
      }
      g[idx] = 0;
    }
    if (!improved) break;
  }
  return { grid: g, res: curRes };
}

function harvestClassicEasy(dedup, rng) {
  const packed = [];
  const grids = [];
  let trials = 0;
  while (packed.length < TARGET_PER_TIER && trials < 20000) {
    trials++;
    const sol = generateSolvedGrid('classic', rng);
    const grid = Uint8Array.from(sol);
    // Welcoming 34..38 clue target -> median ~36 givens (brisker than Medium ~29-30 & Hard ~27)
    const targetClues = 34 + (packed.length % 5); // 34, 35, 36, 37, 38
    const order = rng.shuffled(Array.from({ length: CELL_COUNT }, (_, i) => i));
    let givens = CELL_COUNT;
    for (let i = 0; i < order.length && givens > targetClues; i++) {
      const idx = order[i];
      const saved = grid[idx];
      grid[idx] = 0;
      if (countSolutionsMvr(grid, 'classic', 2) === 1) givens--;
      else grid[idx] = saved;
    }
    if (givens < 33 || givens > 38) continue;
    const res = solveHuman(grid, 'classic');
    if (!res.solved || res.maxTier !== 1 || res.turn1Singles < 4) continue;
    const enc = verifyAndAccept(grid, 'classic', 1, res, dedup, grids, rng);
    if (enc) packed.push(enc);
  }
  if (packed.length !== TARGET_PER_TIER) {
    throw new Error(`classic/easy harvested ${packed.length}/${TARGET_PER_TIER} in ${trials} trials`);
  }
  return { packed, grids, trials };
}

function harvestVeinEasy(dedup, rng) {
  const packed = [];
  const grids = [];
  let trials = 0;
  while (packed.length < TARGET_PER_TIER && trials < 30000) {
    trials++;
    const sol = generateSolvedGrid('vein', rng);
    const grid = Uint8Array.from(sol);
    const rect = findVeinDeadlyRect(sol, rng);
    if (!rect) continue;

    const order = [];
    const used = new Uint8Array(CELL_COUNT);
    for (const idx of rect) { order.push(idx); used[idx] = 1; }
    // Open a few more M_alpha cells so Vein singles naturally appear, then outer cells
    const veinRest = rng.shuffled(M_ALPHA_CELLS_SORTED.filter((i) => !used[i]));
    for (let k = 0; k < Math.min(3, veinRest.length); k++) {
      order.push(veinRest[k]);
      used[veinRest[k]] = 1;
    }
    const rest = [];
    for (let i = 0; i < CELL_COUNT; i++) if (!used[i]) rest.push(i);
    for (const idx of rng.shuffled(rest)) order.push(idx);

    const targetClues = 34 + (packed.length % 5); // 34..38 -> median ~36
    let givens = CELL_COUNT;
    for (let i = 0; i < order.length && givens > targetClues; i++) {
      const idx = order[i];
      const saved = grid[idx];
      grid[idx] = 0;
      if (countSolutionsMvr(grid, 'vein', 2) === 1) givens--;
      else grid[idx] = saved;
    }
    if (givens < 33 || givens > 38) continue;
    if (countSolutionsMvr(grid, 'classic', 2) < 2) continue;

    const res = solveHuman(grid, 'vein');
    if (!res.solved || res.maxTier !== 1 || res.veinSteps < 1 || res.turn1Singles < 4) continue;
    const enc = verifyAndAccept(grid, 'vein', 1, res, dedup, grids, rng);
    if (enc) packed.push(enc);
  }
  if (packed.length !== TARGET_PER_TIER) {
    throw new Error(`vein/easy harvested ${packed.length}/${TARGET_PER_TIER} in ${trials} trials`);
  }
  return { packed, grids, trials };
}

function harvestClassicMedium(dedup, rng) {
  const packed = [];
  const grids = [];
  let trials = 0;
  const t0 = performance.now();
  while (packed.length < TARGET_PER_TIER && trials < 65000) {
    trials++;
    const sol = generateSolvedGrid('classic', rng);
    const grid = Uint8Array.from(sol);
    const order = rng.shuffled(Array.from({ length: CELL_COUNT }, (_, i) => i));
    let givens = CELL_COUNT;
    let accepted = false;
    for (let i = 0; i < order.length && givens > 23; i++) {
      const idx = order[i];
      const saved = grid[idx];
      grid[idx] = 0;
      if (countSolutionsMvr(grid, 'classic', 2) === 1) {
        givens--;
        if (givens === 30 || givens === 28 || givens === 26 || givens === 24) {
          const r = solveHuman(grid, 'classic');
          if (r.solved && r.maxTier === 2) {
            if (r.postCruxSingles <= 18 + (32 - givens) + 6) {
              const trimmed = smartTrimClassic(grid, sol, 2, 18, 3, 32, r, rng);
              if (trimmed.res.postCruxSingles <= 18 && trimmed.res.turn1Singles >= 3 && trimmed.res.givenCount <= 32) {
                const enc = verifyAndAccept(trimmed.grid, 'classic', 2, trimmed.res, dedup, grids, rng);
                if (enc) {
                  packed.push(enc);
                  accepted = true;
                  break;
                }
              }
            }
          } else if (!r.solved || r.maxTier > 2) {
            break;
          }
        }
      } else {
        grid[idx] = saved;
      }
    }
    if (accepted) continue;
    if (trials % 5000 === 0) {
      console.log(`  [CLASSIC/MEDIUM] trial=${trials} n=${packed.length}/64 (${((performance.now() - t0) / 1000).toFixed(1)}s)`);
    }
  }
  if (packed.length !== TARGET_PER_TIER) {
    throw new Error(`classic/medium harvested ${packed.length}/${TARGET_PER_TIER} in ${trials} trials`);
  }
  return { packed, grids, trials };
}

function harvestClassicHardDiverse(dedup, rng) {
  const packed = [];
  const grids = [];
  // Balanced diversity across 64 Classic Hard seeds (shatters the 98.4% Skyscraper monopoly):
  //   - Subsets pool (naked_triple + hidden_triple + naked_quad): 18 seeds (all 3 represented: >=3 ht, >=2 nq)
  //   - X-Wing (pure no-skyscraper >= 12, plus 2 mixed): 14 seeds
  //   - Pure 2-String Kite (zero skyscraper): 26 seeds
  //   - Skyscraper showcase: 6 seeds
  //   - Hard global ceiling: total seeds containing skyscraper <= 24/64 (<= 37.5%, down from 98.4%!)
  const MAX_TOTAL_SKY = 24;
  const TARGET_SUBSETS = 18;
  const TARGET_XW_PURE = 12;
  const TARGET_XW_MIXED = 2;
  const TARGET_KITE_PURE = 26;
  const TARGET_SKY = 6;

  const counts = {
    naked_triple: 0,
    hidden_triple: 0,
    naked_quad: 0,
    x_wing_pure: 0,
    x_wing_mixed: 0,
    kite_pure: 0,
    skyscraper: 0,
    totalSky: 0,
    totalSubsets: 0,
    totalXW: 0,
    totalKite: 0,
  };

  let trials = 0;
  const maxTrials = 50000;
  const t0 = performance.now();

  const tryAcceptHard = (grid, sol, res) => {
    if (!res.solved || res.maxTier !== 3) return false;
    const t = res.techniquesUsed;
    const hasQuad = (t.naked_quad || 0) > 0;
    const hasHT = (t.hidden_triple || 0) > 0;
    const hasNT = (t.naked_triple || 0) > 0;
    const hasXW = (t.x_wing || 0) > 0;
    const hasKite = (t.two_string_kite || 0) > 0;
    const hasSky = (t.skyscraper || 0) > 0;

    // Decide candidate slot & preservation predicate BEFORE trimming
    let slot = null;
    let keepFn = null;
    let preferDropSky = false;

    const remSubsets = TARGET_SUBSETS - counts.totalSubsets;
    const needHT = Math.max(0, 3 - counts.hidden_triple);
    const needNQ = Math.max(0, 2 - counts.naked_quad);

    if (hasQuad && counts.totalSubsets < TARGET_SUBSETS && counts.naked_quad < 4) {
      slot = 'naked_quad';
      keepFn = (x) => (x.techniquesUsed.naked_quad || 0) > 0;
      preferDropSky = true;
    } else if (hasHT && counts.totalSubsets < TARGET_SUBSETS && counts.hidden_triple < 6) {
      slot = 'hidden_triple';
      keepFn = (x) => (x.techniquesUsed.hidden_triple || 0) > 0;
      preferDropSky = true;
    } else if (hasNT && counts.totalSubsets < TARGET_SUBSETS && (remSubsets > needHT + needNQ)) {
      slot = 'naked_triple';
      keepFn = (x) => (x.techniquesUsed.naked_triple || 0) > 0;
      preferDropSky = true;
    } else if (hasXW && (!hasSky ? counts.x_wing_pure < TARGET_XW_PURE : (counts.x_wing_pure < TARGET_XW_PURE || counts.x_wing_mixed < TARGET_XW_MIXED))) {
      slot = hasSky ? 'x_wing_any' : 'x_wing_pure';
      keepFn = (x) => (x.techniquesUsed.x_wing || 0) > 0 && (slot === 'x_wing_pure' ? !(x.techniquesUsed.skyscraper) : true);
      preferDropSky = true;
    } else if (hasKite && !hasSky && counts.kite_pure < TARGET_KITE_PURE) {
      slot = 'kite_pure';
      keepFn = (x) => (x.techniquesUsed.two_string_kite || 0) > 0 && !(x.techniquesUsed.skyscraper);
    } else if (hasSky && counts.skyscraper < TARGET_SKY && counts.totalSky < MAX_TOTAL_SKY) {
      slot = 'skyscraper';
      keepFn = (x) => (x.techniquesUsed.skyscraper || 0) > 0;
    } else {
      return false;
    }

    if (res.postCruxSingles > 36) return false;
    const trimmed = smartTrimClassic(grid, sol, 3, 22, 2, 33, res, rng, keepFn, preferDropSky);
    const r = trimmed.res;
    if (!r.solved || r.maxTier !== 3 || r.turn1Singles < 2 || r.postCruxSingles > 22 || r.givenCount > 33) return false;
    if (!keepFn(r)) return false;

    const finalSky = (r.techniquesUsed.skyscraper || 0) > 0;
    if (slot === 'x_wing_any') {
      if (!finalSky && counts.x_wing_pure < TARGET_XW_PURE) slot = 'x_wing_pure';
      else if (finalSky && counts.x_wing_mixed < TARGET_XW_MIXED) slot = 'x_wing_mixed';
      else return false;
    }
    if (finalSky && counts.totalSky >= MAX_TOTAL_SKY) return false;

    const enc = verifyAndAccept(trimmed.grid, 'classic', 3, r, dedup, grids, rng);
    if (!enc) return false;

    packed.push(enc);
    counts[slot]++;
    if (finalSky) counts.totalSky++;
    if (slot === 'naked_triple' || slot === 'hidden_triple' || slot === 'naked_quad') counts.totalSubsets++;
    if ((r.techniquesUsed.x_wing || 0) > 0) counts.totalXW++;
    if ((r.techniquesUsed.two_string_kite || 0) > 0) counts.totalKite++;
    return true;
  };

  // Phase 1: Fast 5-digit core + outer peel for pure zero-Skyscraper X-Wings & 2-String Kites (super fast!)
  let coreTrials = 0;
  while ((counts.x_wing_pure < TARGET_XW_PURE || counts.kite_pure < TARGET_KITE_PURE) && coreTrials < 45000) {
    coreTrials++;
    const sol = generateSolvedGrid('classic', rng);
    const g = Uint8Array.from(sol);
    const ds = new Set(rng.shuffled([1, 2, 3, 4, 5, 6, 7, 8, 9]).slice(0, 5));
    const pool = [];
    for (let i = 0; i < CELL_COUNT; i++) if (ds.has(sol[i])) pool.push(i);
    for (const idx of rng.shuffled(pool)) {
      const sv = g[idx];
      g[idx] = 0;
      if (countSolutionsMvr(g, 'classic', 2) !== 1) g[idx] = sv;
    }
    const rCore = solveHuman(g, 'classic');
    if (!rCore.solved || rCore.maxTier !== 3 || rCore.postCruxSingles > 22) continue;
    const tCore = rCore.techniquesUsed;
    if ((tCore.skyscraper || 0) > 0) continue;
    const isXW = (tCore.x_wing || 0) > 0 && counts.x_wing_pure < TARGET_XW_PURE;
    const isKite = !isXW && (tCore.two_string_kite || 0) > 0 && counts.kite_pure < TARGET_KITE_PURE;
    if (!isXW && !isKite) continue;

    // Peel outer givens down to 26..30 givens while preserving pure X-Wing / pure 2-String Kite & postCrux <= 22
    const targetG = 26 + (packed.length % 5);
    const filled = [];
    for (let i = 0; i < CELL_COUNT; i++) if (g[i] !== 0) filled.push(i);
    let cur = rCore;
    for (const idx of rng.shuffled(filled)) {
      if (cur.givenCount <= targetG) break;
      const sv = g[idx];
      g[idx] = 0;
      if (countSolutionsMvr(g, 'classic', 2) !== 1) { g[idx] = sv; continue; }
      const nxt = solveHuman(g, 'classic');
      const okTech = isXW ? ((nxt.techniquesUsed.x_wing || 0) > 0) : ((nxt.techniquesUsed.two_string_kite || 0) > 0);
      if (nxt.solved && nxt.maxTier === 3 && nxt.postCruxSingles <= 22 && !(nxt.techniquesUsed.skyscraper) && okTech) {
        cur = nxt;
      } else {
        g[idx] = sv;
      }
    }
    if (cur.givenCount <= 32 && cur.turn1Singles >= 2) {
      const enc = verifyAndAccept(g, 'classic', 3, cur, dedup, grids, rng);
      if (enc) {
        packed.push(enc);
        if (isXW) counts.x_wing_pure++;
        else counts.kite_pure++;
        if ((cur.techniquesUsed.x_wing || 0) > 0) counts.totalXW++;
        if ((cur.techniquesUsed.two_string_kite || 0) > 0) counts.totalKite++;
      }
    }
  }
  console.log(`  [CLASSIC/HARD Phase 1 digit-core] coreTrials=${coreTrials} n=${packed.length}/64 (${((performance.now() - t0) / 1000).toFixed(1)}s) counts=${JSON.stringify(counts)}`);

  // Phase 2: Minimal + 1-clue escalation + smart multi-pass trim for Subsets (NT/HT/NQ) + remaining slots
  while (packed.length < TARGET_PER_TIER && trials < maxTrials) {
    trials++;
    const sol = generateSolvedGrid('classic', rng);
    const grid = Uint8Array.from(sol);
    const order = rng.shuffled(Array.from({ length: CELL_COUNT }, (_, i) => i));
    let givens = CELL_COUNT;
    for (let i = 0; i < order.length && givens > 17; i++) {
      const idx = order[i];
      const saved = grid[idx];
      grid[idx] = 0;
      if (countSolutionsMvr(grid, 'classic', 2) === 1) givens--;
      else grid[idx] = saved;
    }

    const baseRes = solveHuman(grid, 'classic');
    if (baseRes.solved && baseRes.maxTier === 3) {
      if (tryAcceptHard(grid, sol, baseRes)) continue;
    } else if (!baseRes.solved || baseRes.maxTier === 4) {
      const empties = [];
      for (let i = 0; i < CELL_COUNT; i++) if (grid[i] === 0) empties.push(i);
      const probe = rng.shuffled(empties);
      const maxProbes = packed.length >= 56 ? 20 : 12;
      for (let k = 0; k < Math.min(maxProbes, probe.length); k++) {
        const idx = probe[k];
        grid[idx] = sol[idx];
        const r1 = solveHuman(grid, 'classic');
        if (r1.solved && r1.maxTier === 3) {
          const ok = tryAcceptHard(grid, sol, r1);
          grid[idx] = 0;
          if (ok) break;
        } else {
          grid[idx] = 0;
        }
      }
    }

    if (trials % 2500 === 0) {
      console.log(`  [CLASSIC/HARD Phase 2] trial=${trials} n=${packed.length}/64 (${((performance.now() - t0) / 1000).toFixed(1)}s) counts=${JSON.stringify(counts)}`);
    }
  }

  if (packed.length !== TARGET_PER_TIER) {
    throw new Error(`classic/hard harvested ${packed.length}/${TARGET_PER_TIER} in ${trials} trials (counts=${JSON.stringify(counts)})`);
  }
  return { packed, grids, trials: trials + coreTrials, counts };
}

function smartTrimVeinHard(gridInput, sol, maxPostCrux, minT1, maxGivens, baseRes, rng, keepFn, preferDropVeinTurbot = false) {
  let curRes = baseRes;
  const g = Uint8Array.from(gridInput);
  const vTurbotCount = (r) => (r.techniquesUsed.vein_two_string_kite || 0) + (r.techniquesUsed.vein_skyscraper || 0);
  for (let pass = 0; pass < 2; pass++) {
    let improved = false;
    const empties = [];
    for (let i = 0; i < CELL_COUNT; i++) {
      if (g[i] === 0 && !IS_VEIN_CELL[i]) empties.push(i);
    }
    const order = rng.shuffled(empties);
    for (let k = 0; k < order.length; k++) {
      if (curRes.givenCount >= maxGivens) break;
      const curVT = vTurbotCount(curRes);
      const needPc = curRes.postCruxSingles > maxPostCrux;
      const needT1 = curRes.turn1Singles < minT1;
      const wantDropVT = preferDropVeinTurbot && curVT > 0;
      if (!needPc && !needT1 && !wantDropVT) return { grid: g, res: curRes };
      const idx = order[k];
      g[idx] = sol[idx];
      if (countSolutionsMvr(g, 'classic', 2) < 2) {
        g[idx] = 0;
        continue;
      }
      const nxt = solveHuman(g, 'vein');
      if (
        nxt.solved
        && nxt.maxTier === 3
        && nxt.veinSteps >= 2
        && nxt.maxVeinTier >= 2
        && (!keepFn || keepFn(nxt))
      ) {
        const nxtVT = vTurbotCount(nxt);
        const pcBetter = needPc && nxt.postCruxSingles < curRes.postCruxSingles;
        const t1Better = needT1 && nxt.turn1Singles > curRes.turn1Singles && nxt.postCruxSingles <= Math.max(maxPostCrux + 2, curRes.postCruxSingles);
        const vtBetter = wantDropVT && nxtVT < curVT && nxt.postCruxSingles <= Math.max(maxPostCrux, curRes.postCruxSingles);
        if (pcBetter || t1Better || vtBetter) {
          curRes = nxt;
          improved = true;
          continue;
        }
      }
      g[idx] = 0;
    }
    if (!improved) break;
  }
  return { grid: g, res: curRes };
}

function harvestClassicExpertDiverse(dedup, rng) {
  const packed = [];
  const grids = [];
  // Wave-6 W6-S3-06 balanced Classic Expert diversity (64 seeds):
  //   - simple_coloring:  12 seeds (>= 8/64 hard quota)
  //   - swordfish:        10 seeds (combined SF + ER = 20/64, well above >= 8/64 quota)
  //   - empty_rectangle:  10 seeds
  //   - xyz_wing:         10 seeds
  //   - xy_wing:          12 seeds
  //   - w_wing:           10 seeds
  const TARGETS = {
    simple_coloring: 12,
    swordfish: 10,
    empty_rectangle: 10,
    xyz_wing: 10,
    xy_wing: 12,
    w_wing: 10,
  };
  const counts = {
    simple_coloring: 0,
    swordfish: 0,
    empty_rectangle: 0,
    xyz_wing: 0,
    xy_wing: 0,
    w_wing: 0,
  };

  let trials = 0;
  const maxTrials = 120000;
  const t0 = performance.now();

  const pickWantedSlot = (t) => {
    if ((t.simple_coloring || 0) > 0 && counts.simple_coloring < TARGETS.simple_coloring) return 'simple_coloring';
    if ((t.swordfish || 0) > 0 && counts.swordfish < TARGETS.swordfish) return 'swordfish';
    if ((t.empty_rectangle || 0) > 0 && counts.empty_rectangle < TARGETS.empty_rectangle) return 'empty_rectangle';
    if ((t.xyz_wing || 0) > 0 && counts.xyz_wing < TARGETS.xyz_wing) return 'xyz_wing';
    if ((t.xy_wing || 0) > 0 && counts.xy_wing < TARGETS.xy_wing) return 'xy_wing';
    if ((t.w_wing || 0) > 0 && counts.w_wing < TARGETS.w_wing) return 'w_wing';
    return null;
  };

  const tryPeelAndAccept = (gStart, sol, rStart, slot) => {
    const keepTech = (r) => (r.techniquesUsed[slot] || 0) > 0;
    const g = Uint8Array.from(gStart);
    let cur = rStart;

    // First trim if postCrux > 22 or turn1Singles < 2
    if (cur.postCruxSingles > 22 || cur.turn1Singles < 2) {
      const trimmed = smartTrimClassic(g, sol, 4, 22, 2, 34, cur, rng, keepTech, false);
      g.set(trimmed.grid);
      cur = trimmed.res;
    }
    if (!cur.solved || cur.maxTier !== 4 || cur.postCruxSingles > 22 || cur.turn1Singles < 2 || !keepTech(cur)) {
      return false;
    }

    // Peel outer givens down to natural Expert density (24..29 givens) while strictly preserving slot technique
    const targetG = 24 + (packed.length % 6);
    if (cur.givenCount > targetG) {
      const filled = [];
      for (let i = 0; i < CELL_COUNT; i++) if (g[i] !== 0) filled.push(i);
      for (const idx of rng.shuffled(filled)) {
        if (cur.givenCount <= targetG) break;
        const sv = g[idx];
        g[idx] = 0;
        if (countSolutionsMvr(g, 'classic', 2) !== 1) { g[idx] = sv; continue; }
        const nxt = solveHuman(g, 'classic');
        if (nxt.solved && nxt.maxTier === 4 && nxt.postCruxSingles <= 22 && nxt.turn1Singles >= 2 && keepTech(nxt)) {
          cur = nxt;
        } else {
          g[idx] = sv;
        }
      }
    }
    if (cur.givenCount > 33) return false;

    const enc = verifyAndAccept(g, 'classic', 4, cur, dedup, grids, rng);
    if (!enc) return false;
    packed.push(enc);
    counts[slot]++;
    return true;
  };

  while (packed.length < TARGET_PER_TIER && trials < maxTrials) {
    trials++;
    const sol = generateSolvedGrid('classic', rng);
    const g = Uint8Array.from(sol);
    const needRare = counts.simple_coloring < TARGETS.simple_coloring
      || counts.swordfish < TARGETS.swordfish
      || counts.empty_rectangle < TARGETS.empty_rectangle;

    // 4/5-digit core carving yields Simple Coloring, Swordfish & Empty Rectangle 20x faster than full random carve
    const numD = needRare ? ((trials % 3 === 0) ? 4 : 5) : ((trials % 2 === 0) ? 6 : 9);
    const ds = new Set(rng.shuffled([1, 2, 3, 4, 5, 6, 7, 8, 9]).slice(0, numD));
    const pool = [];
    for (let i = 0; i < CELL_COUNT; i++) if (ds.has(sol[i])) pool.push(i);
    for (const idx of rng.shuffled(pool)) {
      const sv = g[idx];
      g[idx] = 0;
      if (countSolutionsMvr(g, 'classic', 2) !== 1) g[idx] = sv;
    }

    const r = solveHuman(g, 'classic');
    if (r.solved && r.maxTier === 4) {
      const slot = pickWantedSlot(r.techniquesUsed);
      if (slot && r.postCruxSingles <= 34) {
        if (tryPeelAndAccept(g, sol, r, slot)) continue;
      }
    } else if (!r.solved && needRare) {
      // Lightweight 1-clue escalation on stalled core boards
      const emps = [];
      for (let i = 0; i < CELL_COUNT; i++) if (g[i] === 0) emps.push(i);
      for (const idx of rng.shuffled(emps).slice(0, 6)) {
        g[idx] = sol[idx];
        const r1 = solveHuman(g, 'classic');
        if (r1.solved && r1.maxTier === 4 && r1.postCruxSingles <= 34) {
          const slot = pickWantedSlot(r1.techniquesUsed);
          if (slot && tryPeelAndAccept(g, sol, r1, slot)) {
            g[idx] = 0;
            break;
          }
        }
        g[idx] = 0;
      }
    }

    if (trials % 4000 === 0) {
      console.log(`  [CLASSIC/EXPERT] trial=${trials} n=${packed.length}/64 (${((performance.now() - t0) / 1000).toFixed(1)}s) counts=${JSON.stringify(counts)}`);
    }
  }

  if (packed.length !== TARGET_PER_TIER) {
    throw new Error(`classic/expert harvested ${packed.length}/${TARGET_PER_TIER} in ${trials} trials (counts=${JSON.stringify(counts)})`);
  }
  return { packed, grids, trials, counts };
}

function harvestVeinHardDiverse(dedup, rng) {
  const packed = [];
  const grids = [];
  // Wave-6 W6-S3-06 balanced Thermal Vein Hard diversity (64 seeds):
  //   - pure_subsets  (Triples/Quads, ZERO vein_two_string_kite & ZERO vein_skyscraper):  2 seeds
  //   - pure_xwing    (X-Wing, ZERO vein_two_string_kite & ZERO vein_skyscraper):        14 seeds
  //   - pure_other    (Classic Kite/Skyscraper + Vein T2/Claiming, ZERO Vein Turbot):   18 seeds
  //   - vein_claiming (locked_candidates_vein_claiming + Hard, capped Vein Turbot):     10 seeds
  //   - mixed_subsets (Triples/Quads + Vein T2/T3, capped Vein Turbot):                 14 seeds
  //   - vein_turbot   (maxVeinTier===3 showcase: Vein Kite/Skyscraper):                  6 seeds
  // Hard caps: total vein_two_string_kite <= 30/64 & total vein_skyscraper <= 26/64 (down from 60 & 55!).
  const TARGETS = {
    pure_subsets: 2,
    pure_xwing: 14,
    pure_other: 18,
    vein_claiming: 10,
    mixed_subsets: 14,
    vein_turbot: 6,
  };
  const MAX_TOTAL_VKITE = 30;
  const MAX_TOTAL_VSKY = 26;

  const counts = {
    pure_subsets: 0,
    pure_xwing: 0,
    pure_other: 0,
    vein_claiming: 0,
    mixed_subsets: 0,
    vein_turbot: 0,
    totalVKite: 0,
    totalVSky: 0,
    totalSubsets: 0,
    totalXW: 0,
    totalVClaim: 0,
  };

  const hasSubset = (t) => (
    (t.naked_triple || 0) + (t.hidden_triple || 0) + (t.naked_quad || 0)
    + (t.naked_triple_vein || 0) + (t.hidden_triple_vein || 0) + (t.naked_quad_vein || 0)
  ) > 0;
  const hasVTurbot = (t) => (t.vein_two_string_kite || 0) > 0 || (t.vein_skyscraper || 0) > 0;

  let trials = 0;
  const maxTrials = 80000;
  const t0 = performance.now();

  const tryAcceptVeinHard = (grid, sol, res) => {
    if (!res.solved || res.maxTier !== 3 || res.veinSteps < 2 || res.maxVeinTier < 2) return false;
    if (res.postCruxSingles > 36) return false;
    const t = res.techniquesUsed;
    const sub = hasSubset(t);
    const xw = (t.x_wing || 0) > 0;
    const vClaim = (t.locked_candidates_vein_claiming || 0) > 0;
    const vt = hasVTurbot(t);

    let slot = null;
    let keepFn = null;
    let preferDropVT = false;

    if (sub && counts.pure_subsets < TARGETS.pure_subsets) {
      slot = 'pure_subsets';
      keepFn = (r) => hasSubset(r.techniquesUsed);
      preferDropVT = true;
    } else if (xw && counts.pure_xwing < TARGETS.pure_xwing) {
      slot = 'pure_xwing';
      keepFn = (r) => (r.techniquesUsed.x_wing || 0) > 0;
      preferDropVT = true;
    } else if (!vt && counts.pure_other < TARGETS.pure_other) {
      slot = 'pure_other';
      keepFn = (r) => !hasVTurbot(r.techniquesUsed);
    } else if (vClaim && counts.vein_claiming < TARGETS.vein_claiming) {
      slot = 'vein_claiming';
      keepFn = (r) => (r.techniquesUsed.locked_candidates_vein_claiming || 0) > 0;
      preferDropVT = true;
    } else if (sub && counts.mixed_subsets < TARGETS.mixed_subsets) {
      slot = 'mixed_subsets';
      keepFn = (r) => hasSubset(r.techniquesUsed);
      preferDropVT = true;
    } else if (res.maxVeinTier >= 3 && counts.vein_turbot < TARGETS.vein_turbot) {
      slot = 'vein_turbot';
      keepFn = (r) => r.maxVeinTier >= 3;
    } else {
      return false;
    }

    const trimmed = smartTrimVeinHard(grid, sol, 22, 2, 36, res, rng, keepFn, preferDropVT);
    const g = Uint8Array.from(trimmed.grid);
    let r = trimmed.res;

    // Peel excess givens (> 33) when harvesting from 5-digit core
    if (r.givenCount > 33) {
      const targetG = 27 + (packed.length % 5);
      const filled = [];
      for (let i = 0; i < CELL_COUNT; i++) if (g[i] !== 0 && !IS_VEIN_CELL[i]) filled.push(i);
      for (const idx of rng.shuffled(filled)) {
        if (r.givenCount <= targetG) break;
        const sv = g[idx];
        g[idx] = 0;
        if (countSolutionsMvr(g, 'vein', 2) !== 1) { g[idx] = sv; continue; }
        const nxt = solveHuman(g, 'vein');
        if (
          nxt.solved && nxt.maxTier === 3 && nxt.veinSteps >= 2 && nxt.maxVeinTier >= 2
          && nxt.postCruxSingles <= 22 && nxt.turn1Singles >= 2 && keepFn(nxt)
          && (!preferDropVT || !hasVTurbot(nxt.techniquesUsed) || hasVTurbot(r.techniquesUsed))
        ) {
          r = nxt;
        } else {
          g[idx] = sv;
        }
      }
    }

    if (!r.solved || r.maxTier !== 3 || r.veinSteps < 2 || r.maxVeinTier < 2 || r.turn1Singles < 2 || r.postCruxSingles > 22 || r.givenCount > 36) {
      return false;
    }
    if (!keepFn(r)) return false;

    const finalT = r.techniquesUsed;
    const finalVT = hasVTurbot(finalT);
    const finalVKite = (finalT.vein_two_string_kite || 0) > 0;
    const finalVSky = (finalT.vein_skyscraper || 0) > 0;

    if (slot === 'pure_subsets' && finalVT) {
      if (counts.mixed_subsets < TARGETS.mixed_subsets) slot = 'mixed_subsets';
      else return false;
    } else if (slot === 'pure_xwing' && finalVT) {
      return false;
    } else if (slot === 'pure_other' && finalVT) {
      return false;
    }

    if (finalVKite && counts.totalVKite >= MAX_TOTAL_VKITE) return false;
    if (finalVSky && counts.totalVSky >= MAX_TOTAL_VSKY) return false;

    const enc = verifyAndAccept(g, 'vein', 3, r, dedup, grids, rng);
    if (!enc) return false;

    packed.push(enc);
    counts[slot]++;
    if (finalVKite) counts.totalVKite++;
    if (finalVSky) counts.totalVSky++;
    if (hasSubset(finalT)) counts.totalSubsets++;
    if ((finalT.x_wing || 0) > 0) counts.totalXW++;
    if ((finalT.locked_candidates_vein_claiming || 0) > 0) counts.totalVClaim++;
    return true;
  };

  while (packed.length < TARGET_PER_TIER && trials < maxTrials) {
    trials++;
    const sol = generateSolvedGrid('vein', rng);
    const rect = findVeinDeadlyRect(sol, rng);
    if (!rect) continue;

    const g = Uint8Array.from(sol);
    const used = new Uint8Array(CELL_COUNT);
    const order = [];
    for (const c of rect) { order.push(c); used[c] = 1; }

    const needPureXW = counts.pure_xwing < TARGETS.pure_xwing;
    const onlyNeedPureSubsets = counts.pure_subsets < TARGETS.pure_subsets
      && counts.pure_xwing >= TARGETS.pure_xwing
      && counts.pure_other >= TARGETS.pure_other
      && counts.vein_claiming >= TARGETS.vein_claiming
      && counts.mixed_subsets >= TARGETS.mixed_subsets
      && counts.vein_turbot >= TARGETS.vein_turbot;
    const useDigitCore = needPureXW && (trials % 3 === 0);

    if (useDigitCore) {
      // 5-digit core + deadly rect quickly produces pure X-Wing & Vein-Claiming boards!
      const ds = new Set(rng.shuffled([1, 2, 3, 4, 5, 6, 7, 8, 9]).slice(0, 5));
      const pool = [];
      for (let i = 0; i < CELL_COUNT; i++) if (!used[i] && ds.has(sol[i])) pool.push(i);
      for (const c of rng.shuffled(pool)) order.push(c);
    } else {
      // Keep 5-7 M_alpha givens when hunting pure zero-Vein-Turbot subsets/X-Wings/Claiming
      const vRest = rng.shuffled(M_ALPHA_CELLS_SORTED.filter((c) => !used[c]));
      const openV = onlyNeedPureSubsets
        ? (1 + (trials % 2))
        : ((counts.vein_turbot < TARGETS.vein_turbot && trials % 5 === 0) ? 5 : (1 + (trials % 3)));
      for (let k = 0; k < Math.min(openV, vRest.length); k++) {
        order.push(vRest[k]);
        used[vRest[k]] = 1;
      }
      const outer = [];
      for (let i = 0; i < CELL_COUNT; i++) if (!used[i] && !IS_VEIN_CELL[i]) outer.push(i);
      for (const c of rng.shuffled(outer)) order.push(c);
    }

    for (const idx of order) {
      const sv = g[idx];
      g[idx] = 0;
      if (countSolutionsMvr(g, 'vein', 2) !== 1) g[idx] = sv;
    }
    if (countSolutionsMvr(g, 'classic', 2) < 2) continue;

    const r = solveHuman(g, 'vein');
    if (r.solved && r.maxTier === 3) {
      if (tryAcceptVeinHard(g, sol, r)) continue;
    } else if (!r.solved || r.maxTier === 4) {
      const emps = [];
      for (let i = 0; i < CELL_COUNT; i++) if (g[i] === 0 && !IS_VEIN_CELL[i]) emps.push(i);
      for (const idx of rng.shuffled(emps).slice(0, 8)) {
        g[idx] = sol[idx];
        if (countSolutionsMvr(g, 'classic', 2) >= 2) {
          const r1 = solveHuman(g, 'vein');
          if (r1.solved && r1.maxTier === 3 && tryAcceptVeinHard(g, sol, r1)) {
            g[idx] = 0;
            break;
          }
        }
        g[idx] = 0;
      }
    }

    if (trials % 2500 === 0) {
      console.log(`  [VEIN/HARD] trial=${trials} n=${packed.length}/64 (${((performance.now() - t0) / 1000).toFixed(1)}s) counts=${JSON.stringify(counts)}`);
    }
  }

  if (packed.length !== TARGET_PER_TIER) {
    throw new Error(`vein/hard harvested ${packed.length}/${TARGET_PER_TIER} in ${trials} trials (counts=${JSON.stringify(counts)})`);
  }
  return { packed, grids, trials, counts };
}

function smartTrimVeinExpert(gridInput, sol, baseRes, rng, keepFn, minVeinTier, preferDropVKite = false, preferDropVSC = false) {
  let curRes = baseRes;
  const g = Uint8Array.from(gridInput);
  for (let pass = 0; pass < 2; pass++) {
    let improved = false;
    const empties = [];
    for (let i = 0; i < CELL_COUNT; i++) {
      if (g[i] === 0 && !IS_VEIN_CELL[i]) empties.push(i);
    }
    const order = rng.shuffled(empties);
    for (let k = 0; k < order.length; k++) {
      if (curRes.givenCount >= 35) break;
      const curVK = curRes.techniquesUsed.vein_two_string_kite || 0;
      const curVSC = curRes.techniquesUsed.vein_simple_coloring || 0;
      const needPc = curRes.postCruxSingles > 22;
      const needT1 = curRes.turn1Singles < 2;
      const needCrux = curRes.cruxProgress < 0.25;
      const wantDropVK = preferDropVKite && curVK > 0;
      const wantDropVSC = (preferDropVSC && curVSC > 0) || curVSC > 4;
      if (!needPc && !needT1 && !needCrux && !wantDropVK && !wantDropVSC) return { grid: g, res: curRes };
      const idx = order[k];
      g[idx] = sol[idx];
      if (countSolutionsMvr(g, 'classic', 2) < 2) {
        g[idx] = 0;
        continue;
      }
      const nxt = solveHuman(g, 'vein');
      if (
        nxt.solved
        && nxt.maxTier === 4
        && nxt.veinSteps >= 2
        && nxt.maxVeinTier >= minVeinTier
        && (!keepFn || keepFn(nxt))
      ) {
        const nxtVK = nxt.techniquesUsed.vein_two_string_kite || 0;
        const nxtVSC = nxt.techniquesUsed.vein_simple_coloring || 0;
        const pcBetter = needPc && nxt.postCruxSingles < curRes.postCruxSingles;
        const t1Better = needT1 && nxt.turn1Singles > curRes.turn1Singles && nxt.postCruxSingles <= Math.max(24, curRes.postCruxSingles);
        const cruxBetter = needCrux && nxt.cruxProgress > curRes.cruxProgress && nxt.postCruxSingles <= Math.max(24, curRes.postCruxSingles);
        const vkBetter = wantDropVK && nxtVK < curVK && nxt.postCruxSingles <= Math.max(22, curRes.postCruxSingles) && nxt.cruxProgress >= Math.min(0.25, curRes.cruxProgress);
        const vscBetter = wantDropVSC && nxtVSC < curVSC && nxt.postCruxSingles <= Math.max(22, curRes.postCruxSingles) && nxt.cruxProgress >= Math.min(0.25, curRes.cruxProgress);
        if (pcBetter || t1Better || cruxBetter || vkBetter || vscBetter) {
          curRes = nxt;
          improved = true;
          continue;
        }
      }
      g[idx] = 0;
    }
    if (!improved) break;
  }
  return { grid: g, res: curRes };
}

function harvestVeinExpertDiverse(dedup, rng) {
  const packed = [];
  const grids = [];
  // Wave-7 W6-S3-05 balanced Thermal Vein Expert diversity (64 seeds):
  //   - cruxProgress >= 0.25 on 64/64 seeds (zero front-loaded opening walls!)
  //   - maxVeinTier === 4 on >= 58/64 seeds (<= 6 at maxVeinTier === 3; exceeds >= 56/64 bar)
  //   - vein_two_string_kite <= 38/64 (down from 58/64 = 90.6%; <= 42/64 bar)
  //   - vein_simple_coloring <= 32/64 (down from 44/64 = 68.8%; <= 36/64 bar; <= 4x per seed)
  //   - Higher Wings + Swordfish + Empty Rectangle representation across all T4 families
  const TARGETS = {
    swordfish: 5,
    empty_rectangle: 9,
    vein_xy_wing: 14,
    vein_xyz_wing: 10,
    vein_w_wing: 14,
    classic_wing_v4: 6,
    vein_coloring: 6,
  };
  const MAX_TOTAL_VKITE = 40;
  const MAX_TOTAL_VSC = 34;
  const MAX_V3_ONLY = 6;

  const counts = {
    swordfish: 0,
    empty_rectangle: 0,
    vein_xy_wing: 0,
    vein_xyz_wing: 0,
    vein_w_wing: 0,
    classic_wing_v4: 0,
    vein_coloring: 0,
    totalVKite: 0,
    totalVSC: 0,
    totalV4: 0,
    totalV3: 0,
  };

  let trials = 0;
  const maxTrials = 140000;
  const t0 = performance.now();

  const tryAcceptVeinExpert = (grid, sol, res) => {
    if (!res.solved || res.maxTier !== 4 || res.veinSteps < 2 || res.maxVeinTier < 3) return false;
    if (res.postCruxSingles > 36) return false;
    const t = res.techniquesUsed;
    const hasSF = (t.swordfish || 0) > 0;
    const hasER = (t.empty_rectangle || 0) > 0;
    const hasVXY = (t.vein_xy_wing || 0) > 0;
    const hasVXYZ = (t.vein_xyz_wing || 0) > 0;
    const hasVW = (t.vein_w_wing || 0) > 0;
    const hasCW = ((t.xy_wing || 0) + (t.xyz_wing || 0) + (t.w_wing || 0)) > 0;
    const hasVSC = (t.vein_simple_coloring || 0) > 0;

    let slot = null;
    let keepFn = null;
    let minVT = 4;
    if (hasSF && counts.swordfish < TARGETS.swordfish && (res.maxVeinTier === 4 || counts.totalV3 < MAX_V3_ONLY)) {
      slot = 'swordfish';
      minVT = counts.totalV3 < MAX_V3_ONLY ? 3 : 4;
      keepFn = (r) => (r.techniquesUsed.swordfish || 0) > 0;
    } else if (hasER && counts.empty_rectangle < TARGETS.empty_rectangle && (res.maxVeinTier === 4 || counts.totalV3 < MAX_V3_ONLY)) {
      slot = 'empty_rectangle';
      minVT = counts.totalV3 < MAX_V3_ONLY ? 3 : 4;
      keepFn = (r) => (r.techniquesUsed.empty_rectangle || 0) > 0;
    } else if (hasVXY && res.maxVeinTier === 4 && counts.vein_xy_wing < TARGETS.vein_xy_wing) {
      slot = 'vein_xy_wing';
      keepFn = (r) => (r.techniquesUsed.vein_xy_wing || 0) > 0;
    } else if (hasVXYZ && res.maxVeinTier === 4 && counts.vein_xyz_wing < TARGETS.vein_xyz_wing) {
      slot = 'vein_xyz_wing';
      keepFn = (r) => (r.techniquesUsed.vein_xyz_wing || 0) > 0;
    } else if (hasVW && res.maxVeinTier === 4 && counts.vein_w_wing < TARGETS.vein_w_wing) {
      slot = 'vein_w_wing';
      keepFn = (r) => (r.techniquesUsed.vein_w_wing || 0) > 0;
    } else if (hasCW && res.maxVeinTier === 4 && counts.classic_wing_v4 < TARGETS.classic_wing_v4) {
      slot = 'classic_wing_v4';
      keepFn = (r) => ((r.techniquesUsed.xy_wing || 0) + (r.techniquesUsed.xyz_wing || 0) + (r.techniquesUsed.w_wing || 0)) > 0;
    } else if (hasVSC && res.maxVeinTier === 4 && counts.vein_coloring < TARGETS.vein_coloring && counts.totalVSC < MAX_TOTAL_VSC) {
      slot = 'vein_coloring';
      keepFn = (r) => (r.techniquesUsed.vein_simple_coloring || 0) > 0;
    } else {
      return false;
    }

    const wantDropVK = counts.totalVKite >= MAX_TOTAL_VKITE - 12 || slot !== 'vein_coloring';
    const wantDropVSC = slot !== 'vein_coloring';
    const trimmed = smartTrimVeinExpert(grid, sol, res, rng, keepFn, minVT, wantDropVK, wantDropVSC);
    const g = Uint8Array.from(trimmed.grid);
    let r = trimmed.res;

    // Peel outer non-Vein givens down to natural Expert density (25..31) while preserving pacing & slot technique
    if (r.givenCount > 32 || r.cruxProgress < 0.25) {
      const targetG = 25 + (packed.length % 6);
      const filled = [];
      for (let i = 0; i < CELL_COUNT; i++) if (g[i] !== 0 && !IS_VEIN_CELL[i]) filled.push(i);
      for (const idx of rng.shuffled(filled)) {
        if (r.givenCount <= targetG && r.cruxProgress >= 0.25) break;
        const sv = g[idx];
        g[idx] = 0;
        if (countSolutionsMvr(g, 'vein', 2) !== 1) { g[idx] = sv; continue; }
        const nxt = solveHuman(g, 'vein');
        const curVK = (r.techniquesUsed.vein_two_string_kite || 0) > 0;
        const nxtVK = (nxt.techniquesUsed.vein_two_string_kite || 0) > 0;
        const curVSC = (r.techniquesUsed.vein_simple_coloring || 0) > 0;
        const nxtVSC = (nxt.techniquesUsed.vein_simple_coloring || 0) > 0;
        if (
          nxt.solved && nxt.maxTier === 4 && nxt.veinSteps >= 2 && nxt.maxVeinTier >= minVT
          && nxt.postCruxSingles <= 22 && nxt.turn1Singles >= 2 && keepFn(nxt)
          && (nxt.cruxProgress >= 0.25 || nxt.cruxProgress > r.cruxProgress)
          && (nxt.techniquesUsed.vein_simple_coloring || 0) <= 4
          && (!wantDropVK || !nxtVK || curVK)
          && (!wantDropVSC || !nxtVSC || curVSC)
        ) {
          r = nxt;
        } else {
          g[idx] = sv;
        }
      }
    }

    if (
      !r.solved || r.maxTier !== 4 || r.veinSteps < 2 || r.maxVeinTier < minVT
      || r.turn1Singles < 2 || r.postCruxSingles > 22 || r.cruxProgress < 0.25
      || r.givenCount > 34 || !keepFn(r)
    ) {
      return false;
    }

    const ft = r.techniquesUsed;
    const fVK = (ft.vein_two_string_kite || 0) > 0;
    const fVSC = (ft.vein_simple_coloring || 0) > 0;
    if ((ft.vein_simple_coloring || 0) > 4) return false;
    const isFishSlot = slot === 'swordfish' || slot === 'empty_rectangle';
    const remFish = Math.max(0, TARGETS.swordfish - counts.swordfish) + Math.max(0, TARGETS.empty_rectangle - counts.empty_rectangle);
    const vkCap = isFishSlot ? MAX_TOTAL_VKITE : (MAX_TOTAL_VKITE - Math.min(remFish, 6));
    const vscCap = isFishSlot ? MAX_TOTAL_VSC : (MAX_TOTAL_VSC - Math.min(remFish, 6));
    if (fVK && counts.totalVKite >= vkCap) return false;
    if (fVSC && counts.totalVSC >= vscCap) return false;
    if (r.maxVeinTier < 4 && counts.totalV3 >= MAX_V3_ONLY) return false;

    const enc = verifyAndAccept(g, 'vein', 4, r, dedup, grids, rng);
    if (!enc) return false;

    packed.push(enc);
    counts[slot]++;
    if (fVK) counts.totalVKite++;
    if (fVSC) counts.totalVSC++;
    if (r.maxVeinTier === 4) counts.totalV4++;
    else counts.totalV3++;
    return true;
  };

  while (packed.length < TARGET_PER_TIER && trials < maxTrials) {
    trials++;
    const sol = generateSolvedGrid('vein', rng);
    const rect = findVeinDeadlyRect(sol, rng);
    if (!rect) continue;

    const g = Uint8Array.from(sol);
    const used = new Uint8Array(CELL_COUNT);
    const order = [];
    for (const c of rect) { order.push(c); used[c] = 1; }

    const needFish = counts.swordfish < TARGETS.swordfish || counts.empty_rectangle < TARGETS.empty_rectangle;
    const onlyNeedFish = needFish && packed.length >= TARGET_PER_TIER - ((TARGETS.swordfish - counts.swordfish) + (TARGETS.empty_rectangle - counts.empty_rectangle));
    const modePick = trials % 4;
    if (onlyNeedFish || modePick === 0 || (needFish && modePick === 1)) {
      // 4/5-digit core + deadly rect yields Swordfish, Empty Rectangle & high cruxProgress 10x faster!
      const numD = onlyNeedFish ? ((trials % 3 === 0) ? 5 : 4) : ((needFish && trials % 2 === 0) ? 4 : 5);
      const ds = new Set(rng.shuffled([1, 2, 3, 4, 5, 6, 7, 8, 9]).slice(0, numD));
      const vRest = rng.shuffled(M_ALPHA_CELLS_SORTED.filter((c) => !used[c]));
      const openV = onlyNeedFish ? (1 + (trials % 3)) : (2 + (trials % 4));
      for (let k = 0; k < Math.min(openV, vRest.length); k++) {
        order.push(vRest[k]);
        used[vRest[k]] = 1;
      }
      const pool = [];
      for (let i = 0; i < CELL_COUNT; i++) if (!used[i] && ds.has(sol[i])) pool.push(i);
      for (const c of rng.shuffled(pool)) order.push(c);
    } else {
      // Balanced Vein carving: open 4-7 M_alpha cells + outer cells (keeps M_alpha active for Vein Wings!)
      const vRest = rng.shuffled(M_ALPHA_CELLS_SORTED.filter((c) => !used[c]));
      const openV = 4 + (trials % 4);
      for (let k = 0; k < Math.min(openV, vRest.length); k++) {
        order.push(vRest[k]);
        used[vRest[k]] = 1;
      }
      const outer = [];
      for (let i = 0; i < CELL_COUNT; i++) if (!used[i] && !IS_VEIN_CELL[i]) outer.push(i);
      for (const c of rng.shuffled(outer)) order.push(c);
    }

    for (const idx of order) {
      const sv = g[idx];
      g[idx] = 0;
      if (countSolutionsMvr(g, 'vein', 2) !== 1) g[idx] = sv;
    }
    if (countSolutionsMvr(g, 'classic', 2) < 2) continue;

    const r = solveHuman(g, 'vein');
    if (r.solved && r.maxTier === 4) {
      if (tryAcceptVeinExpert(g, sol, r)) continue;
    } else if (!r.solved) {
      // 1-clue escalation on stalled Vein boards quickly surfaces Vein XY/XYZ/W-Wings & ER/SF
      const emps = [];
      for (let i = 0; i < CELL_COUNT; i++) if (g[i] === 0 && !IS_VEIN_CELL[i]) emps.push(i);
      for (const idx of rng.shuffled(emps).slice(0, 8)) {
        g[idx] = sol[idx];
        if (countSolutionsMvr(g, 'classic', 2) >= 2) {
          const r1 = solveHuman(g, 'vein');
          if (r1.solved && r1.maxTier === 4 && tryAcceptVeinExpert(g, sol, r1)) {
            g[idx] = 0;
            break;
          }
        }
        g[idx] = 0;
      }
    }

    if (trials % 2500 === 0) {
      console.log(`  [VEIN/EXPERT] trial=${trials} n=${packed.length}/64 (${((performance.now() - t0) / 1000).toFixed(1)}s) counts=${JSON.stringify(counts)}`);
    }
  }

  if (packed.length !== TARGET_PER_TIER) {
    throw new Error(`vein/expert harvested ${packed.length}/${TARGET_PER_TIER} in ${trials} trials (counts=${JSON.stringify(counts)})`);
  }
  return { packed, grids, trials, counts };
}

function curateVeinMediumNonBridge(keptVeinMedium, rng) {
  // W6-S3-04: Restore 1-2 strictly non-bridge M_alpha givens ((3,6)=33, (4,4)=40, (5,2)=47)
  // on ~65.6% (42/64, inside 50-75% band) of vein.medium seeds while keeping r1, r7, c1, c7 bridge lines sparse
  // and preserving classicSolutions >= 2, veinSteps >= 2, maxVeinTier >= 2, turn1Singles >= 3, postCrux <= 22, minHamming >= 28.
  const grids = keptVeinMedium.map((s) => decodeSeed270(s));
  const packed = keptVeinMedium.slice();
  const targetTotalWithNonBridge = 42; // 42/64 = 65.625% (50-75% band)
  const targetTwoClue = 21;
  let withNonBridge = 0;
  let withTwo = 0;

  // Deterministic shuffled index order so non-bridge seeds distribute evenly across the 64-day cycle
  const idxs = rng.shuffled(Array.from({ length: keptVeinMedium.length }, (_, i) => i));
  const combos1 = [[0], [1], [2]];
  const combos2 = [[0, 1], [1, 2], [0, 2]];

  for (const idx of idxs) {
    if (withNonBridge >= targetTotalWithNonBridge) break;
    const base = grids[idx];
    const dlx0 = countSolutionsDlx(base, 'vein', 2);
    if (dlx0.count !== 1) continue;
    const sol = dlx0.solution;

    // Skip if already has non-bridge Vein givens
    let existingNB = 0;
    for (const vc of NON_BRIDGE_VEIN_CELLS) if (base[vc] !== 0) existingNB++;
    if (existingNB > 0) {
      withNonBridge++;
      if (existingNB >= 2) withTwo++;
      continue;
    }

    const wantTwo = withTwo < targetTwoClue;
    const tryOrder = wantTwo ? [...rng.shuffled(combos2), ...rng.shuffled(combos1)] : [...rng.shuffled(combos1), ...rng.shuffled(combos2)];
    let bestGrid = null;
    let bestRes = null;
    let bestAdded = 0;

    for (const combo of tryOrder) {
      if (bestGrid && combo.length < bestAdded) break;
      const g2 = Uint8Array.from(base);
      for (const bi of combo) g2[NON_BRIDGE_VEIN_CELLS[bi]] = sol[NON_BRIDGE_VEIN_CELLS[bi]];
      if (countSolutionsMvr(g2, 'classic', 2) < 2) continue;
      const r2 = solveHuman(g2, 'vein');
      if (!r2.solved || r2.maxTier !== 2 || r2.veinSteps < 2 || r2.maxVeinTier < 2 || r2.turn1Singles < 3 || r2.postCruxSingles > 22) continue;
      // Check pairwise Hamming against all other 63 vein.medium grids
      const others = grids.filter((_, k) => k !== idx);
      if (minPairwiseHamming(g2, others, 'vein') < MIN_HAMMING) continue;
      if (countSolutionsDlx(g2, 'vein', 2).count !== 1) continue;
      if (countSolutionsDlx(g2, 'classic', 2).count < 2) continue;
      const conv = verifyZeroNoteHintConvergence(g2, 'vein', 2, sol);
      if (!conv.ok) continue;
      if (!checkTenPermInvariance(g2, 'vein', r2, rng)) continue;
      if (!bestRes || r2.turn1Singles > bestRes.turn1Singles) {
        bestGrid = g2;
        bestRes = r2;
        bestAdded = combo.length;
      }
    }

    if (bestGrid) {
      grids[idx] = bestGrid;
      packed[idx] = encodeSeed270(bestGrid);
      withNonBridge++;
      if (bestAdded >= 2) withTwo++;
    }
  }
  return { packed, grids, withNonBridge, withTwo, withOne: withNonBridge - withTwo };
}

function repairVeinExpertDist2(keptVeinExpert, dedup, rng) {
  // W6-S3-01: Keep all valid dist>=2 vein.expert seeds and replace only the affected slots with
  // fresh maxVeinTier===4, cruxProgress>=0.25, minHamming>=28 seeds preserving all W6-S3-05 quotas.
  const packed = keptVeinExpert.slice();
  const grids = [];
  const badIndices = [];
  let totalVKite = 0;
  let totalVSC = 0;
  const MAX_TOTAL_VKITE = 40;
  const MAX_TOTAL_VSC = 34;

  for (let i = 0; i < keptVeinExpert.length; i++) {
    const g = decodeSeed270(keptVeinExpert[i]);
    const r = solveHuman(g, 'vein');
    const ok = r.solved && r.maxTier === 4 && r.veinSteps >= 2 && r.maxVeinTier >= 3
      && r.turn1Singles >= 2 && r.postCruxSingles <= 22 && r.cruxProgress >= 0.25
      && (r.techniquesUsed.vein_simple_coloring || 0) <= 4;
    if (ok) {
      const dlx = countSolutionsDlx(g, 'vein', 2);
      const conv = dlx.count === 1 ? verifyZeroNoteHintConvergence(g, 'vein', 4, dlx.solution) : { ok: false };
      if (dlx.count === 1 && countSolutionsDlx(g, 'classic', 2).count >= 2 && conv.ok && checkTenPermInvariance(g, 'vein', r, rng)) {
        dedup.seenMinlex.add(canonicalMinlex(g, 'vein'));
        dedup.seenModeSolutions.add(canonicalSolutionKey(dlx.solution, 'vein'));
        dedup.seenGlobalSolutions.add(relabelFirstAppearance(dlx.solution));
        grids.push(g);
        if (r.techniquesUsed.vein_two_string_kite) totalVKite++;
        if (r.techniquesUsed.vein_simple_coloring) totalVSC++;
        continue;
      }
    }
    badIndices.push(i);
  }

  if (!badIndices.length) return { packed, replaced: [], trials: 0 };

  let trials = 0;
  const maxTrials = 80000;
  let repPos = 0;

  const tryAcceptReplacement = (grid, sol, res) => {
    if (!res.solved || res.maxTier !== 4 || res.veinSteps < 2 || res.maxVeinTier !== 4 || res.postCruxSingles > 36) return false;
    const trimmed = smartTrimVeinExpert(grid, sol, res, rng, (x) => x.maxVeinTier === 4, 4, true, false);
    const g = Uint8Array.from(trimmed.grid);
    let r = trimmed.res;
    if (r.givenCount > 32 || r.cruxProgress < 0.25) {
      const targetG = 25 + (repPos % 6);
      const filled = [];
      for (let i = 0; i < CELL_COUNT; i++) if (g[i] !== 0 && !IS_VEIN_CELL[i]) filled.push(i);
      for (const idx of rng.shuffled(filled)) {
        if (r.givenCount <= targetG && r.cruxProgress >= 0.25) break;
        const sv = g[idx];
        g[idx] = 0;
        if (countSolutionsMvr(g, 'vein', 2) !== 1) { g[idx] = sv; continue; }
        const nxt = solveHuman(g, 'vein');
        if (
          nxt.solved && nxt.maxTier === 4 && nxt.veinSteps >= 2 && nxt.maxVeinTier === 4
          && nxt.postCruxSingles <= 22 && nxt.turn1Singles >= 2
          && (nxt.cruxProgress >= 0.25 || nxt.cruxProgress > r.cruxProgress)
          && (nxt.techniquesUsed.vein_simple_coloring || 0) <= 4
        ) {
          r = nxt;
        } else {
          g[idx] = sv;
        }
      }
    }
    if (
      !r.solved || r.maxTier !== 4 || r.veinSteps < 2 || r.maxVeinTier !== 4
      || r.turn1Singles < 2 || r.postCruxSingles > 22 || r.cruxProgress < 0.25
      || r.givenCount > 34 || (r.techniquesUsed.vein_simple_coloring || 0) > 4
    ) return false;
    if (r.techniquesUsed.vein_two_string_kite && totalVKite >= MAX_TOTAL_VKITE) return false;
    if (r.techniquesUsed.vein_simple_coloring && totalVSC >= MAX_TOTAL_VSC) return false;

    const enc = verifyAndAccept(g, 'vein', 4, r, dedup, grids, rng);
    if (!enc) return false;
    packed[badIndices[repPos++]] = enc;
    if (r.techniquesUsed.vein_two_string_kite) totalVKite++;
    if (r.techniquesUsed.vein_simple_coloring) totalVSC++;
    return true;
  };

  while (repPos < badIndices.length && trials < maxTrials) {
    trials++;
    const sol = generateSolvedGrid('vein', rng);
    const rect = findVeinDeadlyRect(sol, rng);
    if (!rect) continue;
    const g = Uint8Array.from(sol);
    const used = new Uint8Array(CELL_COUNT);
    const order = [];
    for (const c of rect) { order.push(c); used[c] = 1; }
    const vRest = rng.shuffled(M_ALPHA_CELLS_SORTED.filter((c) => !used[c]));
    const openV = 4 + (trials % 4);
    for (let k = 0; k < Math.min(openV, vRest.length); k++) { order.push(vRest[k]); used[vRest[k]] = 1; }
    const outer = [];
    for (let i = 0; i < CELL_COUNT; i++) if (!used[i] && !IS_VEIN_CELL[i]) outer.push(i);
    for (const c of rng.shuffled(outer)) order.push(c);
    for (const idx of order) {
      const sv = g[idx];
      g[idx] = 0;
      if (countSolutionsMvr(g, 'vein', 2) !== 1) g[idx] = sv;
    }
    if (countSolutionsMvr(g, 'classic', 2) < 2) continue;
    const r = solveHuman(g, 'vein');
    if (r.solved && r.maxTier === 4) {
      if (tryAcceptReplacement(g, sol, r)) continue;
    } else if (!r.solved) {
      const emps = [];
      for (let i = 0; i < CELL_COUNT; i++) if (g[i] === 0 && !IS_VEIN_CELL[i]) emps.push(i);
      for (const idx of rng.shuffled(emps).slice(0, 8)) {
        g[idx] = sol[idx];
        if (countSolutionsMvr(g, 'classic', 2) >= 2) {
          const r1 = solveHuman(g, 'vein');
          if (r1.solved && r1.maxTier === 4 && tryAcceptReplacement(g, sol, r1)) { g[idx] = 0; break; }
        }
        g[idx] = 0;
      }
    }
  }
  if (repPos !== badIndices.length) {
    throw new Error(`vein/expert repair replaced only ${repPos}/${badIndices.length} in ${trials} trials`);
  }
  return { packed, replaced: badIndices, trials };
}

function writePackedFile(banks, introPacked, ladderStep = 0) {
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
    '// GENERATED by tools/generate-seeds.mjs — verified DLX unique, True Vein Necessity,',
    '// 10-permutation solver invariant, minlex deduplicated, and 100% zero-note Stage-3 Hint convergent.',
    '// Zero stored solutions (decoded + transformed + MRV-solved synchronously in < 2.0 ms).',
    '',
    "const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';",
    'const B64_VAL = new Int8Array(128).fill(-1);',
    'for (let i = 0; i < 64; i++) B64_VAL[B64.charCodeAt(i)] = i;',
    '',
    'export const SEED_CHARS = 45;',
    "export const SEED_MODES = Object.freeze(['classic', 'vein']);",
    "export const SEED_TIERS = Object.freeze(['easy', 'medium', 'hard', 'expert']);",
    "export const INTRO_ALPHA_SEED_ID = 'intro-alpha-v1';",
    '',
    'export const SEED_BANK_META = Object.freeze({',
    '  version: 1,',
    '  seedChars: 45,',
    `  totalSeeds: ${totalSeeds},`,
    `  relaxationLadderStep: ${ladderStep},`,
    '  counts: Object.freeze({',
    `    classic: Object.freeze(${JSON.stringify(counts.classic)}),`,
    `    vein: Object.freeze(${JSON.stringify(counts.vein)}),`,
    '    intro: 1,',
    '  }),',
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
    "  let out = '';",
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
    "  if (typeof packed45 !== 'string' || packed45.length !== 45) {",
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
    "  return (mode === 'vein' || mode === 'thermal_vein' || mode === true) ? 'vein' : 'classic';",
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

  fs.writeFileSync(PACKED_PATH, lines.join('\n'), 'utf8');
  return { totalSeeds, bytes: fs.statSync(PACKED_PATH).size, counts };
}

async function main() {
  const tStart = performance.now();
  const reCurateAll = process.argv.includes('--all');
  const existing = await import(`file://${PACKED_PATH.replace(/\\/g, '/')}?t=${Date.now()}`);
  const introPacked = existing.PACKED_INTRO_ALPHA;

  const splitPacked = (str) => {
    const out = [];
    for (let i = 0; i < str.length; i += 45) out.push(str.slice(i, i + 45));
    return out;
  };

  const keptClassicEasy = splitPacked(existing.PACKED_BANKS.classic.easy);
  const keptClassicMedium = splitPacked(existing.PACKED_BANKS.classic.medium);
  const keptClassicHard = splitPacked(existing.PACKED_BANKS.classic.hard);
  const keptClassicExpert = splitPacked(existing.PACKED_BANKS.classic.expert);
  const keptVeinEasy = splitPacked(existing.PACKED_BANKS.vein.easy);
  const keptVeinMedium = splitPacked(existing.PACKED_BANKS.vein.medium);
  const keptVeinHard = splitPacked(existing.PACKED_BANKS.vein.hard);
  const keptVeinExpert = splitPacked(existing.PACKED_BANKS.vein.expert);

  const seenGlobalSolutions = new Set();
  const classicDedup = { seenMinlex: new Set(), seenModeSolutions: new Set(), seenGlobalSolutions };
  const veinDedup = { seenMinlex: new Set(), seenModeSolutions: new Set(), seenGlobalSolutions };

  const registerExisting = (packed45, mode, dedup) => {
    const g = decodeSeed270(packed45);
    const dlx = countSolutionsDlx(g, mode, 2);
    if (dlx.count !== 1) throw new Error(`Kept seed failed DLX uniqueness (${mode})`);
    dedup.seenMinlex.add(canonicalMinlex(g, mode));
    dedup.seenModeSolutions.add(canonicalSolutionKey(dlx.solution, mode));
    seenGlobalSolutions.add(relabelFirstAppearance(dlx.solution));
  };

  registerExisting(introPacked, 'vein', veinDedup);
  if (!reCurateAll) {
    for (const s of keptClassicEasy) registerExisting(s, 'classic', classicDedup);
    for (const s of keptClassicMedium) registerExisting(s, 'classic', classicDedup);
    for (const s of keptClassicHard) registerExisting(s, 'classic', classicDedup);
    for (const s of keptClassicExpert) registerExisting(s, 'classic', classicDedup);
    for (const s of keptVeinEasy) registerExisting(s, 'vein', veinDedup);
    for (const s of keptVeinHard) registerExisting(s, 'vein', veinDedup);
  }

  let classicEasyPacked = keptClassicEasy;
  let classicMediumPacked = keptClassicMedium;
  let classicHardPacked = keptClassicHard;
  let classicExpertPacked = keptClassicExpert;
  let veinEasyPacked = keptVeinEasy;
  let veinMediumPacked = keptVeinMedium;
  let veinHardPacked = keptVeinHard;
  let veinExpertPacked = keptVeinExpert;

  if (reCurateAll) {
    for (const s of keptVeinMedium) registerExisting(s, 'vein', veinDedup);
    const rngW5 = createRng('hsg-sudoku|wave5|seed-curation-v1');
    console.log('Harvesting classic/easy (33-38 givens, median >= 34)...');
    const cEasy = harvestClassicEasy(classicDedup, rngW5);
    classicEasyPacked = cEasy.packed;
    console.log(`  Done classic/easy in ${cEasy.trials} trials (${((performance.now() - tStart) / 1000).toFixed(1)}s)`);

    console.log('Harvesting vein/easy (33-38 givens, median >= 34, True Vein Necessity)...');
    const vEasy = harvestVeinEasy(veinDedup, rngW5);
    veinEasyPacked = vEasy.packed;
    console.log(`  Done vein/easy in ${vEasy.trials} trials (${((performance.now() - tStart) / 1000).toFixed(1)}s)`);

    console.log('Harvesting classic/medium (25-31 givens, postCrux <= 18)...');
    const cMed = harvestClassicMedium(classicDedup, rngW5);
    classicMediumPacked = cMed.packed;
    console.log(`  Done classic/medium in ${cMed.trials} trials (${((performance.now() - tStart) / 1000).toFixed(1)}s)`);

    console.log('Harvesting classic/hard (diverse Subsets / X-Wing / 2-String Kite / capped Skyscraper)...');
    const cHard = harvestClassicHardDiverse(classicDedup, rngW5);
    classicHardPacked = cHard.packed;
    console.log(`  Done classic/hard in ${cHard.trials} trials (${((performance.now() - tStart) / 1000).toFixed(1)}s) counts=${JSON.stringify(cHard.counts)}`);

    const rngW6 = createRng('hsg-sudoku|wave6|seed-curation-v1');
    console.log('Harvesting classic/expert (diverse Simple Coloring / Swordfish / Empty Rectangle / Wings)...');
    const cExp = harvestClassicExpertDiverse(classicDedup, rngW6);
    classicExpertPacked = cExp.packed;
    console.log(`  Done classic/expert in ${cExp.trials} trials (${((performance.now() - tStart) / 1000).toFixed(1)}s) counts=${JSON.stringify(cExp.counts)}`);

    console.log('Harvesting vein/hard (diverse Subsets / X-Wing / Vein-Claiming / capped Vein Turbot)...');
    const vHard = harvestVeinHardDiverse(veinDedup, rngW6);
    veinHardPacked = vHard.packed;
    console.log(`  Done vein/hard in ${vHard.trials} trials (${((performance.now() - tStart) / 1000).toFixed(1)}s) counts=${JSON.stringify(vHard.counts)}`);

    const rngW7 = createRng('hsg-sudoku|wave7|vein-expert-curation-v1');
    console.log('Harvesting vein/expert (cruxProgress >= 0.25, maxVeinTier=4 >= 58/64, capped Vein Kite/Coloring, diverse Wings/SF/ER)...');
    const vExp = harvestVeinExpertDiverse(veinDedup, rngW7);
    veinExpertPacked = vExp.packed;
    console.log(`  Done vein/expert in ${vExp.trials} trials (${((performance.now() - tStart) / 1000).toFixed(1)}s) counts=${JSON.stringify(vExp.counts)}`);
  } else {
    const rngW8 = createRng('hsg-sudoku|wave8|medium-nonbridge-and-expert-dist2-v1');
    console.log('Curating vein/medium non-bridge M_alpha givens (W6-S3-04)...');
    const vMed = curateVeinMediumNonBridge(keptVeinMedium, rngW8);
    veinMediumPacked = vMed.packed;
    for (const s of veinMediumPacked) registerExisting(s, 'vein', veinDedup);
    console.log(`  Done vein/medium: ${vMed.withNonBridge}/64 (${((vMed.withNonBridge / 64) * 100).toFixed(1)}%) with 1-2 non-bridge M_alpha givens (1-given=${vMed.withOne}, 2-given=${vMed.withTwo})`);

    console.log('Repairing dist>=2 affected vein/expert seeds (W6-S3-01)...');
    const vExpRep = repairVeinExpertDist2(keptVeinExpert, veinDedup, rngW8);
    veinExpertPacked = vExpRep.packed;
    console.log(`  Done vein/expert repair: replaced ${vExpRep.replaced.length} seeds [${vExpRep.replaced.join(', ')}] in ${vExpRep.trials} trials (${((performance.now() - tStart) / 1000).toFixed(1)}s)`);
  }

  const banks = {
    classic: {
      easy: classicEasyPacked,
      medium: classicMediumPacked,
      hard: classicHardPacked,
      expert: classicExpertPacked,
    },
    vein: {
      easy: veinEasyPacked,
      medium: veinMediumPacked,
      hard: veinHardPacked,
      expert: veinExpertPacked,
    },
  };

  const out = writePackedFile(banks, introPacked, 0);
  console.log(`Wrote ${PACKED_PATH}: ${out.totalSeeds} seeds, ${(out.bytes / 1024).toFixed(2)} KB (${((performance.now() - tStart) / 1000).toFixed(1)}s total)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
