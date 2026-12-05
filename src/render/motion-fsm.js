// Layer 5: Four-Layer Orthogonal Interruptible Visual+Audio Motion FSM,
// 6-Tier Cancel Priority Matrix, M-08 Zero-GC Pool Governance & Deterministic Scrubbing.
// Strictly downward-only L5 -> L0/L3 imports (zero cycles, inline.mjs safe).

import { MATERIAL_CONFIG } from '../core/config.js';
import { CELL_COUNT, CELL_COL, IS_VEIN_CELL, VEIN_HOUSE_INDEX, isVeinMode } from '../core/houses.js';
import { advanceAnimClock, rigContext as defaultRigContext, setAnimClock, updateRigContext } from '../core/rig-context.js';
import { NOTE_DURATIONS_MS, getAudioStrokeLut, getEffectiveDurationMs, selectGlyphVariant } from './glyph-rigs.js';

export const DESK_PHASES = Object.freeze({
  COVER_IDLE: 'COVER_IDLE', FOLD_OPENING: 'FOLD_OPENING', DESK_READY_MOVE0: 'DESK_READY_MOVE0',
  DESK_ACTIVE: 'DESK_ACTIVE', HINT_INSPECT_A: 'HINT_INSPECT_A', HINT_INSPECT_B: 'HINT_INSPECT_B',
  PAUSED_CURTAIN: 'PAUSED_CURTAIN', VICTORY_ANTICIPATE: 'VICTORY_ANTICIPATE',
  VICTORY_STAMP_IMPACT: 'VICTORY_STAMP_IMPACT', VICTORY_RIBBON_SETTLE: 'VICTORY_RIBBON_SETTLE',
  SOLVED_SUMMARY: 'SOLVED_SUMMARY',
});

export const CELL_STATES = Object.freeze({
  IDLE_EMPTY: 0, DRAWING_DIGIT: 1, SETTLED_PLAYER: 2, REPLACING_DIGIT: 3,
  DRAWING_NOTE: 4, SETTLED_NOTES: 5, TOGGLING_NOTE: 6, ERASING: 7,
  SETTLED_GIVEN: 8, GIVEN_BENIGN_SELECT: 9, GIVEN_REFUSE_DETENT: 10, BULK_MUTATION_FOLD: 11,
});

export const HAND_MODES = Object.freeze({
  HAND_HIDDEN: 'HAND_HIDDEN', NIB_WRITING: 'NIB_WRITING', ERASER_RUBBING: 'ERASER_RUBBING',
});

export const CANCEL_PRIORITY = Object.freeze({
  L0_SYSTEM_BARRIER: 0, L1_BULK_STATE_MUTATION: 1, L2_DIRECT_PLAYER_INPUT: 2,
  L3_DIAGNOSTIC_FEEDBACK: 3, L4_CEREMONIAL_AFFIRMATION: 4, L5_PASSIVE_AMBIENT: 5,
});

export const FSM_TIMING = Object.freeze({
  strokePoolSize: 8, notePoolSize: 12, bulkFoldThreshold: 3, bulkSettleMs: 90, bulkRubAudioMs: 220,
  audioChokeMs: 11, eraserDurationMs: 165, nibFlickLiftMs: 45, nibFinalTuckMs: 15,
  givenRefusalStdMs: 70, givenRefusalRmMs: MATERIAL_CONFIG.rmRefusalDurationMs,
  coverFoldMs: 200, coverBufferMs: 220, pauseFoldMs: 140, hintStage3DebounceMs: 350,
  veinResonanceMs: 90, veinResonanceVelocitySnapCps: 8, rung4PulseMs: 460, digitRetireSlashMs: 130,
  houseSweepMs: 300, veinSweepMs: 360, cleanProofreadMs: 240, conflictLoopMs: 120,
  proofreadCaretMs: 70, proofreadStaggerMs: 20, proofreadStaggerCapMs: 160,
  cascadeInterInputMs: 350, undoAudioMinIntervalMs: 1000 / 12, undoBurstFoldCount: 4,
  victoryStrokeEndMs: 160, victoryBreathStartMs: 175, victoryDropStartMs: 220,
  victoryPlatenContactMs: 275, victoryPlatenDwellEndMs: 305, victoryReleaseEndMs: 360,
  victoryStampCompressionMs: 140, victoryFlipStartMs: 1010, victoryFlipEndMs: 1250,
  victoryShearStartMs: 1250, victoryShearDurationMs: 145, victoryTotalMs: 1555,
  victorySkipArmGuardMs: 250, liveDtClampMs: 33.3, governorSpikeIgnoreMs: 200, animSubstepMs: 16.67,
});

const P = DESK_PHASES;
const C = CELL_STATES;
const H = HAND_MODES;
const T = FSM_TIMING;
const HARD_BARRIERS = new Set(['newGame', 'editionSwitch', 'setState']);

export function resolveEffectiveReducedMotion(motionPref, osPrefersReduced) {
  return motionPref === 'reduced' ? true : (motionPref === 'full' ? false : Boolean(osPrefersReduced));
}

