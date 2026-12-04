// Layer 2: Core Sudoku & Alpha Fault Thermal Vein state machine, 3 checkpoint slots,
// same-day/stale-date overwrite confirmation, persisted monotonic attemptFlags,
// R7/R8 notes, Clean Ink / Proofread / Hint boundaries, and R5b sensory firewall.
// Imports strictly from Layer 0 & Layer 1. Zero upward/circular imports; inline.mjs safe.

import { BUDGETS } from './config.js';
import {
  CELL_BOX,
  CELL_COUNT,
  CLASSIC_HOUSE_COUNT,
  HOUSES,
  IS_VEIN_CELL,
  M_ALPHA_CELLS_SORTED,
  M_ALPHA_CENTER_CELL,
  TOTAL_HOUSE_COUNT,
  isVeinMode,
} from './houses.js';
import { updateRigContext } from './rig-context.js';
import {
  ALL_DIGITS_MASK,
  DIGIT_BIT,
  derivedValidMask,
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

function computeConflictsRaw(grid, mode) {
  const hCount = isVeinMode(mode) ? TOTAL_HOUSE_COUNT : CLASSIC_HOUSE_COUNT;
  const cells = new Uint8Array(CELL_COUNT);
  const pairs = [];
  const pairSet = new Set();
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
        if (!pairSet.has(pk)) {
          pairSet.add(pk);
          pairs.push({ a: lo, b: hi, digit: va, house: h });
        }
      }
    }
  }
  return { cells, pairs, count: pairs.length };
}

