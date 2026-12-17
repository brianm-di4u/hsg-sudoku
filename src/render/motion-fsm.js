// Layer 5: Four-Layer Orthogonal Interruptible Visual+Audio Motion FSM,
// 6-Tier Cancel Priority, M-08 Zero-GC Pools, selectionSource & Two-Thumb Pointers.
// Strictly downward-only L5 -> L0/L3 imports (zero cycles, inline.mjs safe).

import { MATERIAL_CONFIG } from '../core/config.js';
import { CELL_COUNT, CELL_ROW, CELL_COL, IS_VEIN_CELL, VEIN_HOUSE_INDEX, isVeinMode } from '../core/houses.js';
import { advanceAnimClock, rigContext as defaultRigContext, setAnimClock, updateRigContext } from '../core/rig-context.js';
import { hitTestBoardPoint } from './layout-metrics.js';
import { NOTE_DURATIONS_MS, getAudioStrokeLut, getEffectiveDurationMs, selectGlyphVariant } from './glyph-rigs.js';

const F = Object.freeze, { max, min } = Math;
const mirror = (s) => F(Object.fromEntries(s.split(' ').map((k) => [k, k])));
const enumIdx = (s) => F(Object.fromEntries(s.split(' ').map((k, i) => [k, i])));

export const DESK_PHASES = mirror('COVER_IDLE FOLD_OPENING DESK_READY_MOVE0 DESK_ACTIVE HINT_INSPECT_A HINT_INSPECT_B PAUSED_CURTAIN VICTORY_ANTICIPATE VICTORY_STAMP_IMPACT VICTORY_RIBBON_SETTLE SOLVED_SUMMARY');
export const CELL_STATES = enumIdx('IDLE_EMPTY DRAWING_DIGIT SETTLED_PLAYER REPLACING_DIGIT DRAWING_NOTE SETTLED_NOTES TOGGLING_NOTE ERASING SETTLED_GIVEN GIVEN_BENIGN_SELECT GIVEN_REFUSE_DETENT BULK_MUTATION_FOLD');
export const HAND_MODES = mirror('HAND_HIDDEN NIB_WRITING ERASER_RUBBING');
export const CANCEL_PRIORITY = enumIdx('L0_SYSTEM_BARRIER L1_BULK_STATE_MUTATION L2_DIRECT_PLAYER_INPUT L3_DIAGNOSTIC_FEEDBACK L4_CEREMONIAL_AFFIRMATION L5_PASSIVE_AMBIENT');
export const SELECTION_SOURCES = F({ AUTO: 'auto', USER: 'user' });
export const INPUT_STYLES = F({ SMART: 'smart', DIGIT_FIRST: 'digit_first', CELL_FIRST: 'cell_first' });
export const INPUT_TIMING = F({
  touchSlopPx: 12, mouseSlopPx: 14, longPressDeadZoneMs: 120, longPressLockMs: 320,
  doubleTapWindowMs: 280, keycapDepressMs: 40, touchClickDedupMs: 450,
  arrowRepeatInitialMs: 220, arrowRepeatFloorMs: 65, undoRepeatInitialMs: 320, undoRepeatFloorMs: 90,
});

export const FSM_TIMING = F({
  strokePoolSize: 8, notePoolSize: 12, bulkFoldThreshold: 3, bulkSettleMs: 90, bulkRubAudioMs: 220,
  audioChokeMs: 11, eraserDurationMs: 165, nibFlickLiftMs: 45, nibFinalTuckMs: 15,
  givenRefusalStdMs: 70, givenRefusalRmMs: MATERIAL_CONFIG.rmRefusalDurationMs,
  coverFoldMs: 200, coverBufferMs: 220, pauseFoldMs: 140, hintStage3DebounceMs: 350,
  veinResonanceMs: 90, veinResonanceVelocitySnapCps: 8, rung4PulseMs: 460, digitRetireSlashMs: 130,
  houseSweepMs: 300, veinSweepMs: 460, cleanProofreadMs: 240, conflictLoopMs: 120,
  proofreadCaretMs: 70, proofreadStaggerMs: 20, proofreadStaggerCapMs: 160,
  cascadeInterInputMs: 350, undoAudioMinIntervalMs: 1000 / 12, undoBurstFoldCount: 4,
  victoryStrokeEndMs: 160, victoryBreathStartMs: 175, victoryDropStartMs: 220,
  victoryPlatenContactMs: 275, victoryPlatenDwellEndMs: 305, victoryReleaseEndMs: 360,
  victoryStampCompressionMs: 140, victoryFlipStartMs: 1010, victoryFlipEndMs: 1250,
  victoryShearStartMs: 1250, victoryShearDurationMs: 145, victoryTotalMs: 1555,
  victorySkipArmGuardMs: 250, liveDtClampMs: 33.3, governorSpikeIgnoreMs: 200, animSubstepMs: 16.67,
});

const P = DESK_PHASES, C = CELL_STATES, H = HAND_MODES, T = FSM_TIMING, CP = CANCEL_PRIORITY;
const S = SELECTION_SOURCES, I = INPUT_STYLES, K = INPUT_TIMING;
const HARD_BARRIERS = new Set(['newGame', 'editionSwitch', 'setState']);
const STYLE_SET = new Set(Object.values(I));
const sSettled = () => C.SETTLED_PLAYER;
const nSettled = (s) => (s.removing ? C.IDLE_EMPTY : C.SETTLED_NOTES);
const ok = (x) => ({ ok: true, ...x });
const fail = (reason, x) => ({ ok: false, reason, ...x });
const act = (action, mutatesBoard, armsClock, x) => ({ action, mutatesBoard, armsClock, ...x });
const badCell = (c) => c < 0 || c >= CELL_COUNT;
const badDigit = (d) => d < 1 || d > 9;

export function resolveEffectiveReducedMotion(motionPref, osPrefersReduced) {
  return motionPref === 'reduced' ? true : (motionPref === 'full' ? false : !!osPrefersReduced);
}

export function resolveSameDigitAction({ digit, cellDigit, isGiven, pencilMode, digitFirstLocked = 0 }) {
  const d = digit | 0, cur = cellDigit | 0;
  if (badDigit(d)) return act('invalid', false, false);
  if (pencilMode) return isGiven ? act('refuse_given', false, false) : (cur > 0 ? act('noop_occupied_cell', false, false, { cellDigit: cur }) : act('toggle_note', true, true));
  if (isGiven) return cur === d ? act('noop_matching_given', false, false, { suppressRefusal: true }) : act('refuse_given', false, false);
  if (cur === d) return digitFirstLocked === d ? act('toggle_erase', true, true) : act('noop_same_digit', false, false);
  return act('place_digit', true, true, { replacing: cur !== 0 });
}

export function computeLongPressCharge(heldMs) {
  const h = max(0, Number(heldMs) || 0);
  if (h < K.longPressDeadZoneMs) return { charge: 0, activeBar: false, locked: false };
  return { charge: min(1, (h - K.longPressDeadZoneMs) / (K.longPressLockMs - K.longPressDeadZoneMs)), activeBar: true, locked: h >= K.longPressLockMs };
}

export function computeRepeatIntervalMs(kind, repeatCount = 0) {
  const isArr = kind === 'arrow';
  return max(isArr ? K.arrowRepeatFloorMs : K.undoRepeatFloorMs, Math.round((isArr ? K.arrowRepeatInitialMs : K.undoRepeatInitialMs) * (0.76 ** max(0, repeatCount | 0))));
}

export function evalVictoryTimeline(elapsedMs, reducedMotion = false) {
  const t = max(0, Number(elapsedMs) || 0);
  const mk = (phase, stampVisible, stampContact, scaleX, scaleY, ribbonSettled, canSkip, done, flipStarted) =>
    ({ phase, stampVisible, stampContact, scaleX, scaleY, boardShiftPx: 0, ribbonSettled, canSkip, done, flipStarted, beat2RailReady: flipStarted });
  if (reducedMotion) return mk(P.SOLVED_SUMMARY, true, true, 1, 1, true, false, true, true);
  if (t < T.victoryDropStartMs) return mk(P.VICTORY_ANTICIPATE, false, false, 1.28, 1.28, false, false, false, false);
  if (t < T.victoryReleaseEndMs) {
    let sx = 1, sy = 1;
    if (t < T.victoryPlatenContactMs) { const p = (t - T.victoryDropStartMs) / 55; sx = sy = 1.28 - 0.32 * p ** 3; }
    else if (t < T.victoryPlatenDwellEndMs) { sx = 1.02; sy = 0.94; }
    else { const p = (t - T.victoryPlatenDwellEndMs) / 55; sx = 1.02 - 0.02 * p; sy = 0.94 + 0.06 * p; }
    return mk(P.VICTORY_STAMP_IMPACT, true, t >= T.victoryPlatenContactMs, sx, sy, false, false, false, false);
  }
  return t < T.victoryTotalMs
    ? mk(P.VICTORY_RIBBON_SETTLE, t < T.victoryFlipEndMs, true, 1, 1, t >= T.victoryFlipEndMs, true, false, t >= T.victoryFlipStartMs)
    : mk(P.SOLVED_SUMMARY, false, true, 1, 1, true, false, true, true);
}

const makePool = (n, fn) => Array.from({ length: n }, fn);

