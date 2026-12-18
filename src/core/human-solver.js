// Layer 1: Fixed-point tier-monotonic Human Technique Solver (Classic & Alpha Fault Thermal Vein).
// Strictly imports Layer 0 (core/houses.js); build-only solveHuman lives in tools/human-solver-batch.mjs.
import {
  ADJ_CLASSIC, ADJ_VEIN, CELL_BOX, CELL_COL, CELL_COUNT, CELL_ROW,
  CLASSIC_HOUSE_COUNT, HOUSES, IS_VEIN_CELL, M_ALPHA_BRIDGES,
  M_ALPHA_CELLS_SORTED, PEERS_CLASSIC, PEERS_VEIN, TOTAL_HOUSE_COUNT,
  VEIN_HOUSE_INDEX, cellCoords, isVeinMode,
} from './houses.js';

const N = CELL_COUNT, CH = CLASSIC_HOUSE_COUNT, TH = TOTAL_HOUSE_COUNT, VH = VEIN_HOUSE_INDEX;
const MA = M_ALPHA_CELLS_SORTED, RC = CELL_ROW, CC = CELL_COL, BC = CELL_BOX;

export const ALL_DIGITS_MASK = 0x1ff;
const M = ALL_DIGITS_MASK;

export const DIGIT_BIT = new Uint16Array(10);
for (let d = 1; d <= 9; d++) DIGIT_BIT[d] = 1 << (d - 1);
const B = DIGIT_BIT;

export const POPCOUNT = new Uint8Array(512);
export const LOWEST_DIGIT = new Uint8Array(512);
for (let m = 1; m < 512; m++) {
  POPCOUNT[m] = POPCOUNT[m >> 1] + (m & 1);
  let b = 0;
  while (((m >> b) & 1) === 0) b++;
  LOWEST_DIGIT[m] = b + 1;
}
const PC = POPCOUNT, LD = LOWEST_DIGIT;

export function maskToDigits(mask) {
  const out = [];
  for (let d = 1; d <= 9; d++) if (mask & B[d]) out.push(d);
  return out;
}

export function formatCellCoord(idx) {
  const [r, c] = cellCoords(idx);
  return `Row ${r + 1}, Column ${c + 1}`;
}

const hPlain = (h) => {
  const f = HOUSES[h];
  return !f ? 'the grid' : f.kind === 'col' ? `Column ${f.unitIndex + 1}` : f.kind === 'vein' ? 'Thermal Vein' : f.label;
};
const hArt = (h) => (HOUSES[h]?.kind === 'vein' ? 'the Thermal Vein' : hPlain(h));

function cList(cells, max = 4) {
  if (!cells?.length) return 'the highlighted squares';
  const s = cells.slice(0, max).map(formatCellCoord);
  if (cells.length > max) return `${s.join('; ')} (+${cells.length - max} more)`;
  return s.length === 1 ? s[0] : s.length === 2 ? `${s[0]} and ${s[1]}` : `${s.slice(0, -1).join('; ')}; and ${s[s.length - 1]}`;
}

const tList = (cells, suf = '') => (!cells?.length ? 'the highlighted squares' : cells.length <= 2 ? cList(cells, 2) : `${cells.length} highlighted squares${suf}`);

function hGrp(hs) {
  if (!hs?.length) return 'the grid';
  const f = HOUSES[hs[0]];
  if (f && (f.kind === 'row' || f.kind === 'col') && hs.every((h) => HOUSES[h]?.kind === f.kind)) {
    return `${f.kind === 'row' ? 'Rows' : 'Columns'} ${hs.map((h) => HOUSES[h].unitIndex + 1).join(', ')}`;
  }
  return hs.map(hPlain).join(', ');
}

const withArt = (l) => (/^[AEIOUX]/i.test(l) ? `an ${l}` : `a ${l}`);

const _tm = {};
for (const [id, tier, rank, v, p, label] of [
  ['full_house', 1, 1, 0, 1, 'Full House'],
  ['hidden_single', 1, 2, 0, 1, 'Hidden Single'],
  ['naked_single', 1, 3, 0, 1, 'Naked Single'],
  ['full_house_vein', 1, 4, 1, 1, 'Thermal Vein Full House'],
  ['hidden_single_vein', 1, 5, 1, 1, 'Thermal Vein Hidden Single'],
  ['naked_single_vein', 1, 6, 1, 1, 'Naked Single via Thermal Vein'],
  ['hidden_single_vein_peer', 1, 7, 1, 1, 'Hidden Single via Thermal Vein'],
  ['locked_candidates_pointing', 2, 1, 0, 0, 'Locked Candidates (Pointing)'],
  ['locked_candidates_claiming', 2, 2, 0, 0, 'Locked Candidates (Claiming)'],
  ['naked_pair', 2, 3, 0, 0, 'Naked Pair'],
  ['hidden_pair', 2, 4, 0, 0, 'Hidden Pair'],
  ['locked_candidates_vein_pointing', 2, 5, 1, 0, 'Vein ↔ Line Pointing Pair'],
  ['locked_candidates_vein_claiming', 2, 6, 1, 0, 'Line ↔ Vein Claiming Pair'],
  ['naked_pair_vein', 2, 7, 1, 0, 'Thermal Vein Naked Pair'],
  ['hidden_pair_vein', 2, 8, 1, 0, 'Thermal Vein Hidden Pair'],
  ['naked_triple', 3, 1, 0, 0, 'Naked Triple'],
  ['hidden_triple', 3, 2, 0, 0, 'Hidden Triple'],
  ['naked_quad', 3, 3, 0, 0, 'Naked Quad'],
  ['x_wing', 3, 4, 0, 0, 'X-Wing'],
  ['skyscraper', 3, 5, 0, 0, 'Skyscraper'],
  ['two_string_kite', 3, 6, 0, 0, '2-String Kite'],
  ['naked_triple_vein', 3, 7, 1, 0, 'Thermal Vein Naked Triple'],
  ['hidden_triple_vein', 3, 8, 1, 0, 'Thermal Vein Hidden Triple'],
  ['naked_quad_vein', 3, 9, 1, 0, 'Thermal Vein Naked Quad'],
  ['vein_skyscraper', 3, 10, 1, 0, 'Vein-Bridged Skyscraper'],
  ['vein_two_string_kite', 3, 11, 1, 0, 'Vein-Bridged 2-String Kite'],
  ['xy_wing', 4, 1, 0, 0, 'XY-Wing'],
  ['xyz_wing', 4, 2, 0, 0, 'XYZ-Wing'],
  ['w_wing', 4, 3, 0, 0, 'W-Wing'],
  ['swordfish', 4, 4, 0, 0, 'Swordfish'],
  ['simple_coloring', 4, 5, 0, 0, 'Simple Coloring'],
  ['empty_rectangle', 4, 6, 0, 0, 'Empty Rectangle'],
  ['vein_xy_wing', 4, 7, 1, 0, 'Vein-Bridged XY-Wing'],
  ['vein_xyz_wing', 4, 8, 1, 0, 'Vein-Bridged XYZ-Wing'],
  ['vein_w_wing', 4, 9, 1, 0, 'Vein-Bridged W-Wing'],
  ['vein_simple_coloring', 4, 10, 1, 0, 'Vein-Bridged Simple Coloring'],
]) _tm[id] = Object.freeze({ tier, rank, usesVein: !!v, kind: p ? 'placement' : 'elimination', label });

export const TECHNIQUE_META = Object.freeze(_tm);
export const TECHNIQUE_IDS = Object.freeze(Object.keys(TECHNIQUE_META));

// Precomputed 54 Box<->Line intersections and 4 M_alpha Vein<->Line bridges.
const BL_PAIRS = [];
for (let b = 0; b < 9; b++) {
  const bH = 18 + b, bC = HOUSES[bH].cells, br = ((b / 3) | 0) * 3, bc = (b % 3) * 3;
  for (let ax = 0; ax < 2; ax++) {
    for (let o = 0; o < 3; o++) {
      const li = ax ? bc + o : br + o, lH = ax ? 9 + li : li, lC = HOUSES[lH].cells;
      const inter = [], lOnly = [], sOnly = [];
      for (let i = 0; i < 9; i++) {
        const c = lC[i];
        (BC[c] === b ? inter : lOnly).push(c);
        const bc2 = bC[i];
        if ((ax ? CC[bc2] : RC[bc2]) !== li) sOnly.push(bc2);
      }
      BL_PAIRS.push(Object.freeze({ sH: bH, lH, inter: Uint8Array.from(inter), lOnly: Uint8Array.from(lOnly), sOnly: Uint8Array.from(sOnly) }));
    }
  }
}

const VL_PAIRS = M_ALPHA_BRIDGES.map((br) => {
  const set = new Set(br.cells);
  return Object.freeze({
    sH: VH, lH: br.houseIndex, inter: Uint8Array.from(br.cells),
    lOnly: Uint8Array.from(Array.from(HOUSES[br.houseIndex].cells).filter((c) => !set.has(c))),
    sOnly: Uint8Array.from(MA.filter((c) => !set.has(c))),
  });
});

