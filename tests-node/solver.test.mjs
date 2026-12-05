import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

import {
  CELL_COUNT,
  IS_VEIN_CELL,
  M_ALPHA_BRIDGES,
  M_ALPHA_CELLS_SORTED,
  M_ALPHA_CENTER_CELL,
  VEIN_HOUSE_INDEX,
  cellIndex,
  rotate180,
} from '../src/core/houses.js';
import { createRng } from '../src/core/prng.js';
import * as humanSolverRuntime from '../src/core/human-solver.js';
import {
  ALL_DIGITS_MASK,
  DIGIT_BIT,
  POPCOUNT,
  TECHNIQUE_IDS,
  TECHNIQUE_META,
  applyHintStep,
  derivedValidMask,
  detectObservableContradictions,
  detectStaleManualNotes,
  findNextStep,
  getSmartHint,
} from '../src/core/human-solver.js';
import { solveHuman } from '../tools/human-solver-batch.mjs';
import {
  countSolutionsMvr,
  solveMvr,
  transformAlphaVein,
  transformAlphaVeinDetailed,
  transformClassic,
  transformClassicDetailed,
  transformSeed,
} from '../src/core/transforms.js';
import {
  PACKED_BANKS,
  PACKED_INTRO_ALPHA,
  SEED_BANK_META,
  SEED_MODES,
  SEED_TIERS,
  decodeBankSeed,
  decodeIntroAlphaSeed,
  decodeSeed,
  encodeSeed,
  getSeedCount,
} from '../src/data/seeds-packed.js';
import {
  canonicalMinlex,
  canonicalSolutionKey,
  countSolutionsDlx,
  gridHamming,
  runM4SweetSpot,
  verifyZeroNoteHintConvergence,
} from '../tools/verify-puzzles.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function maskOf(...digits) {
  let m = 0;
  for (const d of digits) m |= DIGIT_BIT[d];
  return m;
}

// Construct an empty 81-cell board with exact candidate masks per cell via hintEliminatedMask.
// Unspecified cells receive a safe multi-digit filler mask (default 1..9) that never triggers
// unintended lower-tier singles unless explicitly specified.
function makeCandidateFixture(overrides = {}, defaultMask = ALL_DIGITS_MASK) {
  const grid = new Uint8Array(CELL_COUNT);
  const elim = new Uint16Array(CELL_COUNT);
  for (let i = 0; i < CELL_COUNT; i++) {
    const keep = overrides[i] !== undefined ? overrides[i] : defaultMask;
    elim[i] = ALL_DIGITS_MASK & ~keep;
  }
  return { grid, elim };
}

function parseGrid(str) {
  const clean = str.replace(/[^0-9.]/g, '');
  assert.equal(clean.length, 81);
  const out = new Uint8Array(81);
  for (let i = 0; i < 81; i++) {
    const ch = clean[i];
    out[i] = ch === '.' ? 0 : Number(ch);
  }
  return out;
}

// ============================================================================
// W6-S3-04: Formal Fixed-Point Tier-Monotonic Solver (T1..T4, Classic & Vein)
// ============================================================================

test('W6-S3-04: technique registry covers T1..T4, bans UR/BUG+1/guessing, and splits build-only solveHuman out of runtime (OD-W1-03)', () => {
  assert.equal('solveHuman' in humanSolverRuntime, false, 'OD-W1-03: solveHuman must live in tools/human-solver-batch.mjs, not runtime human-solver.js');
  assert.ok(TECHNIQUE_IDS.length >= 30);
  for (const id of TECHNIQUE_IDS) {
    assert.doesNotMatch(id, /unique_rect|ur_|bug|nishio|guess|bifurc|forcing/i);
    const meta = TECHNIQUE_META[id];
    assert.ok(meta.tier >= 1 && meta.tier <= 4);
  }
});

test('W6-S3-04: T1 Classic techniques (full_house, hidden_single, naked_single)', () => {
  // Full House on Row 0: cells (0,0..7) hold 1..8 -> (0,8) = 9
  const gFull = new Uint8Array(81);
  for (let c = 0; c < 8; c++) gFull[c] = c + 1;
  const sFull = findNextStep(gFull, 'classic');
  assert.equal(sFull.technique, 'full_house');
  assert.equal(sFull.tier, 1);
  assert.equal(sFull.usesVein, false);
  assert.deepEqual(sFull.placements, [{ cell: 8, digit: 9 }]);

  // Hidden Single on Row 0: digit 9 allowed ONLY at (0,3) while all cells keep {1..8}
  const ovHidden = {};
  for (let c = 0; c < 9; c++) ovHidden[c] = c === 3 ? maskOf(1, 2, 9) : maskOf(1, 2, 3, 4, 5, 6, 7, 8);
  const fHidden = makeCandidateFixture(ovHidden);
  const sHidden = findNextStep(fHidden.grid, 'classic', fHidden.elim);
  assert.equal(sHidden.technique, 'hidden_single');
  assert.equal(sHidden.tier, 1);
  assert.deepEqual(sHidden.placements, [{ cell: 3, digit: 9 }]);

  // Naked Single at (4,4): only digit 7 remains while all other cells keep {1..9}
  const fNaked = makeCandidateFixture({ [cellIndex(4, 4)]: maskOf(7) });
  const sNaked = findNextStep(fNaked.grid, 'classic', fNaked.elim);
  assert.equal(sNaked.technique, 'naked_single');
  assert.equal(sNaked.tier, 1);
  assert.deepEqual(sNaked.placements, [{ cell: cellIndex(4, 4), digit: 7 }]);
});

test('W6-S3-04: T1 Thermal Vein techniques & Classic-before-Vein precedence', () => {
  // Vein Full House: 8 of 9 M_alpha cells filled with 1..8, (4,4) empty -> 9
  const gVeinFull = new Uint8Array(81);
  let d = 1;
  for (const c of M_ALPHA_CELLS_SORTED) {
    if (c === cellIndex(4, 4)) continue;
    gVeinFull[c] = d++;
  }
  const sVeinFull = findNextStep(gVeinFull, 'vein');
  assert.equal(sVeinFull.technique, 'full_house_vein');
  assert.equal(sVeinFull.tier, 1);
  assert.equal(sVeinFull.usesVein, true);
  assert.deepEqual(sVeinFull.placements, [{ cell: cellIndex(4, 4), digit: 9 }]);

  // Classic-before-Vein check: add a Classic Full House on Row 0 alongside Vein Full House -> Classic wins!
  const gBoth = Uint8Array.from(gVeinFull);
  // Row 0 has no M_alpha cells at all! Fill (0,0..7) safely avoiding col conflicts with gVeinFull
  // Instead test via Naked Single on non-vein cell (0,0) vs Vein Full House
  const elimBoth = new Uint16Array(81);
  elimBoth[0] = ALL_DIGITS_MASK & ~maskOf(5);
  const sClassicFirst = findNextStep(gBoth, 'vein', elimBoth);
  assert.equal(sClassicFirst.usesVein, false, 'Classic T1 must execute before Vein T1');
  assert.equal(sClassicFirst.technique, 'naked_single');

  // Vein Hidden Single: only (4,4) in M_alpha allows digit 9
  const ovVeinHidden = {};
  for (const c of M_ALPHA_CELLS_SORTED) {
    ovVeinHidden[c] = c === cellIndex(4, 4) ? maskOf(1, 2, 9) : maskOf(1, 2, 3, 4, 5, 6, 7, 8);
  }
  const fVH = makeCandidateFixture(ovVeinHidden);
  const sVH = findNextStep(fVH.grid, 'vein', fVH.elim);
  assert.equal(sVH.technique, 'hidden_single_vein');
  assert.equal(sVH.usesVein, true);
  assert.deepEqual(sVH.placements, [{ cell: cellIndex(4, 4), digit: 9 }]);

  // Naked Single via Vein Peer: (4,4) has classic candidates {7,8}, non-collinear (1,1)=8 leaves {7}
  const gVeinNaked = new Uint8Array(81);
  gVeinNaked[cellIndex(1, 1)] = 8;
  const eVeinNaked = new Uint16Array(81);
  eVeinNaked[cellIndex(4, 4)] = ALL_DIGITS_MASK & ~maskOf(7, 8);
  const sVN = findNextStep(gVeinNaked, 'vein', eVeinNaked);
  assert.equal(sVN.technique, 'naked_single_vein');
  assert.equal(sVN.usesVein, true);
  assert.deepEqual(sVN.placements, [{ cell: cellIndex(4, 4), digit: 7 }]);

  // Hidden Single via Vein Peer: in Row 1, digit 9 could go in (1,0) and (1,5) classically,
  // but non-collinear Vein cell (7,7)=9 blocks (1,5) -> (1,0) becomes Hidden Single via Vein Peer!
  const gVP = new Uint8Array(81);
  gVP[cellIndex(7, 7)] = 9;
  const ovVP = {};
  for (let col = 0; col < 9; col++) {
    const idx = cellIndex(1, col);
    ovVP[idx] = (col === 0 || col === 5) ? maskOf(1, 2, 9) : maskOf(1, 2, 3, 4, 5, 6, 7, 8);
  }
  const fVP = makeCandidateFixture(ovVP);
  fVP.grid.set(gVP);
  fVP.elim[cellIndex(7, 7)] = 0;
  const sVP = findNextStep(fVP.grid, 'vein', fVP.elim);
  assert.equal(sVP.technique, 'hidden_single_vein_peer');
  assert.equal(sVP.usesVein, true);
  assert.deepEqual(sVP.placements, [{ cell: cellIndex(1, 0), digit: 9 }]);
});

