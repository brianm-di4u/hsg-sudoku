// Layer 1: Fixed-point tier-monotonic Human Technique Solver for Classic & Alpha Fault Thermal Vein.
// Imports strictly from Layer 0 (core/houses.js). Zero upward/circular imports; inline.mjs safe.
// Uses pre-allocated Uint16Array(81) bitmasks (bits 0..8 -> digits 1..9) with zero per-step heap
// allocations inside candidate evaluation. Build-only solveHuman() batch/harvest analytics live in
// tools/human-solver-batch.mjs (OD-W1-03) and share 100% of the technique collectors below.
// Globally bans Unique Rectangles (UR), BUG+1, forcing chains > 4 strong links, and guessing (CD-WF1-03).
// Never inspects Box <-> Vein locked intersections (|Vein ∩ Box| === 1, CD-WF1-04).

import {
  ADJ_CLASSIC,
  ADJ_VEIN,
  CELL_BOX,
  CELL_COL,
  CELL_COUNT,
  CELL_ROW,
  CLASSIC_HOUSE_COUNT,
  HOUSES,
  IS_VEIN_CELL,
  M_ALPHA_BRIDGES,
  M_ALPHA_CELLS_SORTED,
  PEERS_CLASSIC,
  PEERS_VEIN,
  TOTAL_HOUSE_COUNT,
  VEIN_HOUSE_INDEX,
  cellCoords,
  isVeinMode,
} from './houses.js';

export const ALL_DIGITS_MASK = 0x1ff;

export const DIGIT_BIT = new Uint16Array(10);
for (let d = 1; d <= 9; d++) DIGIT_BIT[d] = 1 << (d - 1);

export const POPCOUNT = new Uint8Array(512);
export const LOWEST_DIGIT = new Uint8Array(512);
for (let m = 1; m < 512; m++) {
  POPCOUNT[m] = POPCOUNT[m >> 1] + (m & 1);
  let b = 0;
  while (((m >> b) & 1) === 0) b++;
  LOWEST_DIGIT[m] = b + 1;
}

export function maskToDigits(mask) {
  const out = [];
  for (let d = 1; d <= 9; d++) {
    if (mask & DIGIT_BIT[d]) out.push(d);
  }
  return out;
}

export function formatCellCoord(idx) {
  const [r, c] = cellCoords(idx);
  return `Row ${r + 1}, Column ${c + 1}`;
}

function formatHousePlain(h) {
  const info = HOUSES[h];
  if (!info) return 'the grid';
  if (info.kind === 'col') return `Column ${info.unitIndex + 1}`;
  if (info.kind === 'vein') return 'Thermal Vein';
  return info.label;
}

function formatHouseWithArticle(h) {
  const info = HOUSES[h];
  if (!info) return 'the grid';
  if (info.kind === 'vein') return 'the Thermal Vein';
  return formatHousePlain(h);
}

function formatCellList(cells, maxShown = 4) {
  if (!cells || cells.length === 0) return 'the highlighted squares';
  const shown = cells.slice(0, maxShown).map(formatCellCoord);
  if (cells.length > maxShown) {
    return `${shown.join('; ')} (+${cells.length - maxShown} more)`;
  }
  if (shown.length === 1) return shown[0];
  if (shown.length === 2) return `${shown[0]} and ${shown[1]}`;
  return `${shown.slice(0, -1).join('; ')}; and ${shown[shown.length - 1]}`;
}

function formatTargetList(cells, suffix = '') {
  if (!cells || cells.length === 0) return 'the highlighted squares';
  if (cells.length <= 2) return formatCellList(cells, 2);
  return `${cells.length} highlighted squares${suffix}`;
}

function formatHouseGroup(houses) {
  if (!houses || houses.length === 0) return 'the grid';
  const first = HOUSES[houses[0]];
  if (first && (first.kind === 'row' || first.kind === 'col')) {
    const sameKind = houses.every((h) => HOUSES[h] && HOUSES[h].kind === first.kind);
    if (sameKind) {
      const nums = houses.map((h) => HOUSES[h].unitIndex + 1).join(', ');
      return `${first.kind === 'row' ? 'Rows' : 'Columns'} ${nums}`;
    }
  }
  return houses.map(formatHousePlain).join(', ');
}

function withArticle(label) {
  return /^[AEIOUX]/i.test(label) ? `an ${label}` : `a ${label}`;
}

export const TECHNIQUE_META = Object.freeze({
  full_house: Object.freeze({ tier: 1, rank: 1, usesVein: false, kind: 'placement', label: 'Full House' }),
  hidden_single: Object.freeze({ tier: 1, rank: 2, usesVein: false, kind: 'placement', label: 'Hidden Single' }),
  naked_single: Object.freeze({ tier: 1, rank: 3, usesVein: false, kind: 'placement', label: 'Naked Single' }),
  full_house_vein: Object.freeze({ tier: 1, rank: 4, usesVein: true, kind: 'placement', label: 'Thermal Vein Full House' }),
  hidden_single_vein: Object.freeze({ tier: 1, rank: 5, usesVein: true, kind: 'placement', label: 'Thermal Vein Hidden Single' }),
  naked_single_vein: Object.freeze({ tier: 1, rank: 6, usesVein: true, kind: 'placement', label: 'Naked Single via Thermal Vein' }),
  hidden_single_vein_peer: Object.freeze({ tier: 1, rank: 7, usesVein: true, kind: 'placement', label: 'Hidden Single via Thermal Vein' }),

  locked_candidates_pointing: Object.freeze({ tier: 2, rank: 1, usesVein: false, kind: 'elimination', label: 'Locked Candidates (Pointing)' }),
  locked_candidates_claiming: Object.freeze({ tier: 2, rank: 2, usesVein: false, kind: 'elimination', label: 'Locked Candidates (Claiming)' }),
  naked_pair: Object.freeze({ tier: 2, rank: 3, usesVein: false, kind: 'elimination', label: 'Naked Pair' }),
  hidden_pair: Object.freeze({ tier: 2, rank: 4, usesVein: false, kind: 'elimination', label: 'Hidden Pair' }),
  locked_candidates_vein_pointing: Object.freeze({ tier: 2, rank: 5, usesVein: true, kind: 'elimination', label: 'Vein ↔ Line Pointing Pair' }),
  locked_candidates_vein_claiming: Object.freeze({ tier: 2, rank: 6, usesVein: true, kind: 'elimination', label: 'Line ↔ Vein Claiming Pair' }),
  naked_pair_vein: Object.freeze({ tier: 2, rank: 7, usesVein: true, kind: 'elimination', label: 'Thermal Vein Naked Pair' }),
  hidden_pair_vein: Object.freeze({ tier: 2, rank: 8, usesVein: true, kind: 'elimination', label: 'Thermal Vein Hidden Pair' }),

  naked_triple: Object.freeze({ tier: 3, rank: 1, usesVein: false, kind: 'elimination', label: 'Naked Triple' }),
  hidden_triple: Object.freeze({ tier: 3, rank: 2, usesVein: false, kind: 'elimination', label: 'Hidden Triple' }),
  naked_quad: Object.freeze({ tier: 3, rank: 3, usesVein: false, kind: 'elimination', label: 'Naked Quad' }),
  x_wing: Object.freeze({ tier: 3, rank: 4, usesVein: false, kind: 'elimination', label: 'X-Wing' }),
  skyscraper: Object.freeze({ tier: 3, rank: 5, usesVein: false, kind: 'elimination', label: 'Skyscraper' }),
  two_string_kite: Object.freeze({ tier: 3, rank: 6, usesVein: false, kind: 'elimination', label: '2-String Kite' }),
  naked_triple_vein: Object.freeze({ tier: 3, rank: 7, usesVein: true, kind: 'elimination', label: 'Thermal Vein Naked Triple' }),
  hidden_triple_vein: Object.freeze({ tier: 3, rank: 8, usesVein: true, kind: 'elimination', label: 'Thermal Vein Hidden Triple' }),
  naked_quad_vein: Object.freeze({ tier: 3, rank: 9, usesVein: true, kind: 'elimination', label: 'Thermal Vein Naked Quad' }),
  vein_skyscraper: Object.freeze({ tier: 3, rank: 10, usesVein: true, kind: 'elimination', label: 'Vein-Bridged Skyscraper' }),
  vein_two_string_kite: Object.freeze({ tier: 3, rank: 11, usesVein: true, kind: 'elimination', label: 'Vein-Bridged 2-String Kite' }),

  xy_wing: Object.freeze({ tier: 4, rank: 1, usesVein: false, kind: 'elimination', label: 'XY-Wing' }),
  xyz_wing: Object.freeze({ tier: 4, rank: 2, usesVein: false, kind: 'elimination', label: 'XYZ-Wing' }),
  w_wing: Object.freeze({ tier: 4, rank: 3, usesVein: false, kind: 'elimination', label: 'W-Wing' }),
  swordfish: Object.freeze({ tier: 4, rank: 4, usesVein: false, kind: 'elimination', label: 'Swordfish' }),
  simple_coloring: Object.freeze({ tier: 4, rank: 5, usesVein: false, kind: 'elimination', label: 'Simple Coloring' }),
  empty_rectangle: Object.freeze({ tier: 4, rank: 6, usesVein: false, kind: 'elimination', label: 'Empty Rectangle' }),
  vein_xy_wing: Object.freeze({ tier: 4, rank: 7, usesVein: true, kind: 'elimination', label: 'Vein-Bridged XY-Wing' }),
  vein_xyz_wing: Object.freeze({ tier: 4, rank: 8, usesVein: true, kind: 'elimination', label: 'Vein-Bridged XYZ-Wing' }),
  vein_w_wing: Object.freeze({ tier: 4, rank: 9, usesVein: true, kind: 'elimination', label: 'Vein-Bridged W-Wing' }),
  vein_simple_coloring: Object.freeze({ tier: 4, rank: 10, usesVein: true, kind: 'elimination', label: 'Vein-Bridged Simple Coloring' }),
});

export const TECHNIQUE_IDS = Object.freeze(Object.keys(TECHNIQUE_META));

// Precomputed 54 Box<->Line intersections and 4 M_alpha Vein<->Line bridges.
const BOX_LINE_PAIRS = [];
for (let b = 0; b < 9; b++) {
  const boxHouse = 18 + b;
  const boxCells = HOUSES[boxHouse].cells;
  const br = ((b / 3) | 0) * 3;
  const bc = (b % 3) * 3;
  for (let axis = 0; axis < 2; axis++) {
    for (let off = 0; off < 3; off++) {
      const lineIdx = axis === 0 ? br + off : bc + off;
      const lineHouse = axis === 0 ? lineIdx : 9 + lineIdx;
      const lineCells = HOUSES[lineHouse].cells;
      const inter = [];
      const lineOnly = [];
      const srcOnly = [];
      for (let i = 0; i < 9; i++) {
        const c = lineCells[i];
        if (CELL_BOX[c] === b) inter.push(c);
        else lineOnly.push(c);
      }
      for (let i = 0; i < 9; i++) {
        const c = boxCells[i];
        if ((axis === 0 ? CELL_ROW[c] : CELL_COL[c]) !== lineIdx) srcOnly.push(c);
      }
      BOX_LINE_PAIRS.push(Object.freeze({
        srcHouse: boxHouse,
        lineHouse,
        inter: Uint8Array.from(inter),
        lineOnly: Uint8Array.from(lineOnly),
        srcOnly: Uint8Array.from(srcOnly),
      }));
    }
  }
}

const VEIN_LINE_PAIRS = M_ALPHA_BRIDGES.map((br) => {
  const set = new Set(br.cells);
  const lineOnly = Array.from(HOUSES[br.houseIndex].cells).filter((c) => !set.has(c));
  const srcOnly = M_ALPHA_CELLS_SORTED.filter((c) => !set.has(c));
  return Object.freeze({
    srcHouse: VEIN_HOUSE_INDEX,
    lineHouse: br.houseIndex,
    inter: Uint8Array.from(br.cells),
    lineOnly: Uint8Array.from(lineOnly),
    srcOnly: Uint8Array.from(srcOnly),
  });
});