// Pre-allocated scratch buffers (zero per-step heap allocations during search).
const wG = new Uint8Array(N), wE = new Uint16Array(N), wC = new Uint16Array(N), wCC = new Uint16Array(N);
const tEC = new Uint8Array(N), tEM = new Uint16Array(N);
const rDM = new Uint16Array(9), cDM = new Uint16Array(9);
const rPA = new Uint8Array(9), rPB = new Uint8Array(9), cPA = new Uint8Array(9), cPB = new Uint8Array(9);
const cPU = new Uint8Array(64), cPV = new Uint8Array(64), cPH = new Uint8Array(64);
const cAdj = new Uint8Array(N * 8), cAdjH = new Uint8Array(N * 8), cDeg = new Uint8Array(N);
const bDist = new Int8Array(N), bQ = new Uint8Array(N), bPar = new Int8Array(N), bParH = new Int8Array(N), bVein = new Uint8Array(N);
const bvL = new Uint8Array(N), tvL = new Uint8Array(N), eCells = new Uint8Array(9), dPos = new Uint16Array(10), erL = new Uint8Array(9);
const cap = { best: null, bp: null, be: null };

export function derivedValidMask(grid, idx, mode = 'classic') {
  if (grid[idx] !== 0) return 0;
  const peers = isVeinMode(mode) ? PEERS_VEIN[idx] : PEERS_CLASSIC[idx];
  let u = 0;
  for (let i = 0; i < peers.length; i++) {
    const v = grid[peers[i]];
    if (v >= 1 && v <= 9) u |= B[v];
  }
  return M & ~u;
}

export function fillDerivedCandidates(grid, mode, out) {
  const tbl = isVeinMode(mode) ? PEERS_VEIN : PEERS_CLASSIC;
  for (let i = 0; i < N; i++) {
    if (grid[i] !== 0) { out[i] = 0; continue; }
    const ps = tbl[i];
    let u = 0;
    for (let k = 0; k < ps.length; k++) {
      const v = grid[ps[k]];
      if (v >= 1 && v <= 9) u |= B[v];
    }
    out[i] = M & ~u;
  }
  return out;
}

export function fillEffectiveCandidates(grid, mode, elim, out) {
  fillDerivedCandidates(grid, mode, out);
  if (elim) for (let i = 0; i < N; i++) out[i] &= ~elim[i];
  return out;
}

function recomputeWork(vein) {
  for (let i = 0; i < N; i++) {
    if (wG[i] !== 0) { wCC[i] = 0; wC[i] = 0; continue; }
    const el = wE[i], ps = PEERS_CLASSIC[i];
    let u = 0;
    for (let k = 0; k < ps.length; k++) { const v = wG[ps[k]]; if (v) u |= B[v]; }
    const cm = (M & ~u) & ~el;
    wCC[i] = cm;
    if (!vein || !IS_VEIN_CELL[i]) { wC[i] = cm; continue; }
    let vu = u;
    for (let k = 0; k < 9; k++) { const vc = MA[k]; if (vc !== i && wG[vc]) vu |= B[wG[vc]]; }
    wC[i] = (M & ~vu) & ~el;
  }
}

function isBetter(best, c) {
  if (!best) return true;
  if (c.rank !== best.rank) return c.rank < best.rank;
  if (c.primaryCell !== best.primaryCell) return c.primaryCell < best.primaryCell;
  if (c.primaryDigit !== best.primaryDigit) return c.primaryDigit < best.primaryDigit;
  const a = c.targetKey, b = best.targetKey;
  if (a.length !== b.length) return a.length > b.length;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
}

function buildStep(technique, houses, proofCells, placements, eliminations, extra = null) {
  const meta = TECHNIQUE_META[technique];
  let primaryCell = 81, primaryDigit = 10;
  const targetKey = [];
  if (placements.length) {
    primaryCell = placements[0].cell;
    primaryDigit = placements[0].digit;
    targetKey.push(primaryCell * 10 + primaryDigit);
  } else if (eliminations.length) {
    eliminations.sort((a, b) => a.cell - b.cell);
    for (let i = 0; i < eliminations.length; i++) {
      const e = eliminations[i], d = LD[e.mask];
      if (e.cell < primaryCell || (e.cell === primaryCell && d < primaryDigit)) { primaryCell = e.cell; primaryDigit = d; }
      targetKey.push(e.cell * 512 + e.mask);
    }
  }
  const s = {
    technique, techniqueLabel: meta.label, tier: meta.tier, rank: meta.rank, usesVein: meta.usesVein, kind: meta.kind,
    houses, proofCells, placements, eliminations, primaryCell, primaryDigit, targetKey,
  };
  if (extra) Object.assign(s, extra);
  return s;
}

function emitElims(tech, n, hFn, pFn, exFn = null) {
  if (!n) return;
  if (cap.be) { cap.be(tech, tEC, tEM, n); return; }
  const elims = [];
  for (let i = 0; i < n; i++) { const m = tEM[i]; elims.push({ cell: tEC[i], mask: m, digits: maskToDigits(m) }); }
  const s = buildStep(tech, hFn(), pFn(), [], elims, exFn ? exFn() : null);
  if (isBetter(cap.best, s)) cap.best = s;
}

function emitPlace(tech, cell, digit, hFn, pFn) {
  if (cap.bp) { cap.bp(tech, cell, digit); return; }
  const s = buildStep(tech, hFn(), pFn(), [{ cell, digit }], []);
  if (isBetter(cap.best, s)) cap.best = s;
}

// TIER 1
function scanFullAndHidden(h0, h1, cand, fhTech, hsTech) {
  for (let h = h0; h < h1; h++) {
    const cs = HOUSES[h].cells;
    let emp = -1, cnt = 0, u = 0;
    for (let k = 0; k < 9; k++) { const c = cs[k], v = wG[c]; if (!v) { emp = c; cnt++; } else u |= B[v]; }
    if (cnt === 1) {
      const rem = M & ~u;
      if (PC[rem] === 1 && (cand[emp] & rem)) emitPlace(fhTech, emp, LD[rem], () => [h], () => [emp]);
    }
  }
  if (cap.best) return;
  for (let h = h0; h < h1; h++) {
    const cs = HOUSES[h].cells;
    let pl = 0;
    for (let k = 0; k < 9; k++) { const v = wG[cs[k]]; if (v) pl |= B[v]; }
    for (let d = 1; d <= 9; d++) {
      const bit = B[d];
      if (pl & bit) continue;
      let hit = -1, hits = 0;
      for (let k = 0; k < 9; k++) { const c = cs[k]; if (cand[c] & bit) { hit = c; if (++hits > 1) break; } }
      if (hits === 1) emitPlace(hsTech, hit, d, () => [h], () => [hit]);
    }
  }
}

function collectT1Classic() {
  scanFullAndHidden(0, CH, wCC, 'full_house', 'hidden_single');
  if (cap.best) return;
  for (let c = 0; c < N; c++) {
    if (wG[c]) continue;
    const m = wCC[c];
    if (PC[m] === 1) emitPlace('naked_single', c, LD[m], () => [RC[c], 9 + CC[c], 18 + BC[c]], () => [c]);
  }
}

function collectT1Vein() {
  scanFullAndHidden(VH, TH, wC, 'full_house_vein', 'hidden_single_vein');
  if (cap.best) return;
  for (let k = 0; k < 9; k++) {
    const c = MA[k];
    if (wG[c]) continue;
    const vm = wC[c];
    if (PC[vm] === 1 && PC[wCC[c]] > 1) {
      emitPlace('naked_single_vein', c, LD[vm], () => [VH, RC[c], 9 + CC[c], 18 + BC[c]], () => {
        const pr = [c], blk = wCC[c] & ~vm;
        for (let j = 0; j < 9 && pr.length < 4; j++) { const vc = MA[j]; if (vc !== c && wG[vc] && (blk & B[wG[vc]])) pr.push(vc); }
        return pr;
      });
    }
  }
  if (cap.best) return;
  for (let h = 0; h < CH; h++) {
    const cs = HOUSES[h].cells;
    let pl = 0;
    for (let k = 0; k < 9; k++) { const v = wG[cs[k]]; if (v) pl |= B[v]; }
    for (let d = 1; d <= 9; d++) {
      const bit = B[d];
      if (pl & bit) continue;
      let hit = -1, vh = 0, ch = 0, blk = -1;
      for (let k = 0; k < 9; k++) {
        const c = cs[k];
        if (wC[c] & bit) { hit = c; vh++; }
        if (wCC[c] & bit) { ch++; if (!(wC[c] & bit) && blk < 0) blk = c; }
      }
      if (vh === 1 && ch > 1) {
        emitPlace('hidden_single_vein_peer', hit, d, () => [h, VH], () => {
          const pr = [hit];
          if (blk >= 0) pr.push(blk);
          for (let j = 0; j < 9; j++) if (wG[MA[j]] === d) { pr.push(MA[j]); break; }
          return pr;
        });
      }
    }
  }
}

