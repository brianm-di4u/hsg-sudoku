// Layer 2: Core Sudoku & Alpha Fault Thermal Vein state machine, 3 checkpoint slots,
// same-day/stale-date overwrite confirmation, persisted monotonic attemptFlags,
// R7/R8 notes, Clean Ink / Proofread / Hint boundaries, and R5b sensory firewall.
// Imports strictly from Layer 0 & Layer 1. Zero upward/circular imports; inline.mjs safe.

import { BUDGETS } from './config.js';
import {
  CELL_BOX,
  CELL_COL,
  CELL_COUNT,
  CELL_ROW,
  CLASSIC_HOUSE_COUNT,
  HOUSES,
  IS_VEIN_CELL,
  M_ALPHA_CELLS_SORTED,
  M_ALPHA_CENTER_CELL,
  PEERS_CLASSIC,
  PEERS_VEIN,
  TOTAL_HOUSE_COUNT,
  VEIN_HOUSE_INDEX,
  isVeinMode,
} from './houses.js';
import { updateRigContext } from './rig-context.js';
import {
  ALL_DIGITS_MASK,
  DIGIT_BIT,
  applyHintStep,
  derivedValidMask,
  detectObservableContradictions,
  getSmartHint,
} from './human-solver.js';
import { solveMvr, transformSeed } from './transforms.js';
import {
  INTRO_ALPHA_SEED_ID,
  decodeBankSeed,
  decodeIntroAlphaSeed,
  getSeedCount,
} from '../data/seeds-packed.js';
import {
  computeDailyStreak,
  drawFromFreeShuffleBag,
  formatDateShort,
  getFeaturedTierForDate,
  getFreeTransformSeed,
  getLocalDateKey,
  isStaleDateKey,
  makeFreeInstanceId,
  normalizeMode,
  normalizeTier,
  resolveDailyEdition,
} from './daily.js';
import {
  createSaveManager,
  decodeCleanSnapshot,
  encodeCleanSnapshot,
} from './save.js';

export const SLOT_CLASSIC_DAILY = 0;
export const SLOT_VEIN_DAILY = 1;
export const SLOT_FREE_OR_INTRO = 2;

const TIER_DISPLAY = Object.freeze({
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
  expert: 'Expert',
});

// Deterministic clipping unlock cadence (WF-6 Section 4.7):
// Solve #1 -> #01 (Alpha Fault), First Vein solve -> #02 (Display Spring),
// then balanced Beat 1 (1..7) -> Beat 2 (8..14) -> Beat 3 (15..21) -> Beat 4 (22..28) rotation.
export function pickNextClippingId(unlockedIds, { mode, totalSolvesBefore, veinSolvesBefore }) {
  const unlocked = new Set(unlockedIds || []);
  if (unlocked.size >= 28) return null;
  if (totalSolvesBefore === 0 && !unlocked.has(1)) return 1;
  if (isVeinMode(mode) && veinSolvesBefore === 0 && !unlocked.has(2)) return 2;

  // Balanced Beat 1..4 rotation: pick the beat with fewest unlocked entries (tie-break Beat 1..4)
  const beats = [
    [1, 2, 3, 4, 5, 6, 7],
    [8, 9, 10, 11, 12, 13, 14],
    [15, 16, 17, 18, 19, 20, 21],
    [22, 23, 24, 25, 26, 27, 28],
  ];
  let bestBeat = -1;
  let bestCount = Infinity;
  for (let b = 0; b < 4; b++) {
    let have = 0;
    let remaining = 0;
    for (let i = 0; i < 7; i++) {
      if (unlocked.has(beats[b][i])) have++;
      else remaining++;
    }
    if (remaining === 0) continue;
    if (have < bestCount) {
      bestCount = have;
      bestBeat = b;
    }
  }
  if (bestBeat < 0) return null;
  for (let i = 0; i < 7; i++) {
    const id = beats[bestBeat][i];
    if (!unlocked.has(id)) return id;
  }
  return null;
}

// Reconstruct givens + hidden solution deterministically in < 0.5 ms (zero stored solutions).
export function materializePuzzle({ mode, tier, seedIdx, transformSeed: xSeed, isIntroSeed = false }) {
  const normMode = normalizeMode(mode);
  const normTier = normalizeTier(tier);
  let givens;
  if (isIntroSeed) {
    // Curated Seed #513 ('Alpha Fault Primer') stays verbatim so (4,4) hub & Vein-only Turn-1 single are exact
    givens = decodeIntroAlphaSeed();
  } else {
    const base = decodeBankSeed(normMode, normTier, seedIdx);
    givens = transformSeed(base, normMode, xSeed);
  }
  const solution = solveMvr(givens, normMode);
  if (!solution) {
    throw new Error(`Failed to solve materialized puzzle ${normMode}/${normTier}#${seedIdx}`);
  }
  return { givens, solution };
}

function countSlotProgress(slot, givens) {
  if (!slot) return { placedCount: 0, filledCount: 0, notesCount: 0 };
  let placedCount = 0;
  let filledCount = 0;
  let notesCount = 0;
  for (let i = 0; i < CELL_COUNT; i++) {
    const v = slot.grid[i] | 0;
    if (v !== 0) {
      filledCount++;
      if (!givens || givens[i] === 0) placedCount++;
    }
    if ((slot.manualNotes[i] & ALL_DIGITS_MASK) !== 0) notesCount++;
  }
  return { placedCount, filledCount, notesCount };
}

function computeVisibleConflicts(grid, mode) {
  const vein = isVeinMode(mode);
  const hCount = vein ? TOTAL_HOUSE_COUNT : CLASSIC_HOUSE_COUNT;
  const cells = new Uint8Array(CELL_COUNT);
  const pairMap = new Map();
  for (let h = 0; h < hCount; h++) {
    const hCells = HOUSES[h].cells;
    for (let i = 0; i < 9; i++) {
      const a = hCells[i];
      const va = grid[a] | 0;
      if (va === 0) continue;
      for (let j = i + 1; j < 9; j++) {
        const b = hCells[j];
        if ((grid[b] | 0) !== va) continue;
        cells[a] = 1;
        cells[b] = 1;
        const lo = a < b ? a : b;
        const hi = a < b ? b : a;
        const pk = `${lo}:${hi}`;
        let entry = pairMap.get(pk);
        if (!entry) {
          entry = { a: lo, b: hi, digit: va, houses: [h], isVeinNonCollinear: false };
          pairMap.set(pk, entry);
        } else {
          entry.houses.push(h);
        }
      }
    }
  }
  const pairs = [];
  for (const entry of pairMap.values()) {
    entry.isVeinNonCollinear = vein && entry.houses.length === 1 && entry.houses[0] === VEIN_HOUSE_INDEX;
    entry.houseLabel = entry.houses
      .map((h) => {
        const info = HOUSES[h];
        if (info.kind === 'col') return `Column ${info.unitIndex + 1}`;
        if (info.kind === 'vein') return 'Alpha Fault Thermal Vein';
        return info.label;
      })
      .join(' & ');
    pairs.push(entry);
  }
  return { cells, pairs, count: pairs.length };
}

// R5b Visible-State Sensory Firewall helpers (CD-WF6-03): strictly inspect ONLY visible grid & visible conflicts.
export function isHouseVisiblyComplete(grid, houseIdx, conflictCells) {
  const hCells = HOUSES[houseIdx].cells;
  let mask = 0;
  for (let i = 0; i < 9; i++) {
    const c = hCells[i];
    const v = grid[c] | 0;
    if (v < 1 || v > 9) return false;
    if (conflictCells[c] !== 0) return false;
    mask |= DIGIT_BIT[v];
  }
  return mask === ALL_DIGITS_MASK;
}

export function computeDigitPadState(grid, conflictCells, pureNewsprint = false) {
  const counts = new Uint8Array(10);
  const conflicted = new Uint8Array(10);
  for (let i = 0; i < CELL_COUNT; i++) {
    const v = grid[i] | 0;
    if (v >= 1 && v <= 9) {
      counts[v] += 1;
      if (conflictCells[i] !== 0) conflicted[v] = 1;
    }
  }
  const out = new Array(9);
  for (let d = 1; d <= 9; d++) {
    const placedCount = counts[d];
    const remaining = Math.max(0, 9 - placedCount);
    const overCount = Math.max(0, placedCount - 9);
    const hasConflict = conflicted[d] === 1;
    const retired = !pureNewsprint && placedCount === 9 && !hasConflict;
    out[d - 1] = {
      digit: d,
      placedCount,
      remaining,
      overCount,
      overCountBadge: overCount > 0 ? `+${overCount}` : null,
      hasConflict,
      conflictUnderline: overCount > 0 || hasConflict,
      retired,
      active: !retired,
      showCount: !pureNewsprint,
    };
  }
  return out;
}

export function computeVeinProgress(grid, conflictCells) {
  let filledCount = 0;
  let validFilledCount = 0;
  let validMask = 0;
  const pips = new Array(9);
  for (let i = 0; i < 9; i++) {
    const cell = M_ALPHA_CELLS_SORTED[i];
    const digit = grid[cell] | 0;
    if (digit === 0) {
      pips[i] = { cell, digit: 0, state: 'empty' };
    } else {
      filledCount++;
      const hasClash = conflictCells[cell] !== 0;
      if (!hasClash) {
        validFilledCount++;
        validMask |= DIGIT_BIT[digit];
      }
      pips[i] = { cell, digit, state: hasClash ? 'conflict' : 'filled' };
    }
  }
  return {
    filledCount,
    validFilledCount,
    complete: validFilledCount === 9 && validMask === ALL_DIGITS_MASK,
    pips,
  };
}

export function computeDominoFlowActive(emptyCells, visibleConflictCount, pureNewsprint, relaxedTouched) {
  return Boolean(!pureNewsprint && !relaxedTouched && visibleConflictCount === 0 && emptyCells > 0 && emptyCells <= 18);
}