// Pre-allocated scratch buffers (zero per-step heap allocations during search).
const workGrid = new Uint8Array(CELL_COUNT);
const workElim = new Uint16Array(CELL_COUNT);
const workCand = new Uint16Array(CELL_COUNT);
const workClassicCand = new Uint16Array(CELL_COUNT);

const tmpElimCell = new Uint8Array(CELL_COUNT);
const tmpElimMask = new Uint16Array(CELL_COUNT);
const rowDigitMask = new Uint16Array(9);
const colDigitMask = new Uint16Array(9);
const rowPairA = new Uint8Array(9);
const rowPairB = new Uint8Array(9);
const colPairA = new Uint8Array(9);
const colPairB = new Uint8Array(9);
const conjPairU = new Uint8Array(64);
const conjPairV = new Uint8Array(64);
const conjPairH = new Uint8Array(64);
const conjAdj = new Uint8Array(CELL_COUNT * 8);
const conjAdjHouse = new Uint8Array(CELL_COUNT * 8);
const conjDeg = new Uint8Array(CELL_COUNT);
const bfsDist = new Int8Array(CELL_COUNT);
const bfsQueue = new Uint8Array(CELL_COUNT);
const bfsParent = new Int8Array(CELL_COUNT);
const bfsViaVein = new Uint8Array(CELL_COUNT);
const bivalueList = new Uint8Array(CELL_COUNT);
const trivalueList = new Uint8Array(CELL_COUNT);
const emptyCells = new Uint8Array(9);
const digitPosMask = new Uint16Array(10);
const erCellList = new Uint8Array(9);

// Mutable capture state object (never reassigned export let).
const stepCapture = {
  best: null,
  batchPlace: null,
  batchElim: null,
};

export function derivedValidMask(grid, idx, mode = 'classic') {
  if (grid[idx] !== 0) return 0;
  const peers = isVeinMode(mode) ? PEERS_VEIN[idx] : PEERS_CLASSIC[idx];
  let used = 0;
  for (let i = 0; i < peers.length; i++) {
    const v = grid[peers[i]];
    if (v >= 1 && v <= 9) used |= DIGIT_BIT[v];
  }
  return ALL_DIGITS_MASK & ~used;
}

export function fillDerivedCandidates(grid, mode, outCand) {
  const peersTbl = isVeinMode(mode) ? PEERS_VEIN : PEERS_CLASSIC;
  for (let i = 0; i < CELL_COUNT; i++) {
    if (grid[i] !== 0) { outCand[i] = 0; continue; }
    const peers = peersTbl[i];
    let used = 0;
    for (let k = 0; k < peers.length; k++) {
      const v = grid[peers[k]];
      if (v >= 1 && v <= 9) used |= DIGIT_BIT[v];
    }
    outCand[i] = ALL_DIGITS_MASK & ~used;
  }
  return outCand;
}

export function fillEffectiveCandidates(grid, mode, hintEliminatedMask, outCand) {
  fillDerivedCandidates(grid, mode, outCand);
  if (hintEliminatedMask) {
    for (let i = 0; i < CELL_COUNT; i++) outCand[i] &= ~hintEliminatedMask[i];
  }
  return outCand;
}

function recomputeWorkCandidates(vein) {
  for (let i = 0; i < CELL_COUNT; i++) {
    if (workGrid[i] !== 0) { workClassicCand[i] = 0; workCand[i] = 0; continue; }
    const elim = workElim[i];
    const cPeers = PEERS_CLASSIC[i];
    let cUsed = 0;
    for (let k = 0; k < cPeers.length; k++) {
      const v = workGrid[cPeers[k]];
      if (v !== 0) cUsed |= DIGIT_BIT[v];
    }
    const cMask = (ALL_DIGITS_MASK & ~cUsed) & ~elim;
    workClassicCand[i] = cMask;
    if (!vein || IS_VEIN_CELL[i] === 0) {
      workCand[i] = cMask;
    } else {
      let vUsed = cUsed;
      for (let k = 0; k < 9; k++) {
        const vc = M_ALPHA_CELLS_SORTED[k];
        if (vc !== i && workGrid[vc] !== 0) vUsed |= DIGIT_BIT[workGrid[vc]];
      }
      workCand[i] = (ALL_DIGITS_MASK & ~vUsed) & ~elim;
    }
  }
}

function isBetterStep(best, cand) {
  if (!best) return true;
  if (cand.rank !== best.rank) return cand.rank < best.rank;
  if (cand.primaryCell !== best.primaryCell) return cand.primaryCell < best.primaryCell;
  if (cand.primaryDigit !== best.primaryDigit) return cand.primaryDigit < best.primaryDigit;
  const aLen = cand.targetKey.length;
  const bLen = best.targetKey.length;
  if (aLen !== bLen) return aLen > bLen;
  for (let i = 0; i < aLen; i++) {
    if (cand.targetKey[i] !== best.targetKey[i]) return cand.targetKey[i] < best.targetKey[i];
  }
  return false;
}

function buildStep(technique, houses, proofCells, placements, eliminations) {
  const meta = TECHNIQUE_META[technique];
  let primaryCell = 81;
  let primaryDigit = 10;
  const targetKey = [];
  if (placements.length > 0) {
    primaryCell = placements[0].cell;
    primaryDigit = placements[0].digit;
    targetKey.push(primaryCell * 10 + primaryDigit);
  } else if (eliminations.length > 0) {
    eliminations.sort((a, b) => a.cell - b.cell);
    for (let i = 0; i < eliminations.length; i++) {
      const e = eliminations[i];
      const d = LOWEST_DIGIT[e.mask];
      if (e.cell < primaryCell || (e.cell === primaryCell && d < primaryDigit)) {
        primaryCell = e.cell;
        primaryDigit = d;
      }
      targetKey.push(e.cell * 512 + e.mask);
    }
  }
  return {
    technique,
    techniqueLabel: meta.label,
    tier: meta.tier,
    rank: meta.rank,
    usesVein: meta.usesVein,
    kind: meta.kind,
    houses,
    proofCells,
    placements,
    eliminations,
    primaryCell,
    primaryDigit,
    targetKey,
  };
}

// Unified single-step / build-bridge emitter for elimination & placement techniques.
function emitElims(tech, nElims, housesFn, proofFn) {
  if (nElims === 0) return;
  if (stepCapture.batchElim) {
    stepCapture.batchElim(tech, tmpElimCell, tmpElimMask, nElims);
    return;
  }
  const elims = [];
  for (let i = 0; i < nElims; i++) {
    const m = tmpElimMask[i];
    elims.push({ cell: tmpElimCell[i], mask: m, digits: maskToDigits(m) });
  }
  const step = buildStep(tech, housesFn(), proofFn(), [], elims);
  if (isBetterStep(stepCapture.best, step)) stepCapture.best = step;
}

function emitPlacement(tech, cell, digit, housesFn, proofFn) {
  if (stepCapture.batchPlace) {
    stepCapture.batchPlace(tech, cell, digit);
    return;
  }
  const step = buildStep(tech, housesFn(), proofFn(), [{ cell, digit }], []);
  if (isBetterStep(stepCapture.best, step)) stepCapture.best = step;
}

// ============================================================================
// TIER 1: Full House, Hidden Single, Naked Single (Classic vs. Thermal Vein)
// ============================================================================

function collectT1Classic() {
  for (let h = 0; h < CLASSIC_HOUSE_COUNT; h++) {
    const cells = HOUSES[h].cells;
    let emptyIdx = -1;
    let empties = 0;
    let used = 0;
    for (let k = 0; k < 9; k++) {
      const c = cells[k];
      const v = workGrid[c];
      if (v === 0) { emptyIdx = c; empties++; }
      else used |= DIGIT_BIT[v];
    }
    if (empties === 1) {
      const rem = ALL_DIGITS_MASK & ~used;
      if (POPCOUNT[rem] === 1 && (workClassicCand[emptyIdx] & rem) !== 0) {
        emitPlacement('full_house', emptyIdx, LOWEST_DIGIT[rem], () => [h], () => [emptyIdx]);
      }
    }
  }
  if (stepCapture.best) return;

  for (let h = 0; h < CLASSIC_HOUSE_COUNT; h++) {
    const cells = HOUSES[h].cells;
    let placed = 0;
    for (let k = 0; k < 9; k++) {
      const v = workGrid[cells[k]];
      if (v !== 0) placed |= DIGIT_BIT[v];
    }
    for (let d = 1; d <= 9; d++) {
      const bit = DIGIT_BIT[d];
      if (placed & bit) continue;
      let hitCell = -1;
      let hits = 0;
      for (let k = 0; k < 9; k++) {
        const c = cells[k];
        if (workClassicCand[c] & bit) { hitCell = c; hits++; if (hits > 1) break; }
      }
      if (hits === 1) emitPlacement('hidden_single', hitCell, d, () => [h], () => [hitCell]);
    }
  }
  if (stepCapture.best) return;

  for (let c = 0; c < CELL_COUNT; c++) {
    if (workGrid[c] !== 0) continue;
    const m = workClassicCand[c];
    if (POPCOUNT[m] === 1) {
      emitPlacement(
        'naked_single',
        c,
        LOWEST_DIGIT[m],
        () => [CELL_ROW[c], 9 + CELL_COL[c], 18 + CELL_BOX[c]],
        () => [c],
      );
    }
  }
}

function collectT1Vein() {
  const vCells = HOUSES[VEIN_HOUSE_INDEX].cells;
  let emptyIdx = -1;
  let empties = 0;
  let vUsed = 0;
  for (let k = 0; k < 9; k++) {
    const c = vCells[k];
    const v = workGrid[c];
    if (v === 0) { emptyIdx = c; empties++; }
    else vUsed |= DIGIT_BIT[v];
  }
  if (empties === 1) {
    const rem = ALL_DIGITS_MASK & ~vUsed;
    if (POPCOUNT[rem] === 1 && (workCand[emptyIdx] & rem) !== 0) {
      emitPlacement('full_house_vein', emptyIdx, LOWEST_DIGIT[rem], () => [VEIN_HOUSE_INDEX], () => [emptyIdx]);
    }
  }
  if (stepCapture.best) return;

  for (let d = 1; d <= 9; d++) {
    const bit = DIGIT_BIT[d];
    if (vUsed & bit) continue;
    let hitCell = -1;
    let hits = 0;
    for (let k = 0; k < 9; k++) {
      const c = vCells[k];
      if (workCand[c] & bit) { hitCell = c; hits++; if (hits > 1) break; }
    }
    if (hits === 1) emitPlacement('hidden_single_vein', hitCell, d, () => [VEIN_HOUSE_INDEX], () => [hitCell]);
  }
  if (stepCapture.best) return;

  for (let k = 0; k < 9; k++) {
    const c = M_ALPHA_CELLS_SORTED[k];
    if (workGrid[c] !== 0) continue;
    const vm = workCand[c];
    if (POPCOUNT[vm] === 1 && POPCOUNT[workClassicCand[c]] > 1) {
      emitPlacement(
        'naked_single_vein',
        c,
        LOWEST_DIGIT[vm],
        () => [VEIN_HOUSE_INDEX, CELL_ROW[c], 9 + CELL_COL[c], 18 + CELL_BOX[c]],
        () => {
          const proof = [c];
          const blocked = workClassicCand[c] & ~vm;
          for (let j = 0; j < 9 && proof.length < 4; j++) {
            const vc = M_ALPHA_CELLS_SORTED[j];
            if (vc !== c && workGrid[vc] !== 0 && (blocked & DIGIT_BIT[workGrid[vc]])) proof.push(vc);
          }
          return proof;
        },
      );
    }
  }
  if (stepCapture.best) return;

  for (let h = 0; h < CLASSIC_HOUSE_COUNT; h++) {
    const cells = HOUSES[h].cells;
    let placed = 0;
    for (let k = 0; k < 9; k++) {
      const v = workGrid[cells[k]];
      if (v !== 0) placed |= DIGIT_BIT[v];
    }
    for (let d = 1; d <= 9; d++) {
      const bit = DIGIT_BIT[d];
      if (placed & bit) continue;
      let hitCell = -1;
      let vHits = 0;
      let cHits = 0;
      let blockedCell = -1;
      for (let k = 0; k < 9; k++) {
        const c = cells[k];
        if (workCand[c] & bit) { hitCell = c; vHits++; }
        if (workClassicCand[c] & bit) {
          cHits++;
          if (!(workCand[c] & bit) && blockedCell < 0) blockedCell = c;
        }
      }
      if (vHits === 1 && cHits > 1) {
        emitPlacement(
          'hidden_single_vein_peer',
          hitCell,
          d,
          () => [h, VEIN_HOUSE_INDEX],
          () => {
            const proof = [hitCell];
            if (blockedCell >= 0) proof.push(blockedCell);
            for (let j = 0; j < 9; j++) {
              const vc = M_ALPHA_CELLS_SORTED[j];
              if (workGrid[vc] === d) { proof.push(vc); break; }
            }
            return proof;
          },
        );
      }
    }
  }
}