// TIER 2 & SUBSETS
function collectLocked(vein) {
  const ps = vein ? VL_PAIRS : BL_PAIRS;
  const ptT = vein ? 'locked_candidates_vein_pointing' : 'locked_candidates_pointing';
  const clT = vein ? 'locked_candidates_vein_claiming' : 'locked_candidates_claiming';
  const scanDir = (p, bit, chk, tgt, tech, h0, h1) => {
    for (let k = 0; k < chk.length; k++) if (wC[chk[k]] & bit) return;
    let n = 0;
    for (let k = 0; k < tgt.length; k++) { const c = tgt[k]; if (wC[c] & bit) { tEC[n] = c; tEM[n++] = bit; } }
    emitElims(tech, n, () => [h0, h1], () => {
      const pr = [];
      for (let k = 0; k < p.inter.length; k++) if (wC[p.inter[k]] & bit) pr.push(p.inter[k]);
      return pr;
    });
  };
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    for (let d = 1; d <= 9; d++) {
      const bit = B[d];
      let ic = 0;
      for (let k = 0; k < p.inter.length; k++) if (wC[p.inter[k]] & bit) ic++;
      if (ic < 2) continue;
      scanDir(p, bit, p.sOnly, p.lOnly, ptT, p.sH, p.lH);
      scanDir(p, bit, p.lOnly, p.sOnly, clT, p.lH, p.sH);
    }
  }
}

function emitNaked(h, tech, nE, u, skipMask, prFn) {
  let n = 0;
  for (let k = 0; k < nE; k++) {
    if (skipMask & (1 << k)) continue;
    const rem = wC[eCells[k]] & u;
    if (rem) { tEC[n] = eCells[k]; tEM[n++] = rem; }
  }
  emitElims(tech, n, () => [h], prFn);
}

function collectNaked(h0, h1, sz, tech) {
  for (let h = h0; h < h1; h++) {
    const cs = HOUSES[h].cells;
    let nE = 0;
    for (let k = 0; k < 9; k++) if (wC[cs[k]]) eCells[nE++] = cs[k];
    if (nE <= sz) continue;
    for (let i = 0; i < nE; i++) {
      const m1 = wC[eCells[i]], p1 = PC[m1];
      if (sz === 2 ? p1 !== 2 : (p1 < 2 || p1 > sz)) continue;
      for (let j = i + 1; j < nE; j++) {
        const m2 = wC[eCells[j]];
        if (sz === 2) {
          if (m2 === m1) emitNaked(h, tech, nE, m1, (1 << i) | (1 << j), () => [eCells[i], eCells[j]]);
          continue;
        }
        const p2 = PC[m2];
        if (p2 < 2 || p2 > sz) continue;
        const u12 = m1 | m2;
        if (PC[u12] > sz) continue;
        for (let l = j + 1; l < nE; l++) {
          const m3 = wC[eCells[l]], p3 = PC[m3];
          if (p3 < 2 || p3 > sz) continue;
          const u123 = u12 | m3;
          if (sz === 3) {
            if (PC[u123] === 3) emitNaked(h, tech, nE, u123, (1 << i) | (1 << j) | (1 << l), () => [eCells[i], eCells[j], eCells[l]]);
            continue;
          }
          if (PC[u123] > 4) continue;
          for (let q = l + 1; q < nE; q++) {
            const m4 = wC[eCells[q]], p4 = PC[m4];
            if (p4 < 2 || p4 > 4) continue;
            const u = u123 | m4;
            if (PC[u] === 4) emitNaked(h, tech, nE, u, (1 << i) | (1 << j) | (1 << l) | (1 << q), () => [eCells[i], eCells[j], eCells[l], eCells[q]]);
          }
        }
      }
    }
  }
}

function emitHidden(cs, h, tech, uPos, keep) {
  let n = 0;
  for (let k = 0; k < 9; k++) if (uPos & (1 << k)) {
    const rem = wC[cs[k]] & ~keep;
    if (rem) { tEC[n] = cs[k]; tEM[n++] = rem; }
  }
  emitElims(tech, n, () => [h], () => {
    const pr = [];
    for (let k = 0; k < 9; k++) if (uPos & (1 << k)) pr.push(cs[k]);
    return pr;
  });
}

function collectHidden(h0, h1, sz, tech) {
  for (let h = h0; h < h1; h++) {
    const cs = HOUSES[h].cells;
    for (let d = 1; d <= 9; d++) {
      let pm = 0;
      for (let k = 0; k < 9; k++) if (wC[cs[k]] & B[d]) pm |= (1 << k);
      dPos[d] = pm;
    }
    for (let d1 = 1; d1 <= 10 - sz; d1++) {
      const p1 = dPos[d1], c1 = PC[p1];
      if (sz === 2 ? c1 !== 2 : (c1 < 2 || c1 > 3)) continue;
      for (let d2 = d1 + 1; d2 <= 11 - sz; d2++) {
        const p2 = dPos[d2];
        if (sz === 2) {
          if (p2 === p1) emitHidden(cs, h, tech, p1, B[d1] | B[d2]);
          continue;
        }
        const c2 = PC[p2];
        if (c2 < 2 || c2 > 3) continue;
        const u12 = p1 | p2;
        if (PC[u12] > 3) continue;
        for (let d3 = d2 + 1; d3 <= 9; d3++) {
          const p3 = dPos[d3], c3 = PC[p3];
          if (c3 < 2 || c3 > 3) continue;
          const uPos = u12 | p3;
          if (PC[uPos] === 3) emitHidden(cs, h, tech, uPos, B[d1] | B[d2] | B[d3]);
        }
      }
    }
  }
}

// LINE MASKS & CONJUGATE PAIRS
function buildLines(d) {
  const bit = B[d];
  rDM.fill(0); cDM.fill(0);
  for (let r = 0; r < 9; r++) {
    let rm = 0;
    for (let c = 0; c < 9; c++) if (wC[r * 9 + c] & bit) { rm |= (1 << c); cDM[c] |= (1 << r); }
    rDM[r] = rm;
  }
}

function buildConj(d, hCnt) {
  const bit = B[d];
  let cnt = 0;
  for (let h = 0; h < hCnt; h++) {
    const cs = HOUSES[h].cells;
    let u = -1, v = -1, hits = 0;
    for (let k = 0; k < 9; k++) if (wC[cs[k]] & bit) {
      if (hits === 0) u = cs[k]; else if (hits === 1) v = cs[k];
      if (++hits > 2) break;
    }
    if (hits === 2) { cPU[cnt] = u; cPV[cnt] = v; cPH[cnt++] = h; }
  }
  return cnt;
}

// TIER 3
function collectXWing() {
  for (let d = 1; d <= 9; d++) {
    const bit = B[d]; buildLines(d);
    for (let ax = 0; ax < 2; ax++) {
      const lm = ax ? cDM : rDM;
      for (let a1 = 0; a1 < 8; a1++) {
        const m1 = lm[a1];
        if (PC[m1] !== 2) continue;
        for (let a2 = a1 + 1; a2 < 9; a2++) {
          if (lm[a2] !== m1) continue;
          const b1 = LD[m1] - 1, b2 = LD[m1 & ~(1 << b1)] - 1;
          let n = 0;
          for (let a = 0; a < 9; a++) {
            if (a === a1 || a === a2) continue;
            const t1 = ax ? b1 * 9 + a : a * 9 + b1, t2 = ax ? b2 * 9 + a : a * 9 + b2;
            if (wC[t1] & bit) { tEC[n] = t1; tEM[n++] = bit; }
            if (wC[t2] & bit) { tEC[n] = t2; tEM[n++] = bit; }
          }
          emitElims('x_wing', n, () => (ax ? [9 + a1, 9 + a2, b1, b2] : [a1, a2, 9 + b1, 9 + b2]),
            () => (ax ? [b1 * 9 + a1, b1 * 9 + a2, b2 * 9 + a1, b2 * 9 + a2] : [a1 * 9 + b1, a1 * 9 + b2, a2 * 9 + b1, a2 * 9 + b2]));
        }
      }
    }
  }
}

