// Layer 2: Core Sudoku & Thermal Vein state.
import { GAME_LIMITS } from './config.js';
import {
  CELL_BOX, CELL_COL, CELL_COUNT, CELL_ROW, CLASSIC_HOUSE_COUNT, HOUSES,
  IS_VEIN_CELL, M_ALPHA_CELLS_SORTED, M_ALPHA_CENTER_CELL, PEERS_CLASSIC,
  PEERS_VEIN, TOTAL_HOUSE_COUNT, VEIN_HOUSE_INDEX, isVeinMode,
} from './houses.js';
import { updateRigContext } from './rig-context.js';
import {
  ALL_DIGITS_MASK, DIGIT_BIT, applyHintStep, derivedValidMask,
  detectObservableContradictions, getSmartHint,
} from './human-solver.js';
import { solveMvr, transformSeed } from './transforms.js';
import {
  INTRO_ALPHA_SEED_ID, decodeBankSeed, decodeIntroAlphaSeed, getSeedCount,
} from '../data/seeds-packed.js';
import {
  drawFromFreeShuffleBag, formatDateShort, getFeaturedTierForDate,
  getFreeTransformSeed, getLocalDateKey, isStaleDateKey, makeFreeInstanceId,
  normalizeMode, normalizeTier, resolveDailyEdition,
} from './daily.js';
import { claimFree, createSaveManager, decodeCleanSnapshot, encodeCleanSnapshot, syncStreak } from './save.js';

const N = CELL_COUNT, CH = CLASSIC_HOUSE_COUNT, TH = TOTAL_HOUSE_COUNT, VH = VEIN_HOUSE_INDEX;
const M = ALL_DIGITS_MASK, B = DIGIT_BIT, MA = M_ALPHA_CELLS_SORTED, RC = CELL_ROW, CC = CELL_COL, BC = CELL_BOX;
const z81 = () => new Array(N).fill(0);

export const SLOT_CLASSIC_DAILY = 0;
export const SLOT_VEIN_DAILY = 1;
export const SLOT_FREE_OR_INTRO = 2;

const TIER_DISP = Object.freeze({ easy: 'Easy', medium: 'Medium', hard: 'Hard', expert: 'Expert' });
const BOOL_PREFS = ['conflictFirst', 'notesToggledEver', 'highContrast', 'largePrint', 'singleKeyShortcuts', 'sfxEnabled', 'musicEnabled', 'openDirectToDesk'];
const DESK_PENDING_KINDS = ['rewind_clean', 'hint_pure_newsprint', 'proofread_pure_newsprint'];
const PURE_PENDING_KINDS = ['hint_pure_newsprint', 'proofread_pure_newsprint'];
const IDLE_DOCK = { kind: 'IDLE' };

export function pickNextClippingId(unlockedIds, { mode, totalSolvesBefore, veinSolvesBefore }) {
  const u = new Set(unlockedIds || []);
  if (u.size >= 28) return null;
  if (totalSolvesBefore === 0 && !u.has(1)) return 1;
  if (isVeinMode(mode) && veinSolvesBefore === 0 && !u.has(2)) return 2;
  let bestB = -1, bestHave = Infinity;
  for (let b = 0; b < 4; b++) {
    let have = 0, rem = 0;
    for (let i = 1; i <= 7; i++) { if (u.has(b * 7 + i)) have++; else rem++; }
    if (rem && have < bestHave) { bestHave = have; bestB = b; }
  }
  if (bestB < 0) return null;
  for (let i = 1; i <= 7; i++) if (!u.has(bestB * 7 + i)) return bestB * 7 + i;
  return null;
}

export function materializePuzzle({ mode, tier, seedIdx, transformSeed: xSeed, isIntroSeed = false }) {
  const m = normalizeMode(mode), t = normalizeTier(tier);
  const givens = isIntroSeed ? decodeIntroAlphaSeed() : transformSeed(decodeBankSeed(m, t, seedIdx), m, xSeed);
  const solution = solveMvr(givens, m);
  if (!solution) throw new Error(`Failed to solve materialized puzzle ${m}/${t}#${seedIdx}`);
  return { givens, solution };
}

function countProg(s, givens) {
  if (!s) return { placedCount: 0, filledCount: 0, notesCount: 0 };
  let placedCount = 0, filledCount = 0, notesCount = 0;
  for (let i = 0; i < N; i++) {
    if (s.grid[i] | 0) { filledCount++; if (!givens || !givens[i]) placedCount++; }
    if (s.manualNotes[i] & M) notesCount++;
  }
  return { placedCount, filledCount, notesCount };
}

function visConflicts(grid, mode) {
  const vein = isVeinMode(mode), hCnt = vein ? TH : CH;
  const cells = new Uint8Array(N), pMap = new Map();
  for (let h = 0; h < hCnt; h++) {
    const cs = HOUSES[h].cells;
    for (let i = 0; i < 9; i++) {
      const a = cs[i], va = grid[a] | 0;
      if (!va) continue;
      for (let j = i + 1; j < 9; j++) {
        const b = cs[j];
        if ((grid[b] | 0) !== va) continue;
        cells[a] = 1; cells[b] = 1;
        const lo = a < b ? a : b, hi = a < b ? b : a, pk = `${lo}:${hi}`;
        let e = pMap.get(pk);
        if (!e) { e = { a: lo, b: hi, digit: va, houses: [h], isVeinNonCollinear: false }; pMap.set(pk, e); }
        else e.houses.push(h);
      }
    }
  }
  const pairs = [];
  for (const e of pMap.values()) {
    e.isVeinNonCollinear = vein && e.houses.length === 1 && e.houses[0] === VH;
    e.houseLabel = e.houses.map((h) => {
      const f = HOUSES[h];
      return f.kind === 'col' ? `Column ${f.unitIndex + 1}` : f.kind === 'vein' ? 'Alpha Fault Thermal Vein' : f.label;
    }).join(' & ');
    pairs.push(e);
  }
  return { cells, pairs, count: pairs.length };
}

export function isHouseVisiblyComplete(grid, h, cCells) {
  const cs = HOUSES[h].cells;
  let mask = 0;
  for (let i = 0; i < 9; i++) {
    const c = cs[i], v = grid[c] | 0;
    if (v < 1 || v > 9 || cCells[c]) return false;
    mask |= B[v];
  }
  return mask === M;
}

export function computeDigitPadState(grid, cCells, pureNewsprint = false) {
  const cnt = new Uint8Array(10), cfl = new Uint8Array(10);
  for (let i = 0; i < N; i++) {
    const v = grid[i] | 0;
    if (v >= 1 && v <= 9) { cnt[v]++; if (cCells[i]) cfl[v] = 1; }
  }
  const out = new Array(9);
  for (let d = 1; d <= 9; d++) {
    const placedCount = cnt[d], overCount = Math.max(0, placedCount - 9), hasConflict = cfl[d] === 1;
    const retired = !pureNewsprint && placedCount === 9 && !hasConflict;
    out[d - 1] = {
      digit: d, placedCount, remaining: Math.max(0, 9 - placedCount), overCount,
      overCountBadge: overCount > 0 ? `+${overCount}` : null,
      hasConflict, conflictUnderline: overCount > 0 || hasConflict,
      retired, active: !retired, showCount: !pureNewsprint,
    };
  }
  return out;
}

export function computeVeinProgress(grid, cCells) {
  let filledCount = 0, validFilledCount = 0, validMask = 0;
  const pips = new Array(9);
  for (let i = 0; i < 9; i++) {
    const cell = MA[i], digit = grid[cell] | 0;
    if (!digit) { pips[i] = { cell, digit: 0, state: 'empty' }; continue; }
    filledCount++;
    const clash = cCells[cell] !== 0;
    if (!clash) { validFilledCount++; validMask |= B[digit]; }
    pips[i] = { cell, digit, state: clash ? 'conflict' : 'filled' };
  }
  return { filledCount, validFilledCount, complete: validFilledCount === 9 && validMask === M, pips };
}

export function computeDominoFlowActive(emptyCells, visibleConflictCount, pureNewsprint, relaxedTouched) {
  return Boolean(!pureNewsprint && !relaxedTouched && visibleConflictCount === 0 && emptyCells > 0 && emptyCells <= 18);
}

function restoreSnapshot(slot, snapshot) {
  for (const field of ['grid', 'manualNotes', 'hintEliminatedMask', 'smudges']) slot[field] = Array.from(snapshot[field]);
  slot.moveCount = snapshot.moveCount;
}

const applyList = (arr, list, isRedo, clearErr = null) => {
  for (let i = 0; i < list.length; i++) {
    const ch = list[i];
    arr[ch.cell] = isRedo ? ch.next : ch.prev;
    if (clearErr) clearErr[ch.cell] = 0;
  }
};