// ============================================================================
// TIER 2: Locked Candidates (Box<->Line & Vein<->Line), Naked/Hidden Pairs
// ============================================================================

function collectLockedCandidates(veinScope) {
  const pairs = veinScope ? VEIN_LINE_PAIRS : BOX_LINE_PAIRS;
  const ptTech = veinScope ? 'locked_candidates_vein_pointing' : 'locked_candidates_pointing';
  const clTech = veinScope ? 'locked_candidates_vein_claiming' : 'locked_candidates_claiming';

  for (let i = 0; i < pairs.length; i++) {
    const p = pairs[i];
    for (let d = 1; d <= 9; d++) {
      const bit = DIGIT_BIT[d];
      let ic = 0;
      for (let k = 0; k < p.inter.length; k++) {
        if (workCand[p.inter[k]] & bit) ic++;
      }
      if (ic < 2) continue;

      let srcOut = false;
      for (let k = 0; k < p.srcOnly.length; k++) {
        if (workCand[p.srcOnly[k]] & bit) { srcOut = true; break; }
      }
      if (!srcOut) {
        let n = 0;
        for (let k = 0; k < p.lineOnly.length; k++) {
          const c = p.lineOnly[k];
          if (workCand[c] & bit) { tmpElimCell[n] = c; tmpElimMask[n++] = bit; }
        }
        emitElims(ptTech, n, () => [p.srcHouse, p.lineHouse], () => {
          const pr = [];
          for (let k = 0; k < p.inter.length; k++) if (workCand[p.inter[k]] & bit) pr.push(p.inter[k]);
          return pr;
        });
      }

      let lineOut = false;
      for (let k = 0; k < p.lineOnly.length; k++) {
        if (workCand[p.lineOnly[k]] & bit) { lineOut = true; break; }
      }
      if (!lineOut) {
        let n = 0;
        for (let k = 0; k < p.srcOnly.length; k++) {
          const c = p.srcOnly[k];
          if (workCand[c] & bit) { tmpElimCell[n] = c; tmpElimMask[n++] = bit; }
        }
        emitElims(clTech, n, () => [p.lineHouse, p.srcHouse], () => {
          const pr = [];
          for (let k = 0; k < p.inter.length; k++) if (workCand[p.inter[k]] & bit) pr.push(p.inter[k]);
          return pr;
        });
      }
    }
  }
}

function collectNakedSubsets(hStart, hEnd, size, tech) {
  for (let h = hStart; h < hEnd; h++) {
    const cells = HOUSES[h].cells;
    let nE = 0;
    for (let k = 0; k < 9; k++) if (workCand[cells[k]] !== 0) emptyCells[nE++] = cells[k];
    if (nE <= size) continue;

    if (size === 2) {
      for (let i = 0; i < nE; i++) {
        const c1 = emptyCells[i];
        const m1 = workCand[c1];
        if (POPCOUNT[m1] !== 2) continue;
        for (let j = i + 1; j < nE; j++) {
          const c2 = emptyCells[j];
          if (workCand[c2] !== m1) continue;
          let n = 0;
          for (let k = 0; k < nE; k++) {
            if (k === i || k === j) continue;
            const rem = workCand[emptyCells[k]] & m1;
            if (rem !== 0) { tmpElimCell[n] = emptyCells[k]; tmpElimMask[n++] = rem; }
          }
          emitElims(tech, n, () => [h], () => [c1, c2]);
        }
      }
    } else if (size === 3) {
      for (let i = 0; i < nE; i++) {
        const m1 = workCand[emptyCells[i]];
        if (POPCOUNT[m1] < 2 || POPCOUNT[m1] > 3) continue;
        for (let j = i + 1; j < nE; j++) {
          const m2 = workCand[emptyCells[j]];
          if (POPCOUNT[m2] < 2 || POPCOUNT[m2] > 3) continue;
          const u12 = m1 | m2;
          if (POPCOUNT[u12] > 3) continue;
          for (let l = j + 1; l < nE; l++) {
            const m3 = workCand[emptyCells[l]];
            if (POPCOUNT[m3] < 2 || POPCOUNT[m3] > 3) continue;
            const u = u12 | m3;
            if (POPCOUNT[u] !== 3) continue;
            let n = 0;
            for (let k = 0; k < nE; k++) {
              if (k === i || k === j || k === l) continue;
              const rem = workCand[emptyCells[k]] & u;
              if (rem !== 0) { tmpElimCell[n] = emptyCells[k]; tmpElimMask[n++] = rem; }
            }
            emitElims(tech, n, () => [h], () => [emptyCells[i], emptyCells[j], emptyCells[l]]);
          }
        }
      }
    } else {
      for (let i = 0; i < nE; i++) {
        const m1 = workCand[emptyCells[i]];
        if (POPCOUNT[m1] < 2 || POPCOUNT[m1] > 4) continue;
        for (let j = i + 1; j < nE; j++) {
          const m2 = workCand[emptyCells[j]];
          if (POPCOUNT[m2] < 2 || POPCOUNT[m2] > 4) continue;
          const u12 = m1 | m2;
          if (POPCOUNT[u12] > 4) continue;
          for (let l = j + 1; l < nE; l++) {
            const m3 = workCand[emptyCells[l]];
            if (POPCOUNT[m3] < 2 || POPCOUNT[m3] > 4) continue;
            const u123 = u12 | m3;
            if (POPCOUNT[u123] > 4) continue;
            for (let q = l + 1; q < nE; q++) {
              const m4 = workCand[emptyCells[q]];
              if (POPCOUNT[m4] < 2 || POPCOUNT[m4] > 4) continue;
              const u = u123 | m4;
              if (POPCOUNT[u] !== 4) continue;
              let n = 0;
              for (let k = 0; k < nE; k++) {
                if (k === i || k === j || k === l || k === q) continue;
                const rem = workCand[emptyCells[k]] & u;
                if (rem !== 0) { tmpElimCell[n] = emptyCells[k]; tmpElimMask[n++] = rem; }
              }
              emitElims(tech, n, () => [h], () => [emptyCells[i], emptyCells[j], emptyCells[l], emptyCells[q]]);
            }
          }
        }
      }
    }
  }
}

function collectHiddenSubsets(hStart, hEnd, size, tech) {
  for (let h = hStart; h < hEnd; h++) {
    const cells = HOUSES[h].cells;
    for (let d = 1; d <= 9; d++) {
      const bit = DIGIT_BIT[d];
      let pm = 0;
      for (let k = 0; k < 9; k++) if (workCand[cells[k]] & bit) pm |= (1 << k);
      digitPosMask[d] = pm;
    }

    if (size === 2) {
      for (let d1 = 1; d1 <= 8; d1++) {
        const p1 = digitPosMask[d1];
        if (POPCOUNT[p1] !== 2) continue;
        for (let d2 = d1 + 1; d2 <= 9; d2++) {
          if (digitPosMask[d2] !== p1) continue;
          const keep = DIGIT_BIT[d1] | DIGIT_BIT[d2];
          let n = 0;
          for (let k = 0; k < 9; k++) {
            if (p1 & (1 << k)) {
              const rem = workCand[cells[k]] & ~keep;
              if (rem !== 0) { tmpElimCell[n] = cells[k]; tmpElimMask[n++] = rem; }
            }
          }
          emitElims(tech, n, () => [h], () => {
            const pr = [];
            for (let k = 0; k < 9; k++) if (p1 & (1 << k)) pr.push(cells[k]);
            return pr;
          });
        }
      }
    } else {
      for (let d1 = 1; d1 <= 7; d1++) {
        const p1 = digitPosMask[d1];
        if (POPCOUNT[p1] < 2 || POPCOUNT[p1] > 3) continue;
        for (let d2 = d1 + 1; d2 <= 8; d2++) {
          const p2 = digitPosMask[d2];
          if (POPCOUNT[p2] < 2 || POPCOUNT[p2] > 3) continue;
          const u12 = p1 | p2;
          if (POPCOUNT[u12] > 3) continue;
          for (let d3 = d2 + 1; d3 <= 9; d3++) {
            const p3 = digitPosMask[d3];
            if (POPCOUNT[p3] < 2 || POPCOUNT[p3] > 3) continue;
            const uPos = u12 | p3;
            if (POPCOUNT[uPos] !== 3) continue;
            const keep = DIGIT_BIT[d1] | DIGIT_BIT[d2] | DIGIT_BIT[d3];
            let n = 0;
            for (let k = 0; k < 9; k++) {
              if (uPos & (1 << k)) {
                const rem = workCand[cells[k]] & ~keep;
                if (rem !== 0) { tmpElimCell[n] = cells[k]; tmpElimMask[n++] = rem; }
              }
            }
            emitElims(tech, n, () => [h], () => {
              const pr = [];
              for (let k = 0; k < 9; k++) if (uPos & (1 << k)) pr.push(cells[k]);
              return pr;
            });
          }
        }
      }
    }
  }
}

// ============================================================================
// TIER 3 & 4 SHARED HELPERS: Line Masks & Conjugate Pairs
// ============================================================================

function buildLineDigitMasks(d) {
  const bit = DIGIT_BIT[d];
  rowDigitMask.fill(0);
  colDigitMask.fill(0);
  for (let r = 0; r < 9; r++) {
    const base = r * 9;
    let rm = 0;
    for (let c = 0; c < 9; c++) {
      if (workCand[base + c] & bit) { rm |= (1 << c); colDigitMask[c] |= (1 << r); }
    }
    rowDigitMask[r] = rm;
  }
}

function buildConjugatePairs(d, hCount) {
  const bit = DIGIT_BIT[d];
  let count = 0;
  for (let h = 0; h < hCount; h++) {
    const cells = HOUSES[h].cells;
    let u = -1;
    let v = -1;
    let hits = 0;
    for (let k = 0; k < 9; k++) {
      const c = cells[k];
      if (workCand[c] & bit) {
        if (hits === 0) u = c;
        else if (hits === 1) v = c;
        hits++;
        if (hits > 2) break;
      }
    }
    if (hits === 2) {
      conjPairU[count] = u;
      conjPairV[count] = v;
      conjPairH[count] = h;
      count++;
    }
  }
  return count;
}

// ============================================================================
// TIER 3: X-Wing, Skyscraper, 2-String Kite, Vein-Bridged Turbot Fish
// ============================================================================