function collectSkyscraper() {
  for (let d = 1; d <= 9; d++) {
    const bit = B[d]; buildLines(d);
    for (let ax = 0; ax < 2; ax++) {
      const lm = ax ? cDM : rDM;
      for (let a1 = 0; a1 < 8; a1++) {
        const m1 = lm[a1];
        if (PC[m1] !== 2) continue;
        for (let a2 = a1 + 1; a2 < 9; a2++) {
          const m2 = lm[a2], shM = m1 & m2;
          if (PC[m2] !== 2 || PC[shM] !== 1) continue;
          const sh = LD[shM] - 1, b1 = LD[m1 & ~shM] - 1, b2 = LD[m2 & ~shM] - 1;
          const rf1 = ax ? b1 * 9 + a1 : a1 * 9 + b1, rf2 = ax ? b2 * 9 + a2 : a2 * 9 + b2;
          const bs1 = ax ? sh * 9 + a1 : a1 * 9 + sh, bs2 = ax ? sh * 9 + a2 : a2 * 9 + sh;
          const ps = PEERS_CLASSIC[rf1], o2 = rf2 * N;
          let n = 0;
          for (let k = 0; k < ps.length; k++) {
            const t = ps[k];
            if (t !== rf2 && ADJ_CLASSIC[o2 + t] && (wC[t] & bit)) { tEC[n] = t; tEM[n++] = bit; }
          }
          emitElims('skyscraper', n, () => (ax ? [9 + a1, 9 + a2, sh] : [a1, a2, 9 + sh]), () => [bs1, rf1, bs2, rf2].sort((x, y) => x - y));
        }
      }
    }
  }
}

function collectKite() {
  for (let d = 1; d <= 9; d++) {
    const bit = B[d]; buildLines(d);
    let rC = 0, cC = 0;
    for (let i = 0; i < 9; i++) {
      const rm = rDM[i], cm = cDM[i];
      if (PC[rm] === 2) { const c1 = LD[rm] - 1, c2 = LD[rm & ~(1 << c1)] - 1; rPA[rC] = i * 9 + c1; rPB[rC++] = i * 9 + c2; }
      if (PC[cm] === 2) { const r1 = LD[cm] - 1, r2 = LD[cm & ~(1 << r1)] - 1; cPA[cC] = r1 * 9 + i; cPB[cC++] = r2 * 9 + i; }
    }
    for (let ri = 0; ri < rC; ri++) {
      const ra = rPA[ri], rb = rPB[ri];
      for (let ci = 0; ci < cC; ci++) {
        const ca = cPA[ci], cb = cPB[ci];
        if (ra === ca || ra === cb || rb === ca || rb === cb) continue;
        for (let m = 0; m < 4; m++) {
          const lR = (m & 1) ? rb : ra, fR = (m & 1) ? ra : rb, lC = (m & 2) ? cb : ca, fC = (m & 2) ? ca : cb;
          if (BC[lR] !== BC[lC]) continue;
          const ps = PEERS_CLASSIC[fR], oC = fC * N;
          let n = 0;
          for (let k = 0; k < ps.length; k++) {
            const t = ps[k];
            if (t !== fC && t !== lR && t !== lC && ADJ_CLASSIC[oC + t] && (wC[t] & bit)) { tEC[n] = t; tEM[n++] = bit; }
          }
          emitElims('two_string_kite', n, () => [RC[fR], 9 + CC[fC], 18 + BC[lR]], () => [fR, lR, lC, fC].sort((x, y) => x - y));
        }
      }
    }
  }
}

const shHouse = (a, b) => (RC[a] === RC[b] ? RC[a] : CC[a] === CC[b] ? 9 + CC[a] : BC[a] === BC[b] ? 18 + BC[a] : -1);

function collectVeinTurbot() {
  for (let d = 1; d <= 9; d++) {
    const bit = B[d], pCnt = buildConj(d, TH);
    if (pCnt < 2) continue;
    for (let i = 0; i < pCnt; i++) {
      const u1 = cPU[i], v1 = cPV[i], h1 = cPH[i];
      for (let j = i + 1; j < pCnt; j++) {
        const u2 = cPU[j], v2 = cPV[j], h2 = cPH[j];
        if (u1 === u2 || u1 === v2 || v1 === u2 || v1 === v2) continue;
        const pV = h1 === VH || h2 === VH;
        const tech = ((h1 < 9 && h2 < 9) || (h1 >= 9 && h1 < 18 && h2 >= 9 && h2 < 18)) ? 'vein_skyscraper' : 'vein_two_string_kite';
        for (let m = 0; m < 4; m++) {
          const e1 = (m & 1) ? v1 : u1, f1 = (m & 1) ? u1 : v1, e2 = (m & 2) ? v2 : u2, f2 = (m & 2) ? u2 : v2;
          if (!ADJ_VEIN[e1 * N + e2]) continue;
          const wV = !ADJ_CLASSIC[e1 * N + e2];
          const bridgeHouse = wV ? VH : shHouse(e1, e2);
          const veinRole = pV ? 'strong_pair' : wV ? 'weak_bridge' : 'target_peer';
          const ps = PEERS_VEIN[f1], o1 = f1 * N, o2 = f2 * N;
          let n = 0;
          for (let k = 0; k < ps.length; k++) {
            const t = ps[k];
            if (t === f2 || t === e1 || t === e2 || !ADJ_VEIN[o2 + t] || !(wC[t] & bit)) continue;
            if (!pV && !wV && ADJ_CLASSIC[o1 + t] && ADJ_CLASSIC[o2 + t]) continue;
            tEC[n] = t; tEM[n++] = bit;
          }
          emitElims(tech, n, () => {
            const hs = [h1, h2];
            if (bridgeHouse >= 0 && !hs.includes(bridgeHouse)) hs.push(bridgeHouse);
            if (!hs.includes(VH)) hs.push(VH);
            return hs;
          }, () => [f1, e1, e2, f2].sort((x, y) => x - y), () => ({ bridgeHouse, veinRole }));
        }
      }
    }
  }
}

// TIER 4
function collectXY(vein) {
  const tech = vein ? 'vein_xy_wing' : 'xy_wing', adj = vein ? ADJ_VEIN : ADJ_CLASSIC, tbl = vein ? PEERS_VEIN : PEERS_CLASSIC;
  let bC = 0;
  for (let c = 0; c < N; c++) if (PC[wC[c]] === 2) bvL[bC++] = c;
  if (bC < 3) return;
  for (let pi = 0; pi < bC; pi++) {
    const p = bvL[pi], mP = wC[p], pO = p * N;
    for (let i = 0; i < bC; i++) {
      if (i === pi) continue;
      const w1 = bvL[i];
      if (!adj[pO + w1]) continue;
      const m1 = wC[w1], sh1 = mP & m1;
      if (PC[sh1] !== 1) continue;
      const zBit = m1 & ~mP, need2 = (mP & ~sh1) | zBit;
      for (let j = i + 1; j < bC; j++) {
        if (j === pi) continue;
        const w2 = bvL[j];
        if (wC[w2] !== need2 || !adj[pO + w2]) continue;
        const eV = vein && (!ADJ_CLASSIC[pO + w1] || !ADJ_CLASSIC[pO + w2]);
        const ps = tbl[w1], o1 = w1 * N, o2 = w2 * N;
        let n = 0;
        for (let k = 0; k < ps.length; k++) {
          const t = ps[k];
          if (t === p || t === w2 || !adj[o2 + t] || !(wC[t] & zBit)) continue;
          if (vein && !eV && ADJ_CLASSIC[o1 + t] && ADJ_CLASSIC[o2 + t]) continue;
          tEC[n] = t; tEM[n++] = zBit;
        }
        emitElims(tech, n, () => (vein ? [VH] : []), () => [p, w1, w2]);
      }
    }
  }
}

function collectXYZ(vein) {
  const tech = vein ? 'vein_xyz_wing' : 'xyz_wing', adj = vein ? ADJ_VEIN : ADJ_CLASSIC, tbl = vein ? PEERS_VEIN : PEERS_CLASSIC;
  let bC = 0, tC = 0;
  for (let c = 0; c < N; c++) { const pc = PC[wC[c]]; if (pc === 2) bvL[bC++] = c; else if (pc === 3) tvL[tC++] = c; }
  if (bC < 2 || !tC) return;
  for (let pi = 0; pi < tC; pi++) {
    const p = tvL[pi], mP = wC[p], pO = p * N;
    for (let i = 0; i < bC; i++) {
      const w1 = bvL[i], m1 = wC[w1];
      if (!adj[pO + w1] || (m1 & mP) !== m1) continue;
      for (let j = i + 1; j < bC; j++) {
        const w2 = bvL[j], m2 = wC[w2], zBit = m1 & m2;
        if (!adj[pO + w2] || m2 === m1 || (m2 & mP) !== m2 || PC[zBit] !== 1) continue;
        const eV = vein && (!ADJ_CLASSIC[pO + w1] || !ADJ_CLASSIC[pO + w2]);
        const ps = tbl[p], o1 = w1 * N, o2 = w2 * N;
        let n = 0;
        for (let k = 0; k < ps.length; k++) {
          const t = ps[k];
          if (t === w1 || t === w2 || !adj[o1 + t] || !adj[o2 + t] || !(wC[t] & zBit)) continue;
          if (vein && !eV && ADJ_CLASSIC[pO + t] && ADJ_CLASSIC[o1 + t] && ADJ_CLASSIC[o2 + t]) continue;
          tEC[n] = t; tEM[n++] = zBit;
        }
        emitElims(tech, n, () => (vein ? [VH] : []), () => [p, w1, w2]);
      }
    }
  }
}