export function createGameState(options = {}) {
  const nowFn = typeof options.nowFn === 'function' ? options.nowFn : () => Date.now();
  const onSolRead = typeof options.onSolutionRead === 'function' ? options.onSolutionRead : null;
  let overrideDateKey = options.dateKey || null;
  const todayKey = () => overrideDateKey || getLocalDateKey(nowFn());

  const saveManager = createSaveManager({
    storage: options.storage, tabId: options.tabId, nowFn, materialize: materializePuzzle,
    onForwardSchema: options.onForwardSchema, onTabConflict: options.onTabConflict,
  });

  let save = saveManager.load().doc;
  const rtCache = [null, null, null];
  const sweepLast = new Float64Array(TH).fill(-Infinity);

  const ui = {
    screen: 'cover', selectedCell: -1, selectionSource: 'auto', pencilMode: false, digitFirstLocked: 0,
    paused: false, drawerOpen: null, drawerAutoPaused: false, pendingConfirmation: null, pendingActionPayload: null,
    consultDock: { ...IDLE_DOCK }, activeHint: null, proofreadErrors: new Uint8Array(N),
    lastEvents: [], timerRunning: false, timerAnchorMs: 0,
  };

  const getActiveSlotIndex = () => save.activeSlotIndex;
  const getActiveSlot = () => save.slots[save.activeSlotIndex] || null;
  const defaultRules = () => { const pn = Boolean(save.prefs.pureNewsprint); return { autoCheck: !pn && Boolean(save.prefs.autoCheck), pureNewsprint: pn, relaxed: Boolean(save.prefs.relaxedDefault) }; };

  function getActiveRules(s = getActiveSlot()) {
    if (!s?.rules) return defaultRules();
    const pn = Boolean(s.rules.pureNewsprint);
    return { autoCheck: !pn && Boolean(s.rules.autoCheck), pureNewsprint: pn, relaxed: Boolean(s.rules.relaxed) };
  }
  const isSlotRelaxed = (s) => Boolean(s && (getActiveRules(s).relaxed || s.relaxedTouched));

  function markNudgeBox(s, hint) {
    const c = hint?.stage2?.targetCells?.[0] ?? hint?.placements?.[0]?.cell ?? hint?.eliminations?.[0]?.cell ?? hint?.proofCells?.[0];
    if (Number.isInteger(c) && c >= 0 && c < N) { s.boxEvents[BC[c]] = 2; return; }
    for (const h of (hint?.stage1?.houses || hint?.houses || [])) if (h >= 18 && h < 27) { s.boxEvents[h - 18] = 2; return; }
  }

  function pruneSupersededFreeFlags() {
    const act = new Set(save.slots.filter(Boolean).map((x) => x.puzzleInstanceId));
    for (const id of Object.keys(save.attemptFlags)) if (id.startsWith('free:') && !act.has(id)) delete save.attemptFlags[id];
  }

  // Imported history and clean snapshots may predate the fixed-clue guard.
  function restorePrint(s, givens) {
    for (let i = 0; i < N; i++) if (givens[i]) s.grid[i] = givens[i];
  }

  function ensureRt(si) {
    const s = save.slots[si];
    if (!s) { rtCache[si] = null; return null; }
    const c = rtCache[si];
    if (c && c.puzzleInstanceId === s.puzzleInstanceId) return c;
    const mat = materializePuzzle(s);
    restorePrint(s, mat.givens);
    rtCache[si] = { puzzleInstanceId: s.puzzleInstanceId, givens: mat.givens, solution: mat.solution };
    return rtCache[si];
  }

  function readSol(si, reason) {
    const rt = ensureRt(si);
    if (!rt) return null;
    if (onSolRead) onSolRead(reason, si);
    return rt.solution;
  }

  function refreshClean(s) {
    if (!s || s.solved) return;
    const sol = readSol(save.activeSlotIndex, 'internal_clean_snapshot');
    if (!sol) return;
    for (let i = 0; i < N; i++) {
      const v = s.grid[i] | 0;
      if (v ? v !== sol[i] : (s.hintEliminatedMask[i] & B[sol[i]])) return;
    }
    s.lastCleanBoardSnapshot = encodeCleanSnapshot(s);
  }

  function getFlag(id) {
    return save.attemptFlags[id] || (save.attemptFlags[id] = {
      everAssisted: false, everRestarted: false, everSolved: false, clippingClaimed: false, updatedAt: nowFn(),
    });
  }

  function markAssisted(s) {
    s.cleanInkEligible = false;
    s.pureNewsprintEligible = false;
    const f = getFlag(s.puzzleInstanceId);
    f.everAssisted = true;
    f.updatedAt = nowFn();
  }

  // A comparison belongs on the proof even when it needs no correction.
  function compareEntry(s, i, sol) {
    s.boxEvents[BC[i]] = 2;
    return (ui.proofreadErrors[i] = Number(s.grid[i] !== sol[i]));
  }

  function syncAutoCheckErrors(s = getActiveSlot(), si = save.activeSlotIndex, { clearWhenOff = false } = {}) {
    const rules = getActiveRules(s);
    if (!rules.autoCheck || rules.pureNewsprint) {
      if (clearWhenOff) {
        ui.proofreadErrors.fill(0);
        if (ui.consultDock?.kind === 'PROOFREAD_ERRORS') clearConsult();
      }
      return false;
    }
    ui.proofreadErrors.fill(0);
    if (!s || s.solved) return false;
    const rt = ensureRt(si);
    if (!rt) return false;
    let hasDigit = false;
    for (let i = 0; i < N; i++) if (!rt.givens[i] && (s.grid[i] | 0)) { hasDigit = true; break; }
    if (!hasDigit) return false;
    const sol = readSol(si, 'auto_check');
    markAssisted(s);
    s.autoCheckUsed = true;
    for (let i = 0; i < N; i++) if (!rt.givens[i] && s.grid[i]) compareEntry(s, i, sol);
    return true;
  }

  function capturePre(s) {
    const rules = getActiveRules(s), isPure = rules.pureNewsprint, isRel = isSlotRelaxed(s);
    const cf = visConflicts(s.grid, s.mode), hCnt = isVeinMode(s.mode) ? TH : CH;
    const preC = new Uint8Array(TH);
    for (let h = 0; h < hCnt; h++) if (isHouseVisiblyComplete(s.grid, h, cf.cells)) preC[h] = 1;
    const pad = computeDigitPadState(s.grid, cf.cells, isPure), preR = new Uint8Array(10);
    for (let d = 1; d <= 9; d++) preR[d] = pad[d - 1].retired ? 1 : 0;
    let emp = 0;
    for (let i = 0; i < N; i++) if (!s.grid[i]) emp++;
    return { preC, preR, preD: computeDominoFlowActive(emp, cf.count, isPure, isRel) };
  }

  function evalPost(s, pre, allowSweeps = true) {
    const now = nowFn(), events = [], cf = visConflicts(s.grid, s.mode), hCnt = isVeinMode(s.mode) ? TH : CH;
    const rules = getActiveRules(s), isPure = rules.pureNewsprint, isRel = isSlotRelaxed(s);
    let emp = 0;
    for (let i = 0; i < N; i++) if (!s.grid[i]) emp++;
    if (allowSweeps && !isPure) {
      for (let h = 0; h < hCnt; h++) {
        if (!pre.preC[h] && isHouseVisiblyComplete(s.grid, h, cf.cells) && now - sweepLast[h] >= GAME_LIMITS.houseSweepCooldownMs) {
          sweepLast[h] = now;
          events.push({ type: h === VH ? 'vein_sweep' : 'house_sweep', houseIndex: h, houseId: HOUSES[h].id, label: HOUSES[h].label, timestampMs: now });
        }
      }
    }
    const pad = computeDigitPadState(s.grid, cf.cells, isPure);
    if (allowSweeps && !isPure) {
      for (let d = 1; d <= 9; d++) if (!pre.preR[d] && pad[d - 1].retired) events.push({ type: 'digit_retire', digit: d, timestampMs: now });
    }
    const postD = computeDominoFlowActive(emp, cf.count, isPure, isRel);
    if (!isPure && !isRel && pre.preD !== postD) {
      events.push({ type: postD ? 'domino_flow_enter' : 'domino_flow_exit', emptyCells: emp, timestampMs: now });
    }
    let completion = null;
    if (emp === 0) {
      if (cf.count === 0) {
        completion = finalizeCompletion(s);
        events.push({ type: 'victory', timestampMs: now });
      } else {
        const cIds = [];
        for (let i = 0; i < N; i++) if (cf.cells[i]) cIds.push(i);
        const n = cf.count, noun = n === 1 ? 'clash remains' : 'clashes remain';
        ui.activeHint = null;
        cancelPendingAction(DESK_PENDING_KINDS);
        ui.consultDock = {
          kind: 'BOARD_FULL_CONFLICT', conflictCount: n, conflictCells: cIds, firstClashCell: cIds[0],
          message: `All 81 squares filled — ${n} visible ${noun}.`,
          actions: ['jump_to_clash', 'proofread_board'],
          srPolite: `All 81 squares filled. ${n} visible ${noun}.`,
        };
        events.push({ type: 'board_full_conflict', conflictCount: n, firstClashCell: cIds[0], timestampMs: now });
      }
    } else if (ui.consultDock?.kind === 'BOARD_FULL_CONFLICT') {
      ui.consultDock = { ...IDLE_DOCK };
    }
    ui.lastEvents = events;
    return { events, completion, conflicts: cf, emptyCells: emp, digitPad: pad };
  }

  function clearConsult() {
    ui.activeHint = null;
    cancelPendingAction(DESK_PENDING_KINDS);
    if (['HINT_A', 'HINT_B', 'PROOFREAD_CLEAN', 'PROOFREAD_ERRORS'].includes(ui.consultDock?.kind)) {
      ui.consultDock = { ...IDLE_DOCK };
    }
  }

  function setPending(confirmation, action, args) {
    ui.pendingConfirmation = confirmation;
    ui.pendingActionPayload = { action, args };
    return { ok: false, needsConfirmation: true, confirmation };
  }

  function resetUi(clearErr = true) {
    ui.paused = false; ui.drawerAutoPaused = false;
    ui.pendingConfirmation = null; ui.pendingActionPayload = null;
    ui.consultDock = { ...IDLE_DOCK }; ui.activeHint = null;
    if (clearErr) ui.proofreadErrors.fill(0);
    ui.lastEvents = [];
    sweepLast.fill(-Infinity);
  }

  function jumpToFirstClash() {
    const s = getActiveSlot();
    if (!s) return { ok: false, reason: 'inactive' };
    const givens = ensureRt(save.activeSlotIndex)?.givens || null;
    const cf = visConflicts(s.grid, s.mode);
    const pick = (cell, kind) => { ui.selectedCell = cell; ui.selectionSource = 'user'; return { ok: true, cell, kind }; };
    const group = ui.activeHint?.hint;
    if (group?.stage0Kind === 'contradiction_duplicate') {
      for (const i of group.cells) if (cf.cells[i] && !givens?.[i] && s.grid[i] === group.digit) return pick(i, 'duplicate');
    }
    let fb = -1;
    for (let i = 0; i < N; i++) if (cf.cells[i]) {
      if (!givens || !(givens[i] | 0)) return pick(i, 'duplicate');
      if (fb < 0) fb = i;
    }
    if (fb >= 0) return pick(fb, 'duplicate');
    const ah = ui.activeHint?.hint;
    if (ah?.isContradiction && ah.cells?.length) return pick(ah.cells[0], ah.stage0Kind || 'contradiction');
    const ct = detectObservableContradictions(s.grid, s.mode, s.hintEliminatedMask);
    if (ct?.cells?.length) return pick(ct.cells[0], ct.stage0Kind || 'contradiction');
    return { ok: false, reason: 'no_clashes' };
  }

  function syncLiveStreaks() {
    for (const ledger of Object.values(save.ledgers)) syncStreak(ledger, todayKey());
  }

  function syncRig() {
    const p = save.prefs;
    updateRigContext({ theme: p.theme, pureNewsprint: getActiveRules().pureNewsprint, highContrast: p.highContrast, largePrint: p.largePrint, motionPref: p.motionPref });
  }

  function flushWallClockTimer() {
    const s = getActiveSlot();
    if (!ui.timerRunning) return;
    const now = nowFn(), delta = Math.max(0, Math.floor(now - ui.timerAnchorMs));
    ui.timerAnchorMs = now;
    if (s && !s.solved && s.firstMoveArmed && !isSlotRelaxed(s) && !ui.paused && !ui.drawerAutoPaused) {
      s.elapsedMs += delta; s.updatedAt = now;
    }
  }

  function startTimer() {
    const s = getActiveSlot();
    if (!s || ui.screen !== 'desk' || s.solved || !s.firstMoveArmed || isSlotRelaxed(s) || ui.paused || ui.drawerAutoPaused) {
      ui.timerRunning = false; return;
    }
    if (!ui.timerRunning) { ui.timerRunning = true; ui.timerAnchorMs = nowFn(); }
  }

  const stopTimer = () => { flushWallClockTimer(); ui.timerRunning = false; };
  const armOrFlush = (s) => { if (!s.firstMoveArmed) { s.firstMoveArmed = true; startTimer(); } else flushWallClockTimer(); };

  // Only the actual winning tab holds this object. Neither a saved seal nor
  // a mounted solved scene can reconstruct it. Draft provenance survives reload.
  const earned = new WeakMap();
  function getEarnedTime() {
    const slot = getActiveSlot(), result = earned.get(slot);
    if (!result || ui.screen !== 'solved' || !slot.solved || slot.restarted || slot.practiceReplay) return;
    if (result.dateKey) {
      const lock = save.ledgers[result.mode].dailyFirstFinishLock[result.dateKey + '|' + result.tier];
      if (lock?.completedAt !== result.completedAt || lock.elapsedMs !== result.elapsedMs) return;
    }
    return result;
  }

  function recordInput(slot) {
    if (slot && options.testInput?.()) getFlag(slot.puzzleInstanceId).testInput = true;
  }

  let pendingFinish;
  function persistNow() {
    if (pendingFinish) return { saved: false, reason: 'finishing' };
    if (!getActiveSlot()?.solved) recordInput(getActiveSlot());
    flushWallClockTimer();
    const res = saveManager.saveNow(save, { referenceDateKey: todayKey() });
    // A failed conflict resolution must not replace the live document.
    if (res?.saved) save = res.doc;
    return res;
  }

  function hasDraft(si, progress) {
    const s = save.slots[si];
    if (!s || s.solved) return false;
    const p = progress || countProg(s, ensureRt(si)?.givens);
    return Boolean(s.firstMoveArmed || s.elapsedMs || s.moveCount || s.undoStack.length || s.redoStack.length ||
      p.placedCount || p.notesCount || s.hintsUsed || s.nudgesUsed || s.proofreadCount || s.autoCheckUsed);
  }

  function markAbandoned(si) {
    if (!hasDraft(si)) return;
    const s = save.slots[si];
    const f = getFlag(s.puzzleInstanceId);
    f.everRestarted = true;
    if (!s.cleanInkEligible || s.hintsUsed || s.nudgesUsed || s.proofreadCount) f.everAssisted = true;
    f.updatedAt = nowFn();
  }

  function makeFreshSlot({ puzzleInstanceId, seedIdx, transformSeed: xSeed, mode, tier, dateKey, isIntroSeed }) {
    const mat = materializePuzzle({ mode, tier, seedIdx, transformSeed: xSeed, isIntroSeed });
    const slot = {
      puzzleInstanceId, seedIdx, transformSeed: xSeed >>> 0, mode: normalizeMode(mode), tier: normalizeTier(tier),
      dateKey: dateKey || null, isIntroSeed: Boolean(isIntroSeed), playerIssue: !options.testInput?.(),
    };
    initializeAttempt(slot, mat.givens);
    return { slot, runtime: { puzzleInstanceId, givens: mat.givens, solution: mat.solution } };
  }

  function initializeAttempt(slot, givens) {
    const f = save.attemptFlags[slot.puzzleInstanceId], rules = defaultRules();
    const everR = Boolean(f?.everRestarted), clean = !everR && !f?.everAssisted;
    Object.assign(slot, {
      grid: Array.from(givens), manualNotes: z81(), hintEliminatedMask: z81(), smudges: z81(),
      undoStack: [], redoStack: [], lastCleanBoardSnapshot: null,
      elapsedMs: 0, firstMoveArmed: false, cleanInkEligible: clean,
      pureNewsprintEligible: rules.pureNewsprint && clean,
      relaxedTouched: rules.relaxed, restarted: everR, rules, autoCheckUsed: false,
      hintsUsed: 0, nudgesUsed: 0, proofreadCount: 0, boxEvents: new Array(9).fill(0),
      solved: false, practiceReplay: false, newlyUnlockedClippingId: null, moveCount: 0, updatedAt: nowFn(),
    });
    slot.lastCleanBoardSnapshot = encodeCleanSnapshot(slot);
  }

  function buildOverwriteConf(si, req) {
    const ex = save.slots[si], prog = countProg(ex, ensureRt(si)?.givens), today = todayKey();
    const stale = Boolean(ex.dateKey && isStaleDateKey(ex.dateKey, today));
    const exT = TIER_DISP[ex.tier] || ex.tier, reqT = TIER_DISP[req.tier] || req.tier;
    const modeName = s => s.mode === 'vein' ? 'Thermal Vein' : 'Classic';
    let message, keepLabel, confirmLabel;
    if (stale) {
      const oS = formatDateShort(ex.dateKey), nS = formatDateShort(req.dateKey || today);
      message = `Start ${nS} ${modeName(req)} ${reqT} and replace your unfinished ${oS} ${exT} draft (${prog.filledCount}/81)?`;
      keepLabel = `Keep ${oS}`; confirmLabel = `Start ${nS}`;
    } else if (si === SLOT_CLASSIC_DAILY || si === SLOT_VEIN_DAILY) {
      message = `Replace today's unfinished ${modeName(ex)} ${exT} draft (${prog.filledCount}/81) with Today's ${reqT}?`;
      keepLabel = `Keep ${exT}`; confirmLabel = `Start ${reqT}`;
    } else {
      const exN = ex.isIntroSeed ? 'Alpha Fault Primer' : `Free ${modeName(ex)} ${exT}`;
      const tgN = req.kind === 'intro' ? 'Alpha Fault Primer' : `Free ${modeName(req)} ${reqT}`;
      message = `Replace unfinished ${exN} draft (${prog.filledCount}/81) with ${tgN}?`;
      keepLabel = `Keep ${exN}`; confirmLabel = `Start ${tgN}`;
    }
    return {
      kind: 'overwrite_slot', targetSlotIndex: si,
      existing: {
        puzzleInstanceId: ex.puzzleInstanceId, mode: ex.mode, tier: ex.tier, dateKey: ex.dateKey,
        isIntroSeed: ex.isIntroSeed, filledCount: prog.filledCount, placedCount: prog.placedCount,
        notesCount: prog.notesCount, isStaleDate: stale,
      },
      requested: { ...req }, message: message + ' Replacing clears its time and history. Returning counts as a restart.', keepLabel, confirmLabel,
    };
  }

  function mountSlot(si, fresh, opts = {}) {
    stopTimer();
    if (save.slots[si] && save.slots[si].puzzleInstanceId !== fresh.slot.puzzleInstanceId) markAbandoned(si);
    save.slots[si] = fresh.slot;
    rtCache[si] = fresh.runtime;
    save.activeSlotIndex = si;
    if (opts.pruneFreeFlags) pruneSupersededFreeFlags();
    ui.screen = opts.screen || 'desk';
    resetUi();
    if (fresh.slot.isIntroSeed) { ui.selectedCell = M_ALPHA_CENTER_CELL; ui.selectionSource = 'auto'; }
    syncRig();
    startTimer();
    persistNow();
    return { ok: true, slotIndex: si, slot: fresh.slot };
  }

  function openDaily({ mode = 'classic', tier = null, dateKey = null, confirmed = false } = {}) {
    const m = normalizeMode(mode), dk = dateKey || todayKey(), t = tier ? normalizeTier(tier) : getFeaturedTierForDate(dk);
    const si = m === 'vein' ? SLOT_VEIN_DAILY : SLOT_CLASSIC_DAILY;
    const ed = resolveDailyEdition(dk, m, t, getSeedCount(m, t));
    if (save.slots[si]?.puzzleInstanceId === ed.puzzleInstanceId) return switchToSlot(si);
    if (!confirmed && hasDraft(si)) {
      return setPending(buildOverwriteConf(si, { kind: 'daily', mode: m, tier: t, dateKey: dk, puzzleInstanceId: ed.puzzleInstanceId }), 'openDaily', { mode: m, tier: t, dateKey: dk });
    }
    return mountSlot(si, makeFreshSlot({ puzzleInstanceId: ed.puzzleInstanceId, seedIdx: ed.seedIdx, transformSeed: ed.transformSeed, mode: m, tier: t, dateKey: dk, isIntroSeed: false }));
  }

  function openFreeIssue({ mode = 'classic', tier = 'easy', confirmed = false, issueId = null } = {}) {
    const m = normalizeMode(mode), t = normalizeTier(tier), si = SLOT_FREE_OR_INTRO;
    if (!confirmed && hasDraft(si)) {
      return setPending(buildOverwriteConf(si, { kind: 'free', mode: m, tier: t, dateKey: null }), 'openFreeIssue', { mode: m, tier: t, issueId });
    }
    const bk = `${m}_${t}`, cnt = issueId !== null ? Number(issueId) : ((save.freeIssueCounters[bk] || 0) + 1);
    save.freeIssueCounters[bk] = Math.max(save.freeIssueCounters[bk] || 0, cnt);
    const seedIdx = drawFromFreeShuffleBag(save.freeShuffleBags, m, t, getSeedCount(m, t), cnt);
    return mountSlot(si, makeFreshSlot({
      puzzleInstanceId: makeFreeInstanceId(m, t, cnt), seedIdx, transformSeed: getFreeTransformSeed(m, t, cnt),
      mode: m, tier: t, dateKey: null, isIntroSeed: false,
    }), { pruneFreeFlags: true });
  }

  function openIntroAlpha({ confirmed = false } = {}) {
    const si = SLOT_FREE_OR_INTRO;
    if (save.slots[si]?.puzzleInstanceId === INTRO_ALPHA_SEED_ID) return switchToSlot(si);
    if (!confirmed && hasDraft(si)) {
      return setPending(buildOverwriteConf(si, { kind: 'intro', mode: 'vein', tier: 'easy', dateKey: null, puzzleInstanceId: INTRO_ALPHA_SEED_ID }), 'openIntroAlpha', {});
    }
    return mountSlot(si, makeFreshSlot({
      puzzleInstanceId: INTRO_ALPHA_SEED_ID, seedIdx: 512, transformSeed: 0, mode: 'vein', tier: 'easy', dateKey: null, isIntroSeed: true,
    })); // Retain the last Free attempt's flags until the next Free issue.
  }

  function switchToSlot(si) {
    if (![0, 1, 2].includes(si) || !save.slots[si]) return { ok: false, reason: 'empty_slot' };
    stopTimer();
    save.activeSlotIndex = si;
    ensureRt(si);
    ui.screen = save.slots[si].solved ? 'solved' : 'desk';
    resetUi(false);
    syncRig();
    syncAutoCheckErrors(save.slots[si], si, { clearWhenOff: true });
    startTimer();
    persistNow();
    return { ok: true, slotIndex: si, slot: save.slots[si] };
  }

  function restartIssue({ confirmed = true } = {}) {
    const s = getActiveSlot();
    if (!s) return { ok: false, reason: 'no_active_slot' };
    if (!confirmed) {
      return setPending({
        kind: 'restart_issue', puzzleInstanceId: s.puzzleInstanceId,
        message: 'Restart this issue from the beginning? Restarted editions forfeit Clean Ink, Pure Newsprint, and Best Time records.',
        keepLabel: 'Keep Current', confirmLabel: 'Restart Issue',
      }, 'restartIssue', {});
    }
    stopTimer();
    const rt = ensureRt(save.activeSlotIndex), f = getFlag(s.puzzleInstanceId);
    f.everRestarted = true;
    if (!s.cleanInkEligible || s.hintsUsed || s.nudgesUsed || s.proofreadCount) f.everAssisted = true;
    f.updatedAt = nowFn();

    earned.delete(s);
    initializeAttempt(s, rt.givens);

    ui.screen = 'desk';
    resetUi();
    syncRig();
    startTimer();
    persistNow();
    return { ok: true, slot: s, attemptFlag: { ...f } };
  }

  const pendingHandlers = { openDaily, openFreeIssue, openIntroAlpha, restartIssue, requestHint, proofreadBoard, rewindToLastClean };

  function confirmPendingAction() {
    const pl = ui.pendingActionPayload;
    ui.pendingConfirmation = null; ui.pendingActionPayload = null;
    if (!pl) return { ok: false, reason: 'no_pending' };
    const fn = pendingHandlers[pl.action];
    return fn ? fn({ ...pl.args, confirmed: true }) : { ok: false, reason: 'unknown_pending' };
  }

  function cancelPendingAction(kinds = null) {
    const cur = ui.pendingConfirmation;
    if (!cur) return { ok: true, cancelled: false };
    if (kinds !== null && kinds !== undefined) {
      const hit = Array.isArray(kinds) ? kinds.includes(cur.kind) : cur.kind === kinds;
      if (!hit) return { ok: true, cancelled: false };
    }
    ui.pendingConfirmation = null; ui.pendingActionPayload = null;
    return { ok: true, cancelled: true };
  }

  function clearElimMask(s) {
    const ch = [];
    for (let i = 0; i < N; i++) if (s.hintEliminatedMask[i]) { ch.push({ cell: i, prev: s.hintEliminatedMask[i], next: 0 }); s.hintEliminatedMask[i] = 0; }
    return ch;
  }

  function pushUndo(s, frame) {
    s.undoStack.push(frame);
    if (s.undoStack.length > GAME_LIMITS.undoStackLimit) s.undoStack.splice(0, s.undoStack.length - GAME_LIMITS.undoStackLimit);
    s.redoStack = [];
  }

  function finalizeCompletion(s, direct = false) {
    stopTimer();
    const now = nowFn();
    recordInput(s);
    s.solved = true; s.updatedAt = now;
    ui.screen = 'solved'; ui.consultDock = { ...IDLE_DOCK }; ui.activeHint = null; ui.proofreadErrors.fill(0);
    cancelPendingAction();

    function commit() {
      if (getActiveSlot() !== s || !s.solved) return null;
      let receipt;
      const result = saveManager.saveNow(save, { referenceDateKey: todayKey(), finish(doc) {
        save = doc;
        return receipt = award(s, now, !direct);
      } });
      if (!result.saved) earned.delete(s);
      return receipt || award(s, now); // unavailable or read-only storage
    }
    // Stop time and lock edits synchronously. Publish only after the last
    // shared claim has committed. A remote clear invalidates the queued slot.
    if (!direct && !saveManager.getStatus().saveReadOnly) {
      try {
        const locks = options.locks || globalThis.window?.navigator?.locks;
        if (locks) {
          pendingFinish = s;
          let started = false;
          const finish = () => {
            started = true;
            pendingFinish = null;
            return commit();
          };
          return locks.request('hsg-sudoku:finish', finish).catch(error => {
            if (started) throw error;
            return finish();
          });
        }
      } catch { pendingFinish = null; } // locked-down origin
    }
    return commit();
  }

  function award(s, now, verified = false) {
    const rules = getActiveRules(s);
    const f = getFlag(s.puzzleInstanceId);
    const everR = Boolean(f.everRestarted || s.restarted);
    const everA = Boolean(f.everAssisted || !s.cleanInkEligible || s.hintsUsed || s.nudgesUsed || s.proofreadCount || s.autoCheckUsed);
    const cleanInk = Boolean(s.cleanInkEligible && !everR && !everA);
    const pureNewsprint = Boolean(s.pureNewsprintEligible && rules.pureNewsprint && cleanInk);
    const relaxed = Boolean(s.relaxedTouched || rules.relaxed), isDaily = s.dateKey !== null && !s.isIntroSeed;

    const ledger = s.mode === 'vein' ? save.ledgers.vein : save.ledgers.classic;
    const totBefore = save.ledgers.classic.totalSolves + save.ledgers.vein.totalSolves;
    const veinBefore = save.ledgers.vein.veinSolves;
    const lockKey = isDaily ? `${s.dateKey}|${s.tier}` : null;
    const repeatFree = !isDaily && !s.isIntroSeed && !claimFree(save, s.puzzleInstanceId);
    const practiceReplay = Boolean((lockKey && (ledger.dailyFirstFinishLock[lockKey] || ledger.dailyCompleted[s.dateKey]?.[s.tier])) ||
      repeatFree || f.everSolved || save.clippings.claimedInstanceIds.includes(s.puzzleInstanceId));
    s.cleanInkEligible = cleanInk;
    s.pureNewsprintEligible = pureNewsprint;
    s.restarted = everR; s.relaxedTouched = relaxed;

    if (!practiceReplay) {
      ledger.totalSolves += 1;
      if (s.mode === 'vein') ledger.veinSolves = ledger.totalSolves;
      (ledger.solvedTiers ||= { easy: false, medium: false, hard: false, expert: false })[s.tier] = true;
      if (cleanInk) ledger.cleanInkSolves += 1;
      if (pureNewsprint) ledger.pureNewsprintSolves += 1;
      if (cleanInk && !relaxed && !everR && !s.isIntroSeed && s.elapsedMs > 0) {
        if (verified && s.playerIssue && !f.testInput && Number.isInteger(s.elapsedMs)
            && s.elapsedMs >= 1000 && s.elapsedMs <= 86400000) {
          earned.set(s, Object.freeze({ mode:s.mode, tier:s.tier, dateKey:s.dateKey,
            elapsedMs:s.elapsedMs, pureNewsprint, completedAt:now }));
        }
        const pb = ledger.bestTimesMs[s.tier];
        if (pb === null || s.elapsedMs < pb) ledger.bestTimesMs[s.tier] = s.elapsedMs;
      }
      if (isDaily) {
        const rec = {
          completedAt: now, elapsedMs: relaxed ? null : s.elapsedMs, cleanInk, pureNewsprint, relaxed,
          restarted: everR, hintsUsed: s.hintsUsed, nudgesUsed: s.nudgesUsed, proofreadCount: s.proofreadCount,
          autoCheckUsed: Boolean(s.autoCheckUsed),
        };
        ledger.dailyFirstFinishLock[lockKey] = rec;
        (ledger.dailyCompleted[s.dateKey] ||= {})[s.tier] = rec;
      }
    }
    f.everSolved = true; f.updatedAt = now;
    syncLiveStreaks();

    let clip = null;
    if (!practiceReplay && !f.clippingClaimed) {
      clip = pickNextClippingId(save.clippings.unlocked, { mode: s.mode, totalSolvesBefore: totBefore, veinSolvesBefore: veinBefore });
      f.clippingClaimed = true; f.updatedAt = now;
      if (clip !== null) {
        save.clippings.unlocked.push(clip); save.clippings.unlocked.sort((a, b) => a - b);
        if (!save.clippings.claimedInstanceIds.includes(s.puzzleInstanceId) && save.clippings.claimedInstanceIds.length < 28) {
          save.clippings.claimedInstanceIds.push(s.puzzleInstanceId);
        }
      }
    }
    s.practiceReplay = practiceReplay; s.newlyUnlockedClippingId = clip;

    return receiptFor(s);
  }

  // The offline receipt is reproducible from a settled slot. The public
  // score capability remains private to the original winning attempt.
  function receiptFor(s) {
    const { practiceReplay, restarted: everR, cleanInkEligible: cleanInk,
      pureNewsprintEligible: pureNewsprint, relaxedTouched: relaxed, newlyUnlockedClippingId: clip } = s;
    const badges = [];
    if (practiceReplay) badges.push('Practice Replay');
    if (everR) badges.push('Restarted Edition');
    if (relaxed) badges.push('Relaxed Edition');
    if (cleanInk) badges.push('Clean Ink');
    if (pureNewsprint) badges.push('Pure Newsprint');

    return Object.freeze({
      puzzleInstanceId: s.puzzleInstanceId, mode: s.mode, tier: s.tier, dateKey: s.dateKey,
      elapsedMs: relaxed ? null : s.elapsedMs, cleanInk, pureNewsprint, relaxed, restarted: everR, practiceReplay,
      hintsUsed: s.hintsUsed, nudgesUsed: s.nudgesUsed, proofreadCount: s.proofreadCount, autoCheckUsed: Boolean(s.autoCheckUsed), badges: Object.freeze(badges),
      newlyUnlockedClipping: clip, newlyUnlockedClippingId: clip, boxEvents: Object.freeze(s.boxEvents.slice()),
    });
  }

  function placeDigit(cell, digit) {
    const s = getActiveSlot();
    if (!s || s.solved) return { ok: false, reason: 'inactive' };
    if (cell < 0 || cell >= N || digit < 1 || digit > 9) return { ok: false, reason: 'invalid_arg' };
    if (ensureRt(save.activeSlotIndex).givens[cell]) return { ok: false, refused: 'given' };
    const prev = s.grid[cell] | 0;
    if (prev === digit) return { ok: true, noop: true };

    armOrFlush(s);
    const pre = capturePre(s);
    s.grid[cell] = digit;
    const eCh = prev ? clearElimMask(s) : null;
    s.moveCount += 1; s.updatedAt = nowFn();
    const fr = { k: 'd', c: cell, p: prev, n: digit };
    if (eCh?.length) fr.e = eCh;
    pushUndo(s, fr);

    clearConsult();
    ui.proofreadErrors[cell] = 0;
    const rules = getActiveRules(s);
    if (rules.autoCheck && !rules.pureNewsprint) {
      const sol = readSol(save.activeSlotIndex, 'auto_check');
      markAssisted(s);
      s.autoCheckUsed = true;
      compareEntry(s, cell, sol);
    }
    refreshClean(s);
    const post = evalPost(s, pre, true);
    if (!post.completion) persistNow();
    return { ok: true, cell, prev, next: digit, completion: post.completion, conflicts: post.conflicts.count, events: post.events, consultDock: ui.consultDock };
  }

  function toggleNote(cell, digit) {
    const s = getActiveSlot();
    if (!s || s.solved) return { ok: false, reason: 'inactive' };
    if (cell < 0 || cell >= N || digit < 1 || digit > 9) return { ok: false, reason: 'invalid_arg' };
    if (ensureRt(save.activeSlotIndex).givens[cell]) return { ok: false, refused: 'given' };
    if (s.grid[cell]) {
      return { ok: false, reason: 'occupied_player_cell', message: `Row ${RC[cell] + 1} Col ${CC[cell] + 1} holds ${s.grid[cell]} — Erase before adding notes.` };
    }
    const bit = B[digit];
    if (!getActiveRules(s).pureNewsprint && !(derivedValidMask(s.grid, cell, s.mode) & bit)) {
      const ps = isVeinMode(s.mode) ? PEERS_VEIN[cell] : PEERS_CLASSIC[cell];
      const blockingPeers = [], hLab = new Set();
      for (let i = 0; i < ps.length; i++) {
        const p = ps[i];
        if ((s.grid[p] | 0) !== digit) continue;
        blockingPeers.push(p);
        if (RC[p] === RC[cell]) hLab.add(`Row ${RC[cell] + 1}`);
        if (CC[p] === CC[cell]) hLab.add(`Col ${CC[cell] + 1}`);
        if (BC[p] === BC[cell]) hLab.add(`Box ${BC[cell] + 1}`);
        if (isVeinMode(s.mode) && IS_VEIN_CELL[cell] && IS_VEIN_CELL[p]) hLab.add(HOUSES[VH].label);
      }
      const blockingHouses = Array.from(hLab);
      return { ok: false, reason: 'peer_blocked', cell, digit, blockingPeers, blockingHouses, pulseMs: 220, message: `Blocked by ${digit} in ${blockingHouses.join(' / ')}` };
    }
    armOrFlush(s);
    const prev = s.manualNotes[cell] & M, next = prev ^ bit;
    s.manualNotes[cell] = next; s.moveCount += 1; s.updatedAt = nowFn();
    save.prefs.notesToggledEver = true;
    clearConsult();
    pushUndo(s, { k: 'n', c: cell, p: prev, n: next });
    refreshClean(s);
    persistNow();
    return { ok: true, cell, digit, prev, next };
  }

  function eraseCell(cell) {
    const s = getActiveSlot();
    if (!s || s.solved) return { ok: false, reason: 'inactive' };
    if (cell < 0 || cell >= N) return { ok: false, reason: 'invalid_arg' };
    if (ensureRt(save.activeSlotIndex).givens[cell]) return { ok: false, refused: 'given' };
    flushWallClockTimer();
    const prevVal = s.grid[cell] | 0;
    if (prevVal) {
      const pre = capturePre(s), prevSm = s.smudges[cell] | 0;
      s.grid[cell] = 0; s.smudges[cell] = 1;
      clearConsult();
      ui.proofreadErrors[cell] = 0;
      const eCh = clearElimMask(s);
      s.boxEvents[BC[cell]] = Math.max(s.boxEvents[BC[cell]], 1);
      s.moveCount += 1; s.updatedAt = nowFn();
      const fr = { k: 'e', c: cell, p: prevVal, ps: prevSm };
      if (eCh.length) fr.e = eCh;
      pushUndo(s, fr);
      refreshClean(s);
      const post = evalPost(s, pre, false);
      persistNow();
      return { ok: true, cleared: 'digit', cell, prev: prevVal, resurfacedNotes: getVisibleNotes(cell), events: post.events };
    }
    const prevN = s.manualNotes[cell] & M;
    if (prevN) {
      s.manualNotes[cell] = 0; s.moveCount += 1; s.updatedAt = nowFn();
      clearConsult();
      pushUndo(s, { k: 'n', c: cell, p: prevN, n: 0 });
      refreshClean(s);
      persistNow();
      return { ok: true, cleared: 'notes', cell, prev: prevN };
    }
    return { ok: true, noop: true };
  }

  // The player asks first. Keep the original pending keys for focus, Escape
  // and cancellation on a board change, regardless of which seals are at stake.
  function offerHelp(s, check, stale = false) {
    const pure = s.pureNewsprintEligible && getActiveRules(s).pureNewsprint;
    const cost = isSlotRelaxed(s) ? '' : ' No timed best or ranking.';
    const message = check
      ? (pure ? 'Editorial Proofread compares against the solution key and forfeits Clean Ink & Pure Newsprint seals.'
        : 'Check against the key? Even a correct sheet loses Clean Ink.')
      : (pure ? (stale ? 'Inspect stale notes? This waives Pure Newsprint & Clean Ink.'
        : 'Use a Smart Hint? This waives your Pure Newsprint & Clean Ink honor seals for this edition.')
        : 'Use a Smart Hint? A nudge costs Clean Ink. Visible clashes are free.');
    return setPending({
      kind: check ? 'proofread_pure_newsprint' : 'hint_pure_newsprint',
      message: message + cost, keepLabel: pure && !check ? 'Keep Pure' : 'Keep Solving',
      confirmLabel: check ? 'Check Board Now' : stale ? 'Inspect Squares' : 'Show Hint',
      cancelLabel: 'Keep Solving',
    }, check ? 'proofreadBoard' : 'requestHint', {});
  }

  function requestHint({ confirmed = false, preview = false } = {}) {
    const s = getActiveSlot();
    if (!s || s.solved) return { ok: false, reason: 'inactive' };
    flushWallClockTimer();
    const isPure = getActiveRules(s).pureNewsprint;
    const hint = getSmartHint({
      grid: s.grid, manualNotes: s.manualNotes, hintEliminatedMask: s.hintEliminatedMask,
      mode: s.mode, pureNewsprint: isPure, isIntroSeed: Boolean(s.isIntroSeed),
    });
    const isPureStale = hint.kind === 'stage0' && hint.stage0Kind === 'stale_notes' && isPure;
    if (hint.kind === 'stage0' && !isPureStale) {
      cancelPendingAction(DESK_PENDING_KINDS);
      ui.activeHint = { slot: s, revision: hintRevision(s), stage: 0, hint, countedExplain: false };
      ui.consultDock = { kind: 'HINT_A', stage: 0, hint, suggestProofread: hint.stage0Kind === 'no_logical_step' };
      return { ok: true, stage: 0, cleanInkSafe: true, hint };
    }
    if (!confirmed && s.cleanInkEligible && (preview || (isPure && s.pureNewsprintEligible))) {
      return offerHelp(s, false, isPureStale);
    }
    cancelPendingAction(DESK_PENDING_KINDS);
    if (!s.firstMoveArmed) { s.firstMoveArmed = true; startTimer(); }
    markAssisted(s);
    s.nudgesUsed += 1; s.updatedAt = nowFn();
    if (isPureStale) {
      for (const c of (hint.cells || [])) if (c >= 0 && c < N) s.boxEvents[BC[c]] = 2;
      const out = { ...hint, cleanInkSafe: false };
      ui.activeHint = { slot: s, revision: hintRevision(s), stage: 0, hint: out, countedExplain: false };
      ui.consultDock = { kind: 'HINT_A', stage: 0, hint: out, suggestProofread: false };
      persistNow();
      return { ok: true, stage: 0, cleanInkSafe: false, hint: out };
    }
    markNudgeBox(s, hint);
    ui.activeHint = { slot: s, revision: hintRevision(s), stage: 1, hint, countedExplain: false };
    ui.consultDock = { kind: 'HINT_A', stage: 1, hint };
    persistNow();
    return { ok: true, stage: 1, cleanInkSafe: false, hint };
  }

  const hintRevision = s => JSON.stringify([s.puzzleInstanceId, s.moveCount, s.grid, s.manualNotes,
    s.hintEliminatedMask, getActiveRules(s).pureNewsprint]);

  function currentHint(s) {
    const step = ui.activeHint;
    if (step && step.slot === s && step.revision === hintRevision(s)) return true;
    if (step) clearConsult();
    return false;
  }

  function advanceHintToExplain() {
    const s = getActiveSlot();
    if (!s || s.solved || !currentHint(s) || ui.activeHint.stage < 1) return { ok: false, reason: 'no_nudge_active' };
    flushWallClockTimer();
    const { hint } = ui.activeHint;
    ui.activeHint.stage = 2;
    if (!ui.activeHint.countedExplain) { s.hintsUsed += 1; ui.activeHint.countedExplain = true; }
    markAssisted(s);
    for (const c of (hint.stage2?.targetCells || [])) s.boxEvents[BC[c]] = 2;
    s.updatedAt = nowFn();
    ui.consultDock = { kind: 'HINT_A', stage: 2, hint };
    persistNow();
    return { ok: true, stage: 2, hint };
  }

  function applyActiveHint() {
    const s = getActiveSlot();
    if (!s || s.solved || !currentHint(s)) return { ok: false, reason: 'no_active_hint' };
    const { hint } = ui.activeHint;
    if (hint.kind === 'stage0' && hint.stage0Kind !== 'stale_notes') return { ok: false, reason: 'not_applicable' };
    flushWallClockTimer();
    const isPure = getActiveRules(s).pureNewsprint;
    const pre = capturePre(s), prevBox = s.boxEvents.slice();
    const delta = applyHintStep({
      givens: ensureRt(save.activeSlotIndex).givens,
      grid: s.grid, manualNotes: s.manualNotes, hintEliminatedMask: s.hintEliminatedMask, hint, pureNewsprint: isPure,
    });
    if (!delta.applied) return { ok: false, reason: 'noop' };

    let addedUnseen = delta.noteChanges.some((ch) => ((ch.next & ~ch.prev) & M) !== 0);
    if (hint.stage0Kind === 'stale_notes' && addedUnseen) {
      for (const ch of delta.noteChanges) { ch.next = (ch.prev & ch.next) & M; s.manualNotes[ch.cell] = ch.next; }
      delta.noteChanges = delta.noteChanges.filter((ch) => ch.next !== ch.prev);
      addedUnseen = false;
      if (!delta.noteChanges.length) return { ok: false, reason: 'noop' };
    }
    const assisted = hint.stage0Kind === 'ok' || addedUnseen || (hint.stage0Kind === 'stale_notes' && Boolean(isPure));
    if (assisted) {
      markAssisted(s);
      if (!ui.activeHint.countedExplain) { s.hintsUsed += 1; ui.activeHint.countedExplain = true; }
      if (hint.stage0Kind === 'ok') {
        for (const ch of delta.gridChanges) { s.boxEvents[BC[ch.cell]] = 2; ui.proofreadErrors[ch.cell] = 0; }
        for (const ch of delta.elimMaskChanges) s.boxEvents[BC[ch.cell]] = 2;
        if (!s.firstMoveArmed && delta.gridChanges.length) { s.firstMoveArmed = true; startTimer(); }
      } else {
        for (const ch of delta.noteChanges) s.boxEvents[BC[ch.cell]] = 2;
      }
    }
    s.moveCount += 1; s.updatedAt = nowFn();
    pushUndo(s, { k: 'h', g: delta.gridChanges, n: delta.noteChanges, e: delta.elimMaskChanges, pb: prevBox, nb: s.boxEvents.slice() });
    ui.activeHint = null; cancelPendingAction(DESK_PENDING_KINDS); ui.consultDock = { ...IDLE_DOCK };
    refreshClean(s);
    syncAutoCheckErrors(s, save.activeSlotIndex);
    const post = evalPost(s, pre, delta.gridChanges.length > 0);
    if (!post.completion) persistNow();
    return { ok: true, delta, assisted, targetNotesWereEmpty: Boolean(delta.targetNotesWereEmpty), completion: post.completion, events: post.events };
  }

  function dismissConsultDock() { ui.activeHint = null; cancelPendingAction(DESK_PENDING_KINDS); ui.consultDock = { ...IDLE_DOCK }; return { ok: true }; }

  function countCleanDiff(s, dec) {
    if (!s || !dec) return 0;
    let diff = 0;
    for (let i = 0; i < N; i++) {
      if ((s.grid[i] | 0) !== (dec.grid[i] | 0) || (s.manualNotes[i] & M) !== (dec.manualNotes[i] & M)) diff++;
    }
    return s.moveCount > dec.moveCount ? Math.max(1, diff) : diff;
  }

  function proofreadBoard({ confirmed = false, preview = false } = {}) {
    const s = getActiveSlot();
    if (!s || s.solved) return { ok: false, reason: 'inactive' };
    if (!confirmed && s.cleanInkEligible && (preview || (getActiveRules(s).pureNewsprint && s.pureNewsprintEligible))) {
      return offerHelp(s, true);
    }
    cancelPendingAction(DESK_PENDING_KINDS);
    armOrFlush(s);
    const rt = ensureRt(save.activeSlotIndex), sol = readSol(save.activeSlotIndex, 'proofread');
    markAssisted(s);
    s.proofreadCount += 1; s.updatedAt = nowFn();
    ui.proofreadErrors.fill(0);
    const wrongCells = [];
    for (let i = 0; i < N; i++) if (!rt.givens[i] && s.grid[i] && compareEntry(s, i, sol)) wrongCells.push(i);
    const dec = decodeCleanSnapshot(s.lastCleanBoardSnapshot);
    const rewindDeltaMoves = countCleanDiff(s, dec);
    ui.activeHint = null;
    ui.consultDock = wrongCells.length ? { kind: 'PROOFREAD_ERRORS', wrongCells, rewindDeltaMoves } : { kind: 'PROOFREAD_CLEAN', wrongCells: [] };
    persistNow();
    return { ok: true, wrongCells, clean: wrongCells.length === 0, rewindDeltaMoves, consultDock: ui.consultDock };
  }

  function clearMarkedErrors() {
    const s = getActiveSlot();
    if (!s || s.solved) return { ok: false, reason: 'inactive' };
    const rt = ensureRt(save.activeSlotIndex);
    flushWallClockTimer();
    const gCh = [], sCh = [];
    for (let i = 0; i < N; i++) if (ui.proofreadErrors[i] === 1 && !rt.givens[i] && s.grid[i]) {
      gCh.push({ cell: i, prev: s.grid[i], next: 0 });
      if (s.smudges[i] !== 1) sCh.push({ cell: i, prev: s.smudges[i], next: 1 });
      s.grid[i] = 0; s.smudges[i] = 1; ui.proofreadErrors[i] = 0;
    }
    if (!gCh.length) {
      cancelPendingAction(DESK_PENDING_KINDS);
      if (ui.consultDock?.kind === 'PROOFREAD_ERRORS') ui.consultDock = { ...IDLE_DOCK };
      return { ok: false, reason: 'no_marked_errors' };
    }
    const eCh = clearElimMask(s);
    s.moveCount += 1; s.updatedAt = nowFn();
    pushUndo(s, { k: 'c', g: gCh, s: sCh, e: eCh });
    cancelPendingAction(DESK_PENDING_KINDS);
    ui.consultDock = { ...IDLE_DOCK };
    refreshClean(s);
    persistNow();
    return { ok: true, clearedCells: gCh.map((ch) => ch.cell) };
  }

  function rewindToLastClean({ confirmed = true } = {}) {
    const s = getActiveSlot();
    if (!s || s.solved) return { ok: false, reason: 'inactive' };
    const dec = decodeCleanSnapshot(s.lastCleanBoardSnapshot);
    if (!dec) return { ok: false, reason: 'no_clean_snapshot' };
    const movesDelta = countCleanDiff(s, dec);
    if (!confirmed) {
      return setPending({
        kind: 'rewind_clean', movesDelta,
        message: `Rewind ${movesDelta} move${movesDelta === 1 ? '' : 's'} back to your last error-free board state?`,
        keepLabel: 'Keep Solving', confirmLabel: 'Rewind to Last Clean',
      }, 'rewindToLastClean', {});
    }
    flushWallClockTimer();
    const pSnap = encodeCleanSnapshot(s), nSnap = s.lastCleanBoardSnapshot;
    restoreSnapshot(s, dec);
    restorePrint(s, ensureRt(save.activeSlotIndex).givens);
    s.updatedAt = nowFn();
    ui.proofreadErrors.fill(0); ui.activeHint = null; cancelPendingAction(DESK_PENDING_KINDS); ui.consultDock = { ...IDLE_DOCK };
    markAssisted(s);
    pushUndo(s, { k: 'w', p: pSnap, n: nSnap });
    persistNow();
    return { ok: true, movesDelta, restoredMoveCount: dec.moveCount };
  }

  function applyUndoFrame(s, fr, isRedo) {
    const k = fr.k;
    if (k === 'd' || k === 'e') {
      s.grid[fr.c] = isRedo ? (k === 'd' ? fr.n : 0) : fr.p;
      if (k === 'e') s.smudges[fr.c] = isRedo ? 1 : fr.ps;
      if (fr.e) applyList(s.hintEliminatedMask, fr.e, isRedo);
      ui.proofreadErrors[fr.c] = 0;
    } else if (k === 'n') {
      s.manualNotes[fr.c] = isRedo ? fr.n : fr.p;
    } else if (k === 'b') {
      for (const ch of fr.ch) s.manualNotes[ch.c] = isRedo ? ch.n : ch.p;
    } else if (k === 'h') {
      applyList(s.grid, fr.g, isRedo, ui.proofreadErrors);
      applyList(s.manualNotes, fr.n, isRedo);
      applyList(s.hintEliminatedMask, fr.e, isRedo);
      if (fr.nb && isRedo) s.boxEvents = s.boxEvents.map((v, i) => Math.max(v, fr.nb[i] || 0));
    } else if (k === 'c') {
      applyList(s.grid, fr.g, isRedo);
      applyList(s.smudges, fr.s, isRedo);
      applyList(s.hintEliminatedMask, fr.e, isRedo);
      ui.proofreadErrors.fill(0);
    } else if (k === 'w') {
      const snap = decodeCleanSnapshot(isRedo ? fr.n : fr.p);
      if (snap) restoreSnapshot(s, snap);
      ui.proofreadErrors.fill(0);
    }
  }

  function stepHistory(isRedo) {
    const s = getActiveSlot();
    const from = s && (isRedo ? s.redoStack : s.undoStack), to = s && (isRedo ? s.undoStack : s.redoStack);
    if (!s || s.solved || !from.length) return { ok: false, reason: isRedo ? 'empty_redo' : 'empty_undo' };
    flushWallClockTimer();
    const pre = capturePre(s), pG = s.grid.slice(), pN = s.manualNotes.slice(), pS = s.smudges.slice();
    const frame = from.pop();
    applyUndoFrame(s, frame, isRedo);
    restorePrint(s, ensureRt(save.activeSlotIndex).givens);
    const cells = [];
    for (let i = 0; i < N; i++) if (pG[i] !== s.grid[i] || pN[i] !== s.manualNotes[i] || pS[i] !== s.smudges[i]) cells.push(i);
    if (!cells.length && frame) {
      if (Number.isInteger(frame.c) && frame.c >= 0 && frame.c < N) cells.push(frame.c);
      else if (Array.isArray(frame.e)) {
        const seen = new Set();
        for (const it of frame.e) if (Number.isInteger(it?.cell) && it.cell >= 0 && it.cell < N && !seen.has(it.cell)) { seen.add(it.cell); cells.push(it.cell); }
        cells.sort((a, b) => a - b);
      }
    }
    clearConsult();
    syncAutoCheckErrors(s, save.activeSlotIndex);
    to.push(frame);
    s.updatedAt = nowFn();
    refreshClean(s);
    const post = evalPost(s, pre, false);
    if (!post.completion) persistNow();
    return { ok: true, frame, cells, events: post.events };
  }

  const undo = () => stepHistory(false);
  const redo = () => stepHistory(true);

  function setPencilMode(active) {
    ui.pencilMode = Boolean(active);
    if (ui.pencilMode && !save.prefs.notesToggledEver) { save.prefs.notesToggledEver = true; persistNow(); }
    return { ok: true, pencilMode: ui.pencilMode, notesToggledEver: Boolean(save.prefs.notesToggledEver) };
  }

  function markNotesToggled() {
    if (!save.prefs.notesToggledEver) { save.prefs.notesToggledEver = true; persistNow(); }
    return { ok: true, notesToggledEver: true };
  }

  function applySlotRuleChange(s, ruleKey, value) {
    if (!s || s.solved) return { bakedNoteCells: 0, locked: false };
    s.rules = getActiveRules(s);
    let bakedNoteCells = 0, locked = false;
    if (ruleKey === 'pureNewsprint') {
      const prevPN = Boolean(s.rules.pureNewsprint), nextPN = Boolean(value);
      s.rules.pureNewsprint = nextPN;
      if (nextPN) {
        s.rules.autoCheck = false; ui.proofreadErrors.fill(0);
        if (ui.consultDock?.kind === 'PROOFREAD_ERRORS') clearConsult();
        if (!prevPN) {
          const bake = [];
          for (let i = 0; i < N; i++) {
            if (s.grid[i]) continue;
            const prevN = s.manualNotes[i] & M;
            if (!prevN) continue;
            const baked = prevN & derivedValidMask(s.grid, i, s.mode);
            if (baked !== prevN) { s.manualNotes[i] = baked; bake.push({ c: i, p: prevN, n: baked }); }
          }
          if (bake.length) { bakedNoteCells = bake.length; pushUndo(s, { k: 'b', ch: bake }); refreshClean(s); }
          if (!s.firstMoveArmed && s.moveCount === 0 && s.cleanInkEligible && !s.restarted && !s.autoCheckUsed && !save.attemptFlags[s.puzzleInstanceId]?.everAssisted) s.pureNewsprintEligible = true;
        }
      } else s.pureNewsprintEligible = false;
      if (nextPN !== prevPN) cancelPendingAction(PURE_PENDING_KINDS);
    } else if (ruleKey === 'autoCheck') {
      const nextAC = Boolean(value);
      s.rules.autoCheck = nextAC;
      if (nextAC) { s.rules.pureNewsprint = false; s.pureNewsprintEligible = false; cancelPendingAction(PURE_PENDING_KINDS); }
      syncAutoCheckErrors(s, save.activeSlotIndex, { clearWhenOff: true });
    } else if (ruleKey === 'relaxed') {
      if (Boolean(value) !== isSlotRelaxed(s)) cancelPendingAction(PURE_PENDING_KINDS);
      if (value) { stopTimer(); s.rules.relaxed = true; s.relaxedTouched = true; }
      else if (!s.firstMoveArmed && s.moveCount === 0) { s.rules.relaxed = false; s.relaxedTouched = false; startTimer(); }
      else locked = true;
    }
    s.updatedAt = nowFn();
    return { bakedNoteCells, locked };
  }

  function setActiveSlotRule(ruleKey, value) {
    const s = getActiveSlot();
    if (!s || s.solved) return { ok: false, reason: 'inactive' };
    if (!['autoCheck', 'pureNewsprint', 'relaxed'].includes(ruleKey)) return { ok: false, reason: 'invalid_rule' };
    const res = applySlotRuleChange(s, ruleKey, value);
    syncRig(); persistNow();
    return { ok: true, ruleKey, activeRules: getActiveRules(s), bakedNoteCells: res.bakedNoteCells, locked: res.locked };
  }

  function setPrefs(patch) {
    if (!patch || typeof patch !== 'object') return { ok: false };
    const s = getActiveSlot(), p = save.prefs;
    const armedOnCover = Boolean(ui.screen === 'cover' && s && (s.firstMoveArmed || (s.moveCount | 0) > 0 || hasDraft(save.activeSlotIndex)));
    const applySlot = Boolean(s && !s.solved && patch.applyToActiveSlot !== false && !armedOnCover);
    let bakedNoteCells = 0;
    if ('pureNewsprint' in patch) {
      const nextPN = Boolean(patch.pureNewsprint);
      p.pureNewsprint = nextPN;
      if (nextPN) { p.autoCheck = false; if (!s || s.solved) { ui.proofreadErrors.fill(0); if (ui.consultDock?.kind === 'PROOFREAD_ERRORS') clearConsult(); } }
      else if (!s || s.solved) cancelPendingAction(PURE_PENDING_KINDS);
      if (applySlot) bakedNoteCells = applySlotRuleChange(s, 'pureNewsprint', nextPN).bakedNoteCells;
    }
    if ('relaxedDefault' in patch) { p.relaxedDefault = Boolean(patch.relaxedDefault); if (applySlot) applySlotRuleChange(s, 'relaxed', p.relaxedDefault); }
    if ('autoCheck' in patch) {
      const nextAC = Boolean(patch.autoCheck);
      p.autoCheck = patch.pureNewsprint === true ? false : nextAC;
      if (p.autoCheck) p.pureNewsprint = false;
      if (applySlot) applySlotRuleChange(s, 'autoCheck', p.autoCheck);
    }
    for (const k of BOOL_PREFS) if (k in patch) p[k] = Boolean(patch[k]);
    if (patch.theme === 'daylight' || patch.theme === 'night_lamp') p.theme = patch.theme;
    if (['system', 'reduced', 'full'].includes(patch.motionPref)) p.motionPref = patch.motionPref;
    if (['smart', 'digit_first', 'cell_first'].includes(patch.inputStyle)) p.inputStyle = patch.inputStyle;
    if (['standard', 'wasd', 'arrows_numpad'].includes(patch.keyboardPreset)) p.keyboardPreset = patch.keyboardPreset;
    if (Number.isFinite(Number(patch.sfxVolume))) p.sfxVolume = Math.min(1, Math.max(0, Number(patch.sfxVolume)));
    if (Number.isFinite(Number(patch.musicVolume))) p.musicVolume = Math.min(1, Math.max(0, Number(patch.musicVolume)));
    if (patch.deskHandedness === 'right' || patch.deskHandedness === 'left') p.deskHandedness = patch.deskHandedness;
    syncRig();
    persistNow();
    return { ok: true, prefs: { ...p }, activeRules: getActiveRules(s), bakedNoteCells };
  }

  function enterDesk() {
    const s = getActiveSlot();
    ui.paused = false; ui.drawerAutoPaused = false;
    cancelPendingAction();
    ui.screen = s?.solved ? 'solved' : 'desk';
    syncAutoCheckErrors(s, save.activeSlotIndex);
    startTimer();
    return { ok: true, screen: ui.screen, timerRunning: ui.timerRunning };
  }

  function leaveDesk() {
    stopTimer(); ui.paused = false; ui.drawerAutoPaused = false; cancelPendingAction(); ui.screen = 'cover';
    return { ok: true, screen: 'cover', timerRunning: false };
  }

  function setDrawerAutoPaused(active) {
    if (active) stopTimer();
    ui.drawerAutoPaused = Boolean(active);
    if (!active) startTimer();
    return { ok: true, drawerAutoPaused: ui.drawerAutoPaused, timerRunning: ui.timerRunning };
  }

  function pause() { stopTimer(); ui.paused = true; ui.screen = 'paused'; if (getActiveSlot()) persistNow(); }

  function resume() {
    ui.paused = false; ui.drawerAutoPaused = false;
    ui.screen = getActiveSlot()?.solved ? 'solved' : 'desk';
    startTimer();
  }

  function setDateKey(dk) { overrideDateKey = dk; syncLiveStreaks(); }

  function resetClearedDoc(doc) {
    stopTimer();
    save = doc; rtCache[0] = rtCache[1] = rtCache[2] = null;
    ui.screen = 'cover'; ui.selectedCell = -1; ui.selectionSource = 'user';
    ui.digitFirstLocked = 0; ui.pencilMode = false; ui.drawerOpen = null;
    resetUi();
    syncLiveStreaks(); syncRig();
  }

  function handleStorageEvent(ev) {
    const res = saveManager.handleStorageEvent(ev, save, todayKey());
    if (res?.action === 'cleared_remotely' || res?.kind === 'cleared_remotely') {
      resetClearedDoc(res.doc || res.save);
      return res;
    }
    if (res?.doc) {
      save = res.doc; syncLiveStreaks(); syncRig();
      syncAutoCheckErrors(getActiveSlot(), save.activeSlotIndex, { clearWhenOff: true });
    }
    return res;
  }

  function resolveTabConflict(choice) {
    const nextDoc = saveManager.resolveTabConflict(choice, save, todayKey());
    if (!nextDoc || nextDoc === save) return { ok: false, choice };
    if (choice === 'load_latest') {
      const { paused, drawerAutoPaused, screen } = ui;
      resetClearedDoc(nextDoc);
      const slot = getActiveSlot();
      ui.drawerAutoPaused = drawerAutoPaused;
      if (slot && screen !== 'cover') {
        ui.paused = paused && !slot.solved;
        ui.screen = slot.solved ? 'solved' : ui.paused ? 'paused' : 'desk';
        startTimer();
      }
    } else {
      save = nextDoc; syncLiveStreaks(); syncRig();
    }
    syncAutoCheckErrors(getActiveSlot(), save.activeSlotIndex, { clearWhenOff: true });
    return { ok: true, choice, adopted: choice === 'load_latest' };
  }

  function markClippingRead(clipId) {
    const id = Number(clipId) | 0;
    if (id < 1 || id > 28) return { ok: false, reason: 'invalid_id' };
    if (!save.clippings.unlocked.includes(id)) return { ok: false, reason: 'locked' };
    if (!save.clippings.read.includes(id)) {
      save.clippings.read.push(id); save.clippings.read.sort((a, b) => a - b); persistNow();
      return { ok: true, id, changed: true };
    }
    return { ok: true, id, changed: false };
  }

  function clearAllData() {
    const res = saveManager.clearAllData();
    if (!res?.cleared) return { ok: false, ...res };
    resetClearedDoc(res.doc);
    return { ok: true, cleared: true, sessionOnly: res.sessionOnly };
  }

  function solveActiveDirectlyForTest() {
    const s = getActiveSlot();
    if (!s || s.solved) return null;
    const sol = readSol(save.activeSlotIndex, 'test_solve');
    if (!s.firstMoveArmed) { s.firstMoveArmed = true; s.elapsedMs = Math.max(s.elapsedMs, 1000); }
    for (let i = 0; i < N; i++) s.grid[i] = sol[i];
    return finalizeCompletion(s, true);
  }

  function getVisibleNotes(cell) {
    const s = getActiveSlot();
    if (!s || cell < 0 || cell >= N || (s.grid[cell] | 0)) return 0;
    const raw = s.manualNotes[cell] & M;
    return getActiveRules(s).pureNewsprint ? raw : (raw & derivedValidMask(s.grid, cell, s.mode));
  }

  function getSlotSummaries() {
    const today = todayKey();
    return [0, 1, 2].map((i) => {
      const s = save.slots[i];
      if (!s) return null;
      const prog = countProg(s, ensureRt(i)?.givens), stale = Boolean(s.dateKey && isStaleDateKey(s.dateKey, today));
      const mName = s.mode === 'vein' ? 'Thermal Vein' : 'Classic';
      return {
        hasDraft: hasDraft(i, prog), slotIndex: i, puzzleInstanceId: s.puzzleInstanceId, mode: s.mode, tier: s.tier, dateKey: s.dateKey,
        isIntroSeed: s.isIntroSeed, isStaleDate: stale, rules: getActiveRules(s),
        label: s.isIntroSeed ? 'Alpha Fault Primer'
          : (s.dateKey ? `${stale ? formatDateShort(s.dateKey) : "Today's"} ${mName} Daily · ${TIER_DISP[s.tier]}` : `Free ${mName} · ${TIER_DISP[s.tier]}`),
        filledCount: prog.filledCount, placedCount: prog.placedCount, notesCount: prog.notesCount, solved: s.solved,
      };
    });
  }

  function getState() {
    flushWallClockTimer();
    syncLiveStreaks();
    const s = getActiveSlot(), rt = s ? ensureRt(save.activeSlotIndex) : null, p = save.prefs;
    const activeRules = getActiveRules(s), isPure = activeRules.pureNewsprint, isRel = Boolean(s ? (activeRules.relaxed || s.relaxedTouched) : activeRules.relaxed);
    const saveStatus = saveManager.getStatus(), zU = new Uint8Array(N);
    const cf = s ? visConflicts(s.grid, s.mode) : { cells: zU, pairs: [], count: 0 };
    const digitPad = computeDigitPadState(s ? s.grid : zU, cf.cells, isPure);
    const veinProgressDetail = computeVeinProgress(s ? s.grid : zU, cf.cells);
    let emp = 0;
    if (s) for (let i = 0; i < N; i++) if (!s.grid[i]) emp++;
    return {
      screen: ui.screen, activeSlotIndex: save.activeSlotIndex,
      mode: s ? s.mode : 'classic', tier: s ? s.tier : getFeaturedTierForDate(todayKey()),
      dateKey: s ? s.dateKey : todayKey(), todayDateKey: todayKey(),
      puzzleInstanceId: s ? s.puzzleInstanceId : null, seedIdx: s ? s.seedIdx : -1, isIntroSeed: s ? s.isIntroSeed : false,
      givens: rt ? Array.from(rt.givens) : z81(), grid: s ? s.grid.slice() : z81(),
      manualNotes: s ? s.manualNotes.slice() : z81(), hintEliminatedMask: s ? s.hintEliminatedMask.slice() : z81(),
      smudges: s ? s.smudges.slice() : z81(), conflicts: Array.from(cf.cells), conflictPairs: cf.pairs,
      digitPad, dominoFlowActive: s ? computeDominoFlowActive(emp, cf.count, isPure, isRel) : false,
      lastEvents: ui.lastEvents.slice(), proofreadErrors: Array.from(ui.proofreadErrors),
      undoDepth: s ? s.undoStack.length : 0, redoDepth: s ? s.redoStack.length : 0,
      lastCleanBoardSnapshot: s ? s.lastCleanBoardSnapshot : null,
      selectedCell: ui.selectedCell, selectionSource: ui.selectionSource, inputStyle: p.inputStyle,
      digitFirstLocked: ui.digitFirstLocked, pencilMode: ui.pencilMode, drawerOpen: ui.drawerOpen,
      drawerAutoPaused: ui.drawerAutoPaused, paused: ui.paused,
      solved: s ? s.solved : false, moveCount: s ? s.moveCount : 0,
      practiceReplay: Boolean(s?.practiceReplay),
      newlyUnlockedClippingId: s?.newlyUnlockedClippingId ?? null,
      notesToggledEver: Boolean(p.notesToggledEver), elapsedMs: s ? s.elapsedMs : 0,
      timerRunning: ui.timerRunning, firstMoveArmed: s ? s.firstMoveArmed : false,
      cleanInkEligible: s ? s.cleanInkEligible : true, pureNewsprintEligible: Boolean(s && s.pureNewsprintEligible && isPure),
      relaxedTouched: s ? s.relaxedTouched : false, restarted: s ? s.restarted : false,
      activeRules, autoCheckUsed: Boolean(s?.autoCheckUsed),
      hintsUsed: s ? s.hintsUsed : 0, nudgesUsed: s ? s.nudgesUsed : 0, proofreadCount: s ? s.proofreadCount : 0,
      boxEvents: s ? s.boxEvents.slice() : new Array(9).fill(0),
      dailyFirstFinishLocked: Boolean(s?.dateKey && save.ledgers[s.mode].dailyFirstFinishLock[`${s.dateKey}|${s.tier}`]),
      pendingConfirmation: ui.pendingConfirmation, consultDock: ui.consultDock, lastCompletion: s?.solved && s !== pendingFinish ? receiptFor(s) : null,
      slots: getSlotSummaries(), attemptFlags: { ...save.attemptFlags }, ledgers: save.ledgers, prefs: { ...p },
      theme: p.theme, highContrast: p.highContrast, largePrint: p.largePrint, motionPref: p.motionPref,
      sfxEnabled: p.sfxEnabled, musicEnabled: p.musicEnabled, saveReadOnly: saveStatus.saveReadOnly, saveStatus,
      activeClipCount: save.clippings.unlocked.length, unlockedClippings: save.clippings.unlocked.slice(),
      readClippings: save.clippings.read.slice(), veinProgress: veinProgressDetail.validFilledCount, veinProgressDetail,
    };
  }

  syncLiveStreaks();
  syncRig();
  syncAutoCheckErrors(getActiveSlot(), save.activeSlotIndex);

  return {
    getEarnedTime,
    guardAttempt() {
      const document = save, slot = getActiveSlot(), grid = slot?.grid, moves = slot?.moveCount;
      return () => document === save && slot === getActiveSlot() && grid === slot?.grid && moves === slot?.moveCount;
    },
    getState, todayKey, getActiveSlotIndex, getVisibleNotes, openDaily, openFreeIssue, openIntroAlpha,
    switchToSlot, restartIssue, confirmPendingAction, cancelPendingAction, placeDigit, toggleNote,
    eraseCell, requestHint, advanceHintToExplain, applyActiveHint, dismissConsultDock, proofreadBoard,
    clearMarkedErrors, rewindToLastClean, jumpToFirstClash, findNextClash: jumpToFirstClash,
    jumpToClash: jumpToFirstClash, undo, redo, setPencilMode, markNotesToggled, setPrefs, setActiveSlotRule, enterDesk,
    leaveDesk, setDrawerAutoPaused, pause, resume, setDateKey, flushWallClockTimer, persistNow,
    handleStorageEvent, resolveTabConflict, markClippingRead, clearAllData, solveActiveDirectlyForTest, saveManager,
  };
}