export function createMotionFsm(o = {}) {
  const rig = o.rigContext || defaultRigContext, cv = o.canvas || null, au = o.audio || null;
  const uim = o.uiMotion || null, gs = o.gameState || null, onAction = o.onAction || null;
  const getBoardOpt = typeof o.getBoardInfo === 'function' ? o.getBoardInfo : null;
  const onAnnounce = typeof o.onAnnounce === 'function' ? o.onAnnounce : null;
  const onPhaseChange = typeof o.onPhaseChange === 'function' ? o.onPhaseChange : null;
  const onRmChange = typeof o.onReducedMotionChange === 'function' ? o.onReducedMotionChange : null;
  const onDismissBoardFullConflict = typeof o.onDismissBoardFullConflict === 'function' ? o.onDismissBoardFullConflict : null;
  const attachWinHideDefault = o.attachWindowHide !== undefined ? Boolean(o.attachWindowHide) : true;
  const customWallNow = typeof o.wallNowFn === 'function' ? o.wallNowFn : (typeof o.nowFn === 'function' ? o.nowFn : null);
  const hasCustomWallNow = customWallNow !== null;
  const readWallNow = customWallNow
    || (() => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now()));
  const setTimer = typeof o.setTimeout === 'function' ? o.setTimeout : setTimeout;
  const clearTimer = typeof o.clearTimeout === 'function' ? o.clearTimeout : clearTimeout;

  let phase = o.initialPhase || P.COVER_IDLE, prePause = P.DESK_READY_MOVE0;
  let expPaused = false, drwPaused = false, drawer = null, pauseEnd = 0, foldStart = -1, foldEnd = 0;
  let hStage = 0, h3Arm = 0, solved = false, vStart = -1, vStamp = false, vFlip = false, vShear = false, vClip = null, ksGuard = 0;
  let sel = Number.isInteger(o.selectedCell) ? o.selectedCell : -1, selSrc = o.selectionSource === S.AUTO ? S.AUTO : S.USER;
  let inStyle = STYLE_SET.has(o.inputStyle) ? o.inputStyle : I.SMART, dfLock = 0, pencil = Boolean(o.pencilMode);
  let bMode = o.mode || 'classic', depCtrl = null, echo = {}, lpTimer = null;
  let passivePencil = Boolean(o.showPassivePencil);
  let seq = 0, lastStrokeMs = -Infinity, streak = 0, lastNavMs = -Infinity, lastUndoMs = -Infinity;
  let muteLive = false, govIgnored = false, osRm = Boolean(o.osPrefersReduced), unsubMedia = null;
  let scrubActive = false, lastWallMs = Number(readWallNow()) || 0, lastRigClockMs = rig.animClockMs;
  let inputClockMs = hasCustomWallNow ? lastWallMs : rig.animClockMs;

  const coverBuf = [], aLog = [];
  const bGrid = new Uint8Array(CELL_COUNT), bGiv = new Uint8Array(CELL_COUNT);
  const cst = new Uint8Array(CELL_COUNT), cUntil = new Float64Array(CELL_COUNT);
  const bPtr = { active: false, id: null, type: 'touch', sx: 0, sy: 0, sCell: -1, lCell: -1, glide: false, cancel: false, hitA: false, dismissedConflict: false, wasUserSelected: false };
  const cPtr = { active: false, id: null, type: 'touch', cid: null, d: 0, sx: 0, sy: 0, t0: 0, cancel: false, lpFired: false };
  const lastTap = { d: 0, t: -Infinity, c: -1, match: false, unsel: false, boardAct: false };
  const sPool = makePool(T.strokePoolSize, () => ({ active: false, cell: -1, digit: 0, variant: 0, startMs: 0, durationMs: 190, isFinal81st: false, seq: 0, onComplete: null }));
  const nPool = makePool(T.notePoolSize, () => ({ active: false, cell: -1, digit: 0, removing: false, startMs: 0, durationMs: 95, seq: 0, onComplete: null }));
  const hand = { mode: H.HAND_HIDDEN, cell: -1, digit: 0, startMs: 0, endMs: 0, flickEndMs: 0, eraseCount: 0 };
  const ov = { focusCell: -1, veinResonanceUntilMs: 0, veinResonanceSnapped: false, conflictUntilMs: 0, proofreadUntilMs: 0, sweepUntilMs: 0, rung4Active: false, rung4UntilMs: 0, digitRetireUntilMs: 0, bulkSettleUntilMs: 0, passiveAmbientActive: false };
  const mods = { shift: false, ctrl: false, meta: false, alt: false };
  const tel = { strokeEvictions: 0, noteEvictions: 0, sameCellSnaps: 0, bulkFolds: 0, systemBarriers: 0, bakeCalls: 0, audioChokes: 0, peakActiveStrokes: 0, peakActiveNotes: 0 };

  const now = () => rig.animClockMs;
  // Dual-clock human interaction time (CD-WF6-13): advances via wall clock at 0 Hz idle,
  // and deterministically tracks animClockMs deltas strictly during animAt() scrubs.
  const inputNowMs = () => {
    const w = Number(readWallNow()) || 0;
    const r = rig.animClockMs;
    const dw = Math.max(0, w - lastWallMs);
    const dr = r - lastRigClockMs;
    lastWallMs = w;
    lastRigClockMs = r;
    if (scrubActive) inputClockMs += dr;
    else if (hasCustomWallNow) inputClockMs += dw;
    else inputClockMs += Math.max(dw, dr > 0 ? dr : 0);
    return inputClockMs;
  };
  const clearLpTimer = () => { if (lpTimer !== null) { clearTimer(lpTimer); lpTimer = null; } };
  const clearHintOnMutation = () => { if (hStage > 0 || inHint()) { hStage = h3Arm = 0; if (inHint()) setPhase(P.DESK_ACTIVE); } };
  const activeCount = (pool) => { let n = 0; for (let i = 0; i < pool.length; i++) if (pool[i].active) n++; return n; };
  const slopFor = (type) => (type === 'mouse' ? K.mouseSlopPx : K.touchSlopPx);
  const inVic = () => phase === P.VICTORY_ANTICIPATE || phase === P.VICTORY_STAMP_IMPACT || phase === P.VICTORY_RIBBON_SETTLE;
  const inHint = () => phase === P.HINT_INSPECT_A || phase === P.HINT_INSPECT_B;
  const ns = () => ({ noStartLoop: muteLive });
  const setTap = (d, t, c, match, unsel) => Object.assign(lastTap, { d, t, c, match, unsel, boardAct: false });
  const clearPool = (pool, pred) => { for (const s of pool) if (!pred || (s.active && pred(s))) { s.active = false; s.onComplete = null; } };

  function setPhase(next) {
    if (phase === next) return;
    const prev = phase; phase = next;
    onPhaseChange?.(next, prev);
  }

  function logAu(e) { if (aLog.length >= 64) aLog.shift(); aLog.push(e); }
  function emit(cueId, payload = {}) {
    const e = { cueId, timeMs: inputNowMs(), suppressedLive: muteLive, reducedMotion: rig.reducedMotion, ...payload };
    logAu(e);
    if (au) { if (muteLive) au.logTrace?.(e); else au.playCue?.(cueId, e); }
    return e;
  }

  function choke(cell, kind = 'stroke') {
    tel.audioChokes++;
    if (!muteLive) au?.chokeVoice?.(cell, kind, T.audioChokeMs);
    logAu({ cueId: 'audio_choke', cell, kind, chokeMs: T.audioChokeMs, timeMs: now(), suppressedLive: muteLive });
  }

  function bake(cell, cb, nextState, paint = true) {
    tel.bakeCalls++;
    if (typeof cb === 'function') cb(cell);
    if (paint) cv?.repaintCell?.(cell);
    if (!badCell(cell)) { cst[cell] = nextState; cUntil[cell] = 0; }
  }

  function hideHand() { hand.mode = H.HAND_HIDDEN; hand.cell = -1; hand.endMs = hand.flickEndMs = 0; }
  function chokeCell(cell) {
    for (const s of sPool) if (s.active && s.cell === cell) { s.active = false; s.onComplete = null; choke(cell, 'stroke'); }
    for (const n of nPool) if (n.active && n.cell === cell) { n.active = false; n.onComplete = null; choke(cell, 'note'); }
  }
  function resetOv() {
    hideHand();
    ov.veinResonanceUntilMs = ov.conflictUntilMs = ov.proofreadUntilMs = ov.sweepUntilMs = 0;
    ov.rung4Active = false; ov.rung4UntilMs = ov.digitRetireUntilMs = ov.bulkSettleUntilMs = 0;
  }
  function clearRung4() { ov.rung4Active = false; ov.rung4UntilMs = 0; cv?.cancelSweep?.('rung4'); }

  function clearBPtr() { bPtr.active = bPtr.glide = bPtr.cancel = bPtr.hitA = bPtr.dismissedConflict = bPtr.wasUserSelected = false; bPtr.id = null; bPtr.sCell = bPtr.lCell = -1; }
  function clearCPtr() { clearLpTimer(); cPtr.active = cPtr.cancel = cPtr.lpFired = false; cPtr.id = cPtr.cid = null; cPtr.d = 0; depCtrl = null; }
  function resetPointers() { clearBPtr(); clearCPtr(); }
  function resetLastTap() { setTap(0, -Infinity, -1, false, false); }

  function pickSlot(pool) {
    for (let i = 0; i < pool.length; i++) if (!pool[i].active) return [pool[i], false];
    let old = pool[0];
    for (let i = 1; i < pool.length; i++) if (pool[i].seq < old.seq) old = pool[i];
    return [old, true];
  }

  function drainPool(pool, toState, dirty, force) {
    const t = now();
    for (const s of pool) {
      if (!s.active || (!force && !rig.reducedMotion && t < s.startMs + s.durationMs)) continue;
      const { cell, onComplete } = s;
      const st = toState(s);
      s.active = false; s.onComplete = null;
      bake(cell, onComplete, st, !dirty);
      if (dirty) dirty.push(cell);
    }
  }

  function syncBoardActors({ givens, grid, manualNotes, mode } = {}) {
    if (mode) bMode = mode;
    for (let i = 0; i < CELL_COUNT; i++) {
      const g = givens ? (givens[i] | 0) : 0;
      const v = grid ? (grid[i] | 0) : g;
      bGiv[i] = g; bGrid[i] = v;
      cst[i] = g ? C.SETTLED_GIVEN : (v ? C.SETTLED_PLAYER : ((manualNotes?.[i] & 0x1ff) ? C.SETTLED_NOTES : C.IDLE_EMPTY));
      cUntil[i] = 0;
    }
  }

  function readBoard() {
    if (getBoardOpt) return getBoardOpt();
    if (gs) return gs.getState();
    return { grid: bGrid, givens: bGiv, mode: bMode, solved, puzzleInstanceId: 'issue', pendingConfirmation: null };
  }

  function clearModifiers() { mods.shift = mods.ctrl = mods.meta = mods.alt = false; }
  function setModifier(name, v) { if (name in mods) mods[name] = Boolean(v); }

  const foldSfx = (kind, x) => emit('sfx_paper_fold', { kind, ...x });
  function finishSlot(slot, nextState, doChoke = false) {
    const c = slot.cell, cb = slot.onComplete;
    slot.active = false; slot.onComplete = null;
    bake(c, cb, nextState);
    if (doChoke) choke(c, 'stroke');
    return c;
  }

  function flushToSettled(reason = 'barrier') {
    const dirty = [];
    drainPool(sPool, sSettled, dirty, true);
    drainPool(nPool, nSettled, dirty, true);
    resetOv();
    for (let i = 0; i < CELL_COUNT; i++) {
      if (cst[i] === C.ERASING || cst[i] === C.BULK_MUTATION_FOLD) { cst[i] = C.IDLE_EMPTY; cUntil[i] = 0; }
      else if (cst[i] === C.GIVEN_REFUSE_DETENT || cst[i] === C.GIVEN_BENIGN_SELECT) { cst[i] = C.SETTLED_GIVEN; cUntil[i] = 0; }
    }
    if (phase === P.FOLD_OPENING) { foldStart = -1; foldEnd = 0; setPhase(P.DESK_READY_MOVE0); }
    if (cv?.flushToSettled) cv.flushToSettled();
    else if (dirty.length > 0) cv?.repaintCells?.(dirty);
    uim?.flushUiMotion?.(reason);
    return { flushedCells: dirty };
  }

  function abortAllPools(reason = 'reset') {
    clearPool(sPool); clearPool(nPool);
    resetOv(); resetLastTap(); clearLpTimer();
    coverBuf.length = 0; foldStart = -1; foldEnd = pauseEnd = hStage = h3Arm = ksGuard = streak = dfLock = 0;
    pencil = false;
    solved = vStamp = vFlip = vShear = expPaused = drwPaused = false;
    vStart = -1; vClip = drawer = null; lastStrokeMs = -Infinity;
    cst.fill(C.IDLE_EMPTY); cUntil.fill(0);
    cv?.abortAllPools?.(); uim?.flushUiMotion?.(reason);
  }

  function freezeSheet() {
    resetPointers();
    dfLock = 0;
    solved = true;
  }

  function hydrateSolvedState(isSolved = true) {
    if (isSolved) {
      clearPool(sPool); clearPool(nPool);
      resetOv(); resetLastTap(); clearLpTimer();
      coverBuf.length = 0; foldStart = -1; foldEnd = pauseEnd = hStage = h3Arm = ksGuard = 0;
      for (let i = 0; i < CELL_COUNT; i++) {
        if (cst[i] === C.ERASING || cst[i] === C.BULK_MUTATION_FOLD) cst[i] = C.IDLE_EMPTY;
        else if (cst[i] === C.GIVEN_REFUSE_DETENT || cst[i] === C.GIVEN_BENIGN_SELECT) cst[i] = C.SETTLED_GIVEN;
        else if (cst[i] === C.DRAWING_DIGIT || cst[i] === C.REPLACING_DIGIT) cst[i] = C.SETTLED_PLAYER;
        else if (cst[i] === C.DRAWING_NOTE || cst[i] === C.TOGGLING_NOTE) cst[i] = C.SETTLED_NOTES;
        cUntil[i] = 0;
      }
      cv?.abortAllPools?.();
      freezeSheet(); vStart = -1; vStamp = vFlip = vShear = true; vClip = null;
      expPaused = drwPaused = false;
      setPhase(P.SOLVED_SUMMARY);
      return ok({ phase, solved: true, idle: isIdle() });
    }
    solved = false; vStart = -1; vStamp = vFlip = vShear = false; vClip = null;
    if (phase === P.SOLVED_SUMMARY) setPhase(P.DESK_READY_MOVE0);
    return ok({ phase, solved: false, idle: isIdle() });
  }

  function runSystemBarrier(reason, opts = {}) {
    tel.systemBarriers++; clearModifiers(); resetPointers();
    if (solved && inVic() && (reason === 'pause' || reason === 'visibilitychange' || reason === 'blur' || reason === 'pagehide')) {
      flushToSettled(reason); setPhase(P.SOLVED_SUMMARY);
      vStart = -1; expPaused = drwPaused = false;
      au?.onSystemBarrier?.(reason, opts);
      return { priority: CP.L0_SYSTEM_BARRIER, reason, settledVictory: true };
    }
    if (HARD_BARRIERS.has(reason)) {
      abortAllPools(reason);
      if (opts.solved || opts.nextPhase === P.SOLVED_SUMMARY) {
        solved = true; vStart = -1; vStamp = vFlip = vShear = true;
        setPhase(opts.nextPhase || P.SOLVED_SUMMARY);
      } else if (opts.nextPhase) {
        setPhase(opts.nextPhase);
      }
      au?.onSystemBarrier?.(reason, opts);
      return { priority: CP.L0_SYSTEM_BARRIER, reason, aborted: true, ...(solved ? { solved: true } : {}) };
    }
    const res = flushToSettled(reason);
    if ((reason === 'visibilitychange' || reason === 'blur' || reason === 'pagehide') && !solved && (phase === P.DESK_ACTIVE || inHint())) {
      prePause = phase; expPaused = true; drwPaused = false; pauseEnd = now(); setPhase(P.PAUSED_CURTAIN);
    }
    au?.onSystemBarrier?.(reason, opts);
    return { priority: CP.L0_SYSTEM_BARRIER, reason, flushed: res.flushedCells };
  }

  function openDesk() {
    if (phase !== P.COVER_IDLE) return { ok: false, phase };
    foldSfx('cover_open');
    if (rig.reducedMotion) { foldStart = -1; foldEnd = 0; setPhase(P.DESK_READY_MOVE0); return ok({ phase, immediate: true }); }
    foldStart = now(); foldEnd = foldStart + T.coverFoldMs; setPhase(P.FOLD_OPENING);
    return ok({ phase, foldEndMs: foldEnd });
  }

  function bufferOrExecuteCoverInput(fn) {
    if (phase !== P.FOLD_OPENING) return { buffered: false, result: fn() };
    if (now() - foldStart <= T.coverBufferMs) { coverBuf.push(fn); return { buffered: true, queueLen: coverBuf.length }; }
    setPhase(P.DESK_READY_MOVE0);
    return { buffered: false, result: fn() };
  }

  function markFirstMoveArmed() { if (phase === P.DESK_READY_MOVE0) setPhase(P.DESK_ACTIVE); }

  function pause({ instant = false } = {}) {
    if (solved && inVic()) return runSystemBarrier('pause');
    if (solved || phase === P.SOLVED_SUMMARY) return fail('already_solved', { phase });
    if (phase === P.COVER_IDLE) return { ok: false, phase };
    if (phase !== P.PAUSED_CURTAIN) prePause = phase;
    runSystemBarrier('pause');
    expPaused = true; drwPaused = false;
    pauseEnd = (instant || rig.reducedMotion) ? now() : now() + T.pauseFoldMs;
    setPhase(P.PAUSED_CURTAIN); foldSfx('pause_down');
    return ok({ phase, explicitPaused: true, drawerAutoPaused: false });
  }

  function resume() {
    if (phase !== P.PAUSED_CURTAIN) return { ok: false, phase };
    expPaused = drwPaused = false; drawer = null; pauseEnd = 0;
    setPhase(solved ? P.SOLVED_SUMMARY : (prePause === P.PAUSED_CURTAIN ? P.DESK_ACTIVE : prePause));
    foldSfx('pause_up');
    return ok({ phase });
  }

  function openDrawer(name) {
    resetPointers(); clearModifiers();
    drawer = name;
    if (solved || phase === P.SOLVED_SUMMARY) {
      if (inVic()) { flushToSettled('openDrawer'); vStart = -1; }
      drwPaused = false; expPaused = false;
      setPhase(P.SOLVED_SUMMARY);
    } else if (phase === P.DESK_ACTIVE || phase === P.DESK_READY_MOVE0 || inHint()) {
      prePause = phase; flushToSettled('openDrawer');
      drwPaused = true; expPaused = false;
      pauseEnd = rig.reducedMotion ? now() : now() + T.pauseFoldMs;
      setPhase(P.PAUSED_CURTAIN);
    }
    foldSfx('drawer_open', { drawer: name });
    return ok({ drawer, phase, drawerAutoPaused: drwPaused, explicitPaused: expPaused });
  }

  function closeDrawer() {
    if (!drawer) return { ok: false, closed: false };
    const closed = drawer; drawer = null;
    foldSfx('drawer_close', { drawer: closed });
    if (solved || phase === P.SOLVED_SUMMARY) {
      drwPaused = false; expPaused = false; pauseEnd = 0;
      setPhase(P.SOLVED_SUMMARY);
      return ok({ closed, autoResumed: false, phase });
    }
    if (drwPaused && !expPaused && phase === P.PAUSED_CURTAIN) {
      drwPaused = false; pauseEnd = 0; setPhase(prePause);
      return ok({ closed, autoResumed: true, phase });
    }
    return ok({ closed, autoResumed: false, phase });
  }

  function openHintInspect(opts = {}) {
    const st = opts?.stage ?? 1, compactSheet = opts?.compactSheet ?? true;
    hStage = st; h3Arm = st >= 2 ? inputNowMs() + T.hintStage3DebounceMs : 0; clearRung4();
    setPhase(compactSheet ? P.HINT_INSPECT_A : P.HINT_INSPECT_B);
    if (st === 0) emit('sfx_paper_fold', { kind: 'stage0_diagnostic', stage: 0 });
    else emit(st >= 2 ? 'sfx_hint_explain' : 'sfx_hint_nudge', { stage: st });
    return ok({ phase, stage: hStage, stage3ArmAtMs: h3Arm });
  }

  function collapseHintToLivePad() {
    if (phase !== P.HINT_INSPECT_A) return { ok: false, collapsed: false };
    setPhase(P.HINT_INSPECT_B);
    return ok({ collapsed: true, phase });
  }

  function dismissHint() {
    hStage = h3Arm = 0;
    if (inHint()) setPhase(P.DESK_ACTIVE);
    return ok({ phase });
  }

  function requestApplyHintStage3() {
    if (hStage < 2) return fail('not_stage2');
    const it = inputNowMs();
    if (h3Arm > 0 && it < h3Arm) return { ok: false, debounced: true, remainingMs: Math.max(0, h3Arm - it) };
    hStage = h3Arm = 0; setPhase(P.DESK_ACTIVE);
    return ok({ applied: true });
  }

  function commitDigitStroke({ cell, digit, replacing = false, isFinal81st = false, puzzleInstanceId = 'issue', onComplete = null }) {
    if (badCell(cell) || badDigit(digit)) return fail('invalid_arg');
    clearHintOnMutation();
    clearRung4(); markFirstMoveArmed();
    const t = now(), it = inputNowMs();
    const interInputMs = Number.isFinite(lastStrokeMs) ? Math.max(0, it - lastStrokeMs) : 999;
    streak = interInputMs <= T.cascadeInterInputMs ? streak + 1 : 1;
    lastStrokeMs = it;

    const variant = selectGlyphVariant(puzzleInstanceId, cell, digit);
    const kOpts = { isFinal81st, cascadeStreak: streak, interInputMs };
    const durationMs = getEffectiveDurationMs(digit, kOpts);
    const lut = getAudioStrokeLut(digit, variant, kOpts);

    if (rig.reducedMotion) {
      bake(cell, onComplete, C.SETTLED_PLAYER);
      cv?.enqueueStroke?.(cell, digit, t, { ...kOpts, noStartLoop: true });
      emit('sfx_inscribe_digit', { cell, digit, col: CELL_COL[cell], durationMs: 60, shortAdsr: true, lut });
      return ok({ cell, digit, immediate: true, durationMs: 0, cascadeStreak: streak, snappedSameCell: false, evictedCell: -1 });
    }

    let snappedSameCell = false;
    for (const s of sPool) if (s.active && s.cell === cell) { finishSlot(s, C.SETTLED_PLAYER, true); tel.sameCellSnaps++; snappedSameCell = true; }

    const [slot, evicted] = pickSlot(sPool);
    const evictedCell = evicted ? (tel.strokeEvictions++, finishSlot(slot, C.SETTLED_PLAYER, true)) : -1;

    Object.assign(slot, { active: true, cell, digit, variant, startMs: t, durationMs, isFinal81st: Boolean(isFinal81st), seq: ++seq, onComplete });
    cst[cell] = replacing ? C.REPLACING_DIGIT : C.DRAWING_DIGIT; cUntil[cell] = t + durationMs;
    Object.assign(hand, { mode: H.NIB_WRITING, cell, digit, startMs: t, endMs: t + durationMs, flickEndMs: t + durationMs + (isFinal81st ? T.nibFinalTuckMs : T.nibFlickLiftMs) });

    const activeStrokes = activeCount(sPool);
    if (activeStrokes > tel.peakActiveStrokes) tel.peakActiveStrokes = activeStrokes;
    cv?.enqueueStroke?.(cell, digit, t, { ...kOpts, noStartLoop: muteLive });
    emit('sfx_inscribe_digit', { cell, digit, col: CELL_COL[cell], durationMs, lut });
    return ok({ cell, digit, durationMs, cascadeStreak: streak, interInputMs, snappedSameCell, evictedCell, activeStrokes });
  }

  function commitNoteToggle({ cell, digit, removing = false, onComplete = null }) {
    if (badCell(cell) || badDigit(digit)) return fail('invalid_arg');
    clearHintOnMutation();
    clearRung4(); markFirstMoveArmed();
    const t = now();
    const durationMs = removing ? 65 : (NOTE_DURATIONS_MS[digit] || 95);
    const cue = removing ? 'sfx_pencil_note_remove' : 'sfx_pencil_note_add';

    if (rig.reducedMotion) {
      bake(cell, onComplete, removing ? C.IDLE_EMPTY : C.SETTLED_NOTES);
      cv?.enqueueNote?.(cell, digit, removing, t, { noStartLoop: true });
      emit(cue, { cell, digit, col: CELL_COL[cell], shortAdsr: true });
      return ok({ cell, digit, removing, immediate: true, evictedCell: -1 });
    }

    const [slot, evicted] = pickSlot(nPool);
    const evictedCell = evicted ? (tel.noteEvictions++, finishSlot(slot, nSettled(slot))) : -1;

    Object.assign(slot, { active: true, cell, digit, removing: Boolean(removing), startMs: t, durationMs, seq: ++seq, onComplete });
    cst[cell] = removing ? C.TOGGLING_NOTE : C.DRAWING_NOTE; cUntil[cell] = t + durationMs;
    const activeNotes = activeCount(nPool);
    if (activeNotes > tel.peakActiveNotes) tel.peakActiveNotes = activeNotes;
    cv?.enqueueNote?.(cell, digit, removing, t, ns());
    emit(cue, { cell, digit, col: CELL_COL[cell], durationMs });
    return ok({ cell, digit, removing, durationMs, evictedCell, activeNotes });
  }

  function commitBulkMutation(cells, { kind = 'bulk', playBroadRub = true } = {}) {
    const t = now(); tel.bulkFolds++;
    const set = new Set(cells);
    clearPool(sPool, (s) => set.has(s.cell)); clearPool(nPool, (n) => set.has(n.cell));
    hideHand();
    const settleMs = rig.reducedMotion ? 0 : T.bulkSettleMs;
    ov.bulkSettleUntilMs = settleMs > 0 ? t + settleMs : 0;
    for (const c of cells) if (!badCell(c)) { cst[c] = settleMs > 0 ? C.BULK_MUTATION_FOLD : C.IDLE_EMPTY; cUntil[c] = ov.bulkSettleUntilMs; }
    cv?.repaintCells?.(cells);
    if (playBroadRub) emit('sfx_eraser_bulk_rub', { kind, cellCount: cells.length, durationMs: rig.reducedMotion ? 70 : T.bulkRubAudioMs });
    return ok({ priority: CP.L1_BULK_STATE_MUTATION, folded: true, cellCount: cells.length, settleMs, broadRubMs: playBroadRub ? T.bulkRubAudioMs : 0 });
  }

  function commitNoteClear(cell) {
    if (badCell(cell)) return fail('invalid_arg');
    clearHintOnMutation();
    clearRung4();
    clearPool(nPool, (n) => n.cell === cell);
    cst[cell] = C.IDLE_EMPTY; cUntil[cell] = 0;
    cv?.repaintCell?.(cell);
    emit('sfx_pencil_note_remove', { cell, col: CELL_COL[cell], durationMs: rig.reducedMotion ? 45 : 65, shortAdsr: rig.reducedMotion });
    return ok({ cell, cleared: 'notes', crumbs: 0 });
  }

  function commitErase(cells, opts = {}) {
    if (!cells?.length) return fail('empty_cells');
    clearHintOnMutation();
    clearRung4();
    if (cells.length > T.bulkFoldThreshold || opts.forceBulkFold) return commitBulkMutation(cells, { kind: opts.kind || 'erase_bulk', playBroadRub: true });
    const t = now();
    for (const c of cells) {
      chokeCell(c);
      cst[c] = rig.reducedMotion ? C.IDLE_EMPTY : C.ERASING;
      cUntil[c] = rig.reducedMotion ? 0 : t + T.eraserDurationMs;
    }
    if (rig.reducedMotion) hand.mode = H.HAND_HIDDEN;
    else Object.assign(hand, { mode: H.ERASER_RUBBING, cell: cells[0], digit: 0, startMs: t, endMs: t + T.eraserDurationMs, flickEndMs: t + T.eraserDurationMs, eraseCount: cells.length });
    const eraseOpts = { ...ns() };
    if (opts.prevDigit !== undefined) eraseOpts.prevDigit = opts.prevDigit;
    if (opts.prevDigits !== undefined) eraseOpts.prevDigits = opts.prevDigits;
    if (opts.noteOnly !== undefined) eraseOpts.noteOnly = Boolean(opts.noteOnly);
    cv?.triggerErase?.(cells, t, eraseOpts);
    emit('sfx_eraser_rub', { cells: cells.slice(), col: CELL_COL[cells[0]], durationMs: rig.reducedMotion ? 70 : T.eraserDurationMs, shortAdsr: rig.reducedMotion });
    return ok({ folded: false, cellCount: cells.length, handMode: hand.mode, durationMs: rig.reducedMotion ? 0 : T.eraserDurationMs });
  }

  function commitUndoRedo({ cells = [], burstDepth = 1, isRedo = false } = {}) {
    clearHintOnMutation();
    const cellList = Array.isArray(cells) ? cells : [];
    const it = inputNowMs(), allow = (it - lastUndoMs) >= T.undoAudioMinIntervalMs;
    if (cellList.length > T.bulkFoldThreshold || burstDepth > T.undoBurstFoldCount) {
      const res = commitBulkMutation(cellList, { kind: isRedo ? 'redo_burst' : 'undo_burst', playBroadRub: allow });
      if (allow) lastUndoMs = it;
      return { ...res, isRedo, audioThrottled: !allow };
    }
    if (cellList.length > 0) {
      const set = new Set(cellList);
      for (const c of cellList) { chokeCell(c); if (!badCell(c)) { cst[c] = C.IDLE_EMPTY; cUntil[c] = 0; } }
      if (hand.mode !== H.HAND_HIDDEN && set.has(hand.cell)) hideHand();
      cv?.repaintCells?.(cellList);
    }
    if (allow) { lastUndoMs = it; emit('sfx_undo_redo', { isRedo, cellCount: cellList.length }); }
    return ok({ folded: false, isRedo, audioThrottled: !allow, cellCount: cellList.length });
  }

  function notifyPencilModeChanged(pencilOn, { viaShift = false } = {}) {
    if (!viaShift) emit('sfx_pencil_toggle', { pencilOn: Boolean(pencilOn) });
    return ok({ pencilOn: Boolean(pencilOn), activeStrokesPreserved: activeCount(sPool) });
  }

  function triggerGivenRefusal(cell) {
    if (badCell(cell)) return { ok: false };
    const t = now(), dur = rig.reducedMotion ? T.givenRefusalRmMs : T.givenRefusalStdMs;
    cst[cell] = C.GIVEN_REFUSE_DETENT; cUntil[cell] = t + dur;
    cv?.triggerGivenRefusal?.(cell, t, ns());
    emit('sfx_given_refusal', { cell, col: CELL_COL[cell], durationMs: 72 });
    onAnnounce?.('assertive', 'Printed given — locked');
    return ok({ cell, durationMs: dur, reducedMotion: rig.reducedMotion });
  }

  function triggerFocusSelect(cell, { isGiven = false, mode = 'classic', prevCell = -1 } = {}) {
    const t = now(), it = inputNowMs();
    const cps = 1000 / (Number.isFinite(lastNavMs) ? Math.max(1, it - lastNavMs) : 999);
    lastNavMs = it; ov.focusCell = cell;
    if (isGiven && !badCell(cell)) { cst[cell] = C.GIVEN_BENIGN_SELECT; cUntil[cell] = 0; }
    if (isVeinMode(mode) && !rig.pureNewsprint && cell >= 0 && IS_VEIN_CELL[cell] === 1) {
      ov.veinResonanceSnapped = rig.reducedMotion || cps > T.veinResonanceVelocitySnapCps;
      ov.veinResonanceUntilMs = ov.veinResonanceSnapped ? 0 : t + T.veinResonanceMs;
      if (!(prevCell >= 0 && IS_VEIN_CELL[prevCell] === 1)) emit('sfx_vein_focus_hum', { cell, col: CELL_COL[cell] });
    } else ov.veinResonanceUntilMs = 0;
    if (cell >= 0) emit('sfx_cell_select', { cell, col: CELL_COL[cell], isGiven });
    return ok({ cell, velocityCps: cps, veinResonanceSnapped: ov.veinResonanceSnapped });
  }

  function triggerDiagnostic({ kind, cells = [], pairs = [], clean = false }) {
    const t = now();
    if (kind === 'conflict') {
      ov.conflictUntilMs = rig.reducedMotion ? 0 : t + T.conflictLoopMs;
      let first;
      for (const pair of pairs) {
        // State orders each pair by cell index.
        if (!pair.isVeinNonCollinear || (pair.a === first?.a && pair.b === first.b)) continue;
        cv?.triggerVeinArc?.(pair.a, pair.b, 'conflict', t, { ...ns(), digit: pair.digit });
        if (first) break;
        first = pair;
      }
      const firedVeinArc = !!first;
      emit(firedVeinArc ? 'sfx_conflict_vein_arc' : 'sfx_conflict_duplicate', { pairCount: pairs.length });
      return ok({ kind, firedVeinArc });
    }
    if (kind === 'proofread') {
      if (clean) {
        ov.sweepUntilMs = Math.max(ov.sweepUntilMs, t + T.cleanProofreadMs);
        cv?.triggerSweep?.('clean_proofread', -1, t, ns());
        emit('sfx_proofread_clean', {});
      } else {
        ov.proofreadUntilMs = rig.reducedMotion ? 0 : t + Math.min(T.proofreadStaggerCapMs, cells.length * T.proofreadStaggerMs) + T.proofreadCaretMs;
        emit('sfx_proofread_error', { errorCount: cells.length });
      }
      return ok({ kind, clean });
    }
    return fail('unknown_diagnostic');
  }

  function triggerHouseSweeps(houseEvents = []) {
    if (!houseEvents?.length) return ok({ fired: 0 });
    if (solved || hStage >= 1 || rig.pureNewsprint || phase === P.VICTORY_ANTICIPATE) {
      return ok({ fired: 0, suppressed: true });
    }
    const t = now();
    if (houseEvents.some((e) => e.houseIndex === VEIN_HOUSE_INDEX || e.type === 'vein_sweep')) {
      ov.sweepUntilMs = Math.max(ov.sweepUntilMs, t + T.veinSweepMs);
      cv?.triggerSweep?.('vein9', VEIN_HOUSE_INDEX, t, ns());
      emit('sfx_vein_complete', { coalescedCount: houseEvents.length });
      return ok({ fired: 1, hasVein: true });
    }
    for (let i = 0; i < houseEvents.length; i++) {
      const staggerMs = rig.reducedMotion ? 0 : i * 45;
      const alphaScale = i === 0 ? 1 : (i === 1 ? 0.72 : 0.58);
      ov.sweepUntilMs = Math.max(ov.sweepUntilMs, t + staggerMs + T.houseSweepMs);
      cv?.triggerSweep?.('house', houseEvents[i].houseIndex, t + staggerMs, { alphaScale, staggerIndex: i, staggerMs, noStartLoop: muteLive });
    }
    emit('sfx_house_complete', { coalescedCount: houseEvents.length });
    return ok({ fired: houseEvents.length, hasVein: false });
  }

  function triggerDigitRetire(digit) {
    if (solved || rig.pureNewsprint) return ok({ suppressed: true });
    ov.digitRetireUntilMs = rig.reducedMotion ? 0 : now() + T.digitRetireSlashMs;
    emit('sfx_digit_retire', { digit });
    return ok({ digit });
  }

  function triggerRung4Pulse() {
    ov.rung4Active = !rig.reducedMotion;
    ov.rung4UntilMs = rig.reducedMotion ? 0 : now() + T.rung4PulseMs;
    cv?.triggerSweep?.('rung4', VEIN_HOUSE_INDEX, now(), ns());
    return ok({ active: ov.rung4Active });
  }

  function triggerVictory({ cell = -1, digit = 0, newlyUnlockedClipping = null, puzzleInstanceId = 'issue', label = 'EXTRA! SOLVED' } = {}) {
    const t = now();
    freezeSheet(); vStart = t; vStamp = vFlip = vShear = false; vClip = newlyUnlockedClipping ?? null;
    ov.sweepUntilMs = 0; clearRung4();
    if (cell >= 0 && !badDigit(digit)) commitDigitStroke({ cell, digit, isFinal81st: true, puzzleInstanceId });
    cv?.triggerVictoryStamp?.(t, label, ns());
    if (rig.reducedMotion) {
      vStamp = vFlip = true; emit('sfx_stamp_victory', { offsetMs: 0, immediate: true });
      if (vClip !== null) { vShear = true; emit('sfx_clipping_shear', { clippingId: vClip, immediate: true }); }
      setPhase(P.SOLVED_SUMMARY);
      return ok({ phase, immediate: true, contactAtMs: t });
    }
    setPhase(P.VICTORY_ANTICIPATE);
    return ok({ phase, victoryStartMs: t, contactAtMs: t + T.victoryPlatenContactMs, flipAtMs: t + T.victoryFlipStartMs, shearAtMs: vClip !== null ? t + T.victoryShearStartMs : null, totalMs: T.victoryTotalMs });
  }

  function skipVictory({ programmatic = false } = {}) {
    if (!solved || vStart < 0) return fail('not_in_victory');
    const elapsed = now() - vStart;
    if (elapsed < T.victoryReleaseEndMs) return fail('too_early', { elapsedMs: elapsed, minSkipMs: T.victoryReleaseEndMs });
    if (!vStamp) { vStamp = true; emit('sfx_stamp_victory', { skipped: true }); }
    vFlip = true;
    if (vClip !== null && !vShear) { vShear = true; emit('sfx_clipping_shear', { clippingId: vClip, skipped: true }); }
    flushToSettled('victory_skip'); setPhase(P.SOLVED_SUMMARY);
    ksGuard = programmatic ? 0 : inputNowMs() + T.victorySkipArmGuardMs;
    return ok({ phase, keepsakeGuardUntilMs: ksGuard });
  }

  function evalClock(opts = {}) {
    const t = now(), it = inputNowMs();
    if (phase === P.FOLD_OPENING && t >= foldEnd) {
      foldStart = -1; foldEnd = 0; setPhase(P.DESK_READY_MOVE0);
      for (const fn of coverBuf.splice(0)) fn();
    }
    drainPool(sPool, sSettled, null, false);
    drainPool(nPool, nSettled, null, false);
    for (let i = 0; i < CELL_COUNT; i++) {
      if (cUntil[i] > 0 && t >= cUntil[i]) {
        if (cst[i] === C.GIVEN_REFUSE_DETENT) cst[i] = C.SETTLED_GIVEN;
        else if (cst[i] === C.ERASING || cst[i] === C.BULK_MUTATION_FOLD) cst[i] = C.IDLE_EMPTY;
        cUntil[i] = 0;
      }
    }
    if (hand.mode !== H.HAND_HIDDEN && t >= hand.flickEndMs) { hand.mode = H.HAND_HIDDEN; hand.cell = -1; }
    if (ov.rung4Active && t >= ov.rung4UntilMs) ov.rung4Active = false;
    if (ov.bulkSettleUntilMs > 0 && t >= ov.bulkSettleUntilMs) ov.bulkSettleUntilMs = 0;
    if (depCtrl && !cPtr.active && it >= depCtrl.untilMs) depCtrl = null;
    checkCtrlLongPress(it);
    if (solved && vStart >= 0 && phase !== P.SOLVED_SUMMARY) {
      const el = Math.round(Math.max(0, t - vStart) * 1000) / 1000;
      const vp = evalVictoryTimeline(el, rig.reducedMotion);
      if (!vStamp && el >= T.victoryPlatenContactMs) { vStamp = true; emit('sfx_stamp_victory', { offsetMs: T.victoryPlatenContactMs, boardShiftPx: 0 }); }
      if (!vFlip && el >= T.victoryFlipStartMs) { vFlip = true; onAction?.onVictoryBeat2?.(el); }
      if (!vShear && vClip !== null && el >= T.victoryShearStartMs) { vShear = true; emit('sfx_clipping_shear', { clippingId: vClip, offsetMs: T.victoryShearStartMs, durationMs: T.victoryShearDurationMs }); }
      setPhase(vp.phase);
    }
    if (!opts.skipCanvasRender) cv?.renderAt?.(t);
    uim?.scrubAt?.(t);
  }

  function stepLive(rawDtMs, opts = {}) {
    const raw = Number(rawDtMs) || 0;
    govIgnored = raw > T.governorSpikeIgnoreMs;
    const dt = Math.min(Math.max(0, raw), T.liveDtClampMs);
    advanceAnimClock(dt, rig); evalClock(opts);
    return { clockMs: now(), dtAppliedMs: dt, ignoredByGovernor: govIgnored, phase, idle: isIdle() };
  }

  function animAt(targetMs) {
    const target = Math.max(0, Number(targetMs) || 0);
    const prev = muteLive, prevScrub = scrubActive;
    muteLive = true; scrubActive = true;
    try {
      const start = now();
      if (target <= start) { setAnimClock(target, rig); evalClock(); }
      else for (let cur = start; cur < target;) { cur = Math.min(target, cur + T.animSubstepMs); setAnimClock(cur, rig); evalClock(); }
      const victoryPose = (solved && vStart >= 0) ? evalVictoryTimeline(Math.round(Math.max(0, target - vStart) * 1000) / 1000, rig.reducedMotion) : null;
      return { clockMs: now(), phase, handMode: hand.mode, activeStrokes: activeCount(sPool), activeNotes: activeCount(nPool), victoryPose, idle: isIdle() };
    } finally { muteLive = prev; scrubActive = prevScrub; }
  }

  function isIdle() {
    const t = now();
    if (phase === P.FOLD_OPENING || inVic() || (phase === P.PAUSED_CURTAIN && pauseEnd > t)) return false;
    if (hand.mode !== H.HAND_HIDDEN || activeCount(sPool) > 0 || activeCount(nPool) > 0) return false;
    if (ov.rung4Active || ov.bulkSettleUntilMs > t || ov.sweepUntilMs > t || ov.conflictUntilMs > t || ov.proofreadUntilMs > t || ov.digitRetireUntilMs > t || ov.veinResonanceUntilMs > t) return false;
    for (let i = 0; i < CELL_COUNT; i++) if (cUntil[i] > t) return false;
    return !(cv?.isIdle && !cv.isIdle());
  }

  function syncReducedMotion(nextOs, nextPref) {
    if (nextOs !== undefined) osRm = Boolean(nextOs);
    const pref = nextPref !== undefined ? nextPref : rig.motionPref;
    const prevEff = rig.reducedMotion, nextEff = resolveEffectiveReducedMotion(pref, osRm);
    updateRigContext({ motionPref: pref, reducedMotion: nextEff }, rig);
    if (nextEff !== prevEff) {
      runSystemBarrier('reducedMotionChange', { reducedMotion: nextEff });
      au?.setReducedMotion?.(nextEff); onRmChange?.(nextEff, pref, osRm);
    }
    return { reducedMotion: nextEff, motionPref: pref, osPrefersReduced: osRm };
  }

  function adoptDocument(st, osReduced) {
    const open = st.drawerAutoPaused ? drawer : null;
    runSystemBarrier('editionSwitch');
    drawer = open;
    sel = ov.focusCell = -1; selSrc = S.USER;
    syncBoardActors(st);
    setInputStyle(st.prefs.inputStyle);
    const cover = st.screen === 'cover';
    solved = !cover && st.solved;
    expPaused = st.paused;
    drwPaused = !!open && !cover && !solved && !expPaused;
    prePause = st.firstMoveArmed ? P.DESK_ACTIVE : P.DESK_READY_MOVE0;
    setPhase(cover ? P.COVER_IDLE : solved ? P.SOLVED_SUMMARY : expPaused || drwPaused ? P.PAUSED_CURTAIN : prePause);
    syncReducedMotion(osReduced, st.prefs.motionPref);
  }

  function setMotionPref(pref) {
    return (pref === 'system' || pref === 'reduced' || pref === 'full') ? ok(syncReducedMotion(undefined, pref)) : { ok: false };
  }

  function attachMediaListeners(env = {}) {
    detachMediaListeners();
    const win = env.window || (typeof window !== 'undefined' ? window : null);
    const doc = env.document || (typeof document !== 'undefined' ? document : null);
    const bindHide = env.attachWindowHide !== undefined ? Boolean(env.attachWindowHide) : attachWinHideDefault;
    const clean = [];
    const on = (el, ev, fn) => { el.addEventListener(ev, fn); clean.push(() => el.removeEventListener(ev, fn)); };
    const mql = win?.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (mql) {
      syncReducedMotion(Boolean(mql.matches), rig.motionPref);
      const onCh = (ev) => syncReducedMotion(Boolean(ev.matches), rig.motionPref);
      if (typeof mql.addEventListener === 'function') on(mql, 'change', onCh);
      else if (typeof mql.addListener === 'function') { mql.addListener(onCh); clean.push(() => mql.removeListener?.(onCh)); }
    }
    if (bindHide) {
      if (doc?.addEventListener) on(doc, 'visibilitychange', () => { if (doc.visibilityState === 'hidden' || doc.hidden) runSystemBarrier('visibilitychange'); });
      if (win?.addEventListener) { on(win, 'blur', () => runSystemBarrier('blur')); on(win, 'pagehide', () => runSystemBarrier('pagehide')); }
    }
    unsubMedia = () => { for (const fn of clean) fn(); unsubMedia = null; };
    return { attached: clean.length > 0 };
  }

  function detachMediaListeners() { if (unsubMedia) unsubMedia(); }

  // W6-S5-02: selectionSource, Same-Digit Truth Table, Global Double-Tap Ban & Two-Thumb Pointers
  const selRes = (promotedFromAuto, deselected) => ok({ selectedCell: sel, selectionSource: selSrc, promotedFromAuto, deselected, armedClock: false });
  const lockRes = (digit, lockedBy, x) => ok({ action: 'lock_digit', lockedBy, digit, digitFirstLocked: dfLock, ...x });
  const runGs = (m, ...a) => (gs ? gs[m](...a) : onAction?.[m]?.(...a));

  function setDigitFirstLock(digit, reason = 'manual') {
    if (solved) return fail('already_solved');
    const d = digit | 0;
    if (d > 0 && inStyle === I.CELL_FIRST) return fail('cell_first_only', { digitFirstLocked: dfLock });
    if (d < 0 || d > 9) return fail('invalid_digit', { digitFirstLocked: dfLock });
    dfLock = d; lastTap.boardAct = false;
    onAnnounce?.('polite', d > 0 ? `Digit ${d} locked` : 'Digit lock released');
    onAction?.onDigitLockChange?.(d, reason);
    return ok({ digitFirstLocked: dfLock, reason });
  }

  function setAutoFocus(cell) {
    if (solved) return fail('already_solved');
    if (badCell(cell)) return { ok: false };
    sel = cell; selSrc = S.AUTO; ov.focusCell = cell;
    onAction?.onSelectChange?.(cell, selSrc);
    return ok({ selectedCell: sel, selectionSource: selSrc, armedClock: false });
  }

  const clearSel = () => { sel = -1; selSrc = S.USER; ov.focusCell = -1; onAction?.onSelectChange?.(-1, selSrc); };
  function selectCell(cell, { source = S.USER, toggleDeselect = true } = {}) {
    if (solved) return fail('already_solved');
    clearRung4();
    if (badCell(cell)) { clearSel(); return ok({ selectedCell: -1, selectionSource: selSrc, deselected: true }); }
    const info = readBoard();
    if (cell === sel && dfLock === 0) {
      if (selSrc === S.AUTO) { selSrc = S.USER; onAction?.onSelectChange?.(cell, selSrc); return selRes(true, false); }
      if (toggleDeselect) { clearSel(); return selRes(false, true); }
      return selRes(false, false);
    }
    const prevCell = sel; sel = cell; selSrc = source === S.AUTO ? S.AUTO : S.USER;
    triggerFocusSelect(cell, { isGiven: (info.givens?.[cell] | 0) !== 0, mode: info.mode, prevCell });
    onAction?.onSelectChange?.(cell, selSrc);
    return selRes(false, false);
  }

  function setInputStyle(style) {
    if (!STYLE_SET.has(style)) return { ok: false, inputStyle: inStyle };
    inStyle = style;
    if (style === I.CELL_FIRST && dfLock !== 0) setDigitFirstLock(0, 'input_style_cell_first');
    return ok({ inputStyle: inStyle, digitFirstLocked: dfLock });
  }

  function toggleDigitLock(digit) {
    if (inStyle === I.CELL_FIRST) return fail('cell_first_only', { digitFirstLocked: 0 });
    const d = digit | 0;
    if (dfLock > 0 && (!d || d === dfLock)) return setDigitFirstLock(0, 'key_L_unlock');
    const target = d || (sel >= 0 ? (readBoard().grid?.[sel] | 0) : 0);
    return !badDigit(target) ? setDigitFirstLock(target, 'key_L') : fail('no_digit', { digitFirstLocked: dfLock });
  }

  function togglePencilMode(next) {
    if (solved) return fail('already_solved');
    pencil = next === undefined ? !pencil : Boolean(next);
    const res = notifyPencilModeChanged(pencil);
    onAction?.onPencilChange?.(pencil);
    return { ...res, pencilMode: pencil, digitFirstLocked: dfLock };
  }

  function executeDigitOnCell(cell, digit, { viaShift = false } = {}) {
    if (solved) return fail('already_solved');
    if (badCell(cell)) return fail('no_cell');
    const info = readBoard(), cur = info.grid?.[cell] | 0;
    const plan = resolveSameDigitAction({ digit, cellDigit: cur, isGiven: (info.givens?.[cell] | 0) !== 0, pencilMode: pencil || Boolean(viaShift) || mods.shift, digitFirstLocked: dfLock });
    const base = { ...plan, cell, digit };
    if (plan.action === 'refuse_given') { triggerGivenRefusal(cell); return { ok: false, ...base }; }
    if (plan.action === 'noop_occupied_cell') {
      const msg = `Row ${CELL_ROW[cell] + 1} Col ${CELL_COL[cell] + 1} holds ${cur} — Erase before adding notes.`;
      onAnnounce?.('polite', msg); return ok({ ...base, message: msg });
    }
    if (plan.action === 'noop_same_digit' || plan.action === 'noop_matching_given') return ok(base);
    if (plan.action === 'toggle_note') {
      const r = runGs('toggleNote', cell, digit);
      if (r?.ok === false) return { ...r, ...base };
      const removing = typeof r?.next === 'number' ? ((r.next & (1 << (digit - 1))) === 0) : false;
      commitNoteToggle({ cell, digit, removing }); return ok({ ...base, removing, stateResult: r });
    }
    if (plan.action === 'toggle_erase') {
      const r = runGs('eraseCell', cell);
      if (r?.ok === false) return { ...r, ...base };
      if (!gs) bGrid[cell] = 0;
      commitErase([cell], { prevDigit: cur }); return ok({ ...base, stateResult: r });
    }
    if (plan.action === 'place_digit') {
      const r = runGs('placeDigit', cell, digit);
      if (r?.ok === false) return { ...r, ...base };
      if (!gs) bGrid[cell] = digit;
      if (r?.completion) {
        freezeSheet();
        const victory = receipt => receipt && triggerVictory({ cell, digit, newlyUnlockedClipping: receipt.newlyUnlockedClipping, puzzleInstanceId: info.puzzleInstanceId });
        if (r.completion.then) r.completion.then(victory);
        else victory(r.completion);
      }
      else commitDigitStroke({ cell, digit, replacing: plan.replacing, puzzleInstanceId: info.puzzleInstanceId });
      return ok({ ...base, stateResult: r });
    }
    return { ok: false, ...base };
  }

  function tapDigitPad(digit, { viaShift = false } = {}) {
    if (solved) return fail('already_solved');
    const d = digit | 0;
    if (badDigit(d)) return fail('invalid_digit');
    const t = inputNowMs(), dt = t - lastTap.t;

    if (inStyle === I.DIGIT_FIRST && !dfLock) { setDigitFirstLock(d, 'always_digit_first'); setTap(d, t, -1, false, true); return lockRes(d, 'always_digit_first'); }
    if (dfLock > 0) {
      if (dfLock === d) {
        if (inStyle === I.SMART && lastTap.unsel && !lastTap.boardAct && dt >= 0 && dt <= K.doubleTapWindowMs) { lastTap.unsel = false; return lockRes(d, 'double_tap_unselected'); }
        setDigitFirstLock(0, 'tap_unlock'); return ok({ action: 'unlock_digit', digit: d, digitFirstLocked: 0 });
      }
      setDigitFirstLock(d, 'switch_lock'); setTap(d, t, -1, false, sel < 0); return lockRes(d, 'switch_lock');
    }
    if (sel < 0) {
      if (inStyle === I.CELL_FIRST) return fail('no_cell_selected', { digitFirstLocked: 0 });
      setDigitFirstLock(d, 'unselected_tap'); setTap(d, t, -1, false, true); return lockRes(d, 'unselected_tap');
    }

    const pre = readBoard().grid?.[sel] | 0, effPen = pencil || Boolean(viaShift) || mods.shift;
    const sameTap = lastTap.c === sel && lastTap.d === d && dt >= 0 && dt <= K.doubleTapWindowMs;
    if (inStyle === I.SMART && !effPen && pre === d && sameTap && lastTap.match) {
      setDigitFirstLock(d, 'double_tap_matching'); resetLastTap();
      return lockRes(d, 'double_tap_matching', { mutatesBoard: false, armsClock: false });
    }
    const res = executeDigitOnCell(sel, d, { viaShift });
    setTap(d, t, sel, !effPen && pre === d && !(sameTap && !lastTap.match), false);
    return { ...res, digitFirstLocked: dfLock };
  }

  function checkCtrlLongPress(t = inputNowMs()) {
    if (!cPtr.active || cPtr.cancel || cPtr.lpFired || cPtr.cid !== 'digit' || badDigit(cPtr.d)) return false;
    if (inStyle !== I.SMART || sel < 0 || dfLock > 0 || (t - cPtr.t0) < K.longPressLockMs) return false;
    clearLpTimer();
    cPtr.lpFired = true; setDigitFirstLock(cPtr.d, 'long_press');
    return true;
  }

  function getLongPressState() {
    if (!cPtr.active || cPtr.cancel || cPtr.cid !== 'digit' || inStyle !== I.SMART || sel < 0 || (dfLock > 0 && !cPtr.lpFired)) {
      return { active: false, digit: 0, heldMs: 0, charge: 0, activeBar: false, locked: false };
    }
    const heldMs = Math.max(0, inputNowMs() - cPtr.t0), ch = computeLongPressCharge(heldMs);
    return { active: true, digit: cPtr.d, heldMs, ...ch, locked: cPtr.lpFired || ch.locked };
  }

  const hitCell = (cell, x, y, m) => (Number.isInteger(cell) && !badCell(cell) ? cell : (m ? hitTestBoardPoint(m, x, y) : -1));

  const ign = { ok: false, ignored: true };
  const badPtr = (p, id) => !p.active || p.id !== id;
  function cancelPtr(p, clear, other, pid) {
    if (!p.active || (pid !== undefined && p.id !== pid)) return ign;
    clear(); return ok({ cancelled: true, ...other });
  }

  function boardPointerDown({ pointerId, x = 0, y = 0, cell, pointerType = 'touch', metrics = null } = {}) {
    if (solved) return fail('already_solved');
    if (bPtr.active) return { ok: false, ignored: 'board_busy', boardPointerId: bPtr.id };
    const hit = hitCell(cell, x, y, metrics);
    if (hit < 0) return fail('out_of_bounds');
    clearRung4();
    const isTwoStateDock = !metrics?.hintDockMode || metrics.hintDockMode === 'two_state';
    const collapsedHintA = (phase === P.HINT_INSPECT_A && isTwoStateDock) ? (collapseHintToLivePad(), true) : false;
    let dismissedBoardFullConflict = false;
    if (readBoard()?.consultDock?.kind === 'BOARD_FULL_CONFLICT') {
      gs?.dismissConsultDock?.();
      onAction?.onDismissBoardFullConflict?.(hit);
      onDismissBoardFullConflict?.(hit);
      dismissedBoardFullConflict = true;
    }
    const wasUserSelected = pointerType === 'mouse' && dfLock === 0 && hit === sel && selSrc === S.USER;
    Object.assign(bPtr, { active: true, id: pointerId, type: pointerType, sx: x, sy: y, sCell: hit, lCell: hit, glide: false, cancel: false, hitA: collapsedHintA, dismissedConflict: dismissedBoardFullConflict, wasUserSelected });
    const selectRes = (pointerType === 'mouse' && dfLock === 0 && !wasUserSelected) ? selectCell(hit, { source: S.USER, toggleDeselect: false }) : null;
    return ok({ boardPointerId: pointerId, cell: hit, collapsedHintA, dismissedBoardFullConflict, selectRes, controlsPointerId: cPtr.id });
  }

  function boardPointerMove({ pointerId, x = 0, y = 0, cell, metrics = null } = {}) {
    if (badPtr(bPtr, pointerId)) return ign;
    const dist = Math.hypot(x - bPtr.sx, y - bPtr.sy);
    if (dist <= slopFor(bPtr.type) && !bPtr.glide && !bPtr.cancel) return ok({ withinSlop: true, dist });
    if (dfLock > 0 || bPtr.cancel) { bPtr.cancel = true; return ok({ cancelledBySlop: true, dist, gliding: false }); }
    bPtr.glide = true;
    const hit = hitCell(cell, x, y, metrics);
    if (hit >= 0 && hit !== bPtr.lCell) { bPtr.lCell = hit; selectCell(hit, { source: S.USER, toggleDeselect: false }); }
    return ok({ gliding: true, cell: bPtr.lCell, dist });
  }

  function boardPointerUp({ pointerId, x = bPtr.sx, y = bPtr.sy, cell, metrics = null } = {}) {
    if (badPtr(bPtr, pointerId)) return ign;
    const { type, cancel, sCell, lCell, hitA, dismissedConflict, wasUserSelected } = bPtr;
    // The last move may have been coalesced, or may never arrive.
    const glide = bPtr.glide || Math.hypot(x - bPtr.sx, y - bPtr.sy) > slopFor(type);
    const meta = { collapsedHintA: hitA, dismissedBoardFullConflict: dismissedConflict };
    clearBPtr();
    if (type === 'touch') echo.grid = { pointerId, target: sCell, time: inputNowMs() };
    if (cancel || (glide && dfLock > 0)) return ok({ cancelledBySlop: true, inscribed: false, ...meta });
    const hit = hitCell(cell, x, y, metrics), fin = hit >= 0 ? hit : (glide ? lCell : sCell);
    if (glide) {
      if (fin >= 0) selectCell(fin, { source: S.USER, toggleDeselect: false });
      return ok({ glidedToCell: fin, inscribed: false, ...meta, selectedCell: sel, selectionSource: selSrc });
    }
    if (dfLock > 0) {
      lastTap.boardAct = true;
      if (!badCell(fin) && (readBoard().givens?.[fin] | 0) === 0) { sel = fin; selSrc = S.USER; ov.focusCell = fin; }
      return { ...executeDigitOnCell(fin, dfLock), ...meta, cell: fin, selectedCell: sel, selectionSource: selSrc, digitFirstLocked: dfLock };
    }
    if (type === 'mouse') {
      if (wasUserSelected && fin === sCell) return { ...selectCell(fin, { source: S.USER, toggleDeselect: true }), ...meta };
      if (wasUserSelected && fin >= 0 && fin !== sCell) return { ...selectCell(fin, { source: S.USER, toggleDeselect: false }), ...meta };
      return ok({ ...meta, selectedCell: sel, selectionSource: selSrc, committedOnDown: true });
    }
    return { ...selectCell(fin, { source: S.USER, toggleDeselect: true }), ...meta };
  }

  const boardPointerCancel = ({ pointerId } = {}) => cancelPtr(bPtr, clearBPtr, { controlsPointerId: cPtr.id }, pointerId);

  function scheduleLongPressWatch(delayMs) {
    clearLpTimer();
    if (scrubActive || hasCustomWallNow || !cPtr.active || cPtr.cancel || cPtr.lpFired || cPtr.cid !== 'digit' || badDigit(cPtr.d)) return;
    if (inStyle !== I.SMART || sel < 0 || dfLock > 0) return;
    lpTimer = setTimer(() => {
      lpTimer = null;
      if (!cPtr.active || cPtr.cancel || cPtr.lpFired) return;
      const it = inputNowMs();
      const rem = K.longPressLockMs - (it - cPtr.t0);
      if (rem <= 0) checkCtrlLongPress(it);
      else scheduleLongPressWatch(Math.max(4, Math.ceil(rem)));
    }, Math.max(4, Math.ceil(delayMs)));
    lpTimer?.unref?.();
  }

  function controlsPointerDown({ pointerId, controlId, digit = 0, x = 0, y = 0, pointerType = 'touch' } = {}) {
    if (solved) return fail('already_solved');
    if (cPtr.active) return { ok: false, ignored: 'controls_busy', controlsPointerId: cPtr.id };
    const t = inputNowMs(), d = digit | 0;
    Object.assign(cPtr, { active: true, id: pointerId, type: pointerType, cid: controlId, d, sx: x, sy: y, t0: t, cancel: false, lpFired: false });
    depCtrl = { controlId, digit: d, untilMs: t + K.keycapDepressMs };
    scheduleLongPressWatch(K.longPressLockMs);
    emit('sfx_ui_keycap', { controlId, digit: d });
    return ok({ controlsPointerId: pointerId, controlId, digit: d, depressed: true, boardPointerId: bPtr.id });
  }

  function controlsPointerMove({ pointerId, x = cPtr.sx, y = cPtr.sy, insideButton } = {}) {
    if (badPtr(cPtr, pointerId)) return ign;
    const dist = Math.hypot(x - cPtr.sx, y - cPtr.sy);
    const keepMouseInside = cPtr.type === 'mouse' && insideButton === true;
    if (cPtr.cancel || (!keepMouseInside && dist > slopFor(cPtr.type))) { clearLpTimer(); cPtr.cancel = true; depCtrl = null; return ok({ cancelledBySlop: true, dist }); }
    return ok({ withinSlop: true, longPressLocked: checkCtrlLongPress(inputNowMs()) });
  }

  function controlsPointerUp(point = {}) {
    // Resolve a delayed hold only after the final position passes the move guard.
    if (!controlsPointerMove(point).ok) return ign;
    const { type, cid, d, cancel, lpFired } = cPtr;
    clearCPtr();
    if (type === 'touch') echo.tray = { pointerId: point.pointerId, target: d || cid, time: inputNowMs() };
    if (cancel) return ok({ cancelledBySlop: true, controlId: cid });
    if (lpFired) return lockRes(d, 'long_press', { mutatesBoard: false, armsClock: false });
    return cid === 'digit' ? tapDigitPad(d) : ok({ action: 'control_tap', controlId: cid });
  }

  const controlsPointerCancel = ({ pointerId } = {}) => cancelPtr(cPtr, clearCPtr, { boardPointerId: bPtr.id }, pointerId);

  function handleEscape() {
    if (readBoard().pendingConfirmation) { onAction?.onDismissConfirmation?.(); return ok({ level: 1, dismissed: 'confirmation' }); }
    if (drawer) return { ...closeDrawer(), level: 1, dismissed: 'drawer' };
    if (phase === P.HINT_INSPECT_A) return { ...collapseHintToLivePad(), level: 2, dismissed: 'hint_a' };
    if (phase === P.HINT_INSPECT_B || hStage > 0) return { ...dismissHint(), level: 2, dismissed: 'hint_b' };
    if (dfLock > 0) return { ...setDigitFirstLock(0, 'escape'), level: 3, dismissed: 'digit_lock' };
    if (sel >= 0) return { ...selectCell(-1), level: 4, dismissed: 'selection' };
    return { ok: false, level: 0, dismissed: 'none' };
  }

  return {
    openDesk, bufferOrExecuteCoverInput, markFirstMoveArmed, pause, resume, openDrawer, closeDrawer,
    openHintInspect, collapseHintToLivePad, dismissHint, requestApplyHintStage3,
    syncBoardActors, hydrateSolvedState, runSystemBarrier, flushToSettled, abortAllPools,
    commitDigitStroke, commitNoteToggle, commitNoteClear, commitErase, commitBulkMutation, commitUndoRedo, notifyPencilModeChanged,
    triggerGivenRefusal, triggerFocusSelect, triggerDiagnostic, triggerHouseSweeps, triggerDigitRetire, triggerRung4Pulse,
    freezeSheet, triggerVictory, skipVictory, isKeepsakeCtaArmed: () => (ksGuard <= 0 || inputNowMs() >= ksGuard),
    setPassiveAmbientActive: (a) => { ov.passiveAmbientActive = Boolean(a); },
    setShowPassivePencil: (v) => { passivePencil = Boolean(v); return passivePencil; },
    getShowPassivePencil: () => passivePencil,
    getInputClockMs: () => inputNowMs(),
    setModifier, clearModifiers, stepLive, animAt, scrubAt: animAt, isIdle,
    setMotionPref, syncReducedMotion, attachMediaListeners, detachMediaListeners, adoptDocument,
    setAutoFocus, selectCell, setInputStyle, setDigitFirstLock, toggleDigitLock, togglePencilMode,
    executeDigitOnCell, tapDigitPad, getLongPressState, handleEscape,
    shouldIgnoreSyntheticClick(event, lane, target) {
      const tap = echo[lane];
      return !!tap && event.pointerId === tap.pointerId && target === tap.target && inputNowMs() - tap.time <= K.touchClickDedupMs;
    },
    boardPointerDown, boardPointerMove, boardPointerUp, boardPointerCancel,
    controlsPointerDown, controlsPointerMove, controlsPointerUp, controlsPointerCancel,
    getSnapshot: () => ({
      deskPhase: phase, explicitPaused: expPaused, drawerAutoPaused: drwPaused, activeDrawer: drawer,
      hintStage: hStage, hintStage3ArmAtMs: h3Arm, solvedCommitted: solved, victoryStartMs: vStart, victoryBeat2Ready: vFlip, keepsakeGuardUntilMs: ksGuard,
      handMode: hand.mode, handCell: hand.cell, activeStrokes: activeCount(sPool), activeNotes: activeCount(nPool),
      selectedCell: sel, selectionSource: selSrc, inputStyle: inStyle, digitFirstLocked: dfLock, pencilMode: pencil,
      boardPointerId: bPtr.id, controlsPointerId: cPtr.id, depressedControl: depCtrl ? { ...depCtrl } : null,
      modifiers: { ...mods }, overlays: { ...ov }, showPassivePencil: passivePencil, reducedMotion: rig.reducedMotion, motionPref: rig.motionPref,
      osPrefersReduced: osRm, pureNewsprint: rig.pureNewsprint, clockMs: now(), inputClockMs: inputNowMs(), idle: isIdle(),
      lastStepIgnoredByGovernor: govIgnored, telemetry: { ...tel },
    }),
    getCellState: (cell) => (badCell(cell) ? C.IDLE_EMPTY : cst[cell]),
    getAudioEvents: () => aLog.slice(),
    clearAudioEvents: () => { aLog.length = 0; },
    dispose: () => { detachMediaListeners(); resetPointers(); abortAllPools('dispose'); },
  };
}