function collectXWing() {
  for (let d = 1; d <= 9; d++) {
    const bit = DIGIT_BIT[d];
    buildLineDigitMasks(d);
    for (let axis = 0; axis < 2; axis++) {
      const lm = axis === 0 ? rowDigitMask : colDigitMask;
      for (let a1 = 0; a1 < 8; a1++) {
        const m1 = lm[a1];
        if (POPCOUNT[m1] !== 2) continue;
        for (let a2 = a1 + 1; a2 < 9; a2++) {
          if (lm[a2] !== m1) continue;
          const b1 = LOWEST_DIGIT[m1] - 1;
          const b2 = LOWEST_DIGIT[m1 & ~(1 << b1)] - 1;
          let n = 0;
          for (let a = 0; a < 9; a++) {
            if (a === a1 || a === a2) continue;
            const t1 = axis === 0 ? a * 9 + b1 : b1 * 9 + a;
            const t2 = axis === 0 ? a * 9 + b2 : b2 * 9 + a;
            if (workCand[t1] & bit) { tmpElimCell[n] = t1; tmpElimMask[n++] = bit; }
            if (workCand[t2] & bit) { tmpElimCell[n] = t2; tmpElimMask[n++] = bit; }
          }
          emitElims(
            'x_wing',
            n,
            () => (axis === 0 ? [a1, a2, 9 + b1, 9 + b2] : [9 + a1, 9 + a2, b1, b2]),
            () => (axis === 0
              ? [a1 * 9 + b1, a1 * 9 + b2, a2 * 9 + b1, a2 * 9 + b2]
              : [b1 * 9 + a1, b1 * 9 + a2, b2 * 9 + a1, b2 * 9 + a2]),
          );
        }
      }
    }
  }
}

function collectSkyscraper() {
  for (let d = 1; d <= 9; d++) {
    const bit = DIGIT_BIT[d];
    buildLineDigitMasks(d);
    for (let axis = 0; axis < 2; axis++) {
      const lm = axis === 0 ? rowDigitMask : colDigitMask;
      for (let a1 = 0; a1 < 8; a1++) {
        const m1 = lm[a1];
        if (POPCOUNT[m1] !== 2) continue;
        for (let a2 = a1 + 1; a2 < 9; a2++) {
          const m2 = lm[a2];
          if (POPCOUNT[m2] !== 2) continue;
          const shared = m1 & m2;
          if (POPCOUNT[shared] !== 1) continue;
          const sh = LOWEST_DIGIT[shared] - 1;
          const b1 = LOWEST_DIGIT[m1 & ~shared] - 1;
          const b2 = LOWEST_DIGIT[m2 & ~shared] - 1;
          const roof1 = axis === 0 ? a1 * 9 + b1 : b1 * 9 + a1;
          const roof2 = axis === 0 ? a2 * 9 + b2 : b2 * 9 + a2;
          const base1 = axis === 0 ? a1 * 9 + sh : sh * 9 + a1;
          const base2 = axis === 0 ? a2 * 9 + sh : sh * 9 + a2;
          const peers1 = PEERS_CLASSIC[roof1];
          const off2 = roof2 * CELL_COUNT;
          let n = 0;
          for (let k = 0; k < peers1.length; k++) {
            const t = peers1[k];
            if (t !== roof2 && ADJ_CLASSIC[off2 + t] === 1 && (workCand[t] & bit)) {
              tmpElimCell[n] = t;
              tmpElimMask[n++] = bit;
            }
          }
          emitElims(
            'skyscraper',
            n,
            () => (axis === 0 ? [a1, a2, 9 + sh] : [9 + a1, 9 + a2, sh]),
            () => [base1, roof1, base2, roof2].sort((x, y) => x - y),
          );
        }
      }
    }
  }
}

function collectTwoStringKite() {
  for (let d = 1; d <= 9; d++) {
    const bit = DIGIT_BIT[d];
    buildLineDigitMasks(d);
    let rCnt = 0;
    let cCnt = 0;
    for (let i = 0; i < 9; i++) {
      const rm = rowDigitMask[i];
      if (POPCOUNT[rm] === 2) {
        const c1 = LOWEST_DIGIT[rm] - 1;
        const c2 = LOWEST_DIGIT[rm & ~(1 << c1)] - 1;
        rowPairA[rCnt] = i * 9 + c1;
        rowPairB[rCnt++] = i * 9 + c2;
      }
      const cm = colDigitMask[i];
      if (POPCOUNT[cm] === 2) {
        const r1 = LOWEST_DIGIT[cm] - 1;
        const r2 = LOWEST_DIGIT[cm & ~(1 << r1)] - 1;
        colPairA[cCnt] = r1 * 9 + i;
        colPairB[cCnt++] = r2 * 9 + i;
      }
    }

    for (let ri = 0; ri < rCnt; ri++) {
      const ra = rowPairA[ri];
      const rb = rowPairB[ri];
      for (let ci = 0; ci < cCnt; ci++) {
        const ca = colPairA[ci];
        const cb = colPairB[ci];
        if (ra === ca || ra === cb || rb === ca || rb === cb) continue;
        for (let m = 0; m < 4; m++) {
          const linkR = (m & 1) ? rb : ra;
          const freeR = (m & 1) ? ra : rb;
          const linkC = (m & 2) ? cb : ca;
          const freeC = (m & 2) ? ca : cb;
          if (CELL_BOX[linkR] !== CELL_BOX[linkC]) continue;
          const peersR = PEERS_CLASSIC[freeR];
          const offC = freeC * CELL_COUNT;
          let n = 0;
          for (let k = 0; k < peersR.length; k++) {
            const t = peersR[k];
            if (t !== freeC && t !== linkR && t !== linkC && ADJ_CLASSIC[offC + t] === 1 && (workCand[t] & bit)) {
              tmpElimCell[n] = t;
              tmpElimMask[n++] = bit;
            }
          }
          emitElims(
            'two_string_kite',
            n,
            () => [CELL_ROW[freeR], 9 + CELL_COL[freeC], 18 + CELL_BOX[linkR]],
            () => [freeR, linkR, linkC, freeC].sort((x, y) => x - y),
          );
        }
      }
    }
  }
}

function collectVeinTurbotFish() {
  for (let d = 1; d <= 9; d++) {
    const bit = DIGIT_BIT[d];
    const pCnt = buildConjugatePairs(d, TOTAL_HOUSE_COUNT);
    if (pCnt < 2) continue;
    for (let i = 0; i < pCnt; i++) {
      const u1 = conjPairU[i];
      const v1 = conjPairV[i];
      const h1 = conjPairH[i];
      for (let j = i + 1; j < pCnt; j++) {
        const u2 = conjPairU[j];
        const v2 = conjPairV[j];
        const h2 = conjPairH[j];
        if (u1 === u2 || u1 === v2 || v1 === u2 || v1 === v2) continue;
        const pairVein = (h1 === VEIN_HOUSE_INDEX || h2 === VEIN_HOUSE_INDEX);
        const parallel = (h1 < 9 && h2 < 9) || (h1 >= 9 && h1 < 18 && h2 >= 9 && h2 < 18);
        const tech = parallel ? 'vein_skyscraper' : 'vein_two_string_kite';

        for (let m = 0; m < 4; m++) {
          const end1 = (m & 1) ? v1 : u1;
          const free1 = (m & 1) ? u1 : v1;
          const end2 = (m & 2) ? v2 : u2;
          const free2 = (m & 2) ? u2 : v2;
          if (ADJ_VEIN[end1 * CELL_COUNT + end2] !== 1) continue;
          const weakVein = ADJ_CLASSIC[end1 * CELL_COUNT + end2] === 0;
          const peers1 = PEERS_VEIN[free1];
          const off1 = free1 * CELL_COUNT;
          const off2 = free2 * CELL_COUNT;
          let n = 0;
          for (let k = 0; k < peers1.length; k++) {
            const t = peers1[k];
            if (t === free2 || t === end1 || t === end2) continue;
            if (ADJ_VEIN[off2 + t] !== 1 || !(workCand[t] & bit)) continue;
            if (!pairVein && !weakVein && ADJ_CLASSIC[off1 + t] === 1 && ADJ_CLASSIC[off2 + t] === 1) continue;
            tmpElimCell[n] = t;
            tmpElimMask[n++] = bit;
          }
          emitElims(
            tech,
            n,
            () => {
              const hs = [h1];
              if (h2 !== h1) hs.push(h2);
              if (!hs.includes(VEIN_HOUSE_INDEX)) hs.push(VEIN_HOUSE_INDEX);
              return hs;
            },
            () => [free1, end1, end2, free2].sort((x, y) => x - y),
          );
        }
      }
    }
  }
}

// ============================================================================
// TIER 4: XY-Wing, XYZ-Wing, W-Wing, Swordfish, Empty Rectangle, Simple Coloring
// ============================================================================

function collectXYWing(veinScope) {
  const tech = veinScope ? 'vein_xy_wing' : 'xy_wing';
  const adj = veinScope ? ADJ_VEIN : ADJ_CLASSIC;
  const peersTbl = veinScope ? PEERS_VEIN : PEERS_CLASSIC;
  let bCnt = 0;
  for (let c = 0; c < CELL_COUNT; c++) if (POPCOUNT[workCand[c]] === 2) bivalueList[bCnt++] = c;
  if (bCnt < 3) return;

  for (let pi = 0; pi < bCnt; pi++) {
    const p = bivalueList[pi];
    const mP = workCand[p];
    const pOff = p * CELL_COUNT;
    for (let i = 0; i < bCnt; i++) {
      if (i === pi) continue;
      const w1 = bivalueList[i];
      if (adj[pOff + w1] !== 1) continue;
      const m1 = workCand[w1];
      const sh1 = mP & m1;
      if (POPCOUNT[sh1] !== 1) continue;
      const zBit = m1 & ~mP;
      const need2 = (mP & ~sh1) | zBit;
      for (let j = i + 1; j < bCnt; j++) {
        if (j === pi) continue;
        const w2 = bivalueList[j];
        if (workCand[w2] !== need2 || adj[pOff + w2] !== 1) continue;
        const edgeVein = veinScope && (ADJ_CLASSIC[pOff + w1] === 0 || ADJ_CLASSIC[pOff + w2] === 0);
        const peers1 = peersTbl[w1];
        const off1 = w1 * CELL_COUNT;
        const off2 = w2 * CELL_COUNT;
        let n = 0;
        for (let k = 0; k < peers1.length; k++) {
          const t = peers1[k];
          if (t === p || t === w2 || adj[off2 + t] !== 1 || !(workCand[t] & zBit)) continue;
          if (veinScope && !edgeVein && ADJ_CLASSIC[off1 + t] === 1 && ADJ_CLASSIC[off2 + t] === 1) continue;
          tmpElimCell[n] = t;
          tmpElimMask[n++] = zBit;
        }
        emitElims(tech, n, () => (veinScope ? [VEIN_HOUSE_INDEX] : []), () => [p, w1, w2]);
      }
    }
  }
}

function collectXYZWing(veinScope) {
  const tech = veinScope ? 'vein_xyz_wing' : 'xyz_wing';
  const adj = veinScope ? ADJ_VEIN : ADJ_CLASSIC;
  const peersTbl = veinScope ? PEERS_VEIN : PEERS_CLASSIC;
  let bCnt = 0;
  let tCnt = 0;
  for (let c = 0; c < CELL_COUNT; c++) {
    const pc = POPCOUNT[workCand[c]];
    if (pc === 2) bivalueList[bCnt++] = c;
    else if (pc === 3) trivalueList[tCnt++] = c;
  }
  if (bCnt < 2 || tCnt < 1) return;

  for (let pi = 0; pi < tCnt; pi++) {
    const p = trivalueList[pi];
    const mP = workCand[p];
    const pOff = p * CELL_COUNT;
    for (let i = 0; i < bCnt; i++) {
      const w1 = bivalueList[i];
      if (adj[pOff + w1] !== 1) continue;
      const m1 = workCand[w1];
      if ((m1 & mP) !== m1) continue;
      for (let j = i + 1; j < bCnt; j++) {
        const w2 = bivalueList[j];
        if (adj[pOff + w2] !== 1) continue;
        const m2 = workCand[w2];
        if (m2 === m1 || (m2 & mP) !== m2) continue;
        const zBit = m1 & m2;
        if (POPCOUNT[zBit] !== 1) continue;
        const edgeVein = veinScope && (ADJ_CLASSIC[pOff + w1] === 0 || ADJ_CLASSIC[pOff + w2] === 0);
        const peersP = peersTbl[p];
        const off1 = w1 * CELL_COUNT;
        const off2 = w2 * CELL_COUNT;
        let n = 0;
        for (let k = 0; k < peersP.length; k++) {
          const t = peersP[k];
          if (t === w1 || t === w2 || adj[off1 + t] !== 1 || adj[off2 + t] !== 1 || !(workCand[t] & zBit)) continue;
          if (
            veinScope && !edgeVein &&
            ADJ_CLASSIC[pOff + t] === 1 && ADJ_CLASSIC[off1 + t] === 1 && ADJ_CLASSIC[off2 + t] === 1
          ) continue;
          tmpElimCell[n] = t;
          tmpElimMask[n++] = zBit;
        }
        emitElims(tech, n, () => (veinScope ? [VEIN_HOUSE_INDEX] : []), () => [p, w1, w2]);
      }
    }
  }
}