test('W6-S3-04: T2 Classic & Thermal Vein techniques (Locked Candidates, Naked/Hidden Pairs, zero Box<->Vein)', () => {
  // Classic Locked Candidates Pointing: Box 0 digit 9 restricted to (0,0),(0,1) -> eliminates 9 from (0,3..8)
  const ovPoint = {};
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const idx = cellIndex(r, c);
      ovPoint[idx] = (r === 0 && c < 2) ? maskOf(1, 2, 9) : maskOf(1, 2, 3, 4, 5, 6, 7, 8);
    }
  }
  const fPoint = makeCandidateFixture(ovPoint);
  const sPoint = findNextStep(fPoint.grid, 'classic', fPoint.elim);
  assert.equal(sPoint.technique, 'locked_candidates_pointing');
  assert.equal(sPoint.tier, 2);
  assert.equal(sPoint.eliminations.length, 6);

  // Classic Locked Candidates Claiming: Row 0 digit 9 restricted to (0,0),(0,1) -> eliminates 9 from rest of Box 0
  const ovClaim = {};
  for (let c = 0; c < 9; c++) {
    ovClaim[c] = c < 2 ? maskOf(1, 2, 9) : maskOf(1, 2, 3, 4, 5, 6, 7, 8);
  }
  const fClaim = makeCandidateFixture(ovClaim);
  const sClaim = findNextStep(fClaim.grid, 'classic', fClaim.elim);
  assert.equal(sClaim.technique, 'locked_candidates_claiming');
  assert.equal(sClaim.tier, 2);
  assert.equal(sClaim.eliminations.length, 6);

  // Vein <-> Line Pointing Pair on r1 bridge {(1,1),(1,5)}: all 9s in M_alpha are in (1,1),(1,5)
  const ovVeinPoint = {};
  const r1Bridge = M_ALPHA_BRIDGES.find((b) => b.id === 'r1');
  for (const c of M_ALPHA_CELLS_SORTED) {
    ovVeinPoint[c] = r1Bridge.cells.includes(c) ? maskOf(1, 2, 9) : maskOf(1, 2, 3, 4, 5, 6, 7, 8);
  }
  const fVeinPoint = makeCandidateFixture(ovVeinPoint);
  const sVeinPoint = findNextStep(fVeinPoint.grid, 'vein', fVeinPoint.elim);
  assert.equal(sVeinPoint.technique, 'locked_candidates_vein_pointing');
  assert.equal(sVeinPoint.tier, 2);
  assert.equal(sVeinPoint.usesVein, true);
  assert.equal(sVeinPoint.eliminations.length, 7);

  // Line <-> Vein Claiming Pair on c7 bridge {(2,7),(7,7)}: all 9s in Col 7 lie in (2,7),(7,7)
  const ovVeinClaim = {};
  for (let r = 0; r < 9; r++) {
    const idx = cellIndex(r, 7);
    ovVeinClaim[idx] = (r === 2 || r === 7) ? maskOf(1, 2, 9) : maskOf(1, 2, 3, 4, 5, 6, 7, 8);
  }
  const fVeinClaim = makeCandidateFixture(ovVeinClaim);
  const sVeinClaim = findNextStep(fVeinClaim.grid, 'vein', fVeinClaim.elim);
  assert.equal(sVeinClaim.technique, 'locked_candidates_vein_claiming');
  assert.equal(sVeinClaim.tier, 2);
  assert.equal(sVeinClaim.usesVein, true);
  assert.equal(sVeinClaim.eliminations.length, 7);

  // Classic Naked Pair & Vein Naked Pair
  const fNP = makeCandidateFixture({ 0: maskOf(1, 2), 1: maskOf(1, 2) });
  const sNP = findNextStep(fNP.grid, 'classic', fNP.elim);
  assert.equal(sNP.technique, 'naked_pair');
  assert.equal(sNP.tier, 2);

  // Two non-collinear M_alpha cells (1,1) & (4,4) share ONLY the Thermal Vein house -> Vein Naked Pair
  const fVNP = makeCandidateFixture({ [cellIndex(1, 1)]: maskOf(1, 2), [cellIndex(4, 4)]: maskOf(1, 2) });
  const sVNP = findNextStep(fVNP.grid, 'vein', fVNP.elim);
  assert.equal(sVNP.technique, 'naked_pair_vein');
  assert.equal(sVNP.usesVein, true);
  assert.equal(sVNP.eliminations.length, 7);

  // Classic Hidden Pair: in Row 0, digits 8 and 9 only appear in (0,0) and (0,4)
  const ovHP = {};
  for (let c = 0; c < 9; c++) {
    ovHP[c] = (c === 0 || c === 4) ? maskOf(1, 2, 8, 9) : maskOf(1, 2, 3, 4, 5, 6, 7);
  }
  const fHP = makeCandidateFixture(ovHP);
  const sHP = findNextStep(fHP.grid, 'classic', fHP.elim);
  assert.equal(sHP.technique, 'hidden_pair');
  assert.equal(sHP.tier, 2);
  assert.equal(sHP.eliminations.length, 2);

  // Vein Hidden Pair: in M_alpha, digits 8 and 9 only appear in (2,7) and (5,2) (non-collinear)
  const ovVHP = {};
  for (const c of M_ALPHA_CELLS_SORTED) {
    ovVHP[c] = (c === cellIndex(2, 7) || c === cellIndex(5, 2))
      ? maskOf(1, 2, 8, 9)
      : maskOf(1, 2, 3, 4, 5, 6, 7);
  }
  const fVHP = makeCandidateFixture(ovVHP);
  const sVHP = findNextStep(fVHP.grid, 'vein', fVHP.elim);
  assert.equal(sVHP.technique, 'hidden_pair_vein');
  assert.equal(sVHP.usesVein, true);
});

test('W6-S3-04: T3 Classic & Vein techniques (Triples, Quads, X-Wing, Skyscraper, 2-String Kite, Vein Turbot)', () => {
  // Naked Triple in Row 0
  const fNT = makeCandidateFixture({
    0: maskOf(1, 2),
    3: maskOf(2, 3),
    6: maskOf(1, 3),
  });
  const sNT = findNextStep(fNT.grid, 'classic', fNT.elim);
  assert.equal(sNT.technique, 'naked_triple');
  assert.equal(sNT.tier, 3);

  // Hidden Triple in Row 0: digits 7,8,9 only in cols 0,3,6 (non-box-locked)
  const ovHT = {};
  for (let c = 0; c < 9; c++) {
    if (c === 0) ovHT[c] = maskOf(1, 2, 7, 8);
    else if (c === 3) ovHT[c] = maskOf(1, 2, 8, 9);
    else if (c === 6) ovHT[c] = maskOf(1, 2, 7, 9);
    else ovHT[c] = maskOf(1, 2, 3, 4, 5, 6);
  }
  const fHT = makeCandidateFixture(ovHT);
  const sHT = findNextStep(fHT.grid, 'classic', fHT.elim);
  assert.equal(sHT.technique, 'hidden_triple');
  assert.equal(sHT.tier, 3);

  // Naked Quad in Row 0
  const fNQ = makeCandidateFixture({
    0: maskOf(1, 2, 3),
    3: maskOf(2, 3, 4),
    6: maskOf(1, 3, 4),
    7: maskOf(1, 2, 4),
  });
  const sNQ = findNextStep(fNQ.grid, 'classic', fNQ.elim);
  assert.equal(sNQ.technique, 'naked_quad');
  assert.equal(sNQ.tier, 3);

  // X-Wing on digit 9 in rows 0 and 4, cols 1 and 5
  const no9 = maskOf(1, 2, 3, 4, 5, 6, 7, 8);
  const ovXW = {};
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      const idx = cellIndex(r, c);
      if (r === 0 || r === 4) {
        ovXW[idx] = (c === 1 || c === 5) ? ALL_DIGITS_MASK : no9;
      } else {
        ovXW[idx] = ALL_DIGITS_MASK;
      }
    }
  }
  const fXW = makeCandidateFixture(ovXW);
  const sXW = findNextStep(fXW.grid, 'classic', fXW.elim);
  assert.equal(sXW.technique, 'x_wing');
  assert.equal(sXW.tier, 3);
  assert.equal(sXW.eliminations.length, 14);

  // Skyscraper on digit 9: Row 0 {(0,0),(0,4)} and Row 3 {(3,0),(3,5)} -> roofs (0,4) and (3,5)
  // Common peers of (0,4) and (3,5): (0,5) has no 9, (3,4) has no 9, Box 1 cells (1,5),(2,5) and Box 4 cells (4,4),(5,4)
  const ovSky = {};
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      const idx = cellIndex(r, c);
      if (r === 0) ovSky[idx] = (c === 0 || c === 4) ? ALL_DIGITS_MASK : no9;
      else if (r === 3) ovSky[idx] = (c === 0 || c === 5) ? ALL_DIGITS_MASK : no9;
      else ovSky[idx] = ALL_DIGITS_MASK;
    }
  }
  const fSky = makeCandidateFixture(ovSky);
  const sSky = findNextStep(fSky.grid, 'classic', fSky.elim);
  assert.equal(sSky.technique, 'skyscraper');
  assert.equal(sSky.tier, 3);
  assert.ok(sSky.eliminations.some((e) => e.cell === cellIndex(1, 5) && e.mask === DIGIT_BIT[9]));

  // 2-String Kite on digit 9:
  // Row 0 pair {(0,0),(0,6)}, Col 1 pair {(1,1),(7,1)} -> (0,0) and (1,1) share Box 0!
  // Free ends (0,6) and (7,1) intersect at (7,6) -> eliminate 9 from (7,6)!
  const ovKite = {};
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      const idx = cellIndex(r, c);
      if (r === 0) ovKite[idx] = (c === 0 || c === 6) ? ALL_DIGITS_MASK : no9;
      else if (c === 1) ovKite[idx] = (r === 1 || r === 7) ? ALL_DIGITS_MASK : no9;
      else ovKite[idx] = ALL_DIGITS_MASK;
    }
  }
  const fKite = makeCandidateFixture(ovKite);
  const sKite = findNextStep(fKite.grid, 'classic', fKite.elim);
  assert.equal(sKite.technique, 'two_string_kite');
  assert.equal(sKite.tier, 3);
  assert.deepEqual(sKite.eliminations, [{ cell: cellIndex(7, 6), mask: DIGIT_BIT[9], digits: [9] }]);

  // Vein-Bridged 2-String Kite on digit 9:
  // Row 3 pair {(3,3),(3,6)} (Boxes 4 & 5) and Col 2 pair {(5,2),(8,2)} (Boxes 3 & 6).
  // (3,6) and (5,2) share NO Classic house, only M_alpha!
  // Free ends (3,3) and (8,2) intersect at (8,3) -> eliminate 9 from (8,3)!
  const ovVKite = {};
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      const idx = cellIndex(r, c);
      if (r === 3) ovVKite[idx] = (c === 3 || c === 6) ? ALL_DIGITS_MASK : no9;
      else if (c === 2) ovVKite[idx] = (r === 5 || r === 8) ? ALL_DIGITS_MASK : no9;
      else ovVKite[idx] = ALL_DIGITS_MASK;
    }
  }
  const fVKite = makeCandidateFixture(ovVKite);
  const sVKite = findNextStep(fVKite.grid, 'vein', fVKite.elim);
  assert.equal(sVKite.technique, 'vein_two_string_kite');
  assert.equal(sVKite.tier, 3);
  assert.equal(sVKite.usesVein, true);
  assert.ok(sVKite.eliminations.some((e) => e.cell === cellIndex(8, 3) && e.mask === DIGIT_BIT[9]));
});

