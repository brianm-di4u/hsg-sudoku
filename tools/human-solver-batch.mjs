// Build-only batch solver & puzzle grading analytics split out of runtime src/core/human-solver.js
// per Owner Decision OD-W1-03 (keeping shared/tools/inline.mjs verbatim and preserving 100%
// single-source Solver-Hint Parity via prepareSolverState + runSolverBatchScope).
// Zero per-step heap allocations inside solveHuman().

import {
  CELL_COUNT,
  PEERS_CLASSIC,
  PEERS_VEIN,
  isVeinMode,
} from '../src/core/houses.js';
import {
  ALL_DIGITS_MASK,
  POPCOUNT,
  TECHNIQUE_IDS,
  prepareSolverState,
  runSolverBatchScope,
} from '../src/core/human-solver.js';

const TECH_IDX = Object.create(null);
for (let i = 0; i < TECHNIQUE_IDS.length; i++) TECH_IDX[TECHNIQUE_IDS[i]] = i;

// Pre-allocated build-only batch scratch buffers (zero per-step heap allocations).
const batchGrid = new Uint8Array(CELL_COUNT);
const batchElim = new Uint16Array(CELL_COUNT);
const roundPlace = new Uint8Array(CELL_COUNT);
const roundElim = new Uint16Array(CELL_COUNT);
const techCounts = new Uint16Array(TECHNIQUE_IDS.length);
const t1SeenScratch = new Uint8Array(CELL_COUNT);

const batchState = {
  hits: 0,
};

function onBatchPlace(tech, cell, digit) {
  if (roundPlace[cell] === 0) {
    roundPlace[cell] = digit;
    batchState.hits++;
    techCounts[TECH_IDX[tech]]++;
  }
}

function onBatchElim(tech, cells, masks, nElims) {
  let hit = 0;
  for (let i = 0; i < nElims; i++) {
    const c = cells[i];
    const added = masks[i] & ~roundElim[c];
    if (added !== 0) {
      roundElim[c] |= added;
      batchState.hits += POPCOUNT[added];
      hit++;
    }
  }
  if (hit > 0) techCounts[TECH_IDX[tech]]++;
}

function runBatchScope(tier, veinScope) {
  batchState.hits = 0;
  if (tier === 1) roundPlace.fill(0);
  else roundElim.fill(0);
  runSolverBatchScope(tier, veinScope, onBatchPlace, onBatchElim);
  return batchState.hits;
}

export function solveHuman(gridInput, mode = 'classic', opts = {}) {
  const vein = isVeinMode(mode);
  const maxAllowedTier = opts.maxTier || 4;
  let givenCount = 0;
  for (let i = 0; i < CELL_COUNT; i++) {
    const v = gridInput[i] | 0;
    batchGrid[i] = v;
    batchElim[i] = opts.hintEliminatedMask ? (opts.hintEliminatedMask[i] & ALL_DIGITS_MASK) : 0;
    if (v !== 0) givenCount++;
  }
  techCounts.fill(0);

  const peersTbl = vein ? PEERS_VEIN : PEERS_CLASSIC;
  for (let i = 0; i < CELL_COUNT; i++) {
    const v = batchGrid[i];
    if (v === 0) continue;
    const peers = peersTbl[i];
    for (let k = 0; k < peers.length; k++) {
      if (batchGrid[peers[k]] === v) {
        return {
          solved: false,
          mode: vein ? 'vein' : 'classic',
          givenCount,
          filledCount: givenCount,
          maxTier: 0,
          maxVeinTier: 0,
          veinSteps: 0,
          turn1Singles: 0,
          postCruxSingles: CELL_COUNT - givenCount,
          cruxProgress: 0,
          rounds: 0,
          techniquesUsed: {},
          solution: null,
        };
      }
    }
  }

  prepareSolverState(batchGrid, batchElim, vein);
  let turn1Singles = 0;
  t1SeenScratch.fill(0);
  runBatchScope(1, false);
  for (let i = 0; i < CELL_COUNT; i++) {
    if (roundPlace[i] !== 0) { t1SeenScratch[i] = 1; turn1Singles++; }
  }
  if (vein) {
    runBatchScope(1, true);
    for (let i = 0; i < CELL_COUNT; i++) {
      if (roundPlace[i] !== 0 && t1SeenScratch[i] === 0) { t1SeenScratch[i] = 1; turn1Singles++; }
    }
  }
  techCounts.fill(0);

  let filled = givenCount;
  let maxTier = 0;
  let maxVeinTier = 0;
  let veinSteps = 0;
  let rounds = 0;
  let lastNonT1Filled = givenCount;
  let lastMaxTierFilled = givenCount;
  let sawNonT1 = false;

  while (filled < CELL_COUNT) {
    const cand = prepareSolverState(batchGrid, batchElim, vein);
    let dead = false;
    for (let i = 0; i < CELL_COUNT; i++) {
      if (batchGrid[i] === 0 && cand[i] === 0) { dead = true; break; }
    }
    if (dead) break;

    let applied = false;
    for (let tier = 1; !applied && tier <= maxAllowedTier; tier++) {
      const scopes = vein ? 2 : 1;
      for (let sc = 0; sc < scopes; sc++) {
        const veinScope = sc === 1;
        const count = runBatchScope(tier, veinScope);
        if (count > 0) {
          if (tier === 1) {
            for (let i = 0; i < CELL_COUNT; i++) {
              if (roundPlace[i] !== 0 && batchGrid[i] === 0) {
                batchGrid[i] = roundPlace[i];
                batchElim[i] = 0;
                filled++;
              }
            }
          } else {
            for (let i = 0; i < CELL_COUNT; i++) batchElim[i] |= roundElim[i];
            if (tier > maxTier) lastMaxTierFilled = filled;
            else if (tier === maxTier) lastMaxTierFilled = filled;
            lastNonT1Filled = filled;
            sawNonT1 = true;
          }
          if (tier > maxTier) maxTier = tier;
          if (veinScope) {
            if (tier > maxVeinTier) maxVeinTier = tier;
            veinSteps++;
          }
          rounds++;
          applied = true;
          break;
        }
      }
    }
    if (!applied) break;
  }

  const solved = filled === CELL_COUNT;
  const totalBlanks = CELL_COUNT - givenCount;
  const techniquesUsed = {};
  for (let i = 0; i < TECHNIQUE_IDS.length; i++) {
    if (techCounts[i] > 0) techniquesUsed[TECHNIQUE_IDS[i]] = techCounts[i];
  }

  return {
    solved,
    mode: vein ? 'vein' : 'classic',
    givenCount,
    filledCount: filled,
    maxTier,
    maxVeinTier,
    veinSteps,
    turn1Singles,
    postCruxSingles: solved ? (sawNonT1 ? (CELL_COUNT - lastNonT1Filled) : 0) : (CELL_COUNT - filled),
    cruxProgress: totalBlanks > 0 && sawNonT1 ? (lastMaxTierFilled - givenCount) / totalBlanks : 0,
    rounds,
    techniquesUsed,
    solution: solved ? Uint8Array.from(batchGrid) : null,
  };
}
