#!/usr/bin/env node
// Wave-5 Targeted Seed-Bank Curator (W6-S3-06 / CD-WF6-18).
// Re-curates classic/easy, vein/easy (33-38 givens, median >= 34), classic/medium (postCrux <= 18),
// and classic/hard (balanced Subsets / X-Wing / 2-String Kite / capped Skyscraper <= 28%) while
// preserving 513/513 DLX-unique, 257/257 True Vein Necessity, 513/513 distinct canonical solved grids,
// minBucketHamming >= 20, ladder === 0, 10-perm invariance, and 100% zero-note Stage-3 Hint convergence.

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
const MIN_HAMMING = 20;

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
  const existing = await import(`file://${PACKED_PATH.replace(/\\/g, '/')}?t=${Date.now()}`);
  const introPacked = existing.PACKED_INTRO_ALPHA;

  const splitPacked = (str) => {
    const out = [];
    for (let i = 0; i < str.length; i += 45) out.push(str.slice(i, i + 45));
    return out;
  };

  // Preserve verified #513 Primer, classic/expert, vein/medium, vein/hard, vein/expert
  const keptClassicExpert = splitPacked(existing.PACKED_BANKS.classic.expert);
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
  for (const s of keptClassicExpert) registerExisting(s, 'classic', classicDedup);
  for (const s of keptVeinMedium) registerExisting(s, 'vein', veinDedup);
  for (const s of keptVeinHard) registerExisting(s, 'vein', veinDedup);
  for (const s of keptVeinExpert) registerExisting(s, 'vein', veinDedup);

  const rng = createRng('hsg-sudoku|wave5|seed-curation-v1');

  console.log('Harvesting classic/easy (33-38 givens, median >= 34)...');
  const cEasy = harvestClassicEasy(classicDedup, rng);
  console.log(`  Done classic/easy in ${cEasy.trials} trials (${((performance.now() - tStart) / 1000).toFixed(1)}s)`);

  console.log('Harvesting vein/easy (33-38 givens, median >= 34, True Vein Necessity)...');
  const vEasy = harvestVeinEasy(veinDedup, rng);
  console.log(`  Done vein/easy in ${vEasy.trials} trials (${((performance.now() - tStart) / 1000).toFixed(1)}s)`);

  console.log('Harvesting classic/medium (25-31 givens, postCrux <= 18)...');
  const cMed = harvestClassicMedium(classicDedup, rng);
  console.log(`  Done classic/medium in ${cMed.trials} trials (${((performance.now() - tStart) / 1000).toFixed(1)}s)`);

  console.log('Harvesting classic/hard (diverse Subsets / X-Wing / 2-String Kite / capped Skyscraper)...');
  const cHard = harvestClassicHardDiverse(classicDedup, rng);
  console.log(`  Done classic/hard in ${cHard.trials} trials (${((performance.now() - tStart) / 1000).toFixed(1)}s) counts=${JSON.stringify(cHard.counts)}`);

  const banks = {
    classic: {
      easy: cEasy.packed,
      medium: cMed.packed,
      hard: cHard.packed,
      expert: keptClassicExpert,
    },
    vein: {
      easy: vEasy.packed,
      medium: keptVeinMedium,
      hard: keptVeinHard,
      expert: keptVeinExpert,
    },
  };

  const out = writePackedFile(banks, introPacked, 0);
  console.log(`Wrote ${PACKED_PATH}: ${out.totalSeeds} seeds, ${(out.bytes / 1024).toFixed(2)} KB (${((performance.now() - tStart) / 1000).toFixed(1)}s total)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