function collectWWing(veinScope) {
  const tech = veinScope ? 'vein_w_wing' : 'w_wing';
  const adj = veinScope ? ADJ_VEIN : ADJ_CLASSIC;
  const peersTbl = veinScope ? PEERS_VEIN : PEERS_CLASSIC;
  const hCount = veinScope ? TOTAL_HOUSE_COUNT : CLASSIC_HOUSE_COUNT;
  let bCnt = 0;
  for (let c = 0; c < CELL_COUNT; c++) if (POPCOUNT[workCand[c]] === 2) bivalueList[bCnt++] = c;
  if (bCnt < 2) return;

  for (let linkD = 1; linkD <= 9; linkD++) {
    const linkBit = DIGIT_BIT[linkD];
    const pCnt = buildConjugatePairs(linkD, hCount);
    if (pCnt === 0) continue;
    for (let i = 0; i < bCnt; i++) {
      const a = bivalueList[i];
      const m = workCand[a];
      if (!(m & linkBit)) continue;
      const elimBit = m & ~linkBit;
      const aOff = a * CELL_COUNT;
      for (let j = i + 1; j < bCnt; j++) {
        const b = bivalueList[j];
        if (workCand[b] !== m) continue;
        const bOff = b * CELL_COUNT;
        for (let pi = 0; pi < pCnt; pi++) {
          const u = conjPairU[pi];
          const v = conjPairV[pi];
          const h = conjPairH[pi];
          if (u === a || u === b || v === a || v === b) continue;
          const p1 = adj[aOff + u] === 1 && adj[bOff + v] === 1;
          const p2 = adj[aOff + v] === 1 && adj[bOff + u] === 1;
          if (!p1 && !p2) continue;
          const c1 = h !== VEIN_HOUSE_INDEX && ADJ_CLASSIC[aOff + u] === 1 && ADJ_CLASSIC[bOff + v] === 1;
          const c2 = h !== VEIN_HOUSE_INDEX && ADJ_CLASSIC[aOff + v] === 1 && ADJ_CLASSIC[bOff + u] === 1;
          const linkVein = !(c1 || c2);
          const peersA = peersTbl[a];
          let n = 0;
          for (let k = 0; k < peersA.length; k++) {
            const t = peersA[k];
            if (t === b || adj[bOff + t] !== 1 || !(workCand[t] & elimBit)) continue;
            if (veinScope && !linkVein && ADJ_CLASSIC[aOff + t] === 1 && ADJ_CLASSIC[bOff + t] === 1) continue;
            tmpElimCell[n] = t;
            tmpElimMask[n++] = elimBit;
          }
          emitElims(
            tech,
            n,
            () => (veinScope && h !== VEIN_HOUSE_INDEX ? [h, VEIN_HOUSE_INDEX] : [h]),
            () => [a, b, u, v],
          );
        }
      }
    }
  }
}

function collectSwordfish() {
  for (let d = 1; d <= 9; d++) {
    const bit = DIGIT_BIT[d];
    buildLineDigitMasks(d);
    for (let axis = 0; axis < 2; axis++) {
      const lm = axis === 0 ? rowDigitMask : colDigitMask;
      for (let a1 = 0; a1 < 7; a1++) {
        const m1 = lm[a1];
        if (POPCOUNT[m1] < 2 || POPCOUNT[m1] > 3) continue;
        for (let a2 = a1 + 1; a2 < 8; a2++) {
          const m2 = lm[a2];
          if (POPCOUNT[m2] < 2 || POPCOUNT[m2] > 3) continue;
          const u12 = m1 | m2;
          if (POPCOUNT[u12] > 3) continue;
          for (let a3 = a2 + 1; a3 < 9; a3++) {
            const m3 = lm[a3];
            if (POPCOUNT[m3] < 2 || POPCOUNT[m3] > 3) continue;
            const u = u12 | m3;
            if (POPCOUNT[u] !== 3) continue;
            let n = 0;
            for (let b = 0; b < 9; b++) {
              if (!(u & (1 << b))) continue;
              for (let a = 0; a < 9; a++) {
                if (a === a1 || a === a2 || a === a3) continue;
                const t = axis === 0 ? a * 9 + b : b * 9 + a;
                if (workCand[t] & bit) { tmpElimCell[n] = t; tmpElimMask[n++] = bit; }
              }
            }
            emitElims(
              'swordfish',
              n,
              () => {
                const hs = axis === 0 ? [a1, a2, a3] : [9 + a1, 9 + a2, 9 + a3];
                for (let b = 0; b < 9; b++) if (u & (1 << b)) hs.push(axis === 0 ? 9 + b : b);
                return hs;
              },
              () => {
                const pr = [];
                for (let b = 0; b < 9; b++) {
                  if (!(u & (1 << b))) continue;
                  if (m1 & (1 << b)) pr.push(axis === 0 ? a1 * 9 + b : b * 9 + a1);
                  if (m2 & (1 << b)) pr.push(axis === 0 ? a2 * 9 + b : b * 9 + a2);
                  if (m3 & (1 << b)) pr.push(axis === 0 ? a3 * 9 + b : b * 9 + a3);
                }
                return pr;
              },
            );
          }
        }
      }
    }
  }
}

function collectEmptyRectangle() {
  for (let d = 1; d <= 9; d++) {
    const bit = DIGIT_BIT[d];
    buildLineDigitMasks(d);
    for (let b = 0; b < 9; b++) {
      const boxCells = HOUSES[18 + b].cells;
      let bCnt = 0;
      let rM = 0;
      let cM = 0;
      for (let k = 0; k < 9; k++) {
        const c = boxCells[k];
        if (workCand[c] & bit) {
          erCellList[bCnt++] = c;
          rM |= (1 << CELL_ROW[c]);
          cM |= (1 << CELL_COL[c]);
        }
      }
      if (bCnt < 2 || POPCOUNT[rM] < 2 || POPCOUNT[cM] < 2) continue;
      const br = ((b / 3) | 0) * 3;
      const bc = (b % 3) * 3;

      for (let dr = 0; dr < 3; dr++) {
        const erR = br + dr;
        for (let dc = 0; dc < 3; dc++) {
          const erC = bc + dc;
          let ok = true;
          for (let k = 0; k < bCnt; k++) {
            if (CELL_ROW[erCellList[k]] !== erR && CELL_COL[erCellList[k]] !== erC) { ok = false; break; }
          }
          if (!ok) continue;

          for (let axis = 0; axis < 2; axis++) {
            // axis 0: external col pair hitting erR; axis 1: external row pair hitting erC
            const lm = axis === 0 ? colDigitMask : rowDigitMask;
            const bStart = axis === 0 ? bc : br;
            const erLine = axis === 0 ? erR : erC;
            for (let line = 0; line < 9; line++) {
              if (line >= bStart && line < bStart + 3) continue;
              const m = lm[line];
              if (POPCOUNT[m] !== 2 || !(m & (1 << erLine))) continue;
              const other = LOWEST_DIGIT[m & ~(1 << erLine)] - 1;
              const uCell = axis === 0 ? erR * 9 + line : line * 9 + erC;
              const vCell = axis === 0 ? other * 9 + line : line * 9 + other;
              if (CELL_BOX[vCell] === b) continue;
              const target = axis === 0 ? other * 9 + erC : erR * 9 + other;
              if (CELL_BOX[target] === b || target === vCell || !(workCand[target] & bit)) continue;
              tmpElimCell[0] = target;
              tmpElimMask[0] = bit;
              emitElims(
                'empty_rectangle',
                1,
                () => [18 + b, axis === 0 ? 9 + line : line, erR, 9 + erC],
                () => {
                  const pr = [uCell, vCell];
                  for (let k = 0; k < bCnt && pr.length < 4; k++) pr.push(erCellList[k]);
                  return pr;
                },
              );
            }
          }
        }
      }
    }
  }
}

// Simple Coloring (<= 4 strong links, CD-WF1-03 compliant).
// Exact shortest-path parity (dist 1/3 Trap, dist 2/4 Wrap) guarantees 9! & symmetry invariance.
function collectSimpleColoring(veinScope) {
  const tech = veinScope ? 'vein_simple_coloring' : 'simple_coloring';
  const adj = veinScope ? ADJ_VEIN : ADJ_CLASSIC;
  const peersTbl = veinScope ? PEERS_VEIN : PEERS_CLASSIC;
  const hCount = veinScope ? TOTAL_HOUSE_COUNT : CLASSIC_HOUSE_COUNT;

  for (let d = 1; d <= 9; d++) {
    const bit = DIGIT_BIT[d];
    const pCnt = buildConjugatePairs(d, hCount);
    if (pCnt < 1) continue;
    if (!veinScope && pCnt < 2) continue;

    conjDeg.fill(0);
    for (let i = 0; i < pCnt; i++) {
      const u = conjPairU[i];
      const v = conjPairV[i];
      const h = conjPairH[i];
      for (let dir = 0; dir < 2; dir++) {
        const a = dir === 0 ? u : v;
        const b = dir === 0 ? v : u;
        const da = conjDeg[a];
        let found = -1;
        for (let k = 0; k < da; k++) if (conjAdj[a * 8 + k] === b) { found = k; break; }
        if (found < 0 && da < 8) {
          conjAdj[a * 8 + da] = b;
          conjAdjHouse[a * 8 + da] = h;
          conjDeg[a] = da + 1;
        } else if (found >= 0 && conjAdjHouse[a * 8 + found] === VEIN_HOUSE_INDEX && h !== VEIN_HOUSE_INDEX) {
          conjAdjHouse[a * 8 + found] = h;
        }
      }
    }

    for (let s = 0; s < CELL_COUNT; s++) {
      if (conjDeg[s] === 0) continue;
      bfsDist.fill(-1);
      bfsViaVein.fill(0);
      bfsDist[s] = 0;
      bfsParent[s] = -1;
      let qH = 0;
      let qT = 0;
      bfsQueue[qT++] = s;
      while (qH < qT) {
        const cur = bfsQueue[qH++];
        const dist = bfsDist[cur];
        if (dist >= 4) continue;
        const deg = conjDeg[cur];
        const base = cur * 8;
        const curV = bfsViaVein[cur];
        for (let k = 0; k < deg; k++) {
          const nxt = conjAdj[base + k];
          const nxtV = curV | (conjAdjHouse[base + k] === VEIN_HOUSE_INDEX ? 1 : 0);
          if (bfsDist[nxt] === -1) {
            bfsDist[nxt] = dist + 1;
            bfsParent[nxt] = cur;
            bfsViaVein[nxt] = nxtV;
            bfsQueue[qT++] = nxt;
          } else if (bfsDist[nxt] === dist + 1 && bfsViaVein[nxt] === 1 && nxtV === 0) {
            bfsViaVein[nxt] = 0;
            bfsParent[nxt] = cur;
          }
        }
      }

      const sOff = s * CELL_COUNT;
      const peersS = peersTbl[s];
      for (let t = s + 1; t < CELL_COUNT; t++) {
        const dist = bfsDist[t];
        if (dist <= 0) continue;
        const pathVein = bfsViaVein[t] === 1;
        if (dist === 2 || dist === 4) {
          if (adj[sOff + t] !== 1) continue;
          if (veinScope && !pathVein && ADJ_CLASSIC[sOff + t] === 1) continue;
          let n = 0;
          if (workCand[s] & bit) { tmpElimCell[n] = s; tmpElimMask[n++] = bit; }
          if (workCand[t] & bit) { tmpElimCell[n] = t; tmpElimMask[n++] = bit; }
          emitElims(
            tech,
            n,
            () => (veinScope ? [VEIN_HOUSE_INDEX] : []),
            () => {
              const pr = [];
              let cur = t;
              while (cur >= 0 && pr.length < 5) { pr.push(cur); cur = bfsParent[cur]; }
              return pr;
            },
          );
        } else if (dist === 1 || dist === 3) {
          const tOff = t * CELL_COUNT;
          let n = 0;
          for (let k = 0; k < peersS.length; k++) {
            const w = peersS[k];
            if (w === t || adj[tOff + w] !== 1 || !(workCand[w] & bit)) continue;
            if (veinScope && !pathVein && ADJ_CLASSIC[sOff + w] === 1 && ADJ_CLASSIC[tOff + w] === 1) continue;
            tmpElimCell[n] = w;
            tmpElimMask[n++] = bit;
          }
          emitElims(
            tech,
            n,
            () => (veinScope ? [VEIN_HOUSE_INDEX] : []),
            () => {
              const pr = [];
              let cur = t;
              while (cur >= 0 && pr.length < 5) { pr.push(cur); cur = bfsParent[cur]; }
              return pr;
            },
          );
        }
      }
    }
  }
}