function collectW(vein) {
  const tech = vein ? 'vein_w_wing' : 'w_wing', adj = vein ? ADJ_VEIN : ADJ_CLASSIC, tbl = vein ? PEERS_VEIN : PEERS_CLASSIC;
  let bC = 0;
  for (let c = 0; c < N; c++) if (PC[wC[c]] === 2) bvL[bC++] = c;
  if (bC < 2) return;
  for (let ld = 1; ld <= 9; ld++) {
    const lBit = B[ld], pCnt = buildConj(ld, vein ? TH : CH);
    if (!pCnt) continue;
    for (let i = 0; i < bC; i++) {
      const a = bvL[i], m = wC[a];
      if (!(m & lBit)) continue;
      const eBit = m & ~lBit, aO = a * N;
      for (let j = i + 1; j < bC; j++) {
        const b = bvL[j];
        if (wC[b] !== m) continue;
        const bO = b * N;
        for (let pi = 0; pi < pCnt; pi++) {
          const u = cPU[pi], v = cPV[pi], h = cPH[pi];
          if (u === a || u === b || v === a || v === b) continue;
          if (!(adj[aO + u] && adj[bO + v]) && !(adj[aO + v] && adj[bO + u])) continue;
          const lV = !(h !== VH && ((ADJ_CLASSIC[aO + u] && ADJ_CLASSIC[bO + v]) || (ADJ_CLASSIC[aO + v] && ADJ_CLASSIC[bO + u])));
          const ps = tbl[a];
          let n = 0;
          for (let k = 0; k < ps.length; k++) {
            const t = ps[k];
            if (t === b || !adj[bO + t] || !(wC[t] & eBit)) continue;
            if (vein && !lV && ADJ_CLASSIC[aO + t] && ADJ_CLASSIC[bO + t]) continue;
            tEC[n] = t; tEM[n++] = eBit;
          }
          emitElims(tech, n, () => (vein && h !== VH ? [h, VH] : [h]), () => [a, b, u, v]);
        }
      }
    }
  }
}

function collectSwordfish() {
  for (let d = 1; d <= 9; d++) {
    const bit = B[d]; buildLines(d);
    for (let ax = 0; ax < 2; ax++) {
      const lm = ax ? cDM : rDM;
      for (let a1 = 0; a1 < 7; a1++) {
        const m1 = lm[a1], p1 = PC[m1];
        if (p1 < 2 || p1 > 3) continue;
        for (let a2 = a1 + 1; a2 < 8; a2++) {
          const m2 = lm[a2], p2 = PC[m2], u12 = m1 | m2;
          if (p2 < 2 || p2 > 3 || PC[u12] > 3) continue;
          for (let a3 = a2 + 1; a3 < 9; a3++) {
            const m3 = lm[a3], p3 = PC[m3], u = u12 | m3;
            if (p3 < 2 || p3 > 3 || PC[u] !== 3) continue;
            let n = 0;
            for (let b = 0; b < 9; b++) if (u & (1 << b)) {
              for (let a = 0; a < 9; a++) if (a !== a1 && a !== a2 && a !== a3) {
                const t = ax ? b * 9 + a : a * 9 + b;
                if (wC[t] & bit) { tEC[n] = t; tEM[n++] = bit; }
              }
            }
            emitElims('swordfish', n, () => {
              const hs = ax ? [9 + a1, 9 + a2, 9 + a3] : [a1, a2, a3];
              for (let b = 0; b < 9; b++) if (u & (1 << b)) hs.push(ax ? b : 9 + b);
              return hs;
            }, () => {
              const pr = [];
              for (let b = 0; b < 9; b++) if (u & (1 << b)) {
                if (m1 & (1 << b)) pr.push(ax ? b * 9 + a1 : a1 * 9 + b);
                if (m2 & (1 << b)) pr.push(ax ? b * 9 + a2 : a2 * 9 + b);
                if (m3 & (1 << b)) pr.push(ax ? b * 9 + a3 : a3 * 9 + b);
              }
              return pr;
            });
          }
        }
      }
    }
  }
}

function collectER() {
  for (let d = 1; d <= 9; d++) {
    const bit = B[d]; buildLines(d);
    for (let b = 0; b < 9; b++) {
      const bCs = HOUSES[18 + b].cells;
      let bC = 0, rM = 0, cM = 0;
      for (let k = 0; k < 9; k++) if (wC[bCs[k]] & bit) { const c = bCs[k]; erL[bC++] = c; rM |= (1 << RC[c]); cM |= (1 << CC[c]); }
      if (bC < 2 || PC[rM] < 2 || PC[cM] < 2) continue;
      const br = ((b / 3) | 0) * 3, bc = (b % 3) * 3;
      for (let dr = 0; dr < 3; dr++) for (let dc = 0; dc < 3; dc++) {
        const erR = br + dr, erC = bc + dc;
        let ok = true;
        for (let k = 0; k < bC; k++) if (RC[erL[k]] !== erR && CC[erL[k]] !== erC) { ok = false; break; }
        if (!ok) continue;
        for (let ax = 0; ax < 2; ax++) {
          const lm = ax ? rDM : cDM, bs = ax ? br : bc, el = ax ? erC : erR;
          for (let ln = 0; ln < 9; ln++) {
            if (ln >= bs && ln < bs + 3) continue;
            const m = lm[ln];
            if (PC[m] !== 2 || !(m & (1 << el))) continue;
            const oth = LD[m & ~(1 << el)] - 1;
            const uC = ax ? ln * 9 + erC : erR * 9 + ln, vC = ax ? ln * 9 + oth : oth * 9 + ln;
            const tgt = ax ? erR * 9 + oth : oth * 9 + erC;
            if (BC[vC] === b || BC[tgt] === b || tgt === vC || !(wC[tgt] & bit)) continue;
            tEC[0] = tgt; tEM[0] = bit;
            emitElims('empty_rectangle', 1, () => [18 + b, ax ? ln : 9 + ln, erR, 9 + erC], () => {
              const pr = [uC, vC];
              for (let k = 0; k < bC && pr.length < 4; k++) pr.push(erL[k]);
              return pr;
            });
          }
        }
      }
    }
  }
}

// Simple Coloring (2..4 strong links, CD-WF1-03 / CD-WF6-32).
function collectColor(vein) {
  const tech = vein ? 'vein_simple_coloring' : 'simple_coloring', adj = vein ? ADJ_VEIN : ADJ_CLASSIC, tbl = vein ? PEERS_VEIN : PEERS_CLASSIC;
  for (let d = 1; d <= 9; d++) {
    const bit = B[d], pCnt = buildConj(d, vein ? TH : CH);
    if (pCnt < 2) continue;
    cDeg.fill(0);
    for (let i = 0; i < pCnt; i++) {
      const u = cPU[i], v = cPV[i], h = cPH[i];
      for (let dir = 0; dir < 2; dir++) {
        const a = dir ? v : u, b = dir ? u : v, da = cDeg[a];
        let f = -1;
        for (let k = 0; k < da; k++) if (cAdj[a * 8 + k] === b) { f = k; break; }
        if (f < 0 && da < 8) { cAdj[a * 8 + da] = b; cAdjH[a * 8 + da] = h; cDeg[a] = da + 1; }
        else if (f >= 0 && cAdjH[a * 8 + f] === VH && h !== VH) cAdjH[a * 8 + f] = h;
      }
    }
    const trace = (t) => () => { const pr = []; for (let cur = t; cur >= 0 && pr.length < 5; cur = bPar[cur]) pr.push(cur); return pr; };
    const traceH = (t) => () => {
      const hs = [];
      for (let cur = t; cur >= 0 && bPar[cur] >= 0; cur = bPar[cur]) {
        const eh = bParH[cur];
        if (eh >= 0 && !hs.includes(eh)) hs.push(eh);
      }
      hs.reverse();
      if (vein && !hs.includes(VH)) hs.push(VH);
      return hs;
    };
    for (let s = 0; s < N; s++) {
      if (!cDeg[s]) continue;
      bDist.fill(-1); bVein.fill(0); bParH.fill(-1); bDist[s] = 0; bPar[s] = -1;
      let qH = 0, qT = 0; bQ[qT++] = s;
      while (qH < qT) {
        const cur = bQ[qH++], dist = bDist[cur];
        if (dist >= 4) continue;
        const deg = cDeg[cur], base = cur * 8, cV = bVein[cur];
        for (let k = 0; k < deg; k++) {
          const nxt = cAdj[base + k], eh = cAdjH[base + k], nV = cV | (eh === VH ? 1 : 0);
          if (bDist[nxt] === -1) { bDist[nxt] = dist + 1; bPar[nxt] = cur; bParH[nxt] = eh; bVein[nxt] = nV; bQ[qT++] = nxt; }
          else if (bDist[nxt] === dist + 1 && bVein[nxt] && !nV) { bVein[nxt] = 0; bPar[nxt] = cur; bParH[nxt] = eh; }
        }
      }
      const sO = s * N, ps = tbl[s];
      for (let t = s + 1; t < N; t++) {
        const dist = bDist[t];
        if (dist < 2) continue;
        const pV = bVein[t] === 1;
        if (dist === 2 || dist === 4) {
          if (!adj[sO + t] || (vein && !pV && ADJ_CLASSIC[sO + t])) continue;
          let n = 0;
          if (wC[s] & bit) { tEC[n] = s; tEM[n++] = bit; }
          if (wC[t] & bit) { tEC[n] = t; tEM[n++] = bit; }
          emitElims(tech, n, traceH(t), trace(t), () => ({ colorRule: 'wrap' }));
        } else if (dist === 3) {
          const tO = t * N;
          let n = 0;
          for (let k = 0; k < ps.length; k++) {
            const w = ps[k];
            if (w === t || !adj[tO + w] || !(wC[w] & bit)) continue;
            if (vein && !pV && ADJ_CLASSIC[sO + w] && ADJ_CLASSIC[tO + w]) continue;
            tEC[n] = w; tEM[n++] = bit;
          }
          emitElims(tech, n, traceH(t), trace(t), () => ({ colorRule: 'trap' }));
        }
      }
    }
  }
}