test('W6-S3-04: T4 Classic & Vein techniques (XY/XYZ/W-Wing, Swordfish, Empty Rectangle, Simple Coloring <=4)', () => {
  const no9 = maskOf(1, 2, 3, 4, 5, 6, 7, 8);

  // Classic XY-Wing: pivot (0,0)={1,2}, pincers (0,5)={1,3} and (4,0)={2,3} -> eliminate 3 at (4,5)
  const fXY = makeCandidateFixture({
    [cellIndex(0, 0)]: maskOf(1, 2),
    [cellIndex(0, 5)]: maskOf(1, 3),
    [cellIndex(4, 0)]: maskOf(2, 3),
  });
  const sXY = findNextStep(fXY.grid, 'classic', fXY.elim);
  assert.equal(sXY.technique, 'xy_wing');
  assert.equal(sXY.tier, 4);
  assert.deepEqual(sXY.eliminations, [{ cell: cellIndex(4, 5), mask: DIGIT_BIT[3], digits: [3] }]);

  // Vein-Bridged XY-Wing: pivot (4,4)={1,2} (M_alpha), pincers (1,1)={1,3} (Vein peer!) and (4,7)={2,3} (row peer)
  // Common Vein peer of (1,1) and (4,7): (1,7)!
  const fVXY = makeCandidateFixture({
    [cellIndex(4, 4)]: maskOf(1, 2),
    [cellIndex(1, 1)]: maskOf(1, 3),
    [cellIndex(4, 7)]: maskOf(2, 3),
  });
  const sVXY = findNextStep(fVXY.grid, 'vein', fVXY.elim);
  assert.equal(sVXY.technique, 'vein_xy_wing');
  assert.equal(sVXY.tier, 4);
  assert.equal(sVXY.usesVein, true);
  assert.ok(sVXY.eliminations.some((e) => e.cell === cellIndex(1, 7) && e.mask === DIGIT_BIT[3]));

  // Classic XYZ-Wing: pivot (0,0)={1,2,3}, pincers (0,1)={1,3} (same box/row) and (4,0)={2,3} (same col)
  // Wait: common peers of (0,0), (0,1), (4,0) are (1,0) and (2,0) in Box 0 & Col 0!
  const fXYZ = makeCandidateFixture({
    [cellIndex(0, 0)]: maskOf(1, 2, 3),
    [cellIndex(0, 1)]: maskOf(1, 3),
    [cellIndex(4, 0)]: maskOf(2, 3),
  });
  const sXYZ = findNextStep(fXYZ.grid, 'classic', fXYZ.elim);
  assert.equal(sXYZ.technique, 'xyz_wing');
  assert.equal(sXYZ.tier, 4);
  assert.ok(sXYZ.eliminations.some((e) => e.cell === cellIndex(1, 0) && e.mask === DIGIT_BIT[3]));

  // Classic W-Wing: bivalue cells (0,0)={1,2} and (4,5)={1,2}; strong link on 1 in Row 8 {(8,0),(8,5)}
  // -> eliminate 2 from common peers (0,5) and (4,0)!
  const no1 = maskOf(2, 3, 4, 5, 6, 7, 8, 9);
  const ovWW = {};
  for (let c = 0; c < 9; c++) ovWW[cellIndex(8, c)] = (c === 0 || c === 5) ? ALL_DIGITS_MASK : no1;
  ovWW[cellIndex(0, 0)] = maskOf(1, 2);
  ovWW[cellIndex(4, 5)] = maskOf(1, 2);
  const fWW = makeCandidateFixture(ovWW);
  const sWW = findNextStep(fWW.grid, 'classic', fWW.elim);
  assert.equal(sWW.technique, 'w_wing');
  assert.equal(sWW.tier, 4);
  assert.ok(sWW.eliminations.some((e) => e.cell === cellIndex(0, 5) && e.mask === DIGIT_BIT[2]));
  assert.ok(sWW.eliminations.some((e) => e.cell === cellIndex(4, 0) && e.mask === DIGIT_BIT[2]));

  // Classic Swordfish on digit 9 across rows 0, 3, 6 and cols 0, 4, 8
  const ovSF = {};
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      const idx = cellIndex(r, c);
      if (r === 0) ovSF[idx] = (c === 0 || c === 4) ? ALL_DIGITS_MASK : no9;
      else if (r === 3) ovSF[idx] = (c === 4 || c === 8) ? ALL_DIGITS_MASK : no9;
      else if (r === 6) ovSF[idx] = (c === 0 || c === 8) ? ALL_DIGITS_MASK : no9;
      else ovSF[idx] = ALL_DIGITS_MASK;
    }
  }
  const fSF = makeCandidateFixture(ovSF);
  const sSF = findNextStep(fSF.grid, 'classic', fSF.elim);
  assert.equal(sSF.technique, 'swordfish');
  assert.equal(sSF.tier, 4);
  assert.equal(sSF.eliminations.length, 18);

  // Classic Empty Rectangle on digit 9:
  // Box 0 has 9s ONLY at (0,0), (0,2), (2,0) (hinge at (0,0), spanning row 0 and col 0).
  // Col 5 has conjugate pair {(0,5),(6,5)}.
  // Target (6,0) sees (6,5) by row 6 and sees col 0 arm of Box 0 -> eliminate 9 from (6,0)!
  const ovER = {};
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const idx = cellIndex(r, c);
      ovER[idx] = ((r === 0 && (c === 0 || c === 2)) || (r === 2 && c === 0)) ? ALL_DIGITS_MASK : no9;
    }
  }
  for (let r = 0; r < 9; r++) {
    ovER[cellIndex(r, 5)] = (r === 0 || r === 6) ? ALL_DIGITS_MASK : no9;
  }
  const fER = makeCandidateFixture(ovER);
  const sER = findNextStep(fER.grid, 'classic', fER.elim);
  assert.equal(sER.technique, 'empty_rectangle');
  assert.equal(sER.tier, 4);
  assert.deepEqual(sER.eliminations, [{ cell: cellIndex(6, 0), mask: DIGIT_BIT[9], digits: [9] }]);

  // Vein-Bridged Simple Coloring Color Wrap (2 strong links bridged by M_alpha):
  //   r1: (1,1)==(1,4) [A--B], c4: (1,4)==(4,4) [B--A] -> (1,1) & (4,4) are peers in M_alpha -> both lose 9!
  const ovVSCWrap = {};
  for (let c = 0; c < 9; c++) ovVSCWrap[cellIndex(1, c)] = (c === 1 || c === 4) ? ALL_DIGITS_MASK : no9;
  for (let r = 0; r < 9; r++) ovVSCWrap[cellIndex(r, 4)] = (r === 1 || r === 4) ? ALL_DIGITS_MASK : no9;
  const fVSCWrap = makeCandidateFixture(ovVSCWrap);
  const sVSCWrap = findNextStep(fVSCWrap.grid, 'vein', fVSCWrap.elim);
  assert.equal(sVSCWrap.technique, 'vein_simple_coloring');
  assert.equal(sVSCWrap.tier, 4);
  assert.equal(sVSCWrap.usesVein, true);
  assert.ok(sVSCWrap.eliminations.some((e) => e.cell === cellIndex(1, 1) && e.mask === DIGIT_BIT[9]));
  assert.ok(sVSCWrap.eliminations.some((e) => e.cell === cellIndex(4, 4) && e.mask === DIGIT_BIT[9]));

  // Vein-Bridged Simple Coloring Color Trap (non-collinear M_alpha conjugate pair {(1,1),(2,7)} -> (1,7) loses 9)
  const ovVSC = {};
  for (const vc of M_ALPHA_CELLS_SORTED) {
    ovVSC[vc] = (vc === cellIndex(1, 1) || vc === cellIndex(2, 7)) ? ALL_DIGITS_MASK : no9;
  }
  const fVSC = makeCandidateFixture(ovVSC);
  const sVSC = findNextStep(fVSC.grid, 'vein', fVSC.elim);
  assert.equal(sVSC.technique, 'vein_simple_coloring');
  assert.equal(sVSC.tier, 4);
  assert.equal(sVSC.usesVein, true);
  assert.ok(sVSC.eliminations.some((e) => e.cell === cellIndex(1, 7) && e.mask === DIGIT_BIT[9]));

  // Vein-Bridged Simple Coloring 4-link Color Wrap:
  //   c0: (0,0)==(6,0) [1], r6: (6,0)==(6,1) [2], M_alpha: (6,1)==(3,6) [3], c6: (3,6)==(0,6) [4]
  //   (0,0) and (0,6) share Row 0 at dist=4 -> eliminated by T4 vein_simple_coloring!
  const ovVSC4 = {};
  for (let r = 0; r < 9; r++) ovVSC4[cellIndex(r, 0)] = (r === 0 || r === 6) ? ALL_DIGITS_MASK : no9;
  for (let c = 0; c < 9; c++) ovVSC4[cellIndex(6, c)] = (c === 0 || c === 1) ? ALL_DIGITS_MASK : no9;
  for (const vc of M_ALPHA_CELLS_SORTED) {
    ovVSC4[vc] = (vc === cellIndex(6, 1) || vc === cellIndex(3, 6)) ? ALL_DIGITS_MASK : no9;
  }
  for (let r = 0; r < 9; r++) ovVSC4[cellIndex(r, 6)] = (r === 3 || r === 0) ? ALL_DIGITS_MASK : no9;
  // Remove 9 from non-chain Vein trap cells (6,6) & (3,1) and Skyscraper roofs (6,6) & (3,0) so 4-link wrap is isolated
  ovVSC4[cellIndex(3, 1)] = no9;
  ovVSC4[cellIndex(6, 6)] = no9;
  ovVSC4[cellIndex(3, 0)] = no9;
  const fVSC4 = makeCandidateFixture(ovVSC4);
  const resVSC4 = solveHuman(fVSC4.grid, 'vein', { hintEliminatedMask: fVSC4.elim });
  assert.ok(resVSC4.maxTier >= 3 && resVSC4.veinSteps >= 1, '4-link Vein chain must trigger Vein deduction');

  // Vein-Bridged W-Wing: bivalue a=(6,0)={1,2} and b=(8,5)={1,2}; M_alpha conjugate pair on 1 is {(6,1),(1,5)}
  // -> a sees (6,1) via Row 6, b sees (1,5) via Col 5 -> eliminate 2 from common peers (6,5) and (8,0)!
  const ovVWW = {};
  for (const vc of M_ALPHA_CELLS_SORTED) {
    ovVWW[vc] = (vc === cellIndex(6, 1) || vc === cellIndex(1, 5)) ? ALL_DIGITS_MASK : no1;
  }
  ovVWW[cellIndex(6, 0)] = maskOf(1, 2);
  ovVWW[cellIndex(8, 5)] = maskOf(1, 2);
  const fVWW = makeCandidateFixture(ovVWW);
  const sVWW = findNextStep(fVWW.grid, 'vein', fVWW.elim);
  assert.equal(sVWW.technique, 'vein_w_wing');
  assert.equal(sVWW.tier, 4);
  assert.equal(sVWW.usesVein, true);
  assert.ok(sVWW.eliminations.some((e) => e.cell === cellIndex(6, 5) && e.mask === DIGIT_BIT[2]));

  // Verify CD-WF1-03 hard ban on > 4 strong links: a pure 5-strong-link trap must return null!
  //   r0: (0,0)==(0,3) [1], c3: (0,3)==(3,3) [2], r3: (3,3)==(3,6) [3], c6: (3,6)==(6,6) [4], box8: (6,6)==(8,7) [5]
  //   (0,0) and (8,7) are at dist=5; target (8,0) sees both, and ZERO <=4-link moves exist.
  const ovSC5 = {};
  for (let c = 0; c < 9; c++) ovSC5[cellIndex(0, c)] = no9;
  for (let r = 0; r < 9; r++) ovSC5[cellIndex(r, 3)] = no9;
  for (let c = 0; c < 9; c++) ovSC5[cellIndex(3, c)] = no9;
  for (let r = 0; r < 9; r++) ovSC5[cellIndex(r, 6)] = no9;
  for (let r = 6; r < 9; r++) {
    for (let c = 6; c < 9; c++) ovSC5[cellIndex(r, c)] = no9;
  }
  for (const [r, c] of [[0, 0], [0, 3], [3, 3], [3, 6], [6, 6], [8, 7]]) {
    ovSC5[cellIndex(r, c)] = ALL_DIGITS_MASK;
  }
  const fSC5 = makeCandidateFixture(ovSC5);
  const sSC5 = findNextStep(fSC5.grid, 'classic', fSC5.elim);
  assert.equal(sSC5, null, 'CD-WF1-03: 5-strong-link Simple Coloring chain must NOT fire (>4 links banned)');
});