export function createGameState(options = {}) {
  const nowFn = typeof options.nowFn === 'function' ? options.nowFn : () => Date.now();
  const onSolutionRead = typeof options.onSolutionRead === 'function' ? options.onSolutionRead : null;
  let overrideDateKey = options.dateKey || null;
  const getTodayDateKey = () => overrideDateKey || getLocalDateKey(nowFn());

  const saveManager = createSaveManager({
    storage: options.storage,
    tabId: options.tabId,
    nowFn,
    onForwardSchema: options.onForwardSchema,
    onTabConflict: options.onTabConflict,
  });

  const loaded = saveManager.load();
  let save = loaded.doc;

  // Ephemeral runtime puzzle cache per slot (0..2): { puzzleInstanceId, givens, solution }
  // Hidden solution[] is strictly private here and never persisted to save:v1.
  const runtimePuzzles = [null, null, null];
  // Per-house >= 1500 ms sweep debounce cooldown tracker (CD-WF6-03 / W6-S5-09)
  const houseSweepLastMs = new Float64Array(TOTAL_HOUSE_COUNT).fill(-Infinity);

  const ui = {
    screen: 'cover',
    selectedCell: -1,
    selectionSource: 'auto',
    pencilMode: false,
    digitFirstLocked: 0,
    paused: false,
    drawerOpen: null,
    drawerAutoPaused: false,
    pendingConfirmation: null,
    pendingActionPayload: null,
    consultDock: { kind: 'IDLE' },
    activeHint: null,
    proofreadErrors: new Uint8Array(CELL_COUNT),
    lastCompletion: null,
    lastEvents: [],
    timerRunning: false,
    timerAnchorMs: 0,
  };

  function getActiveSlotIndex() {
    return save.activeSlotIndex;
  }

  function getActiveSlot() {
    return save.slots[save.activeSlotIndex] || null;
  }

  function ensureRuntimePuzzle(slotIndex) {
    const slot = save.slots[slotIndex];
    if (!slot) {
      runtimePuzzles[slotIndex] = null;
      return null;
    }
    const cached = runtimePuzzles[slotIndex];
    if (cached && cached.puzzleInstanceId === slot.puzzleInstanceId) return cached;
    const mat = materializePuzzle({
      mode: slot.mode,
      tier: slot.tier,
      seedIdx: slot.seedIdx,
      transformSeed: slot.transformSeed,
      isIntroSeed: slot.isIntroSeed,
    });
    runtimePuzzles[slotIndex] = {
      puzzleInstanceId: slot.puzzleInstanceId,
      givens: mat.givens,
      solution: mat.solution,
    };
    return runtimePuzzles[slotIndex];
  }

  // Strictly audited private accessor for hidden solution[] (CD-WF1-06, CD-WF6-01, CD-WF6-03).
  function readSolution(slotIndex, reason) {
    const rt = ensureRuntimePuzzle(slotIndex);
    if (!rt) return null;
    if (onSolutionRead) onSolutionRead(reason, slotIndex);
    return rt.solution;
  }

  function isBoardCleanInternal(slot, slotIndex) {
    const sol = readSolution(slotIndex, 'internal_clean_snapshot');
    if (!sol) return false;
    for (let i = 0; i < CELL_COUNT; i++) {
      const v = slot.grid[i] | 0;
      if (v !== 0 && v !== sol[i]) return false;
      if (v === 0 && ((slot.hintEliminatedMask[i] & DIGIT_BIT[sol[i]]) !== 0)) return false;
    }
    return true;
  }

  function refreshCleanSnapshotIfClean(slot) {
    if (!slot || slot.solved) return;
    if (isBoardCleanInternal(slot, save.activeSlotIndex)) {
      slot.lastCleanBoardSnapshot = encodeCleanSnapshot({
        grid: slot.grid,
        manualNotes: slot.manualNotes,
        hintEliminatedMask: slot.hintEliminatedMask,
        smudges: slot.smudges,
        moveCount: slot.moveCount,
      });
    }
  }

  function markAssisted(slot) {
    slot.cleanInkEligible = false;
    slot.pureNewsprintEligible = false;
    const flag = getOrCreateAttemptFlag(slot.puzzleInstanceId);
    flag.everAssisted = true;
    flag.updatedAt = nowFn();
  }

  // Capture pre-mutation visible sensory snapshot strictly WITHOUT touching hidden solution[] (R5b).
  function captureSensoryPre(slot) {
    const preConflicts = computeVisibleConflicts(slot.grid, slot.mode);
    const hCount = isVeinMode(slot.mode) ? TOTAL_HOUSE_COUNT : CLASSIC_HOUSE_COUNT;
    const preComplete = new Uint8Array(TOTAL_HOUSE_COUNT);
    for (let h = 0; h < hCount; h++) {
      if (isHouseVisiblyComplete(slot.grid, h, preConflicts.cells)) preComplete[h] = 1;
    }
    const prePad = computeDigitPadState(slot.grid, preConflicts.cells, save.prefs.pureNewsprint);
    const preRetired = new Uint8Array(10);
    for (let d = 1; d <= 9; d++) preRetired[d] = prePad[d - 1].retired ? 1 : 0;
    let preEmpty = 0;
    for (let i = 0; i < CELL_COUNT; i++) if (slot.grid[i] === 0) preEmpty++;
    const preDomino = computeDominoFlowActive(
      preEmpty,
      preConflicts.count,
      save.prefs.pureNewsprint,
      slot.relaxedTouched,
    );
    return { preComplete, preRetired, preDomino };
  }

  // Evaluate R5b visible-state sensory transitions, >= 1500 ms sweep cooldown, and BOARD_FULL_CONFLICT.
  // Strictly NEVER reads hidden solution[] (CD-WF6-03).
  function evaluateSensoryPost(slot, pre, allowSweepsAndRetire = true) {
    const now = nowFn();
    const events = [];
    const postConflicts = computeVisibleConflicts(slot.grid, slot.mode);
    const hCount = isVeinMode(slot.mode) ? TOTAL_HOUSE_COUNT : CLASSIC_HOUSE_COUNT;
    let emptyCells = 0;
    for (let i = 0; i < CELL_COUNT; i++) if (slot.grid[i] === 0) emptyCells++;

    const sweepsSuppressed = save.prefs.pureNewsprint && !save.prefs.conflictFirst;
    if (allowSweepsAndRetire && !sweepsSuppressed) {
      for (let h = 0; h < hCount; h++) {
        if (pre.preComplete[h] === 0 && isHouseVisiblyComplete(slot.grid, h, postConflicts.cells)) {
          if (now - houseSweepLastMs[h] >= BUDGETS.houseSweepCooldownMs) {
            houseSweepLastMs[h] = now;
            events.push({
              type: h === VEIN_HOUSE_INDEX ? 'vein_sweep' : 'house_sweep',
              houseIndex: h,
              houseId: HOUSES[h].id,
              label: HOUSES[h].label,
              timestampMs: now,
            });
          }
        }
      }
    }

    const postPad = computeDigitPadState(slot.grid, postConflicts.cells, save.prefs.pureNewsprint);
    if (allowSweepsAndRetire && !save.prefs.pureNewsprint) {
      for (let d = 1; d <= 9; d++) {
        if (pre.preRetired[d] === 0 && postPad[d - 1].retired) {
          events.push({ type: 'digit_retire', digit: d, timestampMs: now });
        }
      }
    }

    const postDomino = computeDominoFlowActive(
      emptyCells,
      postConflicts.count,
      save.prefs.pureNewsprint,
      slot.relaxedTouched,
    );
    if (!save.prefs.pureNewsprint && !slot.relaxedTouched) {
      if (!pre.preDomino && postDomino) {
        events.push({ type: 'domino_flow_enter', emptyCells, timestampMs: now });
      } else if (pre.preDomino && !postDomino) {
        events.push({ type: 'domino_flow_exit', emptyCells, timestampMs: now });
      }
    }

    let completion = null;
    if (emptyCells === 0) {
      if (postConflicts.count === 0) {
        completion = finalizeCompletion(slot);
        events.push({ type: 'victory', timestampMs: now });
      } else {
        const conflictCellIds = [];
        for (let i = 0; i < CELL_COUNT; i++) if (postConflicts.cells[i] !== 0) conflictCellIds.push(i);
        const n = postConflicts.count;
        const msg = `All 81 squares filled — ${n} visible ${n === 1 ? 'clash remains' : 'clashes remain'}.`;
        ui.activeHint = null;
        ui.consultDock = {
          kind: 'BOARD_FULL_CONFLICT',
          conflictCount: n,
          conflictCells: conflictCellIds,
          firstClashCell: conflictCellIds[0],
          message: msg,
          actions: ['jump_to_clash', 'proofread_board'],
          srPolite: `All 81 squares filled. ${n} visible ${n === 1 ? 'clash remains' : 'clashes remain'}.`,
        };
        events.push({
          type: 'board_full_conflict',
          conflictCount: n,
          firstClashCell: conflictCellIds[0],
          timestampMs: now,
        });
      }
    } else if (ui.consultDock && ui.consultDock.kind === 'BOARD_FULL_CONFLICT') {
      ui.consultDock = { kind: 'IDLE' };
    }

    ui.lastEvents = events;
    return { events, completion, conflicts: postConflicts, emptyCells, digitPad: postPad };
  }

  function clearActiveConsultOnMutation() {
    ui.activeHint = null;
    if (
      ui.consultDock
      && (
        ui.consultDock.kind === 'HINT_A'
        || ui.consultDock.kind === 'HINT_B'
        || ui.consultDock.kind === 'PROOFREAD_CLEAN'
        || ui.consultDock.kind === 'PROOFREAD_ERRORS'
      )
    ) {
      ui.consultDock = { kind: 'IDLE' };
    }
  }

  function jumpToFirstClash() {
    const slot = getActiveSlot();
    if (!slot) return { ok: false, reason: 'inactive' };
    const rt = ensureRuntimePuzzle(save.activeSlotIndex);
    const givens = rt?.givens || null;
    const conflicts = computeVisibleConflicts(slot.grid, slot.mode);
    let fallbackGivenClash = -1;
    for (let i = 0; i < CELL_COUNT; i++) {
      if (conflicts.cells[i] !== 0) {
        if (!givens || (givens[i] | 0) === 0) {
          ui.selectedCell = i;
          ui.selectionSource = 'user';
          return { ok: true, cell: i, kind: 'duplicate' };
        }
        if (fallbackGivenClash < 0) fallbackGivenClash = i;
      }
    }
    if (fallbackGivenClash >= 0) {
      ui.selectedCell = fallbackGivenClash;
      ui.selectionSource = 'user';
      return { ok: true, cell: fallbackGivenClash, kind: 'duplicate' };
    }
    if (
      ui.activeHint
      && ui.activeHint.hint
      && ui.activeHint.hint.isContradiction
      && Array.isArray(ui.activeHint.hint.cells)
      && ui.activeHint.hint.cells.length > 0
    ) {
      const target = ui.activeHint.hint.cells[0];
      ui.selectedCell = target;
      ui.selectionSource = 'user';
      return { ok: true, cell: target, kind: ui.activeHint.hint.stage0Kind || 'contradiction' };
    }
    const contra = detectObservableContradictions(slot.grid, slot.mode, slot.hintEliminatedMask);
    if (contra && Array.isArray(contra.cells) && contra.cells.length > 0) {
      const target = contra.cells[0];
      ui.selectedCell = target;
      ui.selectionSource = 'user';
      return { ok: true, cell: target, kind: contra.stage0Kind || 'contradiction' };
    }
    return { ok: false, reason: 'no_clashes' };
  }

  function getOrCreateAttemptFlag(puzzleInstanceId) {
    let flag = save.attemptFlags[puzzleInstanceId];
    if (!flag) {
      flag = {
        everAssisted: false,
        everRestarted: false,
        everSolved: false,
        clippingClaimed: false,
        updatedAt: nowFn(),
      };
      save.attemptFlags[puzzleInstanceId] = flag;
    }
    return flag;
  }

  function syncRigFromPrefs() {
    updateRigContext({
      theme: save.prefs.theme,
      pureNewsprint: save.prefs.pureNewsprint,
      highContrast: save.prefs.highContrast,
      largePrint: save.prefs.largePrint,
      motionPref: save.prefs.motionPref,
    });
  }

  function flushWallClockTimer() {
    const slot = getActiveSlot();
    if (!ui.timerRunning) return;
    const now = nowFn();
    const delta = Math.max(0, Math.floor(now - ui.timerAnchorMs));
    ui.timerAnchorMs = now;
    if (slot && !slot.solved && slot.firstMoveArmed && !slot.relaxedTouched && !ui.paused && !ui.drawerAutoPaused) {
      slot.elapsedMs += delta;
      slot.updatedAt = now;
    }
  }

  function startTimerIfEligible() {
    const slot = getActiveSlot();
    if (!slot || ui.screen !== 'desk' || slot.solved || !slot.firstMoveArmed || slot.relaxedTouched || ui.paused || ui.drawerAutoPaused) {
      ui.timerRunning = false;
      return;
    }
    if (!ui.timerRunning) {
      ui.timerRunning = true;
      ui.timerAnchorMs = nowFn();
    }
  }

  function stopTimerAndFlush() {
    flushWallClockTimer();
    ui.timerRunning = false;
  }

  function persistNow() {
    flushWallClockTimer();
    const res = saveManager.saveNow(save, { referenceDateKey: getTodayDateKey() });
    if (res && res.doc) save = res.doc;
    return res;
  }

  function hasUnfinishedDraft(slotIndex) {
    const slot = save.slots[slotIndex];
    if (!slot || slot.solved) return false;
    const rt = ensureRuntimePuzzle(slotIndex);
    const prog = countSlotProgress(slot, rt ? rt.givens : null);
    return prog.placedCount > 0 || prog.notesCount > 0;
  }

  function markAbandonedProgressFlags(slotIndex) {
    const slot = save.slots[slotIndex];
    if (!slot) return;
    const rt = ensureRuntimePuzzle(slotIndex);
    const prog = countSlotProgress(slot, rt ? rt.givens : null);
    const hadActivity = slot.firstMoveArmed
      || prog.placedCount > 0
      || prog.notesCount > 0
      || slot.hintsUsed > 0
      || slot.nudgesUsed > 0
      || slot.proofreadCount > 0;
    if (!hadActivity) return;
    const flag = getOrCreateAttemptFlag(slot.puzzleInstanceId);
    if (!slot.solved) {
      // Bouncing away from an unfinished draft prevents Clean Ink / Best Time laundering on re-entry (CD-WF6-01)
      flag.everRestarted = true;
    }
    if (!slot.cleanInkEligible || slot.hintsUsed > 0 || slot.nudgesUsed > 0 || slot.proofreadCount > 0) {
      flag.everAssisted = true;
    }
    flag.updatedAt = nowFn();
  }

  function createFreshSlotRecord({ puzzleInstanceId, seedIdx, transformSeed: xSeed, mode, tier, dateKey, isIntroSeed }) {
    const mat = materializePuzzle({ mode, tier, seedIdx, transformSeed: xSeed, isIntroSeed });
    const now = nowFn();
    const existingFlag = save.attemptFlags[puzzleInstanceId];
    const everRestarted = Boolean(existingFlag && existingFlag.everRestarted);
    const everAssisted = Boolean(existingFlag && existingFlag.everAssisted);
    const cleanInkEligible = !everRestarted && !everAssisted;
    const pureNewsprintEligible = Boolean(save.prefs.pureNewsprint) && cleanInkEligible;
    const relaxedTouched = Boolean(save.prefs.relaxedDefault);

    const gridArr = Array.from(mat.givens);
    const zero81 = new Array(CELL_COUNT).fill(0);
    const initialClean = encodeCleanSnapshot({
      grid: gridArr,
      manualNotes: zero81,
      hintEliminatedMask: zero81,
      smudges: zero81,
      moveCount: 0,
    });

    const slot = {
      puzzleInstanceId,
      seedIdx,
      transformSeed: xSeed >>> 0,
      mode: normalizeMode(mode),
      tier: normalizeTier(tier),
      dateKey: dateKey || null,
      isIntroSeed: Boolean(isIntroSeed),
      grid: gridArr,
      manualNotes: zero81.slice(),
      hintEliminatedMask: zero81.slice(),
      smudges: zero81.slice(),
      undoStack: [],
      redoStack: [],
      lastCleanBoardSnapshot: initialClean,
      elapsedMs: 0,
      firstMoveArmed: false,
      cleanInkEligible,
      pureNewsprintEligible,
      relaxedTouched,
      restarted: everRestarted,
      hintsUsed: 0,
      nudgesUsed: 0,
      proofreadCount: 0,
      boxEvents: new Array(9).fill(0),
      solved: false,
      practiceReplay: false,
      newlyUnlockedClippingId: null,
      moveCount: 0,
      updatedAt: now,
    };

    return { slot, runtime: { puzzleInstanceId, givens: mat.givens, solution: mat.solution } };
  }

  function buildOverwriteConfirmation(targetSlotIndex, requested) {
    const existing = save.slots[targetSlotIndex];
    const rt = ensureRuntimePuzzle(targetSlotIndex);
    const prog = countSlotProgress(existing, rt ? rt.givens : null);
    const today = getTodayDateKey();
    const staleDate = Boolean(existing.dateKey && isStaleDateKey(existing.dateKey, today));
    const existingTierName = TIER_DISPLAY[existing.tier] || existing.tier;
    const reqTierName = TIER_DISPLAY[requested.tier] || requested.tier;

    let message;
    let keepLabel;
    let confirmLabel;
    if (staleDate) {
      const oldShort = formatDateShort(existing.dateKey);
      const newShort = formatDateShort(requested.dateKey || today);
      message = `Start Today's ${newShort} Edition and replace your unfinished ${oldShort} draft (${prog.filledCount}/81)?`;
      keepLabel = `Keep ${oldShort}`;
      confirmLabel = `Start ${newShort}`;
    } else if (targetSlotIndex === SLOT_CLASSIC_DAILY || targetSlotIndex === SLOT_VEIN_DAILY) {
      message = `Replace unfinished Today's ${existingTierName} draft (${prog.filledCount}/81) with Today's ${reqTierName}?`;
      keepLabel = `Keep ${existingTierName}`;
      confirmLabel = `Start ${reqTierName}`;
    } else {
      const existingName = existing.isIntroSeed ? 'Alpha Fault Primer' : `Free ${existingTierName}`;
      const targetName = requested.kind === 'intro' ? 'Alpha Fault Primer' : `Free ${reqTierName}`;
      message = `Replace unfinished ${existingName} draft (${prog.filledCount}/81) with ${targetName}?`;
      keepLabel = `Keep ${existingName}`;
      confirmLabel = `Start ${targetName}`;
    }

    return {
      kind: 'overwrite_slot',
      targetSlotIndex,
      existing: {
        puzzleInstanceId: existing.puzzleInstanceId,
        mode: existing.mode,
        tier: existing.tier,
        dateKey: existing.dateKey,
        isIntroSeed: existing.isIntroSeed,
        filledCount: prog.filledCount,
        placedCount: prog.placedCount,
        notesCount: prog.notesCount,
        isStaleDate: staleDate,
      },
      requested: { ...requested },
      message,
      keepLabel,
      confirmLabel,
    };
  }

  function mountSlot(slotIndex, freshPair, opts = {}) {
    stopTimerAndFlush();
    if (save.slots[slotIndex] && save.slots[slotIndex].puzzleInstanceId !== freshPair.slot.puzzleInstanceId) {
      markAbandonedProgressFlags(slotIndex);
    }
    save.slots[slotIndex] = freshPair.slot;
    runtimePuzzles[slotIndex] = freshPair.runtime;
    save.activeSlotIndex = slotIndex;
    ui.screen = opts.screen || 'desk';
    ui.pendingConfirmation = null;
    ui.pendingActionPayload = null;
    ui.consultDock = { kind: 'IDLE' };
    ui.activeHint = null;
    ui.proofreadErrors.fill(0);
    ui.lastCompletion = null;
    ui.lastEvents = [];
    houseSweepLastMs.fill(-Infinity);
    ui.paused = false;
    ui.drawerAutoPaused = false;
    if (freshPair.slot.isIntroSeed) {
      ui.selectedCell = M_ALPHA_CENTER_CELL;
      ui.selectionSource = 'auto';
    }
    startTimerIfEligible();
    persistNow();
    return { ok: true, slotIndex, slot: freshPair.slot };
  }

  function openDaily({ mode = 'classic', tier = null, dateKey = null, confirmed = false } = {}) {
    const normMode = normalizeMode(mode);
    const dk = dateKey || getTodayDateKey();
    const normTier = tier ? normalizeTier(tier) : getFeaturedTierForDate(dk);
    const targetSlotIndex = normMode === 'vein' ? SLOT_VEIN_DAILY : SLOT_CLASSIC_DAILY;
    const bankSize = getSeedCount(normMode, normTier);
    const ed = resolveDailyEdition(dk, normMode, normTier, bankSize);

    const existing = save.slots[targetSlotIndex];
    if (existing && existing.puzzleInstanceId === ed.puzzleInstanceId) {
      return switchToSlot(targetSlotIndex);
    }

    if (!confirmed && hasUnfinishedDraft(targetSlotIndex)) {
      const conf = buildOverwriteConfirmation(targetSlotIndex, {
        kind: 'daily',
        mode: normMode,
        tier: normTier,
        dateKey: dk,
        puzzleInstanceId: ed.puzzleInstanceId,
      });
      ui.pendingConfirmation = conf;
      ui.pendingActionPayload = { action: 'openDaily', args: { mode: normMode, tier: normTier, dateKey: dk } };
      return { ok: false, needsConfirmation: true, confirmation: conf };
    }

    const fresh = createFreshSlotRecord({
      puzzleInstanceId: ed.puzzleInstanceId,
      seedIdx: ed.seedIdx,
      transformSeed: ed.transformSeed,
      mode: normMode,
      tier: normTier,
      dateKey: dk,
      isIntroSeed: false,
    });
    return mountSlot(targetSlotIndex, fresh);
  }

  function openFreeIssue({ mode = 'classic', tier = 'easy', confirmed = false, issueId = null } = {}) {
    const normMode = normalizeMode(mode);
    const normTier = normalizeTier(tier);
    const targetSlotIndex = SLOT_FREE_OR_INTRO;

    if (!confirmed && hasUnfinishedDraft(targetSlotIndex)) {
      const conf = buildOverwriteConfirmation(targetSlotIndex, {
        kind: 'free',
        mode: normMode,
        tier: normTier,
        dateKey: null,
      });
      ui.pendingConfirmation = conf;
      ui.pendingActionPayload = { action: 'openFreeIssue', args: { mode: normMode, tier: normTier, issueId } };
      return { ok: false, needsConfirmation: true, confirmation: conf };
    }

    const bucketKey = `${normMode}_${normTier}`;
    const nextCounter = issueId !== null ? Number(issueId) : ((save.freeIssueCounters[bucketKey] || 0) + 1);
    save.freeIssueCounters[bucketKey] = Math.max(save.freeIssueCounters[bucketKey] || 0, nextCounter);
    const bankSize = getSeedCount(normMode, normTier);
    const seedIdx = drawFromFreeShuffleBag(save.freeShuffleBags, normMode, normTier, bankSize, nextCounter);
    const xSeed = getFreeTransformSeed(normMode, normTier, nextCounter);
    const puzzleInstanceId = makeFreeInstanceId(normMode, normTier, nextCounter);

    const fresh = createFreshSlotRecord({
      puzzleInstanceId,
      seedIdx,
      transformSeed: xSeed,
      mode: normMode,
      tier: normTier,
      dateKey: null,
      isIntroSeed: false,
    });
    return mountSlot(targetSlotIndex, fresh);
  }

  // Rung-4 Curated Intro Seed #513 ('Alpha Fault Primer') lives strictly in Slot 3 (CD-WF6-11).
  function openIntroAlpha({ confirmed = false } = {}) {
    const targetSlotIndex = SLOT_FREE_OR_INTRO;
    const existing = save.slots[targetSlotIndex];
    if (existing && existing.puzzleInstanceId === INTRO_ALPHA_SEED_ID) {
      return switchToSlot(targetSlotIndex);
    }

    if (!confirmed && hasUnfinishedDraft(targetSlotIndex)) {
      const conf = buildOverwriteConfirmation(targetSlotIndex, {
        kind: 'intro',
        mode: 'vein',
        tier: 'easy',
        dateKey: null,
        puzzleInstanceId: INTRO_ALPHA_SEED_ID,
      });
      ui.pendingConfirmation = conf;
      ui.pendingActionPayload = { action: 'openIntroAlpha', args: {} };
      return { ok: false, needsConfirmation: true, confirmation: conf };
    }

    const fresh = createFreshSlotRecord({
      puzzleInstanceId: INTRO_ALPHA_SEED_ID,
      seedIdx: 512,
      transformSeed: 0,
      mode: 'vein',
      tier: 'easy',
      dateKey: null,
      isIntroSeed: true,
    });
    return mountSlot(targetSlotIndex, fresh);
  }

  // Lossless cross-slot switch (Slot 0 <-> Slot 1 <-> Slot 2) with zero confirmation.
  function switchToSlot(slotIndex) {
    if (![0, 1, 2].includes(slotIndex) || !save.slots[slotIndex]) {
      return { ok: false, reason: 'empty_slot' };
    }
    stopTimerAndFlush();
    save.activeSlotIndex = slotIndex;
    ensureRuntimePuzzle(slotIndex);
    ui.paused = false;
    ui.drawerAutoPaused = false;
    ui.screen = save.slots[slotIndex].solved ? 'solved' : 'desk';
    ui.pendingConfirmation = null;
    ui.pendingActionPayload = null;
    ui.consultDock = { kind: 'IDLE' };
    ui.activeHint = null;
    ui.proofreadErrors.fill(0);
    ui.lastEvents = [];
    houseSweepLastMs.fill(-Infinity);
    startTimerIfEligible();
    persistNow();
    return { ok: true, slotIndex, slot: save.slots[slotIndex] };
  }

  function restartIssue({ confirmed = true } = {}) {
    const slot = getActiveSlot();
    if (!slot) return { ok: false, reason: 'no_active_slot' };
    if (!confirmed) {
      const conf = {
        kind: 'restart_issue',
        puzzleInstanceId: slot.puzzleInstanceId,
        message: 'Restart this issue from the beginning? Restarted editions forfeit Clean Ink, Pure Newsprint, and Best Time records.',
        keepLabel: 'Keep Current',
        confirmLabel: 'Restart Issue',
      };
      ui.pendingConfirmation = conf;
      ui.pendingActionPayload = { action: 'restartIssue', args: {} };
      return { ok: false, needsConfirmation: true, confirmation: conf };
    }

    stopTimerAndFlush();
    const rt = ensureRuntimePuzzle(save.activeSlotIndex);
    const flag = getOrCreateAttemptFlag(slot.puzzleInstanceId);
    flag.everRestarted = true;
    if (!slot.cleanInkEligible || slot.hintsUsed > 0 || slot.nudgesUsed > 0 || slot.proofreadCount > 0) {
      flag.everAssisted = true;
    }
    flag.updatedAt = nowFn();

    const zero81 = new Array(CELL_COUNT).fill(0);
    slot.grid = Array.from(rt.givens);
    slot.manualNotes = zero81.slice();
    slot.hintEliminatedMask = zero81.slice();
    slot.smudges = zero81.slice();
    slot.undoStack = [];
    slot.redoStack = [];
    slot.lastCleanBoardSnapshot = encodeCleanSnapshot({
      grid: slot.grid,
      manualNotes: zero81,
      hintEliminatedMask: zero81,
      smudges: zero81,
      moveCount: 0,
    });
    slot.elapsedMs = 0;
    slot.firstMoveArmed = false;
    slot.cleanInkEligible = false;
    slot.pureNewsprintEligible = false;
    slot.restarted = true;
    slot.boxEvents = new Array(9).fill(0);
    slot.solved = false;
    slot.practiceReplay = false;
    slot.newlyUnlockedClippingId = null;
    slot.moveCount = 0;
    slot.updatedAt = nowFn();

    ui.paused = false;
    ui.drawerAutoPaused = false;
    ui.screen = 'desk';
    ui.pendingConfirmation = null;
    ui.pendingActionPayload = null;
    ui.consultDock = { kind: 'IDLE' };
    ui.activeHint = null;
    ui.proofreadErrors.fill(0);
    ui.lastCompletion = null;
    ui.lastEvents = [];
    houseSweepLastMs.fill(-Infinity);
    startTimerIfEligible();
    persistNow();
    return { ok: true, slot, attemptFlag: { ...flag } };
  }

  function confirmPendingAction() {
    const payload = ui.pendingActionPayload;
    ui.pendingConfirmation = null;
    ui.pendingActionPayload = null;
    if (!payload) return { ok: false, reason: 'no_pending' };
    if (payload.action === 'openDaily') return openDaily({ ...payload.args, confirmed: true });
    if (payload.action === 'openFreeIssue') return openFreeIssue({ ...payload.args, confirmed: true });
    if (payload.action === 'openIntroAlpha') return openIntroAlpha({ ...payload.args, confirmed: true });
    if (payload.action === 'restartIssue') return restartIssue({ ...payload.args, confirmed: true });
    if (payload.action === 'proofreadBoard') return proofreadBoard({ ...payload.args, confirmed: true });
    if (payload.action === 'rewindToLastClean') return rewindToLastClean({ ...payload.args, confirmed: true });
    return { ok: false, reason: 'unknown_pending' };
  }

  function cancelPendingAction() {
    const had = ui.pendingConfirmation !== null;
    ui.pendingConfirmation = null;
    ui.pendingActionPayload = null;
    return { ok: true, cancelled: had };
  }

  function clearHintEliminatedMaskUndoable(slot) {
    const elimMaskChanges = [];
    for (let i = 0; i < CELL_COUNT; i++) {
      if (slot.hintEliminatedMask[i] !== 0) {
        elimMaskChanges.push({ cell: i, prev: slot.hintEliminatedMask[i], next: 0 });
        slot.hintEliminatedMask[i] = 0;
      }
    }
    return elimMaskChanges;
  }

  function pushUndo(slot, frame) {
    slot.undoStack.push(frame);
    if (slot.undoStack.length > BUDGETS.undoStackLimit) {
      slot.undoStack.splice(0, slot.undoStack.length - BUDGETS.undoStackLimit);
    }
    slot.redoStack = [];
  }

  function finalizeCompletion(slot) {
    stopTimerAndFlush();
    const now = nowFn();
    slot.solved = true;
    slot.updatedAt = now;
    ui.screen = 'solved';
    ui.consultDock = { kind: 'IDLE' };
    ui.activeHint = null;

    const flag = getOrCreateAttemptFlag(slot.puzzleInstanceId);
    const everRestarted = Boolean(flag.everRestarted || slot.restarted);
    const everAssisted = Boolean(flag.everAssisted || !slot.cleanInkEligible || slot.hintsUsed > 0 || slot.nudgesUsed > 0 || slot.proofreadCount > 0);
    const cleanInk = Boolean(slot.cleanInkEligible && !everRestarted && !everAssisted);
    const pureNewsprint = Boolean(slot.pureNewsprintEligible && cleanInk);
    const relaxed = Boolean(slot.relaxedTouched);
    const isDaily = slot.dateKey !== null && !slot.isIntroSeed;

    const ledger = slot.mode === 'vein' ? save.ledgers.vein : save.ledgers.classic;
    const totalSolvesBefore = save.ledgers.classic.totalSolves + save.ledgers.vein.totalSolves;
    const veinSolvesBefore = save.ledgers.vein.veinSolves;

    const lockKey = isDaily ? `${slot.dateKey}|${slot.tier}` : null;
    const alreadyLocked = Boolean(lockKey && ledger.dailyFirstFinishLock[lockKey]);
    // W6-S3-04: Track monotonic everSolved so Free Issues and Alpha Fault Primer (#513) replays
    // log honestly as Practice Replay without inflating totalSolves or veinSolves.
    const practiceReplay = Boolean(alreadyLocked || flag.everSolved);

    if (!practiceReplay) {
      ledger.totalSolves += 1;
      if (slot.mode === 'vein') ledger.veinSolves = ledger.totalSolves;
      if (cleanInk) ledger.cleanInkSolves += 1;
      if (pureNewsprint) ledger.pureNewsprintSolves += 1;

      if (!relaxed && !everRestarted && slot.elapsedMs > 0) {
        const prevBest = ledger.bestTimesMs[slot.tier];
        if (prevBest === null || slot.elapsedMs < prevBest) {
          ledger.bestTimesMs[slot.tier] = slot.elapsedMs;
        }
      }

      if (isDaily) {
        const record = {
          completedAt: now,
          elapsedMs: relaxed ? null : slot.elapsedMs,
          cleanInk,
          pureNewsprint,
          relaxed,
          restarted: everRestarted,
          hintsUsed: slot.hintsUsed,
          nudgesUsed: slot.nudgesUsed,
          proofreadCount: slot.proofreadCount,
        };
        ledger.dailyFirstFinishLock[lockKey] = record;
        if (!ledger.dailyCompleted[slot.dateKey]) ledger.dailyCompleted[slot.dateKey] = {};
        ledger.dailyCompleted[slot.dateKey][slot.tier] = record;
        const streak = computeDailyStreak(Object.keys(ledger.dailyCompleted), getTodayDateKey());
        ledger.currentStreak = streak.currentStreak;
        ledger.bestStreak = Math.max(ledger.bestStreak, streak.bestStreak);
        ledger.lastCompletedDateKey = streak.lastCompletedDateKey;
      }
    }

    flag.everSolved = true;
    flag.updatedAt = now;

    // Press Clipping award strictly gated on !attemptFlags[id].clippingClaimed (R10, W6-P-N02)
    let newlyUnlockedClipping = null;
    if (!flag.clippingClaimed && !save.clippings.claimedInstanceIds.includes(slot.puzzleInstanceId)) {
      newlyUnlockedClipping = pickNextClippingId(save.clippings.unlocked, {
        mode: slot.mode,
        totalSolvesBefore,
        veinSolvesBefore,
      });
      flag.clippingClaimed = true;
      flag.updatedAt = now;
      save.clippings.claimedInstanceIds.push(slot.puzzleInstanceId);
      if (newlyUnlockedClipping !== null) {
        save.clippings.unlocked.push(newlyUnlockedClipping);
        save.clippings.unlocked.sort((a, b) => a - b);
      }
    }

    // W6-P-N05 (CD-WF6-19): Persist solved replay/clipping metadata on the slot across reloads
    slot.practiceReplay = practiceReplay;
    slot.newlyUnlockedClippingId = newlyUnlockedClipping;

    const badges = [];
    if (practiceReplay) badges.push('Practice Replay');
    if (everRestarted) badges.push('Restarted Edition');
    if (relaxed) badges.push('Relaxed Edition');
    if (cleanInk) badges.push('Clean Ink');
    if (pureNewsprint) badges.push('Pure Newsprint');

    ui.lastCompletion = {
      puzzleInstanceId: slot.puzzleInstanceId,
      mode: slot.mode,
      tier: slot.tier,
      dateKey: slot.dateKey,
      elapsedMs: relaxed ? null : slot.elapsedMs,
      cleanInk,
      pureNewsprint,
      relaxed,
      restarted: everRestarted,
      practiceReplay,
      hintsUsed: slot.hintsUsed,
      nudgesUsed: slot.nudgesUsed,
      proofreadCount: slot.proofreadCount,
      badges,
      newlyUnlockedClipping,
      newlyUnlockedClippingId: newlyUnlockedClipping,
      boxEvents: slot.boxEvents.slice(),
    };
    return ui.lastCompletion;
  }

  function placeDigit(cell, digit) {
    const slot = getActiveSlot();
    if (!slot || slot.solved) return { ok: false, reason: 'inactive' };
    if (cell < 0 || cell >= CELL_COUNT || digit < 1 || digit > 9) return { ok: false, reason: 'invalid_arg' };
    const rt = ensureRuntimePuzzle(save.activeSlotIndex);
    if (rt.givens[cell] !== 0) return { ok: false, refused: 'given' };

    const prev = slot.grid[cell] | 0;
    if (prev === digit) return { ok: true, noop: true };

    if (!slot.firstMoveArmed) {
      slot.firstMoveArmed = true;
      startTimerIfEligible();
    } else {
      flushWallClockTimer();
    }

    const pre = captureSensoryPre(slot);
    slot.grid[cell] = digit;
    // W6-S3-02: overwriting an existing digit invalidates prior hint eliminations derived under it (undoable)
    const elimMaskChanges = prev !== 0 ? clearHintEliminatedMaskUndoable(slot) : null;
    slot.moveCount += 1;
    slot.updatedAt = nowFn();
    const undoFrame = { k: 'd', c: cell, p: prev, n: digit };
    if (elimMaskChanges && elimMaskChanges.length > 0) undoFrame.e = elimMaskChanges;
    pushUndo(slot, undoFrame);

    // Clear stale proofread mark on edited cell unless Auto-Check immediately re-evaluates it
    clearActiveConsultOnMutation();
    ui.proofreadErrors[cell] = 0;
    if (save.prefs.autoCheck && !save.prefs.pureNewsprint) {
      const sol = readSolution(save.activeSlotIndex, 'auto_check');
      markAssisted(slot);
      if (digit !== sol[cell]) {
        ui.proofreadErrors[cell] = 1;
        slot.boxEvents[CELL_BOX[cell]] = 2;
      }
    }

    refreshCleanSnapshotIfClean(slot);
    const post = evaluateSensoryPost(slot, pre, true);
    persistNow();
    return {
      ok: true,
      cell,
      prev,
      next: digit,
      completion: post.completion,
      conflicts: post.conflicts.count,
      events: post.events,
      consultDock: ui.consultDock,
    };
  }

  function toggleNote(cell, digit) {
    const slot = getActiveSlot();
    if (!slot || slot.solved) return { ok: false, reason: 'inactive' };
    if (cell < 0 || cell >= CELL_COUNT || digit < 1 || digit > 9) return { ok: false, reason: 'invalid_arg' };
    const rt = ensureRuntimePuzzle(save.activeSlotIndex);
    if (rt.givens[cell] !== 0) return { ok: false, refused: 'given' };
    if (slot.grid[cell] !== 0) {
      return {
        ok: false,
        reason: 'occupied_player_cell',
        message: `Row ${CELL_ROW[cell] + 1} Col ${CELL_COL[cell] + 1} holds ${slot.grid[cell]} — Erase before adding notes.`,
      };
    }

    const bit = DIGIT_BIT[digit];
    // Standard R7 mode: tapping a peer-blocked candidate fires a 220 ms informative pulse (WF-6 Section 2.6)
    if (!save.prefs.pureNewsprint && (derivedValidMask(slot.grid, cell, slot.mode) & bit) === 0) {
      const peers = isVeinMode(slot.mode) ? PEERS_VEIN[cell] : PEERS_CLASSIC[cell];
      const blockingPeers = [];
      const houseLabels = new Set();
      for (let i = 0; i < peers.length; i++) {
        const p = peers[i];
        if ((slot.grid[p] | 0) === digit) {
          blockingPeers.push(p);
          if (CELL_ROW[p] === CELL_ROW[cell]) houseLabels.add(`Row ${CELL_ROW[cell] + 1}`);
          if (CELL_COL[p] === CELL_COL[cell]) houseLabels.add(`Col ${CELL_COL[cell] + 1}`);
          if (CELL_BOX[p] === CELL_BOX[cell]) houseLabels.add(`Box ${CELL_BOX[cell] + 1}`);
          if (isVeinMode(slot.mode) && IS_VEIN_CELL[cell] && IS_VEIN_CELL[p]) houseLabels.add(HOUSES[VEIN_HOUSE_INDEX].label);
        }
      }
      const housesArr = Array.from(houseLabels);
      return {
        ok: false,
        reason: 'peer_blocked',
        cell,
        digit,
        blockingPeers,
        blockingHouses: housesArr,
        pulseMs: 220,
        message: `Blocked by ${digit} in ${housesArr.join(' / ')}`,
      };
    }

    if (!slot.firstMoveArmed) {
      slot.firstMoveArmed = true;
      startTimerIfEligible();
    } else {
      flushWallClockTimer();
    }

    const prev = slot.manualNotes[cell] & ALL_DIGITS_MASK;
    const next = prev ^ bit;
    slot.manualNotes[cell] = next;
    slot.moveCount += 1;
    slot.updatedAt = nowFn();
    save.prefs.notesToggledEver = true;
    clearActiveConsultOnMutation();
    pushUndo(slot, { k: 'n', c: cell, p: prev, n: next });
    refreshCleanSnapshotIfClean(slot);
    persistNow();
    return { ok: true, cell, digit, prev, next };
  }

  function eraseCell(cell) {
    const slot = getActiveSlot();
    if (!slot || slot.solved) return { ok: false, reason: 'inactive' };
    if (cell < 0 || cell >= CELL_COUNT) return { ok: false, reason: 'invalid_arg' };
    const rt = ensureRuntimePuzzle(save.activeSlotIndex);
    if (rt.givens[cell] !== 0) return { ok: false, refused: 'given' };

    flushWallClockTimer();
    const prevVal = slot.grid[cell] | 0;
    if (prevVal !== 0) {
      // R7: clearing grid[cell] preserves hidden own-cell manualNotes[cell] underneath so they resurface cleanly!
      const pre = captureSensoryPre(slot);
      const prevSmudge = slot.smudges[cell] | 0;
      slot.grid[cell] = 0;
      slot.smudges[cell] = 1;
      clearActiveConsultOnMutation();
      ui.proofreadErrors[cell] = 0;
      // W6-S3-02: manually erasing a digit invalidates prior hint eliminations derived under it (undoable)
      const elimMaskChanges = clearHintEliminatedMaskUndoable(slot);
      slot.boxEvents[CELL_BOX[cell]] = Math.max(slot.boxEvents[CELL_BOX[cell]], 1);
      slot.moveCount += 1;
      slot.updatedAt = nowFn();
      const undoFrame = { k: 'e', c: cell, p: prevVal, ps: prevSmudge };
      if (elimMaskChanges.length > 0) undoFrame.e = elimMaskChanges;
      pushUndo(slot, undoFrame);
      refreshCleanSnapshotIfClean(slot);
      const post = evaluateSensoryPost(slot, pre, false);
      persistNow();
      return {
        ok: true,
        cleared: 'digit',
        cell,
        prev: prevVal,
        resurfacedNotes: getVisibleNotes(cell),
        events: post.events,
      };
    }
    const prevNote = slot.manualNotes[cell] & ALL_DIGITS_MASK;
    if (prevNote !== 0) {
      // CD-WF4-05: clearing notes on an empty cell NEVER triggers a full-cell eraser smudge
      slot.manualNotes[cell] = 0;
      slot.moveCount += 1;
      slot.updatedAt = nowFn();
      clearActiveConsultOnMutation();
      pushUndo(slot, { k: 'n', c: cell, p: prevNote, n: 0 });
      refreshCleanSnapshotIfClean(slot);
      persistNow();
      return { ok: true, cleared: 'notes', cell, prev: prevNote };
    }
    return { ok: true, noop: true };
  }

  // W6-S3-02 & CD-WF6-01: 4-Stage Note-Aware Smart Hint (Free Stage 0 observable-only, Stage 1 Nudge forfeits Clean Ink)
  function requestHint() {
    const slot = getActiveSlot();
    if (!slot || slot.solved) return { ok: false, reason: 'inactive' };
    flushWallClockTimer();

    // Strictly NEVER passes or reads hidden solution[]
    const hint = getSmartHint({
      grid: slot.grid,
      manualNotes: slot.manualNotes,
      hintEliminatedMask: slot.hintEliminatedMask,
      mode: slot.mode,
      pureNewsprint: save.prefs.pureNewsprint,
    });

    if (hint.kind === 'stage0') {
      ui.activeHint = { stage: 0, hint, countedExplain: false };
      ui.consultDock = {
        kind: 'HINT_A',
        stage: 0,
        hint,
        suggestProofread: hint.stage0Kind === 'no_logical_step',
      };
      return { ok: true, stage: 0, cleanInkSafe: true, hint };
    }

    // CD-WF6-01: Stage-1 Nudge immediately latches cleanInkEligible = false & pureNewsprintEligible = false,
    // tracking nudgesUsed separately from hintsUsed! Also arms Move-0 clock per wf-2/CONTRACT.md:153.
    if (!slot.firstMoveArmed) {
      slot.firstMoveArmed = true;
      startTimerIfEligible();
    }
    markAssisted(slot);
    slot.nudgesUsed += 1;
    slot.updatedAt = nowFn();
    ui.activeHint = { stage: 1, hint, countedExplain: false };
    ui.consultDock = { kind: 'HINT_A', stage: 1, hint };
    persistNow();
    return { ok: true, stage: 1, cleanInkSafe: false, hint };
  }

  function advanceHintToExplain() {
    const slot = getActiveSlot();
    if (!slot || slot.solved || !ui.activeHint || ui.activeHint.stage < 1) {
      return { ok: false, reason: 'no_nudge_active' };
    }
    flushWallClockTimer();
    const { hint } = ui.activeHint;
    ui.activeHint.stage = 2;
    if (!ui.activeHint.countedExplain) {
      slot.hintsUsed += 1;
      ui.activeHint.countedExplain = true;
    }
    markAssisted(slot);
    const targets = hint.stage2 && hint.stage2.targetCells ? hint.stage2.targetCells : [];
    for (let i = 0; i < targets.length; i++) slot.boxEvents[CELL_BOX[targets[i]]] = 2;
    slot.updatedAt = nowFn();
    ui.consultDock = { kind: 'HINT_A', stage: 2, hint };
    persistNow();
    return { ok: true, stage: 2, hint };
  }

  function applyActiveHint() {
    const slot = getActiveSlot();
    if (!slot || slot.solved || !ui.activeHint) return { ok: false, reason: 'no_active_hint' };
    const { hint } = ui.activeHint;
    if (hint.kind === 'stage0' && hint.stage0Kind !== 'stale_notes') {
      return { ok: false, reason: 'not_applicable' };
    }
    flushWallClockTimer();

    const pre = captureSensoryPre(slot);
    const prevBoxEvents = slot.boxEvents.slice();
    const delta = applyHintStep({
      grid: slot.grid,
      manualNotes: slot.manualNotes,
      hintEliminatedMask: slot.hintEliminatedMask,
      hint,
      pureNewsprint: save.prefs.pureNewsprint,
    });
    if (!delta.applied) return { ok: false, reason: 'noop' };

    // W6-S3-02 (CD-WF6-20): Defense-in-depth — Stage-0B stale_notes must NEVER add unseen candidate bits,
    // and any hint path that adds unseen candidates must mark the attempt assisted.
    let addedUnseenCandidates = delta.noteChanges.some((ch) => ((ch.next & ~ch.prev) & ALL_DIGITS_MASK) !== 0);
    if (hint.stage0Kind === 'stale_notes' && addedUnseenCandidates) {
      for (let i = 0; i < delta.noteChanges.length; i++) {
        const ch = delta.noteChanges[i];
        const prunedOnly = (ch.prev & ch.next) & ALL_DIGITS_MASK;
        slot.manualNotes[ch.cell] = prunedOnly;
        ch.next = prunedOnly;
      }
      delta.noteChanges = delta.noteChanges.filter((ch) => ch.next !== ch.prev);
      addedUnseenCandidates = false;
      if (delta.noteChanges.length === 0) return { ok: false, reason: 'noop' };
    }

    if (hint.stage0Kind === 'ok' || addedUnseenCandidates) {
      markAssisted(slot);
      if (hint.stage0Kind === 'ok') {
        if (!ui.activeHint.countedExplain) {
          slot.hintsUsed += 1;
          ui.activeHint.countedExplain = true;
        }
        for (const ch of delta.gridChanges) {
          slot.boxEvents[CELL_BOX[ch.cell]] = 2;
          ui.proofreadErrors[ch.cell] = 0;
        }
        for (const ch of delta.elimMaskChanges) slot.boxEvents[CELL_BOX[ch.cell]] = 2;
        if (!slot.firstMoveArmed && delta.gridChanges.length > 0) {
          slot.firstMoveArmed = true;
          startTimerIfEligible();
        }
      }
    }

    slot.moveCount += 1;
    slot.updatedAt = nowFn();
    pushUndo(slot, {
      k: 'h',
      g: delta.gridChanges,
      n: delta.noteChanges,
      e: delta.elimMaskChanges,
      pb: prevBoxEvents,
      nb: slot.boxEvents.slice(),
    });
    ui.activeHint = null;
    ui.consultDock = { kind: 'IDLE' };
    refreshCleanSnapshotIfClean(slot);

    const post = evaluateSensoryPost(slot, pre, delta.gridChanges.length > 0);
    persistNow();
    return {
      ok: true,
      delta,
      targetNotesWereEmpty: Boolean(delta.targetNotesWereEmpty),
      completion: post.completion,
      events: post.events,
    };
  }

  function dismissConsultDock() {
    ui.activeHint = null;
    ui.consultDock = { kind: 'IDLE' };
    return { ok: true };
  }

  // W6-S3-02: Editorial Proofread (Check) — Move-0 pureNewsprintEligible guard + explicit solution[] comparison
  function proofreadBoard({ confirmed = false } = {}) {
    const slot = getActiveSlot();
    if (!slot || slot.solved) return { ok: false, reason: 'inactive' };

    // WF-6 Section 2.2: Move-0 / first-check Pure Newsprint confirmation guard (zero solution[] reads until confirmed)
    if (slot.pureNewsprintEligible && slot.proofreadCount === 0 && !confirmed) {
      const conf = {
        kind: 'proofread_pure_newsprint',
        message: 'Editorial Proofread compares against the solution key and forfeits Clean Ink & Pure Newsprint seals.',
        confirmLabel: 'Check Board Now',
        cancelLabel: 'Keep Solving',
      };
      ui.pendingConfirmation = conf;
      ui.pendingActionPayload = { action: 'proofreadBoard', args: {} };
      return { ok: false, needsConfirmation: true, confirmation: conf };
    }

    if (!slot.firstMoveArmed) {
      slot.firstMoveArmed = true;
      startTimerIfEligible();
    } else {
      flushWallClockTimer();
    }
    const rt = ensureRuntimePuzzle(save.activeSlotIndex);
    const sol = readSolution(save.activeSlotIndex, 'proofread');
    markAssisted(slot);
    slot.proofreadCount += 1;
    slot.updatedAt = nowFn();

    ui.proofreadErrors.fill(0);
    const wrongCells = [];
    for (let i = 0; i < CELL_COUNT; i++) {
      if (rt.givens[i] === 0 && slot.grid[i] !== 0 && slot.grid[i] !== sol[i]) {
        ui.proofreadErrors[i] = 1;
        wrongCells.push(i);
        slot.boxEvents[CELL_BOX[i]] = 2;
      }
    }

    const decodedClean = decodeCleanSnapshot(slot.lastCleanBoardSnapshot);
    const rewindDeltaMoves = decodedClean ? Math.max(0, slot.moveCount - decodedClean.moveCount) : 0;

    ui.activeHint = null;
    ui.consultDock = wrongCells.length > 0
      ? { kind: 'PROOFREAD_ERRORS', wrongCells, rewindDeltaMoves }
      : { kind: 'PROOFREAD_CLEAN', wrongCells: [] };
    persistNow();
    return {
      ok: true,
      wrongCells,
      clean: wrongCells.length === 0,
      rewindDeltaMoves,
      consultDock: ui.consultDock,
    };
  }

  // R7 Derived-Mask safe Clear Marked Errors: clears grid[c] ONLY, leaving manualNotes[c] intact to resurface
  function clearMarkedErrors() {
    const slot = getActiveSlot();
    if (!slot || slot.solved) return { ok: false, reason: 'inactive' };
    const rt = ensureRuntimePuzzle(save.activeSlotIndex);
    flushWallClockTimer();

    const gridChanges = [];
    const smudgeChanges = [];
    for (let i = 0; i < CELL_COUNT; i++) {
      if (ui.proofreadErrors[i] === 1 && rt.givens[i] === 0 && slot.grid[i] !== 0) {
        const prevVal = slot.grid[i];
        const prevSmudge = slot.smudges[i];
        slot.grid[i] = 0;
        slot.smudges[i] = 1;
        ui.proofreadErrors[i] = 0;
        gridChanges.push({ cell: i, prev: prevVal, next: 0 });
        if (prevSmudge !== 1) smudgeChanges.push({ cell: i, prev: prevSmudge, next: 1 });
      }
    }
    if (gridChanges.length === 0) return { ok: false, reason: 'no_marked_errors' };

    // Clear hintEliminatedMask atomically (undoable) so no elimination derived under a wrong digit lingers
    const elimMaskChanges = clearHintEliminatedMaskUndoable(slot);

    slot.moveCount += 1;
    slot.updatedAt = nowFn();
    pushUndo(slot, { k: 'c', g: gridChanges, s: smudgeChanges, e: elimMaskChanges });
    ui.consultDock = { kind: 'IDLE' };
    refreshCleanSnapshotIfClean(slot);
    persistNow();
    return { ok: true, clearedCells: gridChanges.map((ch) => ch.cell) };
  }

  // W6-S3-02: Rewind to Last Clean State using dedicated ~250 B lastCleanBoardSnapshot (survives >200 undo moves!)
  function rewindToLastClean({ confirmed = true } = {}) {
    const slot = getActiveSlot();
    if (!slot || slot.solved) return { ok: false, reason: 'inactive' };
    const decoded = decodeCleanSnapshot(slot.lastCleanBoardSnapshot);
    if (!decoded) return { ok: false, reason: 'no_clean_snapshot' };

    const movesDelta = Math.max(0, slot.moveCount - decoded.moveCount);
    if (!confirmed) {
      const conf = {
        kind: 'rewind_clean',
        movesDelta,
        message: `Rewind ${movesDelta} move${movesDelta === 1 ? '' : 's'} back to your last error-free board state?`,
        keepLabel: 'Keep Solving',
        confirmLabel: 'Rewind to Last Clean',
      };
      ui.pendingConfirmation = conf;
      ui.pendingActionPayload = { action: 'rewindToLastClean', args: {} };
      return { ok: false, needsConfirmation: true, confirmation: conf };
    }

    flushWallClockTimer();
    const prevSnapshot = encodeCleanSnapshot({
      grid: slot.grid,
      manualNotes: slot.manualNotes,
      hintEliminatedMask: slot.hintEliminatedMask,
      smudges: slot.smudges,
      moveCount: slot.moveCount,
    });
    const nextSnapshot = slot.lastCleanBoardSnapshot;

    slot.grid = Array.from(decoded.grid);
    slot.manualNotes = Array.from(decoded.manualNotes);
    slot.hintEliminatedMask = Array.from(decoded.hintEliminatedMask);
    slot.smudges = Array.from(decoded.smudges);
    slot.moveCount = decoded.moveCount;
    slot.updatedAt = nowFn();
    ui.proofreadErrors.fill(0);
    ui.activeHint = null;
    ui.consultDock = { kind: 'IDLE' };
    markAssisted(slot);

    // Push 1 atomic undo frame so even Rewind Clean itself can be Undone!
    pushUndo(slot, { k: 'w', p: prevSnapshot, n: nextSnapshot });
    persistNow();
    return { ok: true, movesDelta, restoredMoveCount: decoded.moveCount };
  }

  function applyUndoFrame(slot, frame, isRedo) {
    if (frame.k === 'd') {
      slot.grid[frame.c] = isRedo ? frame.n : frame.p;
      if (frame.e) {
        for (let i = 0; i < frame.e.length; i++) {
          const ch = frame.e[i];
          slot.hintEliminatedMask[ch.cell] = isRedo ? ch.next : ch.prev;
        }
      }
      ui.proofreadErrors[frame.c] = 0;
    } else if (frame.k === 'e') {
      slot.grid[frame.c] = isRedo ? 0 : frame.p;
      slot.smudges[frame.c] = isRedo ? 1 : frame.ps;
      if (frame.e) {
        for (let i = 0; i < frame.e.length; i++) {
          const ch = frame.e[i];
          slot.hintEliminatedMask[ch.cell] = isRedo ? ch.next : ch.prev;
        }
      }
      ui.proofreadErrors[frame.c] = 0;
    } else if (frame.k === 'n') {
      slot.manualNotes[frame.c] = isRedo ? frame.n : frame.p;
    } else if (frame.k === 'b') {
      // Atomic Standard -> Pure Newsprint note-bake undo/redo
      for (let i = 0; i < frame.ch.length; i++) {
        const ch = frame.ch[i];
        slot.manualNotes[ch.c] = isRedo ? ch.n : ch.p;
      }
    } else if (frame.k === 'h') {
      for (let i = 0; i < frame.g.length; i++) {
        const ch = frame.g[i];
        slot.grid[ch.cell] = isRedo ? ch.next : ch.prev;
        ui.proofreadErrors[ch.cell] = 0;
      }
      for (let i = 0; i < frame.n.length; i++) {
        const ch = frame.n[i];
        slot.manualNotes[ch.cell] = isRedo ? ch.next : ch.prev;
      }
      for (let i = 0; i < frame.e.length; i++) {
        const ch = frame.e[i];
        slot.hintEliminatedMask[ch.cell] = isRedo ? ch.next : ch.prev;
      }
      if (frame.pb && frame.nb) {
        slot.boxEvents = (isRedo ? frame.nb : frame.pb).slice();
      }
    } else if (frame.k === 'c') {
      for (let i = 0; i < frame.g.length; i++) {
        const ch = frame.g[i];
        slot.grid[ch.cell] = isRedo ? ch.next : ch.prev;
      }
      for (let i = 0; i < frame.s.length; i++) {
        const ch = frame.s[i];
        slot.smudges[ch.cell] = isRedo ? ch.next : ch.prev;
      }
      for (let i = 0; i < frame.e.length; i++) {
        const ch = frame.e[i];
        slot.hintEliminatedMask[ch.cell] = isRedo ? ch.next : ch.prev;
      }
      ui.proofreadErrors.fill(0);
    } else if (frame.k === 'w') {
      const snap = decodeCleanSnapshot(isRedo ? frame.n : frame.p);
      if (snap) {
        slot.grid = Array.from(snap.grid);
        slot.manualNotes = Array.from(snap.manualNotes);
        slot.hintEliminatedMask = Array.from(snap.hintEliminatedMask);
        slot.smudges = Array.from(snap.smudges);
        slot.moveCount = snap.moveCount;
      }
      ui.proofreadErrors.fill(0);
    }
  }

  function extractUndoRedoCells(prevGrid, prevNotes, prevSmudges, slot, frame) {
    const cells = [];
    for (let i = 0; i < CELL_COUNT; i++) {
      if (
        prevGrid[i] !== slot.grid[i]
        || prevNotes[i] !== slot.manualNotes[i]
        || prevSmudges[i] !== slot.smudges[i]
      ) {
        cells.push(i);
      }
    }
    if (cells.length === 0 && frame) {
      if (Number.isInteger(frame.c) && frame.c >= 0 && frame.c < CELL_COUNT) {
        cells.push(frame.c);
      } else if (Array.isArray(frame.e) && frame.e.length > 0) {
        const seen = new Set();
        for (let i = 0; i < frame.e.length; i++) {
          const c = frame.e[i] && frame.e[i].cell;
          if (Number.isInteger(c) && c >= 0 && c < CELL_COUNT && !seen.has(c)) {
            seen.add(c);
            cells.push(c);
          }
        }
        cells.sort((a, b) => a - b);
      }
    }
    return cells;
  }

  function undo() {
    const slot = getActiveSlot();
    if (!slot || slot.solved || slot.undoStack.length === 0) return { ok: false, reason: 'empty_undo' };
    flushWallClockTimer();
    const pre = captureSensoryPre(slot);
    const prevGrid = slot.grid.slice();
    const prevNotes = slot.manualNotes.slice();
    const prevSmudges = slot.smudges.slice();
    const frame = slot.undoStack.pop();
    applyUndoFrame(slot, frame, false);
    const cells = extractUndoRedoCells(prevGrid, prevNotes, prevSmudges, slot, frame);
    clearActiveConsultOnMutation();
    slot.redoStack.push(frame);
    slot.updatedAt = nowFn();
    refreshCleanSnapshotIfClean(slot);
    const post = evaluateSensoryPost(slot, pre, false);
    persistNow();
    return { ok: true, frame, cells, events: post.events };
  }

  function redo() {
    const slot = getActiveSlot();
    if (!slot || slot.solved || slot.redoStack.length === 0) return { ok: false, reason: 'empty_redo' };
    flushWallClockTimer();
    const pre = captureSensoryPre(slot);
    const prevGrid = slot.grid.slice();
    const prevNotes = slot.manualNotes.slice();
    const prevSmudges = slot.smudges.slice();
    const frame = slot.redoStack.pop();
    applyUndoFrame(slot, frame, true);
    const cells = extractUndoRedoCells(prevGrid, prevNotes, prevSmudges, slot, frame);
    clearActiveConsultOnMutation();
    slot.undoStack.push(frame);
    slot.updatedAt = nowFn();
    refreshCleanSnapshotIfClean(slot);
    const post = evaluateSensoryPost(slot, pre, false);
    persistNow();
    return { ok: true, frame, cells, events: post.events };
  }

  function setPencilMode(active) {
    ui.pencilMode = Boolean(active);
    if (ui.pencilMode && !save.prefs.notesToggledEver) {
      save.prefs.notesToggledEver = true;
      persistNow();
    }
    return { ok: true, pencilMode: ui.pencilMode, notesToggledEver: Boolean(save.prefs.notesToggledEver) };
  }

  function markNotesToggled() {
    if (!save.prefs.notesToggledEver) {
      save.prefs.notesToggledEver = true;
      persistNow();
    }
    return { ok: true, notesToggledEver: true };
  }

  function setPrefs(patch) {
    if (!patch || typeof patch !== 'object') return { ok: false };
    const slot = getActiveSlot();
    let bakedNoteCells = 0;
    if ('pureNewsprint' in patch) {
      const prevPN = save.prefs.pureNewsprint;
      const nextPN = Boolean(patch.pureNewsprint);
      save.prefs.pureNewsprint = nextPN;
      if (nextPN) {
        save.prefs.autoCheck = false;
        // W6-P-N04 (CD-WF6-20): Clear stale answer-key proofread carets when enabling Pure Newsprint
        ui.proofreadErrors.fill(0);
      }
      if (slot && !slot.solved) {
        if (!prevPN && nextPN) {
          // W6-S3-02: Switching Standard -> Pure Newsprint mid-solve atomically bakes visible derived notes
          // into manualNotes[c] in 1 undoable transaction so auto-pruned zombie notes NEVER resurrect!
          const bakeChanges = [];
          for (let i = 0; i < CELL_COUNT; i++) {
            if (slot.grid[i] !== 0) continue;
            const prevN = slot.manualNotes[i] & ALL_DIGITS_MASK;
            if (prevN === 0) continue;
            const baked = prevN & derivedValidMask(slot.grid, i, slot.mode);
            if (baked !== prevN) {
              slot.manualNotes[i] = baked;
              bakeChanges.push({ c: i, p: prevN, n: baked });
            }
          }
          if (bakeChanges.length > 0) {
            bakedNoteCells = bakeChanges.length;
            pushUndo(slot, { k: 'b', ch: bakeChanges });
            refreshCleanSnapshotIfClean(slot);
          }
          if (!slot.firstMoveArmed && slot.cleanInkEligible && !slot.restarted) {
            slot.pureNewsprintEligible = true;
          }
        } else if (!nextPN) {
          // Turning Pure Newsprint OFF mid-solve permanently forfeits pureNewsprintEligible (R10)
          slot.pureNewsprintEligible = false;
        }
      }
    }
    if ('relaxedDefault' in patch) {
      const nextRelax = Boolean(patch.relaxedDefault);
      save.prefs.relaxedDefault = nextRelax;
      if (slot && !slot.solved) {
        if (nextRelax) {
          stopTimerAndFlush();
          slot.relaxedTouched = true;
        } else if (!slot.firstMoveArmed && slot.moveCount === 0) {
          slot.relaxedTouched = false;
          startTimerIfEligible();
        }
      }
    }
    // OQ-WF1-03: Conflict-First remains independently toggleable inside Pure Newsprint (default ON)
    if ('conflictFirst' in patch) save.prefs.conflictFirst = Boolean(patch.conflictFirst);
    if ('autoCheck' in patch) {
      const nextAuto = save.prefs.pureNewsprint ? false : Boolean(patch.autoCheck);
      save.prefs.autoCheck = nextAuto;
      if (!nextAuto) {
        // W6-P-N04 (CD-WF6-20): Clear stale proofread carets whenever Auto-Check is disabled
        ui.proofreadErrors.fill(0);
      } else if (slot && !slot.solved) {
        const rt = ensureRuntimePuzzle(save.activeSlotIndex);
        let hasPlayerDigit = false;
        for (let i = 0; i < CELL_COUNT; i++) {
          if (rt.givens[i] === 0 && (slot.grid[i] | 0) !== 0) {
            hasPlayerDigit = true;
            break;
          }
        }
        ui.proofreadErrors.fill(0);
        // W6-S3-05: At Move 0 (zero player-placed digits), defer readSolution & Clean-Ink forfeiture until placeDigit
        if (hasPlayerDigit) {
          const sol = readSolution(save.activeSlotIndex, 'auto_check');
          markAssisted(slot);
          for (let i = 0; i < CELL_COUNT; i++) {
            if (rt.givens[i] === 0 && slot.grid[i] !== 0 && slot.grid[i] !== sol[i]) {
              ui.proofreadErrors[i] = 1;
            }
          }
        }
      }
    }
    if ('notesToggledEver' in patch) save.prefs.notesToggledEver = Boolean(patch.notesToggledEver);
    if (patch.theme === 'daylight' || patch.theme === 'night_lamp') save.prefs.theme = patch.theme;
    if ('highContrast' in patch) save.prefs.highContrast = Boolean(patch.highContrast);
    if ('largePrint' in patch) save.prefs.largePrint = Boolean(patch.largePrint);
    if (['system', 'reduced', 'full'].includes(patch.motionPref)) save.prefs.motionPref = patch.motionPref;
    if (['smart', 'digit_first', 'cell_first'].includes(patch.inputStyle)) save.prefs.inputStyle = patch.inputStyle;
    if (['standard', 'wasd', 'arrows_numpad'].includes(patch.keyboardPreset)) save.prefs.keyboardPreset = patch.keyboardPreset;
    if ('singleKeyShortcuts' in patch) save.prefs.singleKeyShortcuts = Boolean(patch.singleKeyShortcuts);
    if ('sfxEnabled' in patch) save.prefs.sfxEnabled = Boolean(patch.sfxEnabled);
    if (Number.isFinite(Number(patch.sfxVolume))) save.prefs.sfxVolume = Math.min(1, Math.max(0, Number(patch.sfxVolume)));
    if ('musicEnabled' in patch) save.prefs.musicEnabled = Boolean(patch.musicEnabled);
    if (Number.isFinite(Number(patch.musicVolume))) save.prefs.musicVolume = Math.min(1, Math.max(0, Number(patch.musicVolume)));
    if ('openDirectToDesk' in patch) save.prefs.openDirectToDesk = Boolean(patch.openDirectToDesk);
    if (patch.deskHandedness === 'right' || patch.deskHandedness === 'left') save.prefs.deskHandedness = patch.deskHandedness;

    syncRigFromPrefs();
    persistNow();
    return { ok: true, prefs: { ...save.prefs }, bakedNoteCells };
  }

  function enterDesk() {
    const slot = getActiveSlot();
    ui.paused = false;
    ui.drawerAutoPaused = false;
    ui.screen = slot && slot.solved ? 'solved' : 'desk';
    startTimerIfEligible();
    return { ok: true, screen: ui.screen, timerRunning: ui.timerRunning };
  }

  function leaveDesk() {
    stopTimerAndFlush();
    ui.paused = false;
    ui.drawerAutoPaused = false;
    ui.screen = 'cover';
    return { ok: true, screen: 'cover', timerRunning: false };
  }

  function setDrawerAutoPaused(active) {
    ui.drawerAutoPaused = Boolean(active);
    if (ui.drawerAutoPaused) stopTimerAndFlush();
    else startTimerIfEligible();
    return { ok: true, drawerAutoPaused: ui.drawerAutoPaused, timerRunning: ui.timerRunning };
  }

  function pause() {
    stopTimerAndFlush();
    ui.paused = true;
    ui.screen = 'paused';
    persistNow();
  }

  function resume() {
    ui.paused = false;
    ui.drawerAutoPaused = false;
    const slot = getActiveSlot();
    ui.screen = slot && slot.solved ? 'solved' : 'desk';
    startTimerIfEligible();
  }

  function setDateKey(dateKey) {
    overrideDateKey = dateKey;
  }

  function handleStorageEvent(ev) {
    const res = saveManager.handleStorageEvent(ev, save, getTodayDateKey());
    if (res && res.doc) {
      save = res.doc;
      syncRigFromPrefs();
    }
    return res;
  }

  function resolveTabConflict(choice) {
    const nextDoc = saveManager.resolveTabConflict(choice, save, getTodayDateKey());
    if (nextDoc) {
      save = nextDoc;
      runtimePuzzles[0] = null;
      runtimePuzzles[1] = null;
      runtimePuzzles[2] = null;
      syncRigFromPrefs();
    }
    return { ok: true, choice };
  }

  function markClippingRead(clippingId) {
    const id = Number(clippingId) | 0;
    if (id < 1 || id > 28) return { ok: false, reason: 'invalid_id' };
    if (!save.clippings.unlocked.includes(id)) return { ok: false, reason: 'locked' };
    if (!save.clippings.read.includes(id)) {
      save.clippings.read.push(id);
      save.clippings.read.sort((a, b) => a - b);
      persistNow();
      return { ok: true, id, changed: true };
    }
    return { ok: true, id, changed: false };
  }

  function clearAllData() {
    stopTimerAndFlush();
    const res = saveManager.clearAllData();
    if (!res || !res.cleared) return { ok: false, ...res };
    save = res.doc;
    runtimePuzzles[0] = null;
    runtimePuzzles[1] = null;
    runtimePuzzles[2] = null;
    ui.screen = 'cover';
    ui.selectedCell = -1;
    ui.selectionSource = 'user';
    ui.digitFirstLocked = 0;
    ui.pencilMode = false;
    ui.drawerOpen = null;
    ui.drawerAutoPaused = false;
    ui.paused = false;
    ui.pendingConfirmation = null;
    ui.pendingActionPayload = null;
    ui.consultDock = { kind: 'IDLE' };
    ui.activeHint = null;
    ui.proofreadErrors.fill(0);
    ui.lastCompletion = null;
    ui.lastEvents = [];
    syncRigFromPrefs();
    return { ok: true, cleared: true };
  }

  function solveActiveDirectlyForTest() {
    const slot = getActiveSlot();
    if (!slot || slot.solved) return null;
    const sol = readSolution(save.activeSlotIndex, 'test_solve');
    if (!slot.firstMoveArmed) {
      slot.firstMoveArmed = true;
      slot.elapsedMs = Math.max(slot.elapsedMs, 1000);
    }
    for (let i = 0; i < CELL_COUNT; i++) slot.grid[i] = sol[i];
    const completion = finalizeCompletion(slot);
    persistNow();
    return completion;
  }

  function getVisibleNotes(cell) {
    const slot = getActiveSlot();
    if (!slot || cell < 0 || cell >= CELL_COUNT) return 0;
    if ((slot.grid[cell] | 0) !== 0) return 0;
    const raw = slot.manualNotes[cell] & ALL_DIGITS_MASK;
    if (save.prefs.pureNewsprint) return raw;
    return raw & derivedValidMask(slot.grid, cell, slot.mode);
  }

  function getSlotSummaries() {
    const today = getTodayDateKey();
    return [0, 1, 2].map((i) => {
      const s = save.slots[i];
      if (!s) return null;
      const rt = ensureRuntimePuzzle(i);
      const prog = countSlotProgress(s, rt ? rt.givens : null);
      const stale = Boolean(s.dateKey && isStaleDateKey(s.dateKey, today));
      return {
        slotIndex: i,
        puzzleInstanceId: s.puzzleInstanceId,
        mode: s.mode,
        tier: s.tier,
        dateKey: s.dateKey,
        isIntroSeed: s.isIntroSeed,
        isStaleDate: stale,
        label: s.isIntroSeed
          ? 'Alpha Fault Primer'
          : (s.dateKey
            ? `${stale ? formatDateShort(s.dateKey) : "Today's"} ${s.mode === 'vein' ? 'Thermal Vein' : 'Classic'} Daily · ${TIER_DISPLAY[s.tier]}`
            : `Free ${s.mode === 'vein' ? 'Thermal Vein' : 'Classic'} · ${TIER_DISPLAY[s.tier]}`),
        filledCount: prog.filledCount,
        placedCount: prog.placedCount,
        notesCount: prog.notesCount,
        solved: s.solved,
      };
    });
  }

  function getState() {
    flushWallClockTimer();
    const slot = getActiveSlot();
    const rt = slot ? ensureRuntimePuzzle(save.activeSlotIndex) : null;
    const saveStatus = saveManager.getStatus();
    const conflicts = slot
      ? computeVisibleConflicts(slot.grid, slot.mode)
      : { cells: new Uint8Array(81), pairs: [], count: 0 };
    const digitPad = slot
      ? computeDigitPadState(slot.grid, conflicts.cells, save.prefs.pureNewsprint)
      : computeDigitPadState(new Uint8Array(81), new Uint8Array(81), save.prefs.pureNewsprint);
    const veinProgressDetail = slot
      ? computeVeinProgress(slot.grid, conflicts.cells)
      : computeVeinProgress(new Uint8Array(81), new Uint8Array(81));
    let emptyCells = 0;
    if (slot) for (let i = 0; i < CELL_COUNT; i++) if (slot.grid[i] === 0) emptyCells++;
    const dominoFlowActive = slot
      ? computeDominoFlowActive(emptyCells, conflicts.count, save.prefs.pureNewsprint, slot.relaxedTouched)
      : false;
    return {
      screen: ui.screen,
      activeSlotIndex: save.activeSlotIndex,
      mode: slot ? slot.mode : 'classic',
      tier: slot ? slot.tier : getFeaturedTierForDate(getTodayDateKey()),
      dateKey: slot ? slot.dateKey : getTodayDateKey(),
      todayDateKey: getTodayDateKey(),
      puzzleInstanceId: slot ? slot.puzzleInstanceId : null,
      seedIdx: slot ? slot.seedIdx : -1,
      isIntroSeed: slot ? slot.isIntroSeed : false,
      givens: rt ? Array.from(rt.givens) : new Array(81).fill(0),
      grid: slot ? slot.grid.slice() : new Array(81).fill(0),
      manualNotes: slot ? slot.manualNotes.slice() : new Array(81).fill(0),
      hintEliminatedMask: slot ? slot.hintEliminatedMask.slice() : new Array(81).fill(0),
      smudges: slot ? slot.smudges.slice() : new Array(81).fill(0),
      conflicts: Array.from(conflicts.cells),
      conflictPairs: conflicts.pairs,
      digitPad,
      dominoFlowActive,
      lastEvents: ui.lastEvents.slice(),
      proofreadErrors: Array.from(ui.proofreadErrors),
      undoDepth: slot ? slot.undoStack.length : 0,
      redoDepth: slot ? slot.redoStack.length : 0,
      lastCleanBoardSnapshot: slot ? slot.lastCleanBoardSnapshot : null,
      selectedCell: ui.selectedCell,
      selectionSource: ui.selectionSource,
      inputStyle: save.prefs.inputStyle,
      digitFirstLocked: ui.digitFirstLocked,
      pencilMode: ui.pencilMode,
      drawerOpen: ui.drawerOpen,
      drawerAutoPaused: ui.drawerAutoPaused,
      paused: ui.paused,
      solved: slot ? slot.solved : false,
      moveCount: slot ? slot.moveCount : 0,
      practiceReplay: Boolean(
        (slot && slot.practiceReplay)
        || (ui.lastCompletion && slot && ui.lastCompletion.puzzleInstanceId === slot.puzzleInstanceId && ui.lastCompletion.practiceReplay),
      ),
      newlyUnlockedClippingId: (slot && slot.newlyUnlockedClippingId !== undefined && slot.newlyUnlockedClippingId !== null)
        ? slot.newlyUnlockedClippingId
        : (
          ui.lastCompletion && slot && ui.lastCompletion.puzzleInstanceId === slot.puzzleInstanceId
            ? (ui.lastCompletion.newlyUnlockedClippingId ?? ui.lastCompletion.newlyUnlockedClipping ?? null)
            : null
        ),
      notesToggledEver: Boolean(save.prefs && save.prefs.notesToggledEver),
      elapsedMs: slot ? slot.elapsedMs : 0,
      timerRunning: ui.timerRunning,
      firstMoveArmed: slot ? slot.firstMoveArmed : false,
      cleanInkEligible: slot ? slot.cleanInkEligible : true,
      pureNewsprintEligible: slot ? slot.pureNewsprintEligible : false,
      relaxedTouched: slot ? slot.relaxedTouched : false,
      restarted: slot ? slot.restarted : false,
      hintsUsed: slot ? slot.hintsUsed : 0,
      nudgesUsed: slot ? slot.nudgesUsed : 0,
      proofreadCount: slot ? slot.proofreadCount : 0,
      boxEvents: slot ? slot.boxEvents.slice() : new Array(9).fill(0),
      dailyFirstFinishLocked: Boolean(
        slot && slot.dateKey && save.ledgers[slot.mode].dailyFirstFinishLock[`${slot.dateKey}|${slot.tier}`],
      ),
      pendingConfirmation: ui.pendingConfirmation,
      consultDock: ui.consultDock,
      lastCompletion: ui.lastCompletion,
      slots: getSlotSummaries(),
      attemptFlags: { ...save.attemptFlags },
      ledgers: save.ledgers,
      prefs: { ...save.prefs },
      theme: save.prefs.theme,
      highContrast: save.prefs.highContrast,
      largePrint: save.prefs.largePrint,
      motionPref: save.prefs.motionPref,
      sfxEnabled: save.prefs.sfxEnabled,
      musicEnabled: save.prefs.musicEnabled,
      saveReadOnly: saveStatus.saveReadOnly,
      saveStatus,
      activeClipCount: save.clippings.unlocked.length,
      unlockedClippings: save.clippings.unlocked.slice(),
      readClippings: save.clippings.read.slice(),
      veinProgress: veinProgressDetail.validFilledCount,
      veinProgressDetail,
    };
  }

  syncRigFromPrefs();

  return {
    getState,
    getActiveSlotIndex,
    getVisibleNotes,
    openDaily,
    openFreeIssue,
    openIntroAlpha,
    switchToSlot,
    restartIssue,
    confirmPendingAction,
    cancelPendingAction,
    placeDigit,
    toggleNote,
    eraseCell,
    requestHint,
    advanceHintToExplain,
    applyActiveHint,
    dismissConsultDock,
    proofreadBoard,
    clearMarkedErrors,
    rewindToLastClean,
    jumpToFirstClash,
    findNextClash: jumpToFirstClash,
    jumpToClash: jumpToFirstClash,
    undo,
    redo,
    setPencilMode,
    markNotesToggled,
    setPrefs,
    enterDesk,
    leaveDesk,
    setDrawerAutoPaused,
    pause,
    resume,
    setDateKey,
    flushWallClockTimer,
    persistNow,
    handleStorageEvent,
    resolveTabConflict,
    markClippingRead,
    clearAllData,
    solveActiveDirectlyForTest,
    saveManager,
  };
}