// DISPATCHERS & PUBLIC API
function runTier(tier, vein) {
  cap.best = null;
  if (tier === 1) { (vein ? collectT1Vein : collectT1Classic)(); return cap.best; }
  const h0 = vein ? VH : 0, h1 = vein ? TH : CH;
  if (tier === 2) {
    collectLocked(vein); if (cap.best) return cap.best;
    collectNaked(h0, h1, 2, vein ? 'naked_pair_vein' : 'naked_pair'); if (cap.best) return cap.best;
    collectHidden(h0, h1, 2, vein ? 'hidden_pair_vein' : 'hidden_pair'); return cap.best;
  }
  if (tier === 3) {
    collectNaked(h0, h1, 3, vein ? 'naked_triple_vein' : 'naked_triple'); if (cap.best) return cap.best;
    collectHidden(h0, h1, 3, vein ? 'hidden_triple_vein' : 'hidden_triple'); if (cap.best) return cap.best;
    collectNaked(h0, h1, 4, vein ? 'naked_quad_vein' : 'naked_quad'); if (cap.best) return cap.best;
    if (!vein) {
      collectXWing(); if (cap.best) return cap.best;
      collectSkyscraper(); if (cap.best) return cap.best;
      collectKite();
    } else collectVeinTurbot();
    return cap.best;
  }
  collectXY(vein); if (cap.best) return cap.best;
  collectXYZ(vein); if (cap.best) return cap.best;
  collectW(vein); if (cap.best) return cap.best;
  if (!vein) {
    collectSwordfish(); if (cap.best) return cap.best;
    collectColor(false); if (cap.best) return cap.best;
    collectER(); return cap.best;
  }
  collectColor(true); return cap.best;
}

// Build-only batch hooks consumed strictly by tools/human-solver-batch.mjs (tree-shaken from index.html).
export function prepareSolverState(grid, elim, vein) {
  for (let i = 0; i < N; i++) { wG[i] = grid[i] | 0; wE[i] = elim ? (elim[i] & M) : 0; }
  recomputeWork(vein);
  return wC;
}

export function runSolverBatchScope(tier, vein, onPlace, onElim) {
  cap.bp = onPlace; cap.be = onElim;
  try { runTier(tier, vein); } finally { cap.bp = null; cap.be = null; }
}

export function findNextStep(grid, mode = 'classic', elim = null, maxTier = 4) {
  const vein = isVeinMode(mode);
  for (let i = 0; i < N; i++) { wG[i] = grid[i] | 0; wE[i] = elim ? (elim[i] & M) : 0; }
  recomputeWork(vein);
  cap.bp = null; cap.be = null;
  for (let t = 1; t <= maxTier; t++) {
    const cs = runTier(t, false);
    if (cs) return cs;
    if (vein) { const vs = runTier(t, true); if (vs) return vs; }
  }
  return null;
}

// SMART HINT BRIDGE (3-Way Stage-0, Stage 1-3, hintEliminatedMask[81], zero solution[] reads)
const hCand = new Uint16Array(N), hDer = new Uint16Array(N);

function uniqSort(arr) {
  const s = new Set(), o = [];
  for (let i = 0; i < arr.length; i++) if (!s.has(arr[i])) { s.add(arr[i]); o.push(arr[i]); }
  return o.sort((a, b) => a - b);
}

function fillHintCand(grid, mode, elim) {
  fillDerivedCandidates(grid, mode, hDer);
  for (let i = 0; i < N; i++) hCand[i] = hDer[i] & ~(elim ? (elim[i] & M) : 0);
}

export function detectObservableContradictions(grid, mode = 'classic', elim = null) {
  const vein = isVeinMode(mode), hCnt = vein ? TH : CH;
  // Describe exactly one digit in one house. Other conflicts stay on the grid.
  for (let h = 0; h < hCnt; h++) {
    const cs = HOUSES[h].cells;
    for (let d = 1; d <= 9; d++) {
      let first = -1;
      for (const cell of cs) if ((grid[cell] | 0) === d) {
        if (first < 0) { first = cell; continue; }
        const cells = Array.from(cs).filter(i => (grid[i] | 0) === d);
        return {
          kind: 'stage0', stage0Kind: 'contradiction_duplicate', isContradiction: true, cleanInkSafe: true,
          cells, houses: [h], digit: d,
          summary: `Duplicate ${d} visible in ${hArt(h)}.`,
          detail: `Resolve the conflicting ${d}s at ${cList(cells)} before continuing.`,
        };
      }
    }
  }
  fillHintCand(grid, mode, elim);
  const deadD = [], deadE = [];
  for (let c = 0; c < N; c++) if (!(grid[c] | 0)) { if (!hDer[c]) deadD.push(c); else if (!hCand[c]) deadE.push(c); }
  const dead = deadD.length ? deadD : deadE;
  if (dead.length) {
    const c0 = dead[0], hs = [RC[c0], 9 + CC[c0], 18 + BC[c0]];
    if (vein && IS_VEIN_CELL[c0]) hs.push(VH);
    return {
      kind: 'stage0', stage0Kind: 'contradiction_empty_cell', isContradiction: true, cleanInkSafe: true,
      cells: dead, houses: hs, digit: 0,
      summary: `${formatCellCoord(c0)} has no legal digits left.`,
      detail: `An earlier placement blocks every number in ${formatCellCoord(c0)}. Undo or rub a recent entry.`,
    };
  }
  for (let h = 0; h < hCnt; h++) {
    const cs = HOUSES[h].cells;
    let pl = 0, av = 0;
    for (let k = 0; k < 9; k++) { const v = grid[cs[k]] | 0; if (v) pl |= B[v]; else av |= hCand[cs[k]]; }
    const miss = M & ~(pl | av);
    if (miss) {
      const d = LD[miss], emps = [];
      for (let k = 0; k < 9; k++) if (!(grid[cs[k]] | 0)) emps.push(cs[k]);
      return {
        kind: 'stage0', stage0Kind: 'contradiction_dead_house', isContradiction: true, cleanInkSafe: true,
        cells: emps, houses: [h], digit: d,
        summary: `${hPlain(h)} has no legal square left for ${d}.`,
        detail: `Current entries leave no valid home for ${d} in ${hArt(h)}. Undo or rub a conflicting entry.`,
      };
    }
  }
  return null;
}

export function detectStaleManualNotes(grid, manualNotes, mode = 'classic', elim = null, nextStep = null, pureNewsprint = false) {
  if (!manualNotes) return null;
  fillHintCand(grid, mode, elim);
  let scope = null;
  if (nextStep && typeof nextStep === 'object') {
    const sc = [];
    if (Array.isArray(nextStep.proofCells)) for (let i = 0; i < nextStep.proofCells.length; i++) sc.push(nextStep.proofCells[i]);
    if (Array.isArray(nextStep.targetCells)) for (let i = 0; i < nextStep.targetCells.length; i++) sc.push(nextStep.targetCells[i]);
    if (Number.isInteger(nextStep.cell) && nextStep.cell >= 0 && nextStep.cell < N) sc.push(nextStep.cell);
    if (Array.isArray(nextStep.placements)) for (let i = 0; i < nextStep.placements.length; i++) sc.push(nextStep.placements[i].cell);
    if (Array.isArray(nextStep.eliminations)) for (let i = 0; i < nextStep.eliminations.length; i++) sc.push(nextStep.eliminations[i].cell);
    scope = uniqSort(sc);
  }
  const repairs = [];
  const len = scope ? scope.length : N;
  for (let i = 0; i < len; i++) {
    const c = scope ? scope[i] : i;
    if (c < 0 || c >= N || (grid[c] | 0)) continue;
    const oldMask = manualNotes[c] & M;
    if (!oldMask) continue;
    const vis = pureNewsprint ? oldMask : (oldMask & hDer[c]);
    if (!vis) continue;
    const eff = hCand[c];
    if (vis & ~eff) {
      const clean = pureNewsprint ? (vis & eff & M) : (oldMask & ~(elim ? (elim[c] & M) : 0) & M);
      if (clean !== oldMask) {
        repairs.push({ cell: c, oldMask, newMask: clean, addedMask: clean & ~oldMask, removedMask: oldMask & ~clean });
      }
    }
  }
  if (!repairs.length) return null;
  const cells = repairs.map((r) => r.cell);
  return {
    kind: 'stage0', stage0Kind: 'stale_notes', isContradiction: false, cleanInkSafe: true,
    applyWaivesSeals: Boolean(pureNewsprint), cells, houses: [], repairs,
    summary: `Pencil notes in ${cList(cells, cells.length)} are out of date.`,
    detail: pureNewsprint
      ? 'Auto-pruning peer-blocked notes in Pure Newsprint forfeits Clean Ink and Pure Newsprint seals.'
      : 'Prune only the obsolete pencil notes without altering your placed digits.',
    applyLabel: pureNewsprint ? 'Auto-Prune Notes (Waives Seals)' : 'Repair Blocking Notes',
  };
}