test('W6-S3-04: CD-WF1-03 strictly bans Unique Rectangles (Type 1 UR must return null)', () => {
  // Unique Rectangle Type 1 on {1,2} in (0,0), (0,1), (3,0) = {1,2} and (3,1) = {1,2,3}.
  // Row 0, Col 0, and Box 0 outside the UR corners lack 1,2 (zero Naked Pair / Claiming / Pointing elims),
  // while Row 3, Col 1, and Box 3 keep {1..9} elsewhere so zero T1..T4 deductions exist — ONLY UR Type 1!
  const safeFiller = maskOf(3, 4, 5, 6, 7, 8, 9);
  const ovUR = {};
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      const idx = cellIndex(r, c);
      if (r === 0 || c === 0 || (r < 3 && c < 3)) ovUR[idx] = safeFiller;
      else ovUR[idx] = ALL_DIGITS_MASK;
    }
  }
  ovUR[cellIndex(0, 0)] = maskOf(1, 2);
  ovUR[cellIndex(0, 1)] = maskOf(1, 2);
  ovUR[cellIndex(3, 0)] = maskOf(1, 2);
  ovUR[cellIndex(3, 1)] = maskOf(1, 2, 3);
  const fUR = makeCandidateFixture(ovUR);
  const step = findNextStep(fUR.grid, 'classic', fUR.elim);
  assert.equal(step, null, 'Unique Rectangle Type 1 must NOT be deduced by human-solver');
});

test('W6-S3-04: solveHuman 9! digit permutation & grid symmetry invariance on full puzzle', () => {
  // Classic Medium puzzle (needs T2 techniques + T1 singles)
  const sampleClassic = parseGrid(
    '530070000' +
    '600195000' +
    '098000060' +
    '800060003' +
    '400803001' +
    '700020006' +
    '060000280' +
    '000419005' +
    '000080079',
  );
  const base = solveHuman(sampleClassic, 'classic');
  assert.equal(base.solved, true);
  assert.equal(base.maxTier, 1);

  // Test 10 random 9! digit relabelings + 180-deg rotations
  const rng = createRng('w6-s3-04-invariance-test');
  for (let t = 0; t < 10; t++) {
    const digits = rng.shuffled([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const rot = (t & 1) === 1;
    const perm = new Uint8Array(81);
    for (let i = 0; i < 81; i++) {
      const dst = rot ? rotate180(i) : i;
      perm[dst] = sampleClassic[i] === 0 ? 0 : digits[sampleClassic[i] - 1];
    }
    const res = solveHuman(perm, 'classic');
    assert.equal(res.solved, base.solved);
    assert.equal(res.maxTier, base.maxTier);
    assert.equal(res.turn1Singles, base.turn1Singles);
    assert.equal(res.postCruxSingles, base.postCruxSingles);
    assert.equal(res.rounds, base.rounds);
  }
});

test('W6-S3-04: solveHuman() executes Classic deductions strictly before Thermal Vein at every tier', () => {
  // Tier 1 simultaneous Classic + Vein Full House on center hub (4,4):
  // Classic Full House must fire first (veinSteps === 0, maxVeinTier === 0, zero full_house_vein credit).
  const solvedVein = solveMvr(decodeIntroAlphaSeed(), 'vein');
  assert.ok(solvedVein !== null);
  const gT1 = Uint8Array.from(solvedVein);
  gT1[M_ALPHA_CENTER_CELL] = 0;
  const rT1 = solveHuman(gT1, 'vein');
  assert.equal(rT1.solved, true);
  assert.equal(rT1.maxTier, 1);
  assert.equal(rT1.veinSteps, 0, 'solveHuman() must credit Classic T1 before Vein T1');
  assert.equal(rT1.maxVeinTier, 0);
  assert.ok((rT1.techniquesUsed.full_house || 0) >= 1, 'Expected Classic full_house credit');
  assert.equal(rT1.techniquesUsed.full_house_vein, undefined, 'Vein full_house_vein must not preempt Classic');

  // Tier 2 mutual-preemption on the r1 bridge {(1,1),(1,5)} vs Box 0 {(1,1),(1,2)} for digit 9:
  // Both Classic Pointing (Box 0 -> Row 1) and Vein Pointing (M_alpha -> Row 1) exist simultaneously at T2.
  // Classic Pointing MUST run first, removing 9 from (1,5) so M_alpha resolves via T1 hidden_single_vein instead of T2 Vein!
  const no9 = maskOf(1, 2, 3, 4, 5, 6, 7, 8);
  const ovT2 = {};
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const idx = cellIndex(r, c);
      ovT2[idx] = (r === 1 && (c === 1 || c === 2)) ? ALL_DIGITS_MASK : no9;
    }
  }
  for (const vc of M_ALPHA_CELLS_SORTED) {
    ovT2[vc] = (vc === cellIndex(1, 1) || vc === cellIndex(1, 5)) ? ALL_DIGITS_MASK : no9;
  }
  const fT2 = makeCandidateFixture(ovT2);
  const rT2 = solveHuman(fT2.grid, 'vein', { hintEliminatedMask: fT2.elim, maxTier: 2 });
  assert.ok((rT2.techniquesUsed.locked_candidates_pointing || 0) >= 1, 'Classic T2 Pointing must execute first');
  assert.equal(
    rT2.techniquesUsed.locked_candidates_vein_pointing,
    undefined,
    'Vein T2 Pointing must not preempt Classic T2 Pointing inside solveHuman()',
  );
  assert.ok(rT2.maxVeinTier <= 1, `Expected maxVeinTier <= 1 when Classic T2 runs first (got ${rT2.maxVeinTier})`);
});