export function createGameState(options = {}) {
  const nowFn = typeof options.nowFn === 'function' ? options.nowFn : () => Date.now();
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

  function getOrCreateAttemptFlag(puzzleInstanceId) {
    let flag = save.attemptFlags[puzzleInstanceId];
    if (!flag) {
      flag = {
        everAssisted: false,
        everRestarted: false,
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
    if (!slot || slot.solved || !slot.firstMoveArmed || slot.relaxedTouched || ui.paused || ui.drawerAutoPaused) {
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
    ui.screen = save.slots[slotIndex].solved ? 'solved' : 'desk';
    ui.pendingConfirmation = null;
    ui.pendingActionPayload = null;
    ui.consultDock = { kind: 'IDLE' };
    ui.activeHint = null;
    ui.proofreadErrors.fill(0);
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
    slot.moveCount = 0;
    slot.updatedAt = nowFn();

    ui.screen = 'desk';
    ui.pendingConfirmation = null;
    ui.pendingActionPayload = null;
    ui.consultDock = { kind: 'IDLE' };
    ui.activeHint = null;
    ui.proofreadErrors.fill(0);
    ui.lastCompletion = null;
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
    return { ok: false, reason: 'unknown_pending' };
  }

  function cancelPendingAction() {
    const had = ui.pendingConfirmation !== null;
    ui.pendingConfirmation = null;
    ui.pendingActionPayload = null;
    return { ok: true, cancelled: had };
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
    const practiceReplay = alreadyLocked;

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

    slot.grid[cell] = digit;
    slot.moveCount += 1;
    slot.updatedAt = nowFn();
    pushUndo(slot, { k: 'd', c: cell, p: prev, n: digit });

    let emptyCells = 0;
    for (let i = 0; i < CELL_COUNT; i++) if (slot.grid[i] === 0) emptyCells++;
    const conflicts = computeConflictsRaw(slot.grid, slot.mode);
    let completion = null;
    if (emptyCells === 0 && conflicts.count === 0) {
      completion = finalizeCompletion(slot);
    }
    persistNow();
    return { ok: true, cell, prev, next: digit, completion, conflicts: conflicts.count };
  }

  function toggleNote(cell, digit) {
    const slot = getActiveSlot();
    if (!slot || slot.solved) return { ok: false, reason: 'inactive' };
    if (cell < 0 || cell >= CELL_COUNT || digit < 1 || digit > 9) return { ok: false, reason: 'invalid_arg' };
    const rt = ensureRuntimePuzzle(save.activeSlotIndex);
    if (rt.givens[cell] !== 0) return { ok: false, refused: 'given' };
    if (slot.grid[cell] !== 0) return { ok: false, reason: 'occupied_player_cell' };

    if (!slot.firstMoveArmed) {
      slot.firstMoveArmed = true;
      startTimerIfEligible();
    } else {
      flushWallClockTimer();
    }

    const prev = slot.manualNotes[cell] & ALL_DIGITS_MASK;
    const bit = DIGIT_BIT[digit];
    const next = prev ^ bit;
    slot.manualNotes[cell] = next;
    slot.moveCount += 1;
    slot.updatedAt = nowFn();
    pushUndo(slot, { k: 'n', c: cell, p: prev, n: next });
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
      const prevSmudge = slot.smudges[cell] | 0;
      slot.grid[cell] = 0;
      slot.smudges[cell] = 1;
      slot.boxEvents[CELL_BOX[cell]] = Math.max(slot.boxEvents[CELL_BOX[cell]], 1);
      slot.moveCount += 1;
      slot.updatedAt = nowFn();
      pushUndo(slot, { k: 'e', c: cell, p: prevVal, ps: prevSmudge });
      persistNow();
      return { ok: true, cleared: 'digit', cell, prev: prevVal };
    }
    const prevNote = slot.manualNotes[cell] & ALL_DIGITS_MASK;
    if (prevNote !== 0) {
      slot.manualNotes[cell] = 0;
      slot.moveCount += 1;
      slot.updatedAt = nowFn();
      pushUndo(slot, { k: 'n', c: cell, p: prevNote, n: 0 });
      persistNow();
      return { ok: true, cleared: 'notes', cell, prev: prevNote };
    }
    return { ok: true, noop: true };
  }

  function applyUndoFrame(slot, frame, isRedo) {
    if (frame.k === 'd') {
      slot.grid[frame.c] = isRedo ? frame.n : frame.p;
    } else if (frame.k === 'e') {
      slot.grid[frame.c] = isRedo ? 0 : frame.p;
      slot.smudges[frame.c] = isRedo ? 1 : frame.ps;
    } else if (frame.k === 'n') {
      slot.manualNotes[frame.c] = isRedo ? frame.n : frame.p;
    }
  }

  function undo() {
    const slot = getActiveSlot();
    if (!slot || slot.solved || slot.undoStack.length === 0) return { ok: false, reason: 'empty_undo' };
    flushWallClockTimer();
    const frame = slot.undoStack.pop();
    applyUndoFrame(slot, frame, false);
    slot.redoStack.push(frame);
    slot.updatedAt = nowFn();
    persistNow();
    return { ok: true, frame };
  }

  function redo() {
    const slot = getActiveSlot();
    if (!slot || slot.solved || slot.redoStack.length === 0) return { ok: false, reason: 'empty_redo' };
    flushWallClockTimer();
    const frame = slot.redoStack.pop();
    applyUndoFrame(slot, frame, true);
    slot.undoStack.push(frame);
    slot.updatedAt = nowFn();
    persistNow();
    return { ok: true, frame };
  }

  function setPrefs(patch) {
    if (!patch || typeof patch !== 'object') return { ok: false };
    const slot = getActiveSlot();
    if ('pureNewsprint' in patch) {
      const nextPN = Boolean(patch.pureNewsprint);
      save.prefs.pureNewsprint = nextPN;
      if (nextPN) save.prefs.autoCheck = false;
      if (slot && !slot.solved) {
        if (!nextPN) {
          // Turning Pure Newsprint OFF mid-solve permanently forfeits pureNewsprintEligible (R10)
          slot.pureNewsprintEligible = false;
        } else if (!slot.firstMoveArmed && slot.cleanInkEligible && !slot.restarted) {
          slot.pureNewsprintEligible = true;
        }
      }
    }
    if ('relaxedDefault' in patch) {
      const nextRelax = Boolean(patch.relaxedDefault);
      save.prefs.relaxedDefault = nextRelax;
      if (nextRelax && slot && !slot.solved) {
        stopTimerAndFlush();
        slot.relaxedTouched = true;
      }
    }
    if ('conflictFirst' in patch) save.prefs.conflictFirst = Boolean(patch.conflictFirst);
    if ('autoCheck' in patch) save.prefs.autoCheck = save.prefs.pureNewsprint ? false : Boolean(patch.autoCheck);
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
    return { ok: true, prefs: { ...save.prefs } };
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

  function solveActiveDirectlyForTest() {
    const slot = getActiveSlot();
    if (!slot || slot.solved) return null;
    const rt = ensureRuntimePuzzle(save.activeSlotIndex);
    if (!slot.firstMoveArmed) {
      slot.firstMoveArmed = true;
      slot.elapsedMs = Math.max(slot.elapsedMs, 1000);
    }
    for (let i = 0; i < CELL_COUNT; i++) slot.grid[i] = rt.solution[i];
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
    const conflicts = slot ? computeConflictsRaw(slot.grid, slot.mode) : { cells: new Uint8Array(81), pairs: [], count: 0 };
    let veinFilled = 0;
    if (slot) {
      for (const idx of M_ALPHA_CELLS_SORTED) if (slot.grid[idx] !== 0) veinFilled++;
    }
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
      selectedCell: ui.selectedCell,
      selectionSource: ui.selectionSource,
      inputStyle: save.prefs.inputStyle,
      digitFirstLocked: ui.digitFirstLocked,
      pencilMode: ui.pencilMode,
      drawerOpen: ui.drawerOpen,
      drawerAutoPaused: ui.drawerAutoPaused,
      paused: ui.paused,
      solved: slot ? slot.solved : false,
      elapsedMs: slot ? slot.elapsedMs : 0,
      firstMoveArmed: slot ? slot.firstMoveArmed : false,
      cleanInkEligible: slot ? slot.cleanInkEligible : true,
      pureNewsprintEligible: slot ? slot.pureNewsprintEligible : false,
      relaxedTouched: slot ? slot.relaxedTouched : false,
      restarted: slot ? slot.restarted : false,
      hintsUsed: slot ? slot.hintsUsed : 0,
      nudgesUsed: slot ? slot.nudgesUsed : 0,
      proofreadCount: slot ? slot.proofreadCount : 0,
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
      veinProgress: veinFilled,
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
    undo,
    redo,
    setPrefs,
    pause,
    resume,
    setDateKey,
    flushWallClockTimer,
    persistNow,
    solveActiveDirectlyForTest,
    saveManager,
  };
}