export function evalVictoryTimeline(elapsedMs, reducedMotion = false) {
  const t = Math.max(0, Number(elapsedMs) || 0);
  const mk = (phase, stampVisible, stampContact, scaleX, scaleY, ribbonSettled, canSkip, done) =>
    ({ phase, stampVisible, stampContact, scaleX, scaleY, boardShiftPx: 0, ribbonSettled, canSkip, done });
  if (reducedMotion) return mk(P.SOLVED_SUMMARY, true, true, 1, 1, true, false, true);
  if (t < T.victoryDropStartMs) return mk(P.VICTORY_ANTICIPATE, false, false, 1.28, 1.28, false, false, false);
  if (t < T.victoryReleaseEndMs) {
    let sx = 1;
    let sy = 1;
    if (t < T.victoryPlatenContactMs) { const p = (t - T.victoryDropStartMs) / 55; sx = sy = 1.28 - 0.32 * p * p * p; }
    else if (t < T.victoryPlatenDwellEndMs) { sx = 1.02; sy = 0.94; }
    else { const p = (t - T.victoryPlatenDwellEndMs) / 55; sx = 1.02 - 0.02 * p; sy = 0.94 + 0.06 * p; }
    return mk(P.VICTORY_STAMP_IMPACT, true, t >= T.victoryPlatenContactMs, sx, sy, false, false, false);
  }
  if (t < T.victoryTotalMs) return mk(P.VICTORY_RIBBON_SETTLE, t < T.victoryFlipEndMs, true, 1, 1, t >= T.victoryFlipEndMs, true, false);
  return mk(P.SOLVED_SUMMARY, false, true, 1, 1, true, false, true);
}

const makePool = (n, fn) => Array.from({ length: n }, fn);