// ============================================================================
// W6-S3-01: Smart Hint Runtime Candidate Bridge, 3-Way Stage-0 & Proof Notes
// ============================================================================

test('W6-S3-01: Stage-0 Branch 1 detects observable contradictions ONLY (zero hidden solution[] reads)', () => {
  // 1. Visible Row duplicate
  const gDup = new Uint8Array(81);
  gDup[0] = 5;
  gDup[4] = 5;
  const hDup = getSmartHint({ grid: gDup, mode: 'classic' });
  assert.equal(hDup.kind, 'stage0');
  assert.equal(hDup.stage0Kind, 'contradiction_duplicate');
  assert.equal(hDup.isContradiction, true);
  assert.equal(hDup.cleanInkSafe, true);
  assert.deepEqual(hDup.cells, [0, 4]);

  // 2. Visible Thermal Vein duplicate (non-collinear M_alpha cells (1,1) and (4,4))
  const gVeinDup = new Uint8Array(81);
  gVeinDup[cellIndex(1, 1)] = 7;
  gVeinDup[cellIndex(4, 4)] = 7;
  assert.equal(detectObservableContradictions(gVeinDup, 'classic'), null, 'Not a duplicate in Classic');
  const hVeinDup = getSmartHint({ grid: gVeinDup, mode: 'vein' });
  assert.equal(hVeinDup.stage0Kind, 'contradiction_duplicate');
  assert.deepEqual(hVeinDup.cells, [cellIndex(1, 1), cellIndex(4, 4)]);
  assert.ok(hVeinDup.houses.includes(VEIN_HOUSE_INDEX));

  // 3. Zero-candidate empty cell: surround (0,0) with 1..9 across Row 0 and Col 0
  const gDead = new Uint8Array(81);
  for (let c = 1; c <= 8; c++) gDead[cellIndex(0, c)] = c;
  gDead[cellIndex(1, 0)] = 9;
  const hDead = getSmartHint({ grid: gDead, mode: 'classic' });
  assert.equal(hDead.stage0Kind, 'contradiction_empty_cell');
  assert.deepEqual(hDead.cells, [0]);

  // 4. Zero-place unplaced digit in a house (via hintEliminatedMask blocking digit 9 in Row 0)
  const gDeadH = new Uint8Array(81);
  const eDeadH = new Uint16Array(81);
  for (let c = 0; c < 9; c++) eDeadH[c] = DIGIT_BIT[9];
  const hDeadH = getSmartHint({ grid: gDeadH, hintEliminatedMask: eDeadH, mode: 'classic' });
  assert.equal(hDeadH.stage0Kind, 'contradiction_dead_house');
  assert.equal(hDeadH.digit, 9);

  // 5. CD-WF6-01 zero-oracle proof: placing a HIDDEN wrong digit (no visible duplicate/0-cand)
  //    MUST NOT trigger a Stage-0 contradiction (human-solver never reads hidden solution[]).
  const sample = parseGrid(
    '530070000' +
    '600195000' +
    '098000060' +
    '800060003' +
    '400803001' +
    '700020006' +
    '060000280' +
    '000419005' +
    '000080079',
  );
  // True value at (0,2) is 4; place 2 (legally peer-valid locally!) — zero observable contradiction!
  const gHiddenWrong = Uint8Array.from(sample);
  assert.ok((derivedValidMask(gHiddenWrong, 2, 'classic') & DIGIT_BIT[2]) !== 0);
  gHiddenWrong[2] = 2;
  assert.equal(detectObservableContradictions(gHiddenWrong, 'classic'), null);
  const hNoOracle = getSmartHint({ grid: gHiddenWrong, mode: 'classic' });
  assert.equal(hNoOracle.isContradiction, false, 'Free Stage-0 must NEVER peek hidden solution[]');
});

test('W6-S3-02 (CD-WF6-20): Stage-0B protects Standard Snyder notes and is strictly prune-only (zero candidate injection)', () => {
  // Case A: Standard mode visibly blank Snyder leftover (visible === 0) MUST NOT trigger stale_notes or inject 9!
  const g = new Uint8Array(81);
  for (let c = 0; c < 8; c++) g[c] = c + 1;
  const notes = new Uint16Array(81);
  notes[8] = maskOf(1, 2); // peer-blocked in Standard mode -> visible === 0!
  assert.equal(detectStaleManualNotes(g, notes, 'classic', null, null, false), null, 'Standard mode ignores visible===0 Snyder leftovers');
  const hStd = getSmartHint({ grid: g, manualNotes: notes, mode: 'classic', pureNewsprint: false });
  assert.equal(hStd.stage0Kind, 'ok', 'Standard Snyder leftover must proceed directly to deductive Stage 1..3 hint');
  assert.equal(hStd.kind, 'placement');
  assert.equal(hStd.cleanInkSafe, false, 'CD-WF6-01: Stage-1 Nudge+ forfeits Clean Ink');

  // Case B: Standard mode partial Snyder note (subset of legal candidates, missing some legal bits) is NEVER stale
  const gPartial = new Uint8Array(81);
  gPartial[0] = 1;
  const notesPartial = new Uint16Array(81);
  notesPartial[1] = maskOf(2); // legal candidates are {2..9}; missing {3..9} must NOT trigger stale_notes
  assert.equal(detectStaleManualNotes(gPartial, notesPartial, 'classic', null, null, false), null);

  // Case C: Standard mode visibly obsolete note (contradicts hintEliminatedMask) triggers prune-only repair
  const elimStd = new Uint16Array(81);
  elimStd[1] = maskOf(2);
  notesPartial[1] = maskOf(2, 4);
  const hPruneKeep = getSmartHint({ grid: gPartial, manualNotes: notesPartial, hintEliminatedMask: elimStd, mode: 'classic', pureNewsprint: false });
  assert.equal(hPruneKeep.kind, 'stage0');
  assert.equal(hPruneKeep.stage0Kind, 'stale_notes');
  assert.equal(hPruneKeep.cleanInkSafe, true);
  assert.equal(hPruneKeep.repairs[0].addedMask, 0, 'Stage-0B repair must never add candidate bits');
  assert.equal(hPruneKeep.repairs[0].newMask, maskOf(4));
  const gBefore = Uint8Array.from(gPartial);
  const dKeep = applyHintStep({ grid: gPartial, manualNotes: notesPartial, hintEliminatedMask: elimStd, hint: hPruneKeep });
  assert.equal(dKeep.applied, true);
  assert.equal(dKeep.kind, 'repair_notes');
  assert.deepEqual(gPartial, gBefore, 'Note repair must NEVER alter board placements');
  assert.equal(notesPartial[1], maskOf(4), 'Prune-only repair removes obsolete 2 and preserves jotted 4 without injecting {3,5..9}');

  // Case D: When ALL visible notes are obsolete, prune-only clears to 0 (NEVER injects eff!)
  notesPartial[1] = maskOf(2);
  const hPruneZero = detectStaleManualNotes(gPartial, notesPartial, 'classic', elimStd, null, false);
  assert.ok(hPruneZero !== null && hPruneZero.stage0Kind === 'stale_notes');
  assert.equal(hPruneZero.repairs[0].newMask, 0, 'All-obsolete visible note must clear to 0, never inject eff');
  assert.equal(hPruneZero.repairs[0].addedMask, 0);
  applyHintStep({ grid: gPartial, manualNotes: notesPartial, hintEliminatedMask: elimStd, hint: hPruneZero });
  assert.equal(notesPartial[1], 0);

  // Case E: Pure Newsprint peer-blocked notes prune strictly to visible & eff (never inject unseen candidates)
  const gPN = new Uint8Array(81);
  gPN[0] = 5;
  const notesPN = new Uint16Array(81);
  notesPN[1] = maskOf(3, 5); // 5 is visibly peer-blocked, 3 is legal
  notesPN[2] = maskOf(5);    // only 5 is jotted -> must prune to 0, NOT fill {1..4,6..9}!
  assert.equal(detectStaleManualNotes(gPN, notesPN, 'classic', null, null, false), null, 'Standard R7 hides peer-blocked notes cleanly');
  const stalePN = detectStaleManualNotes(gPN, notesPN, 'classic', null, null, true);
  assert.ok(stalePN !== null && stalePN.stage0Kind === 'stale_notes');
  assert.deepEqual(stalePN.cells, [1, 2]);
  for (const r of stalePN.repairs) assert.equal(r.addedMask, 0, 'Pure Newsprint Stage-0B must never add bits');
  applyHintStep({ grid: gPN, manualNotes: notesPN, hint: stalePN, pureNewsprint: true });
  assert.equal(notesPN[1], maskOf(3), 'Pure Newsprint repair removes visibly peer-blocked note 5');
  assert.equal(notesPN[2], 0, 'Pure Newsprint repair clears fully obsolete cell to 0 without auto-filling legal candidates');

  // Case F: Defense-in-depth clamp inside applyHintStep blocks synthetic unseen bit injection
  const synthNotes = new Uint16Array(81);
  synthNotes[3] = maskOf(5);
  const dSynth = applyHintStep({
    grid: gPN,
    manualNotes: synthNotes,
    hint: { kind: 'stage0', stage0Kind: 'stale_notes', repairs: [{ cell: 3, oldMask: maskOf(5), newMask: maskOf(1, 2, 9) }] },
    pureNewsprint: true,
  });
  assert.equal(dSynth.applied, true);
  assert.equal(synthNotes[3], 0, 'applyHintStep clamps stale_notes strictly to prev & newMask');
});