// ============================================================================
// DISPATCHERS & PUBLIC API
// ============================================================================

function runTierScope(tier, veinScope) {
  stepCapture.best = null;

  if (tier === 1) {
    if (veinScope) collectT1Vein();
    else collectT1Classic();
    return stepCapture.best;
  }

  const hStart = veinScope ? VEIN_HOUSE_INDEX : 0;
  const hEnd = veinScope ? TOTAL_HOUSE_COUNT : CLASSIC_HOUSE_COUNT;

  if (tier === 2) {
    collectLockedCandidates(veinScope);
    if (stepCapture.best) return stepCapture.best;
    collectNakedSubsets(hStart, hEnd, 2, veinScope ? 'naked_pair_vein' : 'naked_pair');
    if (stepCapture.best) return stepCapture.best;
    collectHiddenSubsets(hStart, hEnd, 2, veinScope ? 'hidden_pair_vein' : 'hidden_pair');
    return stepCapture.best;
  }

  if (tier === 3) {
    collectNakedSubsets(hStart, hEnd, 3, veinScope ? 'naked_triple_vein' : 'naked_triple');
    if (stepCapture.best) return stepCapture.best;
    collectHiddenSubsets(hStart, hEnd, 3, veinScope ? 'hidden_triple_vein' : 'hidden_triple');
    if (stepCapture.best) return stepCapture.best;
    collectNakedSubsets(hStart, hEnd, 4, veinScope ? 'naked_quad_vein' : 'naked_quad');
    if (stepCapture.best) return stepCapture.best;
    if (!veinScope) {
      collectXWing();
      if (stepCapture.best) return stepCapture.best;
      collectSkyscraper();
      if (stepCapture.best) return stepCapture.best;
      collectTwoStringKite();
    } else {
      collectVeinTurbotFish();
    }
    return stepCapture.best;
  }

  collectXYWing(veinScope);
  if (stepCapture.best) return stepCapture.best;
  collectXYZWing(veinScope);
  if (stepCapture.best) return stepCapture.best;
  collectWWing(veinScope);
  if (stepCapture.best) return stepCapture.best;
  if (!veinScope) {
    collectSwordfish();
    if (stepCapture.best) return stepCapture.best;
    collectSimpleColoring(false);
    if (stepCapture.best) return stepCapture.best;
    collectEmptyRectangle();
    return stepCapture.best;
  }
  collectSimpleColoring(true);
  return stepCapture.best;
}

// Build-only batch hooks consumed strictly by tools/human-solver-batch.mjs (tree-shaken from index.html).
export function prepareSolverState(gridInput, elimInput, vein) {
  for (let i = 0; i < CELL_COUNT; i++) {
    workGrid[i] = gridInput[i] | 0;
    workElim[i] = elimInput ? (elimInput[i] & ALL_DIGITS_MASK) : 0;
  }
  recomputeWorkCandidates(vein);
  return workCand;
}

export function runSolverBatchScope(tier, veinScope, onPlace, onElim) {
  stepCapture.batchPlace = onPlace;
  stepCapture.batchElim = onElim;
  try {
    runTierScope(tier, veinScope);
  } finally {
    stepCapture.batchPlace = null;
    stepCapture.batchElim = null;
  }
}

export function findNextStep(gridInput, mode = 'classic', hintEliminatedMask = null, maxAllowedTier = 4) {
  const vein = isVeinMode(mode);
  for (let i = 0; i < CELL_COUNT; i++) {
    workGrid[i] = gridInput[i] | 0;
    workElim[i] = hintEliminatedMask ? (hintEliminatedMask[i] & ALL_DIGITS_MASK) : 0;
  }
  recomputeWorkCandidates(vein);
  stepCapture.batchPlace = null;
  stepCapture.batchElim = null;

  for (let tier = 1; tier <= maxAllowedTier; tier++) {
    const cStep = runTierScope(tier, false);
    if (cStep) return cStep;
    if (vein) {
      const vStep = runTierScope(tier, true);
      if (vStep) return vStep;
    }
  }
  return null;
}

// ============================================================================
// W6-S3-01: Smart Hint Runtime Candidate Bridge (3-Way Stage-0, Stage 1-3,
//           hintEliminatedMask[81], and Targeted 2-4-Cell Proof Notes).
// Strictly NEVER accepts or reads any hidden solution[] array (CD-WF1-06, CD-WF6-01).
// ============================================================================

const hintCandScratch = new Uint16Array(CELL_COUNT);
const hintDerivedScratch = new Uint16Array(CELL_COUNT);

function uniqueSortedNums(arr) {
  const seen = new Set();
  const out = [];
  for (let i = 0; i < arr.length; i++) {
    if (!seen.has(arr[i])) { seen.add(arr[i]); out.push(arr[i]); }
  }
  out.sort((a, b) => a - b);
  return out;
}

// Stage-0 Branch 1: Observable board contradictions ONLY (zero hidden solution[] reads).
// Checks: (1) visible peer duplicate, (2) 0-candidate empty cell, (3) 0-place unplaced digit in a house.
export function detectObservableContradictions(gridInput, mode = 'classic', hintEliminatedMask = null) {
  const vein = isVeinMode(mode);
  const hCount = vein ? TOTAL_HOUSE_COUNT : CLASSIC_HOUSE_COUNT;

  // 1. Visible peer duplicates across all active houses
  const dupCells = [];
  const dupHouses = [];
  let dupDigit = 0;
  for (let h = 0; h < hCount; h++) {
    const cells = HOUSES[h].cells;
    for (let d = 1; d <= 9; d++) {
      let first = -1;
      let count = 0;
      for (let k = 0; k < 9; k++) {
        const c = cells[k];
        if ((gridInput[c] | 0) === d) {
          if (count === 0) first = c;
          else {
            if (count === 1) dupCells.push(first);
            dupCells.push(c);
          }
          count++;
        }
      }
      if (count > 1) {
        dupHouses.push(h);
        if (dupDigit === 0) dupDigit = d;
      }
    }
  }
  if (dupCells.length > 0) {
    const cells = uniqueSortedNums(dupCells);
    const houses = uniqueSortedNums(dupHouses);
    const houseLabel = formatHouseWithArticle(houses[0]);
    return {
      kind: 'stage0',
      stage0Kind: 'contradiction_duplicate',
      isContradiction: true,
      cleanInkSafe: true,
      cells,
      houses,
      digit: dupDigit,
      summary: `Duplicate ${dupDigit} visible in ${houseLabel}.`,
      detail: `Resolve the conflicting ${dupDigit}s at ${formatCellList(cells)} before continuing.`,
    };
  }

  // 2. Empty cell with 0 legal candidates (derived from placed digits, or after hintEliminatedMask)
  fillDerivedCandidates(gridInput, mode, hintDerivedScratch);
  for (let i = 0; i < CELL_COUNT; i++) {
    const elim = hintEliminatedMask ? (hintEliminatedMask[i] & ALL_DIGITS_MASK) : 0;
    hintCandScratch[i] = hintDerivedScratch[i] & ~elim;
  }

  const deadDerived = [];
  const deadEffective = [];
  for (let c = 0; c < CELL_COUNT; c++) {
    if ((gridInput[c] | 0) !== 0) continue;
    if (hintDerivedScratch[c] === 0) deadDerived.push(c);
    else if (hintCandScratch[c] === 0) deadEffective.push(c);
  }
  const deadCells = deadDerived.length > 0 ? deadDerived : deadEffective;
  if (deadCells.length > 0) {
    const c0 = deadCells[0];
    const houses = vein && IS_VEIN_CELL[c0]
      ? [CELL_ROW[c0], 9 + CELL_COL[c0], 18 + CELL_BOX[c0], VEIN_HOUSE_INDEX]
      : [CELL_ROW[c0], 9 + CELL_COL[c0], 18 + CELL_BOX[c0]];
    return {
      kind: 'stage0',
      stage0Kind: 'contradiction_empty_cell',
      isContradiction: true,
      cleanInkSafe: true,
      cells: deadCells,
      houses,
      digit: 0,
      summary: `${formatCellCoord(c0)} has no legal digits left.`,
      detail: `An earlier placement blocks every number in ${formatCellCoord(c0)}. Undo or rub a recent entry.`,
    };
  }

  // 3. Active house missing an unplaced digit with 0 valid empty cells left for it
  for (let h = 0; h < hCount; h++) {
    const cells = HOUSES[h].cells;
    let placed = 0;
    let available = 0;
    for (let k = 0; k < 9; k++) {
      const c = cells[k];
      const v = gridInput[c] | 0;
      if (v !== 0) placed |= DIGIT_BIT[v];
      else available |= hintCandScratch[c];
    }
    const missing = ALL_DIGITS_MASK & ~(placed | available);
    if (missing !== 0) {
      const d = LOWEST_DIGIT[missing];
      const emptyInHouse = [];
      for (let k = 0; k < 9; k++) {
        if ((gridInput[cells[k]] | 0) === 0) emptyInHouse.push(cells[k]);
      }
      return {
        kind: 'stage0',
        stage0Kind: 'contradiction_dead_house',
        isContradiction: true,
        cleanInkSafe: true,
        cells: emptyInHouse,
        houses: [h],
        digit: d,
        summary: `${formatHousePlain(h)} has no legal square left for ${d}.`,
        detail: `Current entries leave no valid home for ${d} in ${formatHouseWithArticle(h)}. Undo or rub a conflicting entry.`,
      };
    }
  }

  return null;
}