function buildExplain(s) {
  const t = s.technique, hs = s.houses, pr = s.proofCells, lbl = s.techniqueLabel;
  if (s.kind === 'placement') {
    const { cell, digit: d } = s.placements[0], ct = formatCellCoord(cell), h0 = hs.length ? hArt(hs[0]) : 'the grid';
    if (t === 'full_house' || t === 'full_house_vein') return `Only empty square left in ${h0}: ${d} must go in ${ct}.`;
    if (t === 'hidden_single' || t === 'hidden_single_vein') return `Only square in ${h0} where ${d} can go — place ${d} in ${ct}.`;
    if (t === 'hidden_single_vein_peer') return `Only square in ${h0} where ${d} can go once the Thermal Vein rules out the other spot — place ${d} in ${ct}.`;
    return `Only legal number left for ${ct}: its row, column${t === 'naked_single_vein' ? ', box, and the Thermal Vein' : ', and box'} rule out every digit except ${d}.`;
  }
  const ed = uniqSort(s.eliminations.flatMap((e) => e.digits)).join('/');
  const tgts = s.eliminations.map((e) => e.cell), tt = tList(tgts);
  const h0 = hs.length ? hArt(hs[0]) : 'the grid', h1 = hs.length > 1 ? hArt(hs[1]) : '', hc = s.usesVein ? '' : ` in ${h0}`;
  if (t.startsWith('locked_candidates_')) {
    return `In ${h0}, ${ed} is ${t.endsWith('pointing') ? 'restricted' : 'confined'} to ${h1}, removing ${ed} from ${tt}.`;
  }
  if (/^naked_(pair|triple|quad)/.test(t)) {
    let um = 0;
    for (let i = 0; i < pr.length; i++) um |= hCand[pr[i]];
    return `${lbl}${hc}: ${pr.length <= 2 ? cList(pr, 2) : `${pr.length} squares`} hold only ${maskToDigits(um).join('/')}, removing ${ed} from ${tt}.`;
  }
  if (/^hidden_(pair|triple)/.test(t)) {
    const eb = new Map();
    for (const e of s.eliminations) eb.set(e.cell, (eb.get(e.cell) || 0) | e.mask);
    let km = 0;
    for (const c of pr) km |= hCand[c] & ~(eb.get(c) || 0);
    const kt = maskToDigits(km).join('/');
    if (tgts.length <= 2) {
      if (tgts.length === 2 && pr.length === 2 && tgts[0] === pr[0] && tgts[1] === pr[1]) {
        return `${lbl}${hc}: ${kt} fit only in ${tt}, removing ${ed} from both.`;
      }
      return `${lbl}${hc}: ${kt} fit only in ${pr.length} squares, removing ${ed} from ${tt}.`;
    }
    return `${lbl}${hc}: ${kt} fit only in ${tt}, removing ${ed}.`;
  }
  if (t === 'x_wing' && hs.length >= 4) return `X-Wing on ${ed} in ${hPlain(hs[0])} & ${hPlain(hs[1])}: ${ed} locks to ${hPlain(hs[2])} & ${hPlain(hs[3])}, removing ${ed} from ${tt}.`;
  if (t === 'skyscraper' && hs.length >= 2) return `${lbl} on ${ed}: links in ${hPlain(hs[0])} & ${hPlain(hs[1])} force a roof ${ed}, removing ${ed} from ${tt}.`;
  if (t === 'two_string_kite' && hs.length >= 3) return `${lbl} on ${ed}: pairs in ${hPlain(hs[0])} & ${hPlain(hs[1])} link via ${hArt(hs[2])}, removing ${ed} from ${tt}.`;
  if ((t === 'vein_skyscraper' || t === 'vein_two_string_kite') && hs.length >= 3) {
    const p0 = hPlain(hs[0]), p1 = hs[1] === VH ? 'the Thermal Vein' : hPlain(hs[1]), br = hArt(s.bridgeHouse ?? hs[2]);
    return s.veinRole === 'target_peer'
      ? `${lbl} on ${ed}: ${p0} & ${p1} link via ${br}, removing ${ed} via Thermal Vein from ${tt}.`
      : `${lbl} on ${ed}: pairs in ${p0} & ${p1} link via ${br}, removing ${ed} from ${tt}.`;
  }
  if ((t === 'xy_wing' || t === 'vein_xy_wing' || t === 'xyz_wing' || t === 'vein_xyz_wing') && pr.length >= 3) {
    const [p, w1, w2] = pr;
    const tgt = t.includes('xyz') ? tList(tgts, ' seeing all three') : tt;
    return `${lbl}: pivot ${formatCellCoord(p)} (${maskToDigits(hCand[p]).join('/')}) & wings (${maskToDigits(hCand[w1]).join('/')}, ${maskToDigits(hCand[w2]).join('/')}) force ${ed}, removing ${ed} from ${tgt}.`;
  }
  if ((t === 'w_wing' || t === 'vein_w_wing') && pr.length >= 4) {
    const pm = hCand[pr[0]], em = s.eliminations[0]?.mask || 0;
    return `${lbl}: ${maskToDigits(pm).join('/')} pairs linked on ${maskToDigits(pm & ~em).join('/')} in ${h0} force ${ed}, removing ${ed} from ${tt}.`;
  }
  if (t === 'swordfish' && hs.length >= 6) return `Swordfish on ${ed}: ${hGrp(hs.slice(0, 3))} lock ${ed} to ${hGrp(hs.slice(3, 6))}, removing ${ed} from ${tt}.`;
  if (t === 'empty_rectangle' && hs.length >= 2 && pr.length >= 2) return `Empty Rectangle on ${ed} in ${hPlain(hs[0])} & ${hPlain(hs[1])}: either branch removes ${ed} from ${tt}.`;
  if (t === 'simple_coloring' || t === 'vein_simple_coloring') {
    const kind = s.colorRule === 'wrap' ? 'Color Wrap' : 'Color Trap';
    const tail = s.colorRule === 'wrap' ? `same-color clash removes ${ed} from ${tt}.` : `opposite colors remove ${ed} from ${tt}.`;
    const fmtH = (fn) => { const a = hs.map(fn); return a.length <= 1 ? (a[0] || 'the grid') : `${a.slice(0, -1).join(', ')} & ${a[a.length - 1]}`; };
    let msg = `${lbl} (${kind}) on ${ed} via ${fmtH(hPlain)}: ${tail}`;
    if (msg.length > 155) msg = `${lbl} (${kind}) on ${ed} via ${fmtH((h) => HOUSES[h]?.label || hPlain(h))}: ${tail}`;
    if (msg.length > 155) msg = `${lbl} (${kind}) on ${ed} via ${hs.map((h) => HOUSES[h]?.shortLabel || hPlain(h)).join('/')}: ${tail}`;
    return msg;
  }
  return `${lbl} in ${hs.length ? hs.map(hArt).join(' & ') : 'the grid'}: remove ${ed} from ${tt}.`;
}

export function classifyCruxSource(profile) {
  const id = profile?.cruxTechniqueId || profile?.peakTechniqueId || null;
  const meta = id ? TECHNIQUE_META[id] : null;
  if (!meta) return { kind: 'none', label: 'None', cruxTechniqueId: id };
  return meta.usesVein
    ? { kind: 'vein_crux', label: 'Thermal Vein Crux', cruxTechniqueId: id }
    : { kind: 'classic_crux', label: 'Classic Crux', cruxTechniqueId: id };
}