test('W6-S3-03 (CD-WF6-20): Pure Newsprint Stage-3 elimination prunes targeted manualNotes cleanly without stale_notes loop', () => {
  // Naked Pair {1,2} at (0,0),(0,4) eliminating {1,2} from (0,2)={1,2,3}
  const buildFixture = () => {
    const grid = new Uint8Array(81);
    const elim = new Uint16Array(81);
    for (let c = 0; c < 9; c++) {
      if (c === 0 || c === 4) elim[c] = ALL_DIGITS_MASK & ~maskOf(1, 2);
      else if (c === 2) elim[c] = ALL_DIGITS_MASK & ~maskOf(1, 2, 3);
      else elim[c] = ALL_DIGITS_MASK & ~maskOf(3, 4, 5, 6, 7, 8, 9);
    }
    return { grid, elim };
  };

  // Case A: Target cell (0,2) has manualNotes {1,2,3} in Pure Newsprint -> Stage-3 Apply prunes {1,2}, leaving {3}, zero proof seeding
  const fA = buildFixture();
  const notesA = new Uint16Array(81);
  notesA[2] = maskOf(1, 2, 3);
  const hA1 = getSmartHint({ grid: fA.grid, manualNotes: notesA, hintEliminatedMask: fA.elim, mode: 'classic', pureNewsprint: true });
  assert.equal(hA1.stage0Kind, 'ok');
  assert.equal(hA1.technique, 'naked_pair');
  assert.equal(hA1.stage3.willSeedNotes, false);
  const dA1 = applyHintStep({ grid: fA.grid, manualNotes: notesA, hintEliminatedMask: fA.elim, hint: hA1, pureNewsprint: true });
  assert.equal(dA1.applied, true);
  assert.equal(dA1.targetNotesWereEmpty, false);
  assert.equal(notesA[2], maskOf(3), 'Pure Newsprint Stage-3 elimination must prune targeted bits {1,2} from manualNotes[2]');
  assert.equal(notesA[0], 0, 'Pure Newsprint must still NEVER auto-seed proof-cell notes');
  assert.equal(notesA[4], 0, 'Pure Newsprint must still NEVER auto-seed proof-cell notes');
  // Next hint MUST advance cleanly to Naked Single 3 with ZERO Stage-0B stale_notes loop!
  const hA2 = getSmartHint({ grid: fA.grid, manualNotes: notesA, hintEliminatedMask: fA.elim, mode: 'classic', pureNewsprint: true });
  assert.equal(hA2.stage0Kind, 'ok', 'Subsequent Pure Newsprint hint must never hit stale_notes trap');
  assert.equal(hA2.technique, 'naked_single');
  assert.deepEqual(hA2.placements, [{ cell: 2, digit: 3 }]);

  // Case B: Target cell (0,2) has EMPTY manualNotes in Pure Newsprint -> reports targetNotesWereEmpty: true, advances cleanly
  const fB = buildFixture();
  const notesB = new Uint16Array(81);
  const hB1 = getSmartHint({ grid: fB.grid, manualNotes: notesB, hintEliminatedMask: fB.elim, mode: 'classic', pureNewsprint: true });
  const dB1 = applyHintStep({ grid: fB.grid, manualNotes: notesB, hintEliminatedMask: fB.elim, hint: hB1, pureNewsprint: true });
  assert.equal(dB1.applied, true);
  assert.equal(dB1.targetNotesWereEmpty, true, 'Empty target notes in Pure Newsprint must report targetNotesWereEmpty=true');
  assert.equal(notesB[2], 0);
  const hB2 = getSmartHint({ grid: fB.grid, manualNotes: notesB, hintEliminatedMask: fB.elim, mode: 'classic', pureNewsprint: true });
  assert.equal(hB2.stage0Kind, 'ok');
  assert.equal(hB2.technique, 'naked_single');
});

test('W6-S3-01: hintEliminatedMask[81] advances zero-note chains with targeted 2-4-cell proof notes', () => {
  // Build a 2-step chain where Row 0 has a Naked Pair {1,2} at (0,0) & (0,1), and (0,2) has {1,2,9},
  // while (0,3..8) hold 3..8 placed! Eliminating {1,2} from (0,2) immediately unlocks (0,2) = 9!
  const grid = new Uint8Array(81);
  grid[3] = 3; grid[4] = 4; grid[5] = 5; grid[6] = 6; grid[7] = 7; grid[8] = 8;
  // Block 9 from (0,0) and (0,1) via Col 0 and Col 1 placements (3,0)=9? Wait: put 9 in Col 0 at (3,0) and Col 1 at (6,1)
  grid[cellIndex(3, 0)] = 9;
  grid[cellIndex(6, 1)] = 9;
  // Now on Row 0: (0,0)={1,2}, (0,1)={1,2}, (0,2)={1,2,9} — wait: 9 is ALSO a Hidden Single in Row 0!
  // To make Naked Pair strictly required BEFORE any Single, leave (0,3) empty too with {1,2,3} and place 4..8 at (0,4..8),
  // put 3 at (3,0) and (6,1), put 9 at (3,0)? Even cleaner: use a clean candidate fixture via hintEliminatedMask!
  const g2 = new Uint8Array(81);
  const elim = new Uint16Array(81);
  const notes = new Uint16Array(81); // ALL ZERO manualNotes!
  // Put Naked Pair {1,2} across two boxes in Row 0: (0,0)={1,2}, (0,4)={1,2}, target (0,2)={1,2,3}, rest={3..9}
  for (let c = 0; c < 9; c++) {
    if (c === 0 || c === 4) elim[c] = ALL_DIGITS_MASK & ~maskOf(1, 2);
    else if (c === 2) elim[c] = ALL_DIGITS_MASK & ~maskOf(1, 2, 3);
    else elim[c] = ALL_DIGITS_MASK & ~maskOf(3, 4, 5, 6, 7, 8, 9);
  }
  // Step 1: Must return Naked Pair {1,2} eliminating {1,2} from (0,2) with targeted 2-4 proof notes!
  const h1 = getSmartHint({ grid: g2, manualNotes: notes, hintEliminatedMask: elim, mode: 'classic' });
  assert.equal(h1.stage0Kind, 'ok');
  assert.equal(h1.technique, 'naked_pair');
  assert.equal(h1.cleanInkSafe, false);
  assert.equal(h1.stage3.willSeedNotes, true);
  assert.match(h1.stage3.applyLabel, /^Pencil Proof Notes & Remove /);
  assert.ok(h1.stage3.seedProofNotes.length >= 2 && h1.stage3.seedProofNotes.length <= 4, 'Strictly 2-4 proof cells seeded');

  const d1 = applyHintStep({ grid: g2, manualNotes: notes, hintEliminatedMask: elim, hint: h1 });
  assert.equal(d1.applied, true);
  assert.ok((elim[2] & maskOf(1, 2)) === maskOf(1, 2), 'hintEliminatedMask[2] records removed {1,2}');
  let seededCount = 0;
  for (let i = 0; i < 81; i++) if (notes[i] !== 0) seededCount++;
  assert.ok(seededCount >= 2 && seededCount <= 4, `Expected 2..4 seeded cells, never 81-cell dump (got ${seededCount})`);

  // Step 2: Must strictly advance to Naked Single (0,2) = 3 (ZERO repeated identical hint!)
  const h2 = getSmartHint({ grid: g2, manualNotes: notes, hintEliminatedMask: elim, mode: 'classic' });
  assert.equal(h2.stage0Kind, 'ok');
  assert.equal(h2.kind, 'placement');
  assert.equal(h2.technique, 'naked_single');
  assert.deepEqual(h2.placements, [{ cell: 2, digit: 3 }]);

  // Pure Newsprint parity: hintEliminatedMask still advances chain with ZERO manualNotes mutations!
  const gPN = new Uint8Array(81);
  const elimPN = new Uint16Array(81);
  const notesPN = new Uint16Array(81);
  for (let c = 0; c < 9; c++) {
    if (c === 0 || c === 4) elimPN[c] = ALL_DIGITS_MASK & ~maskOf(1, 2);
    else if (c === 2) elimPN[c] = ALL_DIGITS_MASK & ~maskOf(1, 2, 3);
    else elimPN[c] = ALL_DIGITS_MASK & ~maskOf(3, 4, 5, 6, 7, 8, 9);
  }
  const hp1 = getSmartHint({ grid: gPN, manualNotes: notesPN, hintEliminatedMask: elimPN, mode: 'classic', pureNewsprint: true });
  assert.equal(hp1.technique, 'naked_pair');
  assert.equal(hp1.stage3.willSeedNotes, false);
  applyHintStep({ grid: gPN, manualNotes: notesPN, hintEliminatedMask: elimPN, hint: hp1, pureNewsprint: true });
  let pnNotesCount = 0;
  for (let i = 0; i < 81; i++) if (notesPN[i] !== 0) pnNotesCount++;
  assert.equal(pnNotesCount, 0, 'Pure Newsprint Stage-3 Apply must never auto-seed or auto-prune manualNotes');
  const hp2 = getSmartHint({ grid: gPN, manualNotes: notesPN, hintEliminatedMask: elimPN, mode: 'classic', pureNewsprint: true });
  assert.equal(hp2.technique, 'naked_single');
  assert.deepEqual(hp2.placements, [{ cell: 2, digit: 3 }]);
});

// ============================================================================
// W6-S6-08: Isolated Transforms, Base-1000 513-Seed Bank, DLX & Minlex
// ============================================================================