export function createMotionFsm(options = {}) {
  const rig = options.rigContext || defaultRigContext;
  const cv = options.canvas || null;
  const au = options.audio || null;
  const uim = options.uiMotion || null;
  const onAnnounce = typeof options.onAnnounce === 'function' ? options.onAnnounce : null;
  const onPhaseChange = typeof options.onPhaseChange === 'function' ? options.onPhaseChange : null;
  const onRmChange = typeof options.onReducedMotionChange === 'function' ? options.onReducedMotionChange : null;

  let phase = options.initialPhase || P.COVER_IDLE;
  let prePause = P.DESK_READY_MOVE0;
  let expPaused = false;
  let drwPaused = false;
  let drawer = null;
  let pauseEnd = 0;
  let foldStart = -1;
  let foldEnd = 0;
  const coverBuf = [];
  let hStage = 0;
  let h3Arm = 0;
  let solved = false;
  let vStart = -1;
  let vStamp = false;
  let vShear = false;
  let vClip = null;
  let ksGuard = 0;

  const cst = new Uint8Array(CELL_COUNT);
  const cUntil = new Float64Array(CELL_COUNT);
  const sPool = makePool(T.strokePoolSize, () => ({ active: false, cell: -1, digit: 0, variant: 0, startMs: 0, durationMs: 190, isFinal81st: false, seq: 0, onComplete: null }));
  const nPool = makePool(T.notePoolSize, () => ({ active: false, cell: -1, digit: 0, removing: false, startMs: 0, durationMs: 95, seq: 0, onComplete: null }));
  const hand = { mode: H.HAND_HIDDEN, cell: -1, digit: 0, startMs: 0, endMs: 0, flickEndMs: 0, eraseCount: 0 };
  const ov = { focusCell: -1, veinResonanceUntilMs: 0, veinResonanceSnapped: false, conflictUntilMs: 0, proofreadUntilMs: 0, sweepUntilMs: 0, rung4Active: false, rung4UntilMs: 0, digitRetireUntilMs: 0, bulkSettleUntilMs: 0, passiveAmbientActive: false };
  const mods = { shift: false, ctrl: false, meta: false, alt: false };

  let seq = 0;
  let lastStrokeMs = -Infinity;
  let streak = 0;
  let lastNavMs = -Infinity;
  let lastUndoMs = -Infinity;
  let muteLive = false;
  let govIgnored = false;
  let osRm = Boolean(options.osPrefersReduced);
  let unsubMedia = null;

  const aLog = [];
  const tel = { strokeEvictions: 0, noteEvictions: 0, sameCellSnaps: 0, bulkFolds: 0, systemBarriers: 0, bakeCalls: 0, audioChokes: 0, peakActiveStrokes: 0, peakActiveNotes: 0 };

  const now = () => rig.animClockMs;
  const activeCount = (pool) => { let n = 0; for (let i = 0; i < pool.length; i++) if (pool[i].active) n++; return n; };

  function setPhase(next) {
    if (phase === next) return;
    const prev = phase;
    phase = next;
    onPhaseChange?.(next, prev);
  }

  function logAu(entry) { if (aLog.length >= 64) aLog.shift(); aLog.push(entry); }

  function emit(cueId, payload = {}) {
    const entry = { cueId, timeMs: now(), suppressedLive: muteLive, reducedMotion: rig.reducedMotion, ...payload };
    logAu(entry);
    if (au) { if (muteLive) au.logTrace?.(entry); else au.playCue?.(cueId, entry); }
    return entry;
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
    if (cell >= 0 && cell < CELL_COUNT) { cst[cell] = nextState; cUntil[cell] = 0; }
  }

  function resetOv() {
    hand.mode = H.HAND_HIDDEN; hand.cell = -1; hand.endMs = hand.flickEndMs = 0;
    ov.veinResonanceUntilMs = ov.conflictUntilMs = ov.proofreadUntilMs = ov.sweepUntilMs = 0;
    ov.rung4Active = false; ov.rung4UntilMs = ov.digitRetireUntilMs = ov.bulkSettleUntilMs = 0;
  }

  function pickSlot(pool) {
    for (let i = 0; i < pool.length; i++) if (!pool[i].active) return [pool[i], false];
    let old = pool[0];
    for (let i = 1; i < pool.length; i++) if (pool[i].seq < old.seq) old = pool[i];
    return [old, true];
  }

  function drainPool(pool, toState, dirty, force) {
    const t = now();
    for (const s of pool) {
      if (!s.active) continue;
      if (!force && !rig.reducedMotion && t < s.startMs + s.durationMs) continue;
      const { cell, onComplete } = s;
      const st = toState(s);
      s.active = false; s.onComplete = null;
      bake(cell, onComplete, st, !dirty);
      if (dirty) dirty.push(cell);
    }
  }

  function syncBoardActors({ givens, grid, manualNotes } = {}) {
    for (let i = 0; i < CELL_COUNT; i++) {
      cst[i] = (givens?.[i] | 0) ? C.SETTLED_GIVEN : ((grid?.[i] | 0) ? C.SETTLED_PLAYER : ((manualNotes?.[i] & 0x1ff) ? C.SETTLED_NOTES : C.IDLE_EMPTY));
      cUntil[i] = 0;
    }
  }

  function clearModifiers() { mods.shift = mods.ctrl = mods.meta = mods.alt = false; }
  function setModifier(name, v) { if (name in mods) mods[name] = Boolean(v); }

  function flushToSettled(reason = 'barrier') {
    const dirty = [];
    drainPool(sPool, () => C.SETTLED_PLAYER, dirty, true);
    drainPool(nPool, (s) => (s.removing ? C.IDLE_EMPTY : C.SETTLED_NOTES), dirty, true);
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
    for (const s of sPool) { s.active = false; s.onComplete = null; }
    for (const n of nPool) { n.active = false; n.onComplete = null; }
    resetOv();
    coverBuf.length = 0; foldStart = -1; foldEnd = pauseEnd = hStage = h3Arm = ksGuard = streak = 0;
    solved = vStamp = vShear = expPaused = drwPaused = false;
    vStart = -1; vClip = drawer = null; lastStrokeMs = -Infinity;
    cst.fill(C.IDLE_EMPTY); cUntil.fill(0);
    cv?.abortAllPools?.();
    uim?.flushUiMotion?.(reason);
  }

  function runSystemBarrier(reason, opts = {}) {
    tel.systemBarriers++;
    clearModifiers();
    const inVic = phase === P.VICTORY_ANTICIPATE || phase === P.VICTORY_STAMP_IMPACT || phase === P.VICTORY_RIBBON_SETTLE;
    if (solved && inVic && (reason === 'pause' || reason === 'visibilitychange' || reason === 'blur' || reason === 'pagehide')) {
      flushToSettled(reason);
      setPhase(P.SOLVED_SUMMARY);
      vStart = -1; expPaused = drwPaused = false;
      au?.onSystemBarrier?.(reason, opts);
      return { priority: CANCEL_PRIORITY.L0_SYSTEM_BARRIER, reason, settledVictory: true };
    }
    if (HARD_BARRIERS.has(reason)) {
      abortAllPools(reason);
      if (opts.nextPhase) setPhase(opts.nextPhase);
      au?.onSystemBarrier?.(reason, opts);
      return { priority: CANCEL_PRIORITY.L0_SYSTEM_BARRIER, reason, aborted: true };
    }
    const res = flushToSettled(reason);
    if ((reason === 'visibilitychange' || reason === 'blur' || reason === 'pagehide') &&
        (phase === P.DESK_ACTIVE || phase === P.HINT_INSPECT_A || phase === P.HINT_INSPECT_B)) {
      prePause = phase; expPaused = true; drwPaused = false; pauseEnd = now(); setPhase(P.PAUSED_CURTAIN);
    }
    au?.onSystemBarrier?.(reason, opts);
    return { priority: CANCEL_PRIORITY.L0_SYSTEM_BARRIER, reason, flushed: res.flushedCells };
  }

  function openDesk() {
    if (phase !== P.COVER_IDLE) return { ok: false, phase };
    emit('sfx_paper_fold', { kind: 'cover_open' });
    if (rig.reducedMotion) { foldStart = -1; foldEnd = 0; setPhase(P.DESK_READY_MOVE0); return { ok: true, phase, immediate: true }; }
    foldStart = now(); foldEnd = foldStart + T.coverFoldMs; setPhase(P.FOLD_OPENING);
    return { ok: true, phase, foldEndMs: foldEnd };
  }

  function bufferOrExecuteCoverInput(fn) {
    if (phase !== P.FOLD_OPENING) return { buffered: false, result: fn() };
    if (now() - foldStart <= T.coverBufferMs) { coverBuf.push(fn); return { buffered: true, queueLen: coverBuf.length }; }
    setPhase(P.DESK_READY_MOVE0);
    return { buffered: false, result: fn() };
  }

  function markFirstMoveArmed() { if (phase === P.DESK_READY_MOVE0) setPhase(P.DESK_ACTIVE); }

  function pause({ instant = false } = {}) {
    if (solved) return runSystemBarrier('pause');
    if (phase === P.COVER_IDLE || phase === P.SOLVED_SUMMARY) return { ok: false, phase };
    if (phase !== P.PAUSED_CURTAIN) prePause = phase;
    runSystemBarrier('pause');
    expPaused = true; drwPaused = false;
    pauseEnd = (instant || rig.reducedMotion) ? now() : now() + T.pauseFoldMs;
    setPhase(P.PAUSED_CURTAIN);
    emit('sfx_paper_fold', { kind: 'pause_down' });
    return { ok: true, phase, explicitPaused: true, drawerAutoPaused: false };
  }

  function resume() {
    if (phase !== P.PAUSED_CURTAIN) return { ok: false, phase };
    expPaused = drwPaused = false; drawer = null; pauseEnd = 0;
    setPhase(solved ? P.SOLVED_SUMMARY : (prePause === P.PAUSED_CURTAIN ? P.DESK_ACTIVE : prePause));
    emit('sfx_paper_fold', { kind: 'pause_up' });
    return { ok: true, phase };
  }

  function openDrawer(name) {
    drawer = name;
    if (phase === P.DESK_ACTIVE || phase === P.DESK_READY_MOVE0 || phase === P.HINT_INSPECT_A || phase === P.HINT_INSPECT_B) {
      prePause = phase; flushToSettled('openDrawer');
      drwPaused = true; expPaused = false;
      pauseEnd = rig.reducedMotion ? now() : now() + T.pauseFoldMs;
      setPhase(P.PAUSED_CURTAIN);
    }
    emit('sfx_paper_fold', { kind: 'drawer_open', drawer: name });
    return { ok: true, drawer, phase, drawerAutoPaused: drwPaused, explicitPaused: expPaused };
  }

  function closeDrawer() {
    if (!drawer) return { ok: false, closed: false };
    const closed = drawer; drawer = null;
    emit('sfx_paper_fold', { kind: 'drawer_close', drawer: closed });
    if (drwPaused && !expPaused && phase === P.PAUSED_CURTAIN) {
      drwPaused = false; pauseEnd = 0; setPhase(solved ? P.SOLVED_SUMMARY : prePause);
      return { ok: true, closed, autoResumed: true, phase };
    }
    return { ok: true, closed, autoResumed: false, phase };
  }

  function openHintInspect({ stage = 1, compactSheet = true } = {}) {
    hStage = stage; h3Arm = stage >= 2 ? now() + T.hintStage3DebounceMs : 0; ov.rung4Active = false;
    setPhase(compactSheet ? P.HINT_INSPECT_A : P.HINT_INSPECT_B);
    emit(stage >= 2 ? 'sfx_hint_explain' : 'sfx_hint_nudge', { stage });
    return { ok: true, phase, stage: hStage, stage3ArmAtMs: h3Arm };
  }

  function collapseHintToLivePad() {
    if (phase !== P.HINT_INSPECT_A) return { ok: false, collapsed: false };
    setPhase(P.HINT_INSPECT_B);
    return { ok: true, collapsed: true, phase };
  }

  function dismissHint() {
    hStage = h3Arm = 0;
    if (phase === P.HINT_INSPECT_A || phase === P.HINT_INSPECT_B) setPhase(P.DESK_ACTIVE);
    return { ok: true, phase };
  }

  function requestApplyHintStage3() {
    if (hStage < 2) return { ok: false, reason: 'not_stage2' };
    if (now() < h3Arm) return { ok: false, debounced: true, remainingMs: h3Arm - now() };
    hStage = h3Arm = 0; setPhase(P.DESK_ACTIVE);
    return { ok: true, applied: true };
  }

  function commitDigitStroke({ cell, digit, replacing = false, isFinal81st = false, puzzleInstanceId = 'issue', onComplete = null }) {
    if (cell < 0 || cell >= CELL_COUNT || digit < 1 || digit > 9) return { ok: false, reason: 'invalid_arg' };
    ov.rung4Active = false; markFirstMoveArmed();
    const t = now();
    const interInputMs = Number.isFinite(lastStrokeMs) ? Math.max(0, t - lastStrokeMs) : 999;
    streak = interInputMs <= T.cascadeInterInputMs ? streak + 1 : 1;
    lastStrokeMs = t;

    const variant = selectGlyphVariant(puzzleInstanceId, cell, digit);
    const kOpts = { isFinal81st, cascadeStreak: streak, interInputMs };
    const durationMs = getEffectiveDurationMs(digit, kOpts);
    const lut = getAudioStrokeLut(digit, variant, kOpts);

    if (rig.reducedMotion) {
      bake(cell, onComplete, C.SETTLED_PLAYER);
      cv?.enqueueStroke?.(cell, digit, t, { ...kOpts, noStartLoop: true });
      emit('sfx_inscribe_digit', { cell, digit, col: CELL_COL[cell], durationMs: 60, shortAdsr: true, lut });
      return { ok: true, cell, digit, immediate: true, durationMs: 0, cascadeStreak: streak, snappedSameCell: false, evictedCell: -1 };
    }

    let snappedSameCell = false;
    for (const s of sPool) {
      if (s.active && s.cell === cell) {
        const cb = s.onComplete; s.active = false; s.onComplete = null;
        bake(cell, cb, C.SETTLED_PLAYER); choke(cell, 'stroke'); tel.sameCellSnaps++; snappedSameCell = true;
      }
    }

    const [slot, evicted] = pickSlot(sPool);
    let evictedCell = -1;
    if (evicted) {
      evictedCell = slot.cell; const cb = slot.onComplete; slot.active = false; slot.onComplete = null;
      bake(evictedCell, cb, C.SETTLED_PLAYER); choke(evictedCell, 'stroke'); tel.strokeEvictions++;
    }

    Object.assign(slot, { active: true, cell, digit, variant, startMs: t, durationMs, isFinal81st: Boolean(isFinal81st), seq: ++seq, onComplete });
    cst[cell] = replacing ? C.REPLACING_DIGIT : C.DRAWING_DIGIT; cUntil[cell] = t + durationMs;
    Object.assign(hand, { mode: H.NIB_WRITING, cell, digit, startMs: t, endMs: t + durationMs, flickEndMs: t + durationMs + (isFinal81st ? T.nibFinalTuckMs : T.nibFlickLiftMs) });

    const activeStrokes = activeCount(sPool);
    if (activeStrokes > tel.peakActiveStrokes) tel.peakActiveStrokes = activeStrokes;
    cv?.enqueueStroke?.(cell, digit, t, { ...kOpts, noStartLoop: muteLive });
    emit('sfx_inscribe_digit', { cell, digit, col: CELL_COL[cell], durationMs, lut });
    return { ok: true, cell, digit, durationMs, cascadeStreak: streak, interInputMs, snappedSameCell, evictedCell, activeStrokes };
  }

  function commitNoteToggle({ cell, digit, removing = false, onComplete = null }) {
    if (cell < 0 || cell >= CELL_COUNT || digit < 1 || digit > 9) return { ok: false, reason: 'invalid_arg' };
    ov.rung4Active = false; markFirstMoveArmed();
    const t = now();
    const durationMs = removing ? 65 : (NOTE_DURATIONS_MS[digit] || 95);
    const cue = removing ? 'sfx_pencil_note_remove' : 'sfx_pencil_note_add';

    if (rig.reducedMotion) {
      bake(cell, onComplete, removing ? C.IDLE_EMPTY : C.SETTLED_NOTES);
      cv?.enqueueNote?.(cell, digit, removing, t, { noStartLoop: true });
      emit(cue, { cell, digit, col: CELL_COL[cell], shortAdsr: true });
      return { ok: true, cell, digit, removing, immediate: true, evictedCell: -1 };
    }

    const [slot, evicted] = pickSlot(nPool);
    let evictedCell = -1;
    if (evicted) {
      evictedCell = slot.cell; const cb = slot.onComplete; const rem = slot.removing;
      slot.active = false; slot.onComplete = null;
      bake(evictedCell, cb, rem ? C.IDLE_EMPTY : C.SETTLED_NOTES); tel.noteEvictions++;
    }

    Object.assign(slot, { active: true, cell, digit, removing: Boolean(removing), startMs: t, durationMs, seq: ++seq, onComplete });
    cst[cell] = removing ? C.TOGGLING_NOTE : C.DRAWING_NOTE; cUntil[cell] = t + durationMs;
    const activeNotes = activeCount(nPool);
    if (activeNotes > tel.peakActiveNotes) tel.peakActiveNotes = activeNotes;
    cv?.enqueueNote?.(cell, digit, removing, t, { noStartLoop: muteLive });
    emit(cue, { cell, digit, col: CELL_COL[cell], durationMs });
    return { ok: true, cell, digit, removing, durationMs, evictedCell, activeNotes };
  }

  function commitBulkMutation(cells, { kind = 'bulk', playBroadRub = true } = {}) {
    const t = now(); tel.bulkFolds++;
    const set = new Set(cells);
    for (const s of sPool) if (s.active && set.has(s.cell)) { s.active = false; s.onComplete = null; }
    for (const n of nPool) if (n.active && set.has(n.cell)) { n.active = false; n.onComplete = null; }
    hand.mode = H.HAND_HIDDEN; hand.cell = -1; hand.endMs = hand.flickEndMs = 0;
    const settleMs = rig.reducedMotion ? 0 : T.bulkSettleMs;
    ov.bulkSettleUntilMs = settleMs > 0 ? t + settleMs : 0;
    for (const c of cells) if (c >= 0 && c < CELL_COUNT) { cst[c] = settleMs > 0 ? C.BULK_MUTATION_FOLD : C.IDLE_EMPTY; cUntil[c] = ov.bulkSettleUntilMs; }
    cv?.repaintCells?.(cells);
    if (playBroadRub) emit('sfx_eraser_bulk_rub', { kind, cellCount: cells.length, durationMs: rig.reducedMotion ? 70 : T.bulkRubAudioMs });
    return { ok: true, priority: CANCEL_PRIORITY.L1_BULK_STATE_MUTATION, folded: true, cellCount: cells.length, settleMs, broadRubMs: playBroadRub ? T.bulkRubAudioMs : 0 };
  }

  function commitErase(cells, opts = {}) {
    if (!cells?.length) return { ok: false, reason: 'empty_cells' };
    ov.rung4Active = false;
    if (cells.length > T.bulkFoldThreshold || opts.forceBulkFold) return commitBulkMutation(cells, { kind: opts.kind || 'erase_bulk', playBroadRub: true });
    const t = now();
    for (const c of cells) {
      for (const s of sPool) if (s.active && s.cell === c) { s.active = false; s.onComplete = null; choke(c, 'stroke'); }
      cst[c] = rig.reducedMotion ? C.IDLE_EMPTY : C.ERASING;
      cUntil[c] = rig.reducedMotion ? 0 : t + T.eraserDurationMs;
    }
    if (rig.reducedMotion) hand.mode = H.HAND_HIDDEN;
    else Object.assign(hand, { mode: H.ERASER_RUBBING, cell: cells[0], digit: 0, startMs: t, endMs: t + T.eraserDurationMs, flickEndMs: t + T.eraserDurationMs, eraseCount: cells.length });
    cv?.triggerErase?.(cells, t, { noStartLoop: muteLive });
    emit('sfx_eraser_rub', { cells: cells.slice(), col: CELL_COL[cells[0]], durationMs: rig.reducedMotion ? 70 : T.eraserDurationMs, shortAdsr: rig.reducedMotion });
    return { ok: true, folded: false, cellCount: cells.length, handMode: hand.mode, durationMs: rig.reducedMotion ? 0 : T.eraserDurationMs };
  }

  function commitUndoRedo({ cells = [], burstDepth = 1, isRedo = false } = {}) {
    const t = now();
    const allow = (t - lastUndoMs) >= T.undoAudioMinIntervalMs;
    if (cells.length > T.bulkFoldThreshold || burstDepth > T.undoBurstFoldCount) {
      const res = commitBulkMutation(cells, { kind: isRedo ? 'redo_burst' : 'undo_burst', playBroadRub: allow });
      if (allow) lastUndoMs = t;
      return { ...res, isRedo, audioThrottled: !allow };
    }
    if (cells.length > 0) cv?.repaintCells?.(cells);
    if (allow) { lastUndoMs = t; emit('sfx_undo_redo', { isRedo, cellCount: cells.length }); }
    return { ok: true, folded: false, isRedo, audioThrottled: !allow };
  }

  function notifyPencilModeChanged(pencilOn, { viaShift = false } = {}) {
    if (!viaShift) emit('sfx_pencil_toggle', { pencilOn: Boolean(pencilOn) });
    return { ok: true, pencilOn: Boolean(pencilOn), activeStrokesPreserved: activeCount(sPool) };
  }

  function triggerGivenRefusal(cell) {
    if (cell < 0 || cell >= CELL_COUNT) return { ok: false };
    const t = now();
    const dur = rig.reducedMotion ? T.givenRefusalRmMs : T.givenRefusalStdMs;
    cst[cell] = C.GIVEN_REFUSE_DETENT; cUntil[cell] = t + dur;
    cv?.triggerGivenRefusal?.(cell, t, { noStartLoop: muteLive });
    emit('sfx_given_refusal', { cell, col: CELL_COL[cell], durationMs: 72 });
    onAnnounce?.('assertive', 'Printed given — locked');
    return { ok: true, cell, durationMs: dur, reducedMotion: rig.reducedMotion };
  }

  function triggerFocusSelect(cell, { isGiven = false, mode = 'classic', prevCell = -1 } = {}) {
    const t = now();
    const cps = 1000 / (Number.isFinite(lastNavMs) ? Math.max(1, t - lastNavMs) : 999);
    lastNavMs = t; ov.focusCell = cell;
    if (isGiven && cell >= 0 && cell < CELL_COUNT) { cst[cell] = C.GIVEN_BENIGN_SELECT; cUntil[cell] = 0; }
    if (isVeinMode(mode) && !rig.pureNewsprint && cell >= 0 && IS_VEIN_CELL[cell] === 1) {
      ov.veinResonanceSnapped = rig.reducedMotion || cps > T.veinResonanceVelocitySnapCps;
      ov.veinResonanceUntilMs = ov.veinResonanceSnapped ? 0 : t + T.veinResonanceMs;
      if (!(prevCell >= 0 && IS_VEIN_CELL[prevCell] === 1)) emit('sfx_vein_focus_hum', { cell, col: CELL_COL[cell] });
    } else {
      ov.veinResonanceUntilMs = 0;
    }
    if (cell >= 0) emit('sfx_cell_select', { cell, col: CELL_COL[cell], isGiven });
    return { ok: true, cell, velocityCps: cps, veinResonanceSnapped: ov.veinResonanceSnapped };
  }

  function triggerDiagnostic({ kind, cells = [], pairs = [], clean = false }) {
    const t = now();
    if (kind === 'conflict') {
      ov.conflictUntilMs = rig.reducedMotion ? 0 : t + T.conflictLoopMs;
      let firedVeinArc = false;
      for (let i = 0; i < pairs.length && i < 2; i++) {
        if (pairs[i].isVeinNonCollinear) { cv?.triggerVeinArc?.(pairs[i].a, pairs[i].b, 'conflict', t, { noStartLoop: muteLive }); firedVeinArc = true; }
      }
      emit(firedVeinArc ? 'sfx_conflict_vein_arc' : 'sfx_conflict_duplicate', { pairCount: pairs.length });
      return { ok: true, kind, firedVeinArc };
    }
    if (kind === 'proofread') {
      if (clean) {
        ov.sweepUntilMs = Math.max(ov.sweepUntilMs, t + T.cleanProofreadMs);
        cv?.triggerSweep?.('clean_proofread', -1, t, { noStartLoop: muteLive });
        emit('sfx_proofread_clean', {});
      } else {
        ov.proofreadUntilMs = rig.reducedMotion ? 0 : t + Math.min(T.proofreadStaggerCapMs, cells.length * T.proofreadStaggerMs) + T.proofreadCaretMs;
        emit('sfx_proofread_error', { errorCount: cells.length });
      }
      return { ok: true, kind, clean };
    }
    return { ok: false, reason: 'unknown_diagnostic' };
  }

  function triggerHouseSweeps(houseEvents = [], { conflictFirst = true } = {}) {
    if (!houseEvents?.length) return { ok: true, fired: 0 };
    if (solved || hStage >= 1 || (rig.pureNewsprint && !conflictFirst) ||
        phase === P.HINT_INSPECT_A || phase === P.HINT_INSPECT_B || phase === P.VICTORY_ANTICIPATE) {
      return { ok: true, fired: 0, suppressed: true };
    }
    const t = now();
    if (houseEvents.some((e) => e.houseIndex === VEIN_HOUSE_INDEX || e.type === 'vein_sweep')) {
      ov.sweepUntilMs = Math.max(ov.sweepUntilMs, t + T.veinSweepMs);
      cv?.triggerSweep?.('vein9', VEIN_HOUSE_INDEX, t, { noStartLoop: muteLive });
      emit('sfx_vein_complete', { coalescedCount: houseEvents.length });
      return { ok: true, fired: 1, hasVein: true };
    }
    for (let i = 0; i < houseEvents.length; i++) {
      ov.sweepUntilMs = Math.max(ov.sweepUntilMs, t + T.houseSweepMs);
      cv?.triggerSweep?.('house', houseEvents[i].houseIndex, t, { alphaScale: i === 0 ? 1 : 0.65, noStartLoop: muteLive });
    }
    emit('sfx_house_complete', { coalescedCount: houseEvents.length });
    return { ok: true, fired: houseEvents.length, hasVein: false };
  }

  function triggerDigitRetire(digit) {
    if (rig.pureNewsprint) return { ok: true, suppressed: true };
    ov.digitRetireUntilMs = rig.reducedMotion ? 0 : now() + T.digitRetireSlashMs;
    emit('sfx_digit_retire', { digit });
    return { ok: true, digit };
  }

  function triggerRung4Pulse() {
    ov.rung4Active = !rig.reducedMotion;
    ov.rung4UntilMs = rig.reducedMotion ? 0 : now() + T.rung4PulseMs;
    cv?.triggerSweep?.('rung4', VEIN_HOUSE_INDEX, now(), { noStartLoop: muteLive });
    return { ok: true, active: ov.rung4Active };
  }

  function triggerVictory({ cell = -1, digit = 0, newlyUnlockedClipping = null, puzzleInstanceId = 'issue', label = 'EXTRA! SOLVED' } = {}) {
    const t = now();
    solved = true; vStart = t; vStamp = vShear = false; vClip = newlyUnlockedClipping ?? null;
    ov.sweepUntilMs = 0; ov.rung4Active = false;
    if (cell >= 0 && digit >= 1 && digit <= 9) commitDigitStroke({ cell, digit, isFinal81st: true, puzzleInstanceId });
    cv?.triggerVictoryStamp?.(t, label, { noStartLoop: muteLive });
    if (rig.reducedMotion) {
      vStamp = true; emit('sfx_stamp_victory', { offsetMs: 0, immediate: true });
      if (vClip !== null) { vShear = true; emit('sfx_clipping_shear', { clippingId: vClip, immediate: true }); }
      setPhase(P.SOLVED_SUMMARY);
      return { ok: true, phase, immediate: true, contactAtMs: t };
    }
    setPhase(P.VICTORY_ANTICIPATE);
    return { ok: true, phase, victoryStartMs: t, contactAtMs: t + T.victoryPlatenContactMs, shearAtMs: vClip !== null ? t + T.victoryShearStartMs : null, totalMs: T.victoryTotalMs };
  }

  function skipVictory({ programmatic = false } = {}) {
    if (!solved || vStart < 0) return { ok: false, reason: 'not_in_victory' };
    const elapsed = now() - vStart;
    if (elapsed < T.victoryReleaseEndMs) return { ok: false, reason: 'too_early', elapsedMs: elapsed, minSkipMs: T.victoryReleaseEndMs };
    if (!vStamp) { vStamp = true; emit('sfx_stamp_victory', { skipped: true }); }
    if (vClip !== null && !vShear) { vShear = true; emit('sfx_clipping_shear', { clippingId: vClip, skipped: true }); }
    flushToSettled('victory_skip');
    setPhase(P.SOLVED_SUMMARY);
    ksGuard = now() + (programmatic ? 0 : T.victorySkipArmGuardMs);
    return { ok: true, phase, keepsakeGuardUntilMs: ksGuard };
  }

  function evalClock() {
    const t = now();
    if (phase === P.FOLD_OPENING && t >= foldEnd) {
      foldStart = -1; foldEnd = 0; setPhase(P.DESK_READY_MOVE0);
      for (const fn of coverBuf.splice(0)) fn();
    }
    drainPool(sPool, () => C.SETTLED_PLAYER, null, false);
    drainPool(nPool, (s) => (s.removing ? C.IDLE_EMPTY : C.SETTLED_NOTES), null, false);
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
    if (solved && vStart >= 0 && phase !== P.SOLVED_SUMMARY) {
      const el = Math.max(0, t - vStart);
      const vp = evalVictoryTimeline(el, rig.reducedMotion);
      if (!vStamp && el >= T.victoryPlatenContactMs) { vStamp = true; emit('sfx_stamp_victory', { offsetMs: T.victoryPlatenContactMs, boardShiftPx: 0 }); }
      if (!vShear && vClip !== null && el >= T.victoryShearStartMs) { vShear = true; emit('sfx_clipping_shear', { clippingId: vClip, offsetMs: T.victoryShearStartMs, durationMs: T.victoryShearDurationMs }); }
      setPhase(vp.phase);
    }
    cv?.renderAt?.(t); uim?.scrubAt?.(t);
  }

  function stepLive(rawDtMs) {
    const raw = Number(rawDtMs) || 0;
    govIgnored = raw > T.governorSpikeIgnoreMs;
    const dt = Math.min(Math.max(0, raw), T.liveDtClampMs);
    advanceAnimClock(dt, rig); evalClock();
    return { clockMs: now(), dtAppliedMs: dt, ignoredByGovernor: govIgnored, phase, idle: isIdle() };
  }

  function animAt(targetMs) {
    const target = Math.max(0, Number(targetMs) || 0);
    const prev = muteLive; muteLive = true;
    try {
      const start = now();
      if (target <= start) { setAnimClock(target, rig); evalClock(); }
      else for (let cur = start; cur < target;) { cur = Math.min(target, cur + T.animSubstepMs); setAnimClock(cur, rig); evalClock(); }
      const victoryPose = (solved && vStart >= 0) ? evalVictoryTimeline(Math.max(0, target - vStart), rig.reducedMotion) : null;
      return { clockMs: now(), phase, handMode: hand.mode, activeStrokes: activeCount(sPool), activeNotes: activeCount(nPool), victoryPose, idle: isIdle() };
    } finally { muteLive = prev; }
  }

  function isIdle() {
    const t = now();
    if (phase === P.FOLD_OPENING || phase === P.VICTORY_ANTICIPATE || phase === P.VICTORY_STAMP_IMPACT || phase === P.VICTORY_RIBBON_SETTLE) return false;
    if (phase === P.PAUSED_CURTAIN && pauseEnd > t) return false;
    if (hand.mode !== H.HAND_HIDDEN || activeCount(sPool) > 0 || activeCount(nPool) > 0) return false;
    if (ov.rung4Active || ov.bulkSettleUntilMs > t || ov.sweepUntilMs > t || ov.conflictUntilMs > t || ov.proofreadUntilMs > t || ov.digitRetireUntilMs > t || ov.veinResonanceUntilMs > t) return false;
    for (let i = 0; i < CELL_COUNT; i++) if (cUntil[i] > t) return false;
    return !(cv?.isIdle && !cv.isIdle());
  }

  function syncReducedMotion(nextOs, nextPref) {
    if (nextOs !== undefined) osRm = Boolean(nextOs);
    const pref = nextPref !== undefined ? nextPref : rig.motionPref;
    const prevEff = rig.reducedMotion;
    const nextEff = resolveEffectiveReducedMotion(pref, osRm);
    updateRigContext({ motionPref: pref, reducedMotion: nextEff }, rig);
    if (nextEff !== prevEff) {
      runSystemBarrier('reducedMotionChange', { reducedMotion: nextEff });
      au?.setReducedMotion?.(nextEff);
      onRmChange?.(nextEff, pref, osRm);
    }
    return { reducedMotion: nextEff, motionPref: pref, osPrefersReduced: osRm };
  }

  function setMotionPref(pref) {
    return (pref === 'system' || pref === 'reduced' || pref === 'full') ? { ok: true, ...syncReducedMotion(undefined, pref) } : { ok: false };
  }

  function attachMediaListeners(env = {}) {
    detachMediaListeners();
    const win = env.window || (typeof window !== 'undefined' ? window : null);
    const doc = env.document || (typeof document !== 'undefined' ? document : null);
    const clean = [];
    const mql = win?.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (mql) {
      syncReducedMotion(Boolean(mql.matches), rig.motionPref);
      const onCh = (ev) => syncReducedMotion(Boolean(ev.matches), rig.motionPref);
      if (typeof mql.addEventListener === 'function') { mql.addEventListener('change', onCh); clean.push(() => mql.removeEventListener('change', onCh)); }
      else if (typeof mql.addListener === 'function') { mql.addListener(onCh); clean.push(() => mql.removeListener?.(onCh)); }
    }
    if (doc?.addEventListener) {
      const onVis = () => { if (doc.visibilityState === 'hidden' || doc.hidden) runSystemBarrier('visibilitychange'); };
      doc.addEventListener('visibilitychange', onVis); clean.push(() => doc.removeEventListener('visibilitychange', onVis));
    }
    if (win?.addEventListener) {
      const onB = () => runSystemBarrier('blur');
      const onP = () => runSystemBarrier('pagehide');
      win.addEventListener('blur', onB); win.addEventListener('pagehide', onP);
      clean.push(() => { win.removeEventListener('blur', onB); win.removeEventListener('pagehide', onP); });
    }
    unsubMedia = () => { for (const fn of clean) fn(); unsubMedia = null; };
    return { attached: clean.length > 0 };
  }

  function detachMediaListeners() { if (unsubMedia) unsubMedia(); }

  return {
    openDesk, bufferOrExecuteCoverInput, markFirstMoveArmed, pause, resume, openDrawer, closeDrawer,
    openHintInspect, collapseHintToLivePad, dismissHint, requestApplyHintStage3,
    syncBoardActors, runSystemBarrier, flushToSettled, abortAllPools,
    commitDigitStroke, commitNoteToggle, commitErase, commitBulkMutation, commitUndoRedo, notifyPencilModeChanged,
    triggerGivenRefusal, triggerFocusSelect, triggerDiagnostic, triggerHouseSweeps, triggerDigitRetire, triggerRung4Pulse,
    triggerVictory, skipVictory, isKeepsakeCtaArmed: () => now() >= ksGuard,
    setPassiveAmbientActive: (a) => { ov.passiveAmbientActive = Boolean(a); },
    setModifier, clearModifiers, stepLive, animAt, isIdle,
    setMotionPref, syncReducedMotion, attachMediaListeners, detachMediaListeners,
    getSnapshot: () => ({
      deskPhase: phase, explicitPaused: expPaused, drawerAutoPaused: drwPaused, activeDrawer: drawer,
      hintStage: hStage, hintStage3ArmAtMs: h3Arm, solvedCommitted: solved, victoryStartMs: vStart, keepsakeGuardUntilMs: ksGuard,
      handMode: hand.mode, handCell: hand.cell, activeStrokes: activeCount(sPool), activeNotes: activeCount(nPool),
      modifiers: { ...mods }, overlays: { ...ov }, reducedMotion: rig.reducedMotion, motionPref: rig.motionPref,
      osPrefersReduced: osRm, pureNewsprint: rig.pureNewsprint, clockMs: now(), idle: isIdle(),
      lastStepIgnoredByGovernor: govIgnored, telemetry: { ...tel },
    }),
    getCellState: (cell) => (cell >= 0 && cell < CELL_COUNT ? cst[cell] : C.IDLE_EMPTY),
    getAudioEvents: () => aLog.slice(),
    clearAudioEvents: () => { aLog.length = 0; },
    dispose: () => { detachMediaListeners(); abortAllPools('dispose'); },
  };
}