function buildProofNotes(s, manualNotes, pureNewsprint) {
  const eb = new Map();
  for (const e of s.eliminations) eb.set(e.cell, (eb.get(e.cell) || 0) | e.mask);
  const addU = (arr, id, lim) => { if (arr.length < lim && !arr.includes(id)) arr.push(id); };
  const ovIds = [];
  for (const c of s.proofCells) addU(ovIds, c, 6);
  for (const e of s.eliminations) addU(ovIds, e.cell, 6);
  for (const p of s.placements) addU(ovIds, p.cell, 6);
  const pm = new Map();
  if (s.kind === 'placement') for (const p of s.placements) if (p.digit >= 1 && p.digit <= 9) pm.set(p.cell, (pm.get(p.cell) || 0) | B[p.digit]);
  const overlayNotes = ovIds.map((c) => {
    const eff = pm.get(c) || hCand[c];
    return { cell: c, mask: eff, digits: maskToDigits(eff), eliminatedMask: eb.get(c) || 0 };
  });
  if (s.kind === 'placement') return { overlayNotes, seedProofNotes: [], willSeedNotes: false };
  const sIds = [];
  if (s.eliminations.length) addU(sIds, s.eliminations[0].cell, 4);
  for (const c of s.proofCells) addU(sIds, c, 4);
  for (const e of s.eliminations) addU(sIds, e.cell, 4);
  const seedProofNotes = sIds.filter((c) => !(manualNotes && (manualNotes[c] & M))).map((c) => {
    const rem = hCand[c] & ~(eb.get(c) || 0);
    return { cell: c, mask: rem, digits: maskToDigits(rem) };
  });
  const willSeedNotes = !pureNewsprint && seedProofNotes.some((x) => x.mask !== 0);
  return { overlayNotes, seedProofNotes, willSeedNotes };
}

export function getSmartHint({ grid, manualNotes = null, hintEliminatedMask = null, mode = 'classic', pureNewsprint = false, maxTier = 4, isIntroSeed = false }) {
  let emp = 0;
  for (let i = 0; i < N; i++) if (!(grid[i] | 0)) emp++;
  const contra = detectObservableContradictions(grid, mode, hintEliminatedMask);
  if (contra) return contra;
  if (!emp) return { kind: 'stage0', stage0Kind: 'already_solved', isContradiction: false, cleanInkSafe: true, cells: [], houses: [], summary: 'All 81 squares are filled without visible clashes.', detail: 'Edition complete.' };
  let s = null;
  if (isIntroSeed && isVeinMode(mode) && (grid[40] | 0) === 0) {
    let vEmp = -1, vCnt = 0, vUsed = 0;
    for (let k = 0; k < 9; k++) { const c = MA[k], v = grid[c] | 0; if (!v) { vEmp = c; vCnt++; } else vUsed |= B[v]; }
    const rem = M & ~vUsed;
    if (vCnt === 1 && vEmp === 40 && PC[rem] === 1 && (hCand[40] & rem)) {
      s = buildStep('full_house_vein', [VH], [40], [{ cell: 40, digit: LD[rem] }], []);
    }
  }
  if (!s) s = findNextStep(grid, mode, hintEliminatedMask, maxTier);
  const stale = (!s && pureNewsprint) ? null : detectStaleManualNotes(grid, manualNotes, mode, hintEliminatedMask, s, pureNewsprint);
  if (stale) return stale;
  if (!s) return { kind: 'stage0', stage0Kind: 'no_logical_step', isContradiction: false, cleanInkSafe: true, suggestProofread: true, actions: ['proofread_board', 'dismiss'], cells: [], houses: [], summary: 'No forward human-logic step found on this board state.', detail: 'Use Editorial Proofread (Check) if you suspect an earlier unspotted mistake.' };
  fillHintCand(grid, mode, hintEliminatedMask);
  const s1H = (s.technique === 'naked_single' && s.placements.length) ? [18 + BC[s.placements[0].cell]]
    : s.technique === 'naked_single_vein' ? [VH]
      : (!s.houses.length && s.proofCells.length) ? [18 + BC[s.proofCells[0]]] : s.houses;
  const { overlayNotes, seedProofNotes, willSeedNotes } = buildProofNotes(s, manualNotes, pureNewsprint);
  const hArtList = s1H.map(hArt);
  const reg = (!s.houses.length && s.proofCells.length) ? ` pivoted in ${hPlain(18 + BC[s.proofCells[0]])}` : hArtList.length ? ` in ${hArtList.join(' & ')}` : '';
  const ed = s.kind === 'elimination' ? uniqSort(s.eliminations.flatMap((e) => e.digits)) : [];
  const applyLabel = s.kind === 'placement'
    ? `Inscribe ${s.placements[0].digit} at ${formatCellCoord(s.placements[0].cell)}`
    : `${willSeedNotes ? 'Pencil Proof Notes & ' : ''}Remove ${ed.join('/')}`;
  return {
    kind: s.kind, stage0Kind: 'ok', isContradiction: false, cleanInkSafe: false,
    technique: s.technique, techniqueLabel: s.techniqueLabel, tier: s.tier, usesVein: s.usesVein,
    houses: s.houses, ...(s.bridgeHouse !== undefined ? { bridgeHouse: s.bridgeHouse, veinRole: s.veinRole } : {}),
    ...(s.colorRule !== undefined ? { colorRule: s.colorRule } : {}),
    proofCells: s.proofCells, placements: s.placements, eliminations: s.eliminations,
    stage1: { technique: s.technique, techniqueLabel: s.techniqueLabel, tier: s.tier, usesVein: s.usesVein, houses: s1H, houseLabels: s1H.map(hPlain), nudgeText: `Look for ${withArt(s.techniqueLabel)}${reg}.` },
    stage2: { proofCells: s.proofCells, targetCells: (s.kind === 'placement' ? s.placements : s.eliminations).map((x) => x.cell), overlayNotes, explainText: buildExplain(s), eliminatedDigits: ed },
    stage3: { actionKind: s.kind, applyLabel, placements: s.placements, eliminations: s.eliminations, seedProofNotes, willSeedNotes },
  };
}

export function applyHintStep({ grid, givens = null, manualNotes = null, hintEliminatedMask = null, hint, pureNewsprint = false }) {
  const delta = {
    applied: false, kind: hint ? (hint.stage0Kind === 'stale_notes' ? 'repair_notes' : hint.kind) : 'none',
    gridChanges: [], noteChanges: [], elimMaskChanges: [], targetNotesWereEmpty: false,
  };
  if (!hint) return delta;
  if (hint.stage0Kind === 'stale_notes' && manualNotes && hint.repairs) {
    for (const r of hint.repairs) {
      const prev = manualNotes[r.cell] & M, next = prev & (r.newMask & M);
      if (prev !== next) { manualNotes[r.cell] = next; delta.noteChanges.push({ cell: r.cell, prev, next }); }
    }
    delta.applied = delta.noteChanges.length > 0;
    return delta;
  }
  if (hint.kind === 'placement' && hint.placements?.length) {
    if (hint.placements.some(({ cell }) => givens?.[cell] || grid[cell] !== 0)) return delta;
    for (const { cell, digit } of hint.placements) {
      const prev = grid[cell] | 0;
      if (prev !== digit) { grid[cell] = digit; delta.gridChanges.push({ cell, prev, next: digit }); }
      if (hintEliminatedMask && hintEliminatedMask[cell]) {
        delta.elimMaskChanges.push({ cell, prev: hintEliminatedMask[cell], next: 0 });
        hintEliminatedMask[cell] = 0;
      }
    }
    delta.applied = delta.gridChanges.length > 0;
    return delta;
  }
  if (hint.kind === 'elimination' && hint.eliminations?.length) {
    const origN = new Map();
    const setN = (c, nextN) => { if (!origN.has(c)) origN.set(c, manualNotes[c] & M); manualNotes[c] = nextN; };
    let anyHad = false;
    for (const { cell, mask } of hint.eliminations) {
      if (hintEliminatedMask) {
        const pE = hintEliminatedMask[cell] & M, nE = pE | (mask & M);
        if (nE !== pE) { hintEliminatedMask[cell] = nE; delta.elimMaskChanges.push({ cell, prev: pE, next: nE }); }
      }
      if (manualNotes) {
        const cur = manualNotes[cell] & M;
        if (cur) { anyHad = true; if (cur & mask) setN(cell, cur & ~mask); }
      }
    }
    if (manualNotes && !pureNewsprint && hint.stage3?.willSeedNotes && hint.stage3.seedProofNotes) {
      for (const { cell, mask } of hint.stage3.seedProofNotes) {
        if (grid[cell] | 0) continue;
        const cur = manualNotes[cell] & M;
        if (cur) continue;
        if (mask) setN(cell, mask);
      }
    }
    if (manualNotes) {
      for (const [cell, prev] of origN) {
        const next = manualNotes[cell] & M;
        if (next !== prev) delta.noteChanges.push({ cell, prev, next });
      }
    }
    delta.applied = delta.elimMaskChanges.length > 0 || delta.noteChanges.length > 0;
    delta.targetNotesWereEmpty = Boolean(delta.applied && pureNewsprint && (!manualNotes || !anyHad));
  }
  return delta;
}