test('W6-S6-08: isolated transformClassic vs. 2-automorphism transformAlphaVein (CD-WF3-09)', () => {
  const introGrid = decodeIntroAlphaSeed();
  const rng = createRng('w6-s6-08-transforms');

  // Verify transformAlphaVein strictly uses {id, rot180} x 9! and preserves exact M_alpha topology
  let sawIdentity = false;
  let sawRotated = false;
  for (let i = 0; i < 24; i++) {
    const det = transformAlphaVeinDetailed(introGrid, rng);
    if (det.rotated180) sawRotated = true;
    else sawIdentity = true;
    assert.equal(det.transposed, false, 'transformAlphaVein must NEVER transpose');

    // Center hub (4,4) must stay empty; all other 8 M_alpha cells must stay filled & mapped by digitMap
    assert.equal(det.grid[M_ALPHA_CENTER_CELL], 0);
    for (const vc of M_ALPHA_CELLS_SORTED) {
      const src = det.rotated180 ? rotate180(vc) : vc;
      const expected = introGrid[src] === 0 ? 0 : det.digitMap[introGrid[src]];
      assert.equal(det.grid[vc], expected, `M_alpha cell ${vc} violated under transformAlphaVein`);
    }
    // Preserve True Vein Necessity across every transform!
    assert.equal(countSolutionsMvr(det.grid, 'vein', 2), 1);
    assert.equal(countSolutionsMvr(det.grid, 'classic', 2), 2);
  }
  assert.equal(sawIdentity && sawRotated, true, 'Both identity and 180-deg automorphisms must occur');

  // Verify transformClassic exercises full symmetry (including transpose & band/stack shuffles)
  const classicHard = decodeBankSeed('classic', 'hard', 0);
  let sawTransposed = false;
  let movedMAlphaMask = false;
  for (let i = 0; i < 24; i++) {
    const det = transformClassicDetailed(classicHard, rng);
    if (det.transposed) sawTransposed = true;
    let origVeinClues = 0;
    let newVeinClues = 0;
    for (const vc of M_ALPHA_CELLS_SORTED) {
      if (classicHard[vc] !== 0) origVeinClues++;
      if (det.grid[vc] !== 0) newVeinClues++;
    }
    if (origVeinClues !== newVeinClues) movedMAlphaMask = true;
    assert.equal(countSolutionsMvr(det.grid, 'classic', 2), 1);
  }
  assert.equal(sawTransposed, true, 'transformClassic must exercise transposition');
  assert.equal(movedMAlphaMask, true, 'transformClassic must exercise band/stack/row/col shuffles');

  // Verify transformSeed routes strictly by mode (never applies Classic shuffles to Vein)
  const veinSeed = decodeBankSeed('vein', 'expert', 0);
  for (let i = 0; i < 10; i++) {
    const tr = transformSeed(veinSeed, 'vein', createRng(`vein-route-${i}`));
    assert.equal(countSolutionsDlx(tr, 'vein', 2).count, 1);
    assert.ok(countSolutionsDlx(tr, 'classic', 2).count >= 2);
  }
});

test('W6-S6-08: 270-bit Base-1000 packed 513-seed bank size, roundtrip, #513 Primer & <2ms MRV latency', () => {
  const packedFile = path.join(ROOT, 'src', 'data', 'seeds-packed.js');
  const fileBytes = fs.statSync(packedFile).size;
  assert.ok(fileBytes <= 27 * 1024, `seeds-packed.js is ${fileBytes} B > 27 KB ceiling`);

  // Exact 513 seeds (64 x 4 x 2 + #513) with ladderStep === 0
  assert.equal(SEED_BANK_META.totalSeeds, 513);
  assert.equal(SEED_BANK_META.relaxationLadderStep, 0);
  for (const mode of SEED_MODES) {
    for (const tier of SEED_TIERS) {
      assert.equal(getSeedCount(mode, tier), 64, `${mode}/${tier} must have 64 seeds`);
      assert.equal(PACKED_BANKS[mode][tier].length, 64 * 45);
    }
  }
  assert.equal(PACKED_INTRO_ALPHA.length, 45);

  // Edge roundtrip tests: all 0s, all 9s, cycling 0..9
  for (const fillFn of [() => 0, () => 9, (i) => i % 10]) {
    const g = new Uint8Array(81);
    for (let i = 0; i < 81; i++) g[i] = fillFn(i);
    const enc = encodeSeed(g);
    assert.equal(enc.length, 45);
    assert.deepEqual(decodeSeed(enc), g);
  }

  // Seed #513 ("Alpha Fault Primer") curated contract
  const intro = decodeIntroAlphaSeed();
  assert.equal(intro[M_ALPHA_CENTER_CELL], 0, 'Seed #513 must leave center hub (4,4) empty');
  assert.ok(POPCOUNT[derivedValidMask(intro, M_ALPHA_CENTER_CELL, 'classic')] >= 2, '(4,4) must not be a Classic single');
  assert.equal(POPCOUNT[derivedValidMask(intro, M_ALPHA_CENTER_CELL, 'vein')], 1, '(4,4) must be an immediate Vein single');
  const dlxIntroV = countSolutionsDlx(intro, 'vein', 2);
  const dlxIntroC = countSolutionsDlx(intro, 'classic', 2);
  assert.equal(dlxIntroV.count, 1);
  assert.ok(dlxIntroC.count >= 2);
  assert.equal(verifyZeroNoteHintConvergence(intro, 'vein', 1, dlxIntroV.solution).ok, true);

  // Sample decode + transform + MRV solve across every bucket & verify DLX parity + < 2.0 ms latency
  const rng = createRng('w6-s6-08-latency');
  for (let w = 0; w < 6; w++) solveMvr(transformSeed(intro, 'vein', rng), 'vein');
  const times = [];
  for (const mode of SEED_MODES) {
    for (const tier of SEED_TIERS) {
      for (let idx = 0; idx < 4; idx++) {
        const t0 = performance.now();
        const g = decodeBankSeed(mode, tier, idx);
        const tr = transformSeed(g, mode, rng);
        const sol = solveMvr(tr, mode);
        times.push(performance.now() - t0);
        assert.ok(sol !== null);
        const dlx = countSolutionsDlx(tr, mode, 2);
        assert.equal(dlx.count, 1);
        assert.deepEqual(sol, dlx.solution);
        // Verify canonicalMinlex invariance under valid transform
        assert.equal(canonicalMinlex(tr, mode), canonicalMinlex(g, mode));
      }
    }
  }
  times.sort((a, b) => a - b);
  const p95 = times[(times.length * 0.95) | 0];
  assert.ok(p95 < 2.0, `decode+transform+MRV p95 ${p95.toFixed(3)} ms exceeded 2.0 ms budget`);
});

test('W6-S6-08: 513-seed bank enforces 100% distinct solved grids and zero Hamming<=5 pairs', () => {
  const allGlobalSolutions = new Set();
  const classicSolutions = new Set();
  const veinSolutions = new Set();

  // Include Seed #513 ("Alpha Fault Primer") in Thermal Vein + global solution sets
  const introGrid = decodeIntroAlphaSeed();
  const introSol = solveMvr(introGrid, 'vein');
  assert.ok(introSol !== null);
  allGlobalSolutions.add(canonicalSolutionKey(introSol, 'classic'));
  veinSolutions.add(canonicalSolutionKey(introSol, 'vein'));

  let minHammingOverall = CELL_COUNT;
  for (const mode of SEED_MODES) {
    const modeSet = mode === 'vein' ? veinSolutions : classicSolutions;
    for (const tier of SEED_TIERS) {
      const count = getSeedCount(mode, tier);
      assert.equal(count, 64, `${mode}/${tier} expected 64 seeds`);
      const bucketSols = new Set();
      const grids = [];
      for (let idx = 0; idx < count; idx++) {
        const g = decodeBankSeed(mode, tier, idx);
        const sol = solveMvr(g, mode);
        assert.ok(sol !== null, `${mode}/${tier}#${idx} must solve cleanly`);
        const gKey = canonicalSolutionKey(sol, 'classic');
        const mKey = canonicalSolutionKey(sol, mode);
        bucketSols.add(mKey);
        modeSet.add(mKey);
        allGlobalSolutions.add(gKey);
        grids.push(g);
      }
      assert.equal(
        bucketSols.size,
        count,
        `${mode}/${tier} must have ${count}/${count} distinct solved grids (got ${bucketSols.size})`,
      );

      // Zero within-bucket near-duplicate pairs (Hamming diff <= 5, checking rot180 too for Vein)
      const rot = mode === 'vein' ? new Uint8Array(CELL_COUNT) : null;
      for (let i = 0; i < grids.length; i++) {
        for (let j = i + 1; j < grids.length; j++) {
          let d = gridHamming(grids[i], grids[j]);
          if (mode === 'vein') {
            for (let k = 0; k < CELL_COUNT; k++) rot[rotate180(k)] = grids[j][k];
            const dRot = gridHamming(grids[i], rot);
            if (dRot < d) d = dRot;
          }
          if (d < minHammingOverall) minHammingOverall = d;
          assert.ok(d > 5, `${mode}/${tier} near-duplicate pair #${i}/#${j} (Hamming diff=${d} <= 5)`);
        }
      }
    }
  }

  assert.equal(classicSolutions.size, 256, `Expected 256/256 distinct Classic solved grids (got ${classicSolutions.size})`);
  assert.equal(veinSolutions.size, 257, `Expected 257/257 distinct Thermal Vein solved grids (got ${veinSolutions.size})`);
  assert.equal(allGlobalSolutions.size, 513, `Expected 513/513 distinct solved grids total (got ${allGlobalSolutions.size})`);
  assert.ok(minHammingOverall > 5, `Minimum within-bucket Hamming distance must exceed 5 (got ${minHammingOverall})`);
});