// Stage-0 Branch 2: Strictly observable stale/exhausted manualNotes diagnostics.
// Never alters placements, never reads solution[], never peeks nextStep.placements[0],
// and never flags partial Snyder Notation as stale (W6-S3-02, CD-WF6-01).
export function detectStaleManualNotes(
  gridInput,
  manualNotes,
  mode = 'classic',
  hintEliminatedMask = null,
  _nextStep = null,
  pureNewsprint = false,
) {
  if (!manualNotes) return null;

  fillDerivedCandidates(gridInput, mode, hintDerivedScratch);
  for (let i = 0; i < CELL_COUNT; i++) {
    const elim = hintEliminatedMask ? (hintEliminatedMask[i] & ALL_DIGITS_MASK) : 0;
    hintCandScratch[i] = hintDerivedScratch[i] & ~elim;
  }

  const repairMap = new Map();
  const setRepair = (cell, nextMask) => {
    const oldMask = manualNotes[cell] & ALL_DIGITS_MASK;
    const clean = nextMask & ALL_DIGITS_MASK;
    if (clean === oldMask) return;
    repairMap.set(cell, {
      cell,
      oldMask,
      newMask: clean,
      addedMask: clean & ~oldMask,
      removedMask: oldMask & ~clean,
    });
  };

  for (let c = 0; c < CELL_COUNT; c++) {
    if ((gridInput[c] | 0) !== 0) continue;
    const note = manualNotes[c] & ALL_DIGITS_MASK;
    if (note === 0) continue;
    const derived = hintDerivedScratch[c];
    const eff = hintCandScratch[c];
    const visible = pureNewsprint ? note : (note & derived);

    // W6-S3-02 (CD-WF6-20): Ignore visibly blank cells in Standard mode so peer-hidden
    // Snyder leftovers are treated as clean empty cells.
    if (visible === 0) continue;

    // Trigger stale_notes strictly when visible notes contain provably obsolete bits,
    // and repair strictly prune-only (newMask = visible & eff, clearing to 0 when empty).
    if ((visible & ~eff) !== 0) {
      setRepair(c, visible & eff);
    }
  }

  if (repairMap.size === 0) return null;
  const repairs = Array.from(repairMap.values()).sort((a, b) => a.cell - b.cell);
  const cells = repairs.map((r) => r.cell);
  return {
    kind: 'stage0',
    stage0Kind: 'stale_notes',
    isContradiction: false,
    cleanInkSafe: true,
    cells,
    houses: [],
    repairs,
    summary: `Pencil notes in ${formatCellList(cells, 3)} are out of date.`,
    detail: 'Prune only the obsolete pencil notes without altering your placed digits.',
    applyLabel: 'Repair Blocking Notes',
  };
}

function buildExplainText(step) {
  const tech = step.technique;
  if (step.kind === 'placement') {
    const { cell, digit } = step.placements[0];
    const cellText = formatCellCoord(cell);
    const h0 = step.houses.length > 0 ? formatHouseWithArticle(step.houses[0]) : 'the grid';
    if (tech === 'full_house' || tech === 'full_house_vein') {
      return `Only empty square left in ${h0}: ${digit} must go in ${cellText}.`;
    }
    if (tech === 'hidden_single' || tech === 'hidden_single_vein') {
      return `Only square in ${h0} where ${digit} can go — place ${digit} in ${cellText}.`;
    }
    if (tech === 'hidden_single_vein_peer') {
      return `Only square in ${h0} where ${digit} can go once the Thermal Vein rules out the other spot — place ${digit} in ${cellText}.`;
    }
    if (tech === 'naked_single_vein') {
      return `Only legal number left for ${cellText}: its row, column, box, and the Thermal Vein rule out every digit except ${digit}.`;
    }
    return `Only legal number left for ${cellText}: its row, column, and box rule out every digit except ${digit}.`;
  }

  const elimDigits = uniqueSortedNums(step.eliminations.flatMap((e) => e.digits)).join('/');
  const targetCells = step.eliminations.map((e) => e.cell);
  const targetText = formatTargetList(targetCells);
  const h0 = step.houses.length > 0 ? formatHouseWithArticle(step.houses[0]) : 'the grid';
  const h1 = step.houses.length > 1 ? formatHouseWithArticle(step.houses[1]) : '';
  const houseCtx = step.usesVein ? '' : ` in ${h0}`;

  if (tech === 'locked_candidates_pointing' || tech === 'locked_candidates_vein_pointing') {
    return `In ${h0}, ${elimDigits} is restricted to ${h1}, removing ${elimDigits} from ${targetText}.`;
  }
  if (tech === 'locked_candidates_claiming' || tech === 'locked_candidates_vein_claiming') {
    return `In ${h0}, ${elimDigits} is confined to ${h1}, removing ${elimDigits} from ${targetText}.`;
  }
  if (
    tech === 'naked_pair' || tech === 'naked_pair_vein'
    || tech === 'naked_triple' || tech === 'naked_triple_vein'
    || tech === 'naked_quad' || tech === 'naked_quad_vein'
  ) {
    let unionMask = 0;
    for (let i = 0; i < step.proofCells.length; i++) unionMask |= hintCandScratch[step.proofCells[i]];
    const subsetText = maskToDigits(unionMask).join('/');
    const proofDesc = step.proofCells.length <= 2
      ? formatCellList(step.proofCells, 2)
      : `${step.proofCells.length} squares`;
    return `${step.techniqueLabel}${houseCtx}: ${proofDesc} hold only ${subsetText}, removing ${elimDigits} from ${targetText}.`;
  }
  if (
    tech === 'hidden_pair' || tech === 'hidden_pair_vein'
    || tech === 'hidden_triple' || tech === 'hidden_triple_vein'
  ) {
    const elimByCell = new Map();
    for (let i = 0; i < step.eliminations.length; i++) {
      elimByCell.set(step.eliminations[i].cell, (elimByCell.get(step.eliminations[i].cell) || 0) | step.eliminations[i].mask);
    }
    let keptMask = 0;
    for (let i = 0; i < step.proofCells.length; i++) {
      const c = step.proofCells[i];
      keptMask |= hintCandScratch[c] & ~(elimByCell.get(c) || 0);
    }
    const keptText = maskToDigits(keptMask).join('/');
    if (targetCells.length <= 2) {
      const sameAsProof = targetCells.length === step.proofCells.length
        && targetCells.every((c, idx) => c === step.proofCells[idx]);
      if (sameAsProof && targetCells.length === 2) {
        return `${step.techniqueLabel}${houseCtx}: ${keptText} fit only in ${targetText}, removing ${elimDigits} from both.`;
      }
      return `${step.techniqueLabel}${houseCtx}: ${keptText} fit only in ${step.proofCells.length} squares, removing ${elimDigits} from ${targetText}.`;
    }
    return `${step.techniqueLabel}${houseCtx}: ${keptText} fit only in ${targetText}, removing ${elimDigits}.`;
  }
  if (tech === 'x_wing' && step.houses.length >= 4) {
    return `X-Wing on ${elimDigits} in ${formatHousePlain(step.houses[0])} & ${formatHousePlain(step.houses[1])}: ${elimDigits} locks to ${formatHousePlain(step.houses[2])} & ${formatHousePlain(step.houses[3])}, removing ${elimDigits} from ${targetText}.`;
  }
  if ((tech === 'skyscraper' || tech === 'vein_skyscraper') && step.houses.length >= 2) {
    return `${step.techniqueLabel} on ${elimDigits}: links in ${formatHousePlain(step.houses[0])} & ${formatHousePlain(step.houses[1])} force a roof ${elimDigits}, removing ${elimDigits} from ${targetText}.`;
  }
  if ((tech === 'two_string_kite' || tech === 'vein_two_string_kite') && step.houses.length >= 3) {
    return `${step.techniqueLabel} on ${elimDigits}: pairs in ${formatHousePlain(step.houses[0])} & ${formatHousePlain(step.houses[1])} link via ${formatHouseWithArticle(step.houses[2])}, removing ${elimDigits} from ${targetText}.`;
  }
  if ((tech === 'xy_wing' || tech === 'vein_xy_wing') && step.proofCells.length >= 3) {
    const [p, w1, w2] = step.proofCells;
    const pStr = maskToDigits(hintCandScratch[p]).join('/');
    const w1Str = maskToDigits(hintCandScratch[w1]).join('/');
    const w2Str = maskToDigits(hintCandScratch[w2]).join('/');
    return `${step.techniqueLabel}: pivot ${formatCellCoord(p)} (${pStr}) & wings (${w1Str}, ${w2Str}) force ${elimDigits}, removing ${elimDigits} from ${targetText}.`;
  }
  if ((tech === 'xyz_wing' || tech === 'vein_xyz_wing') && step.proofCells.length >= 3) {
    const [p, w1, w2] = step.proofCells;
    const pStr = maskToDigits(hintCandScratch[p]).join('/');
    const w1Str = maskToDigits(hintCandScratch[w1]).join('/');
    const w2Str = maskToDigits(hintCandScratch[w2]).join('/');
    const xyzTarget = formatTargetList(targetCells, ' seeing all three');
    return `${step.techniqueLabel}: pivot ${formatCellCoord(p)} (${pStr}) & wings (${w1Str}, ${w2Str}) force ${elimDigits}, removing ${elimDigits} from ${xyzTarget}.`;
  }
  if ((tech === 'w_wing' || tech === 'vein_w_wing') && step.proofCells.length >= 4) {
    const [a] = step.proofCells;
    const pairMask = hintCandScratch[a];
    const pairStr = maskToDigits(pairMask).join('/');
    const elimMask = step.eliminations[0]?.mask || 0;
    const linkStr = maskToDigits(pairMask & ~elimMask).join('/');
    return `${step.techniqueLabel}: ${pairStr} pairs linked on ${linkStr} in ${h0} force ${elimDigits}, removing ${elimDigits} from ${targetText}.`;
  }
  if (tech === 'swordfish' && step.houses.length >= 6) {
    const baseH = formatHouseGroup([step.houses[0], step.houses[1], step.houses[2]]);
    const coverH = formatHouseGroup([step.houses[3], step.houses[4], step.houses[5]]);
    return `Swordfish on ${elimDigits}: ${baseH} lock ${elimDigits} to ${coverH}, removing ${elimDigits} from ${targetText}.`;
  }
  if (tech === 'empty_rectangle' && step.houses.length >= 2 && step.proofCells.length >= 2) {
    return `Empty Rectangle on ${elimDigits} in ${formatHousePlain(step.houses[0])} & ${formatHousePlain(step.houses[1])}: either branch removes ${elimDigits} from ${targetText}.`;
  }
  if (tech === 'simple_coloring' || tech === 'vein_simple_coloring') {
    return `${step.techniqueLabel} on ${elimDigits}: strong links across ${step.proofCells.length} squares rule out ${elimDigits} from ${targetText}.`;
  }

  const hNames = step.houses.map(formatHouseWithArticle);
  const housePhrase = hNames.length > 0 ? hNames.join(' & ') : 'the grid';
  return `${step.techniqueLabel} in ${housePhrase}: remove ${elimDigits} from ${targetText}.`;
}