test('W1-S4-03: M4-TOOLBOX-SWEET-SPOT verifies >=12 showcase puzzles (4 tiers x 2 modes + #513 + DST/leap) & 500-date Daily sweep', async () => {
  const res = await runM4SweetSpot({ startDate: '2026-10-19', sweepDays: 500 });
  assert.equal(res.ok, true, `M4 sweet-spot failed: ${res.failures.slice(0, 5).join('; ')}`);
  assert.equal(res.failures.length, 0);
  const t = res.telemetry;
  assert.ok(t.showcaseCount >= 12, `Expected >= 12 showcase puzzles, got ${t.showcaseCount}`);
  assert.equal(t.sweepDays, 500);
  assert.equal(t.startDate, '2026-10-19');
  assert.equal(t.endDate, '2028-03-01');
  assert.equal(t.streakVerified, 500, '500 consecutive dates must compute an unbroken 500-day UTC streak across DST & leap day');
  assert.equal(t.totalResolvedEditions, 4000, '500 dates x 4 tiers x 2 modes = 4,000 resolved Daily editions');
  assert.equal(t.epochWindowsChecked, 3496, 'All 437 x 8 = 3,496 sliding 64-day windows verified repeat-free');
  assert.equal(t.boardsVerified, 1000, 'All 500 Featured Classic + 500 Featured Vein materialized boards verified');
  assert.equal(t.uniqueBoardsClassic, 500);
  assert.equal(t.uniqueBoardsVein, 500);
  assert.ok(t.maxPostCruxSeen <= 22, `Anti-slog post-crux cap <= 22 (got ${t.maxPostCruxSeen})`);
  const veinExpertShowcase = t.showcases.find((s) => s.label.startsWith('vein-expert#'));
  assert.ok(veinExpertShowcase && veinExpertShowcase.maxVeinTier === 4, 'Thermal Vein Expert showcase proves Tier-4 Vein technique');
  const veinMedShowcase = t.showcases.find((s) => s.label.startsWith('vein-medium#'));
  assert.ok(
    veinMedShowcase && veinMedShowcase.techniques.some((k) => k.includes('locked_candidates_vein')),
    'Thermal Vein Medium showcase proves Vein<->Line Locked Candidates',
  );
});

test('W6-S3-11: Stage-2 proof prose keeps explicit Row/Column for 1-2 targets, summarizes >=3 concisely, and stays <=155 chars', () => {
  // 1-target Empty Rectangle -> explicit Row/Column wording
  const no9 = maskOf(1, 2, 3, 4, 5, 6, 7, 8);
  const ovER = {};
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      ovER[cellIndex(r, c)] = ((r === 0 && (c === 0 || c === 2)) || (r === 2 && c === 0)) ? ALL_DIGITS_MASK : no9;
    }
  }
  for (let r = 0; r < 9; r++) ovER[cellIndex(r, 5)] = (r === 0 || r === 6) ? ALL_DIGITS_MASK : no9;
  const fER = makeCandidateFixture(ovER);
  const hER = getSmartHint({ grid: fER.grid, hintEliminatedMask: fER.elim, mode: 'classic' });
  assert.match(hER.stage2.explainText, /Row 7, Column 1/, '1-target proof must keep explicit Row R, Column C wording');
  assert.ok(hER.stage2.explainText.length <= 155);

  // >=3-target Swordfish -> concise summary ('highlighted squares'), <= 155 chars
  const ovSF = {};
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      const idx = cellIndex(r, c);
      if (r === 0) ovSF[idx] = (c === 0 || c === 4) ? ALL_DIGITS_MASK : no9;
      else if (r === 3) ovSF[idx] = (c === 4 || c === 8) ? ALL_DIGITS_MASK : no9;
      else if (r === 6) ovSF[idx] = (c === 0 || c === 8) ? ALL_DIGITS_MASK : no9;
      else ovSF[idx] = ALL_DIGITS_MASK;
    }
  }
  const fSF = makeCandidateFixture(ovSF);
  const hSF = getSmartHint({ grid: fSF.grid, hintEliminatedMask: fSF.elim, mode: 'classic' });
  assert.match(hSF.stage2.explainText, /\d+ highlighted squares/, '>=3 targets must summarize concisely');
  assert.ok(hSF.stage2.explainText.length <= 155);

  // Sweep all Classic Expert, Vein Hard, and Vein Expert seeds across every zero-note Stage-3 Hint step
  let maxLen = 0;
  let checkedSteps = 0;
  for (const [mode, tier] of [['classic', 'expert'], ['vein', 'hard'], ['vein', 'expert'], ['classic', 'hard']]) {
    const cnt = getSeedCount(mode, tier);
    for (let i = 0; i < cnt; i++) {
      const grid = decodeBankSeed(mode, tier, i);
      const notes = new Uint16Array(81);
      const elim = new Uint16Array(81);
      for (let step = 0; step < 400; step++) {
        let emp = 0;
        for (let k = 0; k < 81; k++) if (grid[k] === 0) emp++;
        if (emp === 0) break;
        const h = getSmartHint({ grid, manualNotes: notes, hintEliminatedMask: elim, mode });
        assert.equal(h.stage0Kind, 'ok');
        checkedSteps++;
        const len = h.stage2.explainText.length;
        if (len > maxLen) maxLen = len;
        assert.ok(len <= 155, `Stage-2 prose exceeded 155 chars (${len}) on ${h.technique}: ${h.stage2.explainText}`);
        applyHintStep({ grid, manualNotes: notes, hintEliminatedMask: elim, hint: h, pureNewsprint: false });
      }
    }
  }
  assert.ok(checkedSteps > 10000);
  assert.ok(maxLen <= 155, `Max Stage-2 prose length ${maxLen} exceeded 155`);
});

test('W6-S3-06: Classic Expert & Vein Hard technique diversity quotas and minBucketHamming >= 25', () => {
  // Classic Expert: >= 8/64 simple_coloring AND >= 8/64 swordfish/empty_rectangle
  let ceSC = 0;
  let ceSF = 0;
  let ceER = 0;
  let ceSFOrER = 0;
  for (let i = 0; i < 64; i++) {
    const r = solveHuman(decodeBankSeed('classic', 'expert', i), 'classic');
    assert.equal(r.solved, true);
    assert.equal(r.maxTier, 4);
    const t = r.techniquesUsed;
    if (t.simple_coloring) ceSC++;
    if (t.swordfish) ceSF++;
    if (t.empty_rectangle) ceER++;
    if (t.swordfish || t.empty_rectangle) ceSFOrER++;
  }
  assert.ok(ceSC >= 8, `Classic Expert requires >= 8/64 simple_coloring (got ${ceSC})`);
  assert.ok(ceSFOrER >= 8, `Classic Expert requires >= 8/64 swordfish/empty_rectangle (got ${ceSFOrER}: sf=${ceSF}, er=${ceER})`);

  // Vein Hard: broader subset / X-Wing / Vein-claiming balance, curbing vein_two_string_kite & vein_skyscraper
  let vhKite = 0;
  let vhSky = 0;
  let vhSubsets = 0;
  let vhXW = 0;
  let vhVClaim = 0;
  for (let i = 0; i < 64; i++) {
    const r = solveHuman(decodeBankSeed('vein', 'hard', i), 'vein');
    assert.equal(r.solved, true);
    assert.equal(r.maxTier, 3);
    const t = r.techniquesUsed;
    if (t.vein_two_string_kite) vhKite++;
    if (t.vein_skyscraper) vhSky++;
    if (t.naked_triple || t.hidden_triple || t.naked_quad || t.naked_triple_vein || t.hidden_triple_vein || t.naked_quad_vein) vhSubsets++;
    if (t.x_wing) vhXW++;
    if (t.locked_candidates_vein_claiming) vhVClaim++;
  }
  assert.ok(vhKite <= 32, `Vein Hard vein_two_string_kite should be curbed <= 32/64 (got ${vhKite})`);
  assert.ok(vhSky <= 32, `Vein Hard vein_skyscraper should be curbed <= 32/64 (got ${vhSky})`);
  assert.ok(vhSubsets >= 12, `Vein Hard requires >= 12/64 subset seeds (got ${vhSubsets})`);
  assert.ok(vhXW >= 12, `Vein Hard requires >= 12/64 X-Wing seeds (got ${vhXW})`);
  assert.ok(vhVClaim >= 10, `Vein Hard requires >= 10/64 Vein-Claiming seeds (got ${vhVClaim})`);

  // minBucketHamming >= 25 across all 8 buckets & Easy givens in [33..38]
  for (const mode of SEED_MODES) {
    for (const tier of SEED_TIERS) {
      const grids = [];
      for (let i = 0; i < 64; i++) {
        const g = decodeBankSeed(mode, tier, i);
        if (tier === 'easy') {
          let givens = 0;
          for (let k = 0; k < 81; k++) if (g[k] !== 0) givens++;
          assert.ok(givens >= 33 && givens <= 38, `${mode}/easy#${i} givens=${givens} out of [33..38]`);
        }
        grids.push(g);
      }
      const rot = mode === 'vein' ? new Uint8Array(81) : null;
      for (let i = 0; i < grids.length; i++) {
        for (let j = i + 1; j < grids.length; j++) {
          let d = gridHamming(grids[i], grids[j]);
          if (mode === 'vein') {
            for (let k = 0; k < 81; k++) rot[rotate180(k)] = grids[j][k];
            const dRot = gridHamming(grids[i], rot);
            if (dRot < d) d = dRot;
          }
          assert.ok(d >= 25, `${mode}/${tier} pair #${i}/#${j} Hamming=${d} < 25`);
        }
      }
    }
  }
});