// Compute targeted 2-4 proof-cell notes for Stage-3 Apply (NEVER an 81-cell auto-candidate dump).
function buildTargetedProofNotes(step, manualNotes, pureNewsprint) {
  const elimByCell = new Map();
  for (let i = 0; i < step.eliminations.length; i++) {
    const e = step.eliminations[i];
    elimByCell.set(e.cell, (elimByCell.get(e.cell) || 0) | e.mask);
  }

  // Stage-2 transient overlay: 2-6 directly involved proof & target cells
  const overlayIds = [];
  const addUnique = (arr, id, limit) => {
    if (arr.length >= limit || arr.includes(id)) return;
    arr.push(id);
  };
  for (const c of step.proofCells) addUnique(overlayIds, c, 6);
  for (const e of step.eliminations) addUnique(overlayIds, e.cell, 6);
  for (const p of step.placements) addUnique(overlayIds, p.cell, 6);

  const placeMaskByCell = new Map();
  if (step.kind === 'placement' && Array.isArray(step.placements)) {
    for (let i = 0; i < step.placements.length; i++) {
      const p = step.placements[i];
      if (p.digit >= 1 && p.digit <= 9) {
        placeMaskByCell.set(p.cell, (placeMaskByCell.get(p.cell) || 0) | (1 << (p.digit - 1)));
      }
    }
  }

  const overlayNotes = overlayIds.map((c) => {
    const targetMask = placeMaskByCell.get(c) || 0;
    const eff = targetMask || hintCandScratch[c];
    const elimMask = elimByCell.get(c) || 0;
    return {
      cell: c,
      mask: eff,
      digits: maskToDigits(eff),
      eliminatedMask: elimMask,
    };
  });

  if (step.kind === 'placement') {
    return { overlayNotes, seedProofNotes: [], willSeedNotes: false };
  }

  // Stage-3 targeted proof-note seeding: strictly 2-4 directly involved proof/target cells
  const seedIds = [];
  // Prioritize first target cell + up to 3 proof cells so total stays strictly in [2, 4]
  if (step.eliminations.length > 0) addUnique(seedIds, step.eliminations[0].cell, 4);
  for (const c of step.proofCells) addUnique(seedIds, c, 4);
  for (const e of step.eliminations) addUnique(seedIds, e.cell, 4);

  let willSeedNotes = false;
  if (!pureNewsprint) {
    for (let i = 0; i < seedIds.length; i++) {
      const c = seedIds[i];
      const existing = manualNotes ? (manualNotes[c] & hintDerivedScratch[c]) : 0;
      const targetAfter = hintCandScratch[c] & ~(elimByCell.get(c) || 0);
      if (existing === 0 || (existing & targetAfter) !== targetAfter) {
        willSeedNotes = true;
        break;
      }
    }
  }

  const seedProofNotes = seedIds.map((c) => {
    const remaining = hintCandScratch[c] & ~(elimByCell.get(c) || 0);
    return {
      cell: c,
      mask: remaining,
      digits: maskToDigits(remaining),
    };
  });

  return { overlayNotes, seedProofNotes, willSeedNotes };
}

// 3-Way Stage-0 + Stage 1/2/3 Smart Technique Hint entry point (zero hidden solution[] reads).
export function getSmartHint({
  grid,
  manualNotes = null,
  hintEliminatedMask = null,
  mode = 'classic',
  pureNewsprint = false,
  maxTier = 4,
}) {
  // Check if board is already completely and legally solved
  let emptyCount = 0;
  for (let i = 0; i < CELL_COUNT; i++) if ((grid[i] | 0) === 0) emptyCount++;

  // Stage-0 Branch 1: Observable contradiction ONLY
  const contradiction = detectObservableContradictions(grid, mode, hintEliminatedMask);
  if (contradiction) return contradiction;

  if (emptyCount === 0) {
    return {
      kind: 'stage0',
      stage0Kind: 'already_solved',
      isContradiction: false,
      cleanInkSafe: true,
      cells: [],
      houses: [],
      summary: 'All 81 squares are filled without visible clashes.',
      detail: 'Edition complete.',
    };
  }

  // Stage-0 Branch 2: Strictly observable stale/exhausted manualNotes repair (never reads nextStep or solution[])
  const stale = detectStaleManualNotes(grid, manualNotes, mode, hintEliminatedMask, null, pureNewsprint);
  if (stale) return stale;

  // Compute next pure-logic step using effective candidates = derivedValidMask & ~hintEliminatedMask
  const step = findNextStep(grid, mode, hintEliminatedMask, maxTier);

  if (!step) {
    return {
      kind: 'stage0',
      stage0Kind: 'no_logical_step',
      isContradiction: false,
      cleanInkSafe: true,
      suggestProofread: true,
      actions: ['proofread_board', 'dismiss'],
      cells: [],
      houses: [],
      summary: 'No forward human-logic step found on this board state.',
      detail: 'Use Editorial Proofread (Check) if you suspect an earlier unspotted mistake.',
    };
  }

  // Refresh candidate scratches for exact proof-note masks and Stage-2 plain-English proofs
  fillDerivedCandidates(grid, mode, hintDerivedScratch);
  for (let i = 0; i < CELL_COUNT; i++) {
    const elim = hintEliminatedMask ? (hintEliminatedMask[i] & ALL_DIGITS_MASK) : 0;
    hintCandScratch[i] = hintDerivedScratch[i] & ~elim;
  }

  // Stage-1 highlights strictly the anchor house(s) without spoiling Naked Single row+col+box intersections
  let stage1Houses = step.houses;
  if (step.technique === 'naked_single' && step.placements.length > 0) {
    stage1Houses = [18 + CELL_BOX[step.placements[0].cell]];
  } else if (step.technique === 'naked_single_vein') {
    stage1Houses = [VEIN_HOUSE_INDEX];
  } else if (stage1Houses.length === 0 && step.proofCells.length > 0) {
    stage1Houses = [18 + CELL_BOX[step.proofCells[0]]];
  }
  const houseLabels = stage1Houses.map(formatHousePlain);
  const houseWithArt = stage1Houses.map(formatHouseWithArticle);
  const { overlayNotes, seedProofNotes, willSeedNotes } = buildTargetedProofNotes(step, manualNotes, pureNewsprint);
  const explainText = buildExplainText(step);

  const nudgeRegion = step.houses.length === 0 && step.proofCells.length > 0
    ? ` pivoted in ${formatHousePlain(18 + CELL_BOX[step.proofCells[0]])}`
    : (houseWithArt.length > 0 ? ` in ${houseWithArt.join(' & ')}` : '');
  const nudgeText = `Look for ${withArticle(step.techniqueLabel)}${nudgeRegion}.`;

  let applyLabel = '';
  if (step.kind === 'placement') {
    const { cell, digit } = step.placements[0];
    applyLabel = `Inscribe ${digit} at ${formatCellCoord(cell)}`;
  } else {
    const elimDigits = uniqueSortedNums(step.eliminations.flatMap((e) => e.digits)).join('/');
    applyLabel = willSeedNotes
      ? `Pencil Proof Notes & Remove ${elimDigits}`
      : `Remove ${elimDigits}`;
  }

  return {
    kind: step.kind,
    stage0Kind: 'ok',
    isContradiction: false,
    cleanInkSafe: false, // CD-WF6-01: Stage-1 Nudge & beyond forfeit Clean Ink
    technique: step.technique,
    techniqueLabel: step.techniqueLabel,
    tier: step.tier,
    usesVein: step.usesVein,
    houses: step.houses,
    proofCells: step.proofCells,
    placements: step.placements,
    eliminations: step.eliminations,
    stage1: {
      technique: step.technique,
      techniqueLabel: step.techniqueLabel,
      tier: step.tier,
      usesVein: step.usesVein,
      houses: stage1Houses,
      houseLabels,
      nudgeText,
    },
    stage2: {
      proofCells: step.proofCells,
      targetCells: step.kind === 'placement'
        ? step.placements.map((p) => p.cell)
        : step.eliminations.map((e) => e.cell),
      overlayNotes,
      explainText,
      eliminatedDigits: step.kind === 'elimination'
        ? uniqueSortedNums(step.eliminations.flatMap((e) => e.digits))
        : [],
    },
    stage3: {
      actionKind: step.kind,
      applyLabel,
      placements: step.placements,
      eliminations: step.eliminations,
      seedProofNotes,
      willSeedNotes,
    },
  };
}

// Atomically execute Stage-0B note repair OR Stage-3 Hint Apply, returning a reversible delta.
// Advances hintEliminatedMask[81] strictly on every elimination even when manualNotes is all 0.
export function applyHintStep({
  grid,
  manualNotes = null,
  hintEliminatedMask = null,
  hint,
  pureNewsprint = false,
}) {
  const delta = {
    applied: false,
    kind: hint ? (hint.stage0Kind === 'stale_notes' ? 'repair_notes' : hint.kind) : 'none',
    gridChanges: [],
    noteChanges: [],
    elimMaskChanges: [],
    targetNotesWereEmpty: false,
  };
  if (!hint) return delta;

  if (hint.stage0Kind === 'stale_notes' && manualNotes && hint.repairs) {
    for (let i = 0; i < hint.repairs.length; i++) {
      const r = hint.repairs[i];
      const prev = manualNotes[r.cell] & ALL_DIGITS_MASK;
      // W6-S3-02 (CD-WF6-20): Stage-0B is strictly prune-only — never add unseen candidate bits.
      const next = prev & (r.newMask & ALL_DIGITS_MASK);
      if (prev !== next) {
        manualNotes[r.cell] = next;
        delta.noteChanges.push({ cell: r.cell, prev, next });
      }
    }
    delta.applied = delta.noteChanges.length > 0;
    return delta;
  }

  if (hint.kind === 'placement' && hint.placements && hint.placements.length > 0) {
    for (let i = 0; i < hint.placements.length; i++) {
      const { cell, digit } = hint.placements[i];
      const prevVal = grid[cell] | 0;
      if (prevVal !== digit) {
        grid[cell] = digit;
        delta.gridChanges.push({ cell, prev: prevVal, next: digit });
      }
      if (hintEliminatedMask && hintEliminatedMask[cell] !== 0) {
        const prevE = hintEliminatedMask[cell];
        hintEliminatedMask[cell] = 0;
        delta.elimMaskChanges.push({ cell, prev: prevE, next: 0 });
      }
    }
    // Note: Under R7 & W6-S3-02, own-cell manualNotes[cell] stays hidden underneath grid[cell],
    // and Pure Newsprint NEVER auto-prunes peer manualNotes[].
    delta.applied = delta.gridChanges.length > 0;
    return delta;
  }

  if (hint.kind === 'elimination' && hint.eliminations && hint.eliminations.length > 0) {
    const prevNoteByCell = new Map();
    const recordNoteChange = (cell, nextN) => {
      const orig = prevNoteByCell.has(cell) ? prevNoteByCell.get(cell) : (manualNotes[cell] & ALL_DIGITS_MASK);
      if (!prevNoteByCell.has(cell)) prevNoteByCell.set(cell, orig);
      manualNotes[cell] = nextN;
    };

    let anyTargetHadNote = false;
    for (let i = 0; i < hint.eliminations.length; i++) {
      const { cell, mask } = hint.eliminations[i];
      if (hintEliminatedMask) {
        const prevE = hintEliminatedMask[cell] & ALL_DIGITS_MASK;
        const nextE = prevE | (mask & ALL_DIGITS_MASK);
        if (nextE !== prevE) {
          hintEliminatedMask[cell] = nextE;
          delta.elimMaskChanges.push({ cell, prev: prevE, next: nextE });
        }
      }
      // W6-S3-03 (CD-WF6-20): Explicit player-consented Stage-3 elimination prunes the
      // specifically eliminated bit(s) from manualNotes[cell] in both Standard and Pure Newsprint.
      if (manualNotes) {
        const curN = manualNotes[cell] & ALL_DIGITS_MASK;
        if (curN !== 0) {
          anyTargetHadNote = true;
          if ((curN & mask) !== 0) {
            recordNoteChange(cell, curN & ~mask);
          }
        }
      }
    }

    // Targeted 2-4-cell proof-note seeding (strictly <= 4 cells; never 81-cell dump; skipped in Pure Newsprint)
    if (manualNotes && !pureNewsprint && hint.stage3 && hint.stage3.willSeedNotes && hint.stage3.seedProofNotes) {
      const seeded = hint.stage3.seedProofNotes;
      for (let i = 0; i < seeded.length; i++) {
        const { cell, mask } = seeded[i];
        if ((grid[cell] | 0) !== 0) continue;
        const curN = manualNotes[cell] & ALL_DIGITS_MASK;
        const nextN = curN === 0 ? mask : (curN | mask);
        if (nextN !== curN) recordNoteChange(cell, nextN);
      }
    }

    if (manualNotes) {
      for (const [cell, prev] of prevNoteByCell.entries()) {
        const next = manualNotes[cell] & ALL_DIGITS_MASK;
        if (next !== prev) delta.noteChanges.push({ cell, prev, next });
      }
    }

    delta.applied = delta.elimMaskChanges.length > 0 || delta.noteChanges.length > 0;
    delta.targetNotesWereEmpty = Boolean(delta.applied && pureNewsprint && (!manualNotes || !anyTargetHadNote));
    return delta;
  }

  return delta;
}
