import test from 'node:test';
import assert from 'node:assert/strict';

import { createRigContext, updateRigContext } from '../src/core/rig-context.js';
import { M_ALPHA_CENTER_CELL, VEIN_HOUSE_INDEX, cellIndex } from '../src/core/houses.js';
import { createGameState } from '../src/core/state.js';
import { computeBoardLayoutMetrics } from '../src/render/layout-metrics.js';
import {
  CANCEL_PRIORITY,
  CELL_STATES,
  DESK_PHASES,
  FSM_TIMING,
  HAND_MODES,
  INPUT_STYLES,
  INPUT_TIMING,
  SELECTION_SOURCES,
  computeLongPressCharge,
  computeRepeatIntervalMs,
  createMotionFsm,
  evalVictoryTimeline,
  resolveEffectiveReducedMotion,
  resolveSameDigitAction,
} from '../src/render/motion-fsm.js';

function createSpies() {
  const events = [];
  const canvas = {
    repaintCell(cell) { events.push({ target: 'canvas', op: 'repaintCell', cell }); },
    repaintCells(cells) { events.push({ target: 'canvas', op: 'repaintCells', cells: cells.slice() }); },
    enqueueStroke(cell, digit, startMs, opts) { events.push({ target: 'canvas', op: 'enqueueStroke', cell, digit, startMs, opts }); },
    enqueueNote(cell, digit, removing, startMs, opts) { events.push({ target: 'canvas', op: 'enqueueNote', cell, digit, removing, startMs, opts }); },
    triggerErase(cells, startMs) { events.push({ target: 'canvas', op: 'triggerErase', cells: cells.slice(), startMs }); },
    triggerGivenRefusal(cell, startMs) { events.push({ target: 'canvas', op: 'triggerGivenRefusal', cell, startMs }); },
    triggerSweep(kind, houseIndex, startMs, opts) { events.push({ target: 'canvas', op: 'triggerSweep', kind, houseIndex, startMs, opts }); },
    triggerVeinArc(a, b, kind, startMs) { events.push({ target: 'canvas', op: 'triggerVeinArc', a, b, kind, startMs }); },
    triggerVictoryStamp(startMs, label) { events.push({ target: 'canvas', op: 'triggerVictoryStamp', startMs, label }); },
    renderAt(clockMs) { events.push({ target: 'canvas', op: 'renderAt', clockMs }); },
    flushToSettled() { events.push({ target: 'canvas', op: 'flushToSettled' }); },
    abortAllPools() { events.push({ target: 'canvas', op: 'abortAllPools' }); },
    isIdle() { return true; },
  };
  const audio = {
    playCue(cueId, payload) { events.push({ target: 'audio', op: 'playCue', cueId, payload }); },
    logTrace(entry) { events.push({ target: 'audio', op: 'logTrace', entry }); },
    chokeVoice(cell, kind, ms) { events.push({ target: 'audio', op: 'chokeVoice', cell, kind, ms }); },
    onSystemBarrier(reason, opts) { events.push({ target: 'audio', op: 'onSystemBarrier', reason, opts }); },
    setReducedMotion(val) { events.push({ target: 'audio', op: 'setReducedMotion', val }); },
  };
  const uiMotion = {
    flushUiMotion(reason) { events.push({ target: 'uiMotion', op: 'flushUiMotion', reason }); },
    scrubAt(clockMs) { events.push({ target: 'uiMotion', op: 'scrubAt', clockMs }); },
  };
  const announcements = [];
  const onAnnounce = (politeness, msg) => announcements.push({ politeness, msg });
  return { events, canvas, audio, uiMotion, announcements, onAnnounce };
}

function createFakeMediaEnv(initialMatches = false, { legacySafari = false } = {}) {
  let matches = Boolean(initialMatches);
  const mqlListeners = new Set();
  const docListeners = new Map();
  const winListeners = new Map();

  const mql = legacySafari
    ? {
        get matches() { return matches; },
        addListener(fn) { mqlListeners.add(fn); },
        removeListener(fn) { mqlListeners.delete(fn); },
      }
    : {
        get matches() { return matches; },
        addEventListener(ev, fn) { if (ev === 'change') mqlListeners.add(fn); },
        removeEventListener(ev, fn) { if (ev === 'change') mqlListeners.delete(fn); },
      };

  const doc = {
    visibilityState: 'visible',
    hidden: false,
    addEventListener(ev, fn) {
      if (!docListeners.has(ev)) docListeners.set(ev, new Set());
      docListeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) {
      docListeners.get(ev)?.delete(fn);
    },
    emit(ev) {
      for (const fn of docListeners.get(ev) || []) fn();
    },
  };

  const win = {
    matchMedia(q) {
      return q === '(prefers-reduced-motion: reduce)' ? mql : null;
    },
    addEventListener(ev, fn) {
      if (!winListeners.has(ev)) winListeners.set(ev, new Set());
      winListeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) {
      winListeners.get(ev)?.delete(fn);
    },
    emit(ev) {
      for (const fn of winListeners.get(ev) || []) fn();
    },
  };

  return {
    window: win,
    document: doc,
    setReducedMotion(next) {
      matches = Boolean(next);
      for (const fn of mqlListeners) fn({ matches });
    },
    mqlListenerCount() { return mqlListeners.size; },
  };
}

// ============================================================================
// W4-S2-01: Four-Layer Orthogonal Interruptible Visual+Audio FSM,
//           6-Tier Cancel Priority & Zero-Lockout Pools
// ============================================================================

test('W4-S2-01: 0 ms input lockout, rapid same-cell snap-to-settled, cascade compression & mid-stroke Pencil non-cancel', () => {
  const rig = createRigContext({ animClockMs: 100 });
  const spies = createSpies();
  const fsm = createMotionFsm({
    rigContext: rig,
    canvas: spies.canvas,
    audio: spies.audio,
    uiMotion: spies.uiMotion,
    initialPhase: DESK_PHASES.DESK_READY_MOVE0,
  });

  // First stroke commits at 0 ms lockout, transitioning DESK_READY_MOVE0 -> DESK_ACTIVE
  const bakedLog = [];
  const r1 = fsm.commitDigitStroke({
    cell: 10,
    digit: 8,
    onComplete: (c) => bakedLog.push(`bake:${c}:first`),
  });
  assert.equal(r1.ok, true);
  assert.equal(r1.durationMs, 220, 'Uncompressed digit 8 starts at 220 ms');
  assert.equal(fsm.getSnapshot().deskPhase, DESK_PHASES.DESK_ACTIVE);
  assert.equal(fsm.getCellState(10), CELL_STATES.DRAWING_DIGIT);
  assert.equal(fsm.getSnapshot().handMode, HAND_MODES.NIB_WRITING);
  assert.equal(fsm.getSnapshot().handCell, 10);
  assert.equal(fsm.isIdle(), false);

  // Mid-stroke Pencil toggle NEVER cancels an already-committed stroke (CD-WF4-03)
  const penRes = fsm.notifyPencilModeChanged(true);
  assert.equal(penRes.activeStrokesPreserved, 1);
  assert.equal(fsm.getSnapshot().activeStrokes, 1);

  // 40 ms later, rapid same-cell overwrite on cell 10 -> snaps previous stroke to settled BEFORE starting next + 11 ms audio choke
  rig.animClockMs = 140;
  spies.events.length = 0;
  const r2 = fsm.commitDigitStroke({
    cell: 10,
    digit: 5,
    replacing: true,
    onComplete: (c) => bakedLog.push(`bake:${c}:second`),
  });
  assert.equal(r2.ok, true);
  assert.equal(r2.snappedSameCell, true);
  assert.equal(r2.cascadeStreak, 2);
  assert.ok(r2.durationMs < 210 && r2.durationMs >= 160, `Cascade compresses digit 5 duration (${r2.durationMs} ms) toward 160 ms floor`);
  assert.deepEqual(bakedLog, ['bake:10:first'], 'Same-cell snap must synchronously invoke prior onComplete bake');
  assert.equal(fsm.getCellState(10), CELL_STATES.REPLACING_DIGIT);
  assert.equal(fsm.getSnapshot().activeStrokes, 1);

  // Verify exact zero-blink commit order: repaintCell(10) + chokeVoice happen BEFORE enqueueStroke(10, 5)
  const idxRepaint = spies.events.findIndex((e) => e.op === 'repaintCell' && e.cell === 10);
  const idxChoke = spies.events.findIndex((e) => e.op === 'chokeVoice' && e.cell === 10 && e.ms === FSM_TIMING.audioChokeMs);
  const idxEnqueue = spies.events.findIndex((e) => e.op === 'enqueueStroke' && e.cell === 10 && e.digit === 5);
  assert.ok(idxRepaint >= 0 && idxChoke >= 0 && idxEnqueue >= 0);
  assert.ok(idxRepaint < idxEnqueue, 'Same-cell settled bake MUST occur before starting next stroke');
  assert.ok(idxChoke < idxEnqueue, 'Audio voice choke MUST occur before starting next stroke');

  // Verify shared curvature LUT passed on hardware-clock dispatch (zero rAF polling)
  const playEv = spies.events.find((e) => e.op === 'playCue' && e.cueId === 'sfx_inscribe_digit');
  assert.ok(playEv && playEv.payload.lut && playEv.payload.lut.speedCurve.length === 32);
  assert.equal(playEv.payload.lut.digit, 5);
  assert.ok(Array.isArray(playEv.payload.lut.liftWindowMs), 'Digit 5 audio LUT includes 2-stroke pen lift window');

  // Complete second stroke + 45 ms flick-lift -> idle
  fsm.animAt(140 + r2.durationMs + FSM_TIMING.nibFlickLiftMs + 5);
  assert.deepEqual(bakedLog, ['bake:10:first', 'bake:10:second']);
  assert.equal(fsm.getCellState(10), CELL_STATES.SETTLED_PLAYER);
  assert.equal(fsm.getSnapshot().handMode, HAND_MODES.HAND_HIDDEN);
  assert.equal(fsm.isIdle(), true);
});

test('W4-S2-01: M-08 Oldest-Active Auto-Bake Eviction on 8-stroke & 12-note pools (same-tick bake before slot reuse)', () => {
  const rig = createRigContext({ animClockMs: 500 });
  const spies = createSpies();
  const fsm = createMotionFsm({
    rigContext: rig,
    canvas: spies.canvas,
    audio: spies.audio,
    initialPhase: DESK_PHASES.DESK_ACTIVE,
  });

  // Fill all 8 stroke slots concurrently across distinct cells (cells 0..7)
  const strokeOrder = [];
  for (let i = 0; i < FSM_TIMING.strokePoolSize; i++) {
    rig.animClockMs = 500 + i * 5;
    const res = fsm.commitDigitStroke({
      cell: i,
      digit: (i % 9) + 1,
      onComplete: (c) => strokeOrder.push(`baked:${c}`),
    });
    assert.equal(res.evictedCell, -1);
    assert.equal(res.activeStrokes, i + 1);
  }
  assert.equal(fsm.getSnapshot().activeStrokes, 8);
  assert.equal(fsm.getSnapshot().telemetry.strokeEvictions, 0);

  // 9th concurrent stroke on cell 8 -> MUST evict oldest active slot (cell 0), baking BEFORE slot reuse + choking audio!
  rig.animClockMs = 550;
  spies.events.length = 0;
  const r9 = fsm.commitDigitStroke({
    cell: 8,
    digit: 9,
    onComplete: (c) => strokeOrder.push(`baked:${c}`),
  });
  assert.equal(r9.evictedCell, 0, '9th stroke must evict oldest active slot (cell 0)');
  assert.equal(r9.activeStrokes, 8, 'Pool remains strictly capped at 8 active slots');
  assert.equal(fsm.getCellState(0), CELL_STATES.SETTLED_PLAYER, 'Evicted cell 0 immediately settled');
  assert.equal(fsm.getCellState(8), CELL_STATES.DRAWING_DIGIT);
  assert.deepEqual(strokeOrder, ['baked:0']);
  assert.equal(fsm.getSnapshot().telemetry.strokeEvictions, 1);

  const bake0Idx = spies.events.findIndex((e) => e.op === 'repaintCell' && e.cell === 0);
  const choke0Idx = spies.events.findIndex((e) => e.op === 'chokeVoice' && e.cell === 0);
  const enq8Idx = spies.events.findIndex((e) => e.op === 'enqueueStroke' && e.cell === 8);
  assert.ok(bake0Idx >= 0 && bake0Idx < enq8Idx, 'Oldest-slot bake must happen BEFORE slot reuse');
  assert.ok(choke0Idx >= 0 && choke0Idx < enq8Idx, 'Oldest-slot audio choke must happen BEFORE slot reuse');

  // Fill all 12 note slots across cells 20..31, then 13th note evicts oldest (cell 20)
  const noteOrder = [];
  for (let i = 0; i < FSM_TIMING.notePoolSize; i++) {
    rig.animClockMs = 600 + i * 2;
    const nr = fsm.commitNoteToggle({
      cell: 20 + i,
      digit: (i % 9) + 1,
      onComplete: (c) => noteOrder.push(`note:${c}`),
    });
    assert.equal(nr.evictedCell, -1);
  }
  assert.equal(fsm.getSnapshot().activeNotes, 12);
  rig.animClockMs = 630;
  const n13 = fsm.commitNoteToggle({ cell: 32, digit: 4, onComplete: (c) => noteOrder.push(`note:${c}`) });
  assert.equal(n13.evictedCell, 20, '13th note must evict oldest active note slot (cell 20)');
  assert.equal(n13.activeNotes, 12);
  assert.deepEqual(noteOrder, ['note:20']);
  assert.equal(fsm.getSnapshot().telemetry.noteEvictions, 1);
});

test('W4-S2-01: >3-cell Bulk-Mutation Folding vs 1-3 cell atomic eraser, Undo burst fold & <=12/s audio cap', () => {
  const rig = createRigContext({ animClockMs: 1000 });
  const spies = createSpies();
  const fsm = createMotionFsm({
    rigContext: rig,
    canvas: spies.canvas,
    audio: spies.audio,
    initialPhase: DESK_PHASES.DESK_ACTIVE,
  });

  // 1-3 cell erase -> single atomic ERASER_RUBBING hand (steals from nib), 165 ms, sfx_eraser_rub
  fsm.commitDigitStroke({ cell: 5, digit: 3 });
  assert.equal(fsm.getSnapshot().handMode, HAND_MODES.NIB_WRITING);
  spies.events.length = 0;
  const e2 = fsm.commitErase([5, 6]);
  assert.equal(e2.folded, false);
  assert.equal(e2.handMode, HAND_MODES.ERASER_RUBBING);
  assert.equal(fsm.getCellState(5), CELL_STATES.ERASING);
  assert.equal(fsm.getCellState(6), CELL_STATES.ERASING);
  assert.equal(spies.events.some((e) => e.op === 'triggerErase' && e.cells.length === 2), true);
  assert.equal(spies.events.some((e) => e.op === 'playCue' && e.cueId === 'sfx_eraser_rub'), true);

  // >3-cell erase (e.g., Clear Marked Errors across 5 cells) -> L1 Bulk-Mutation Fold!
  // Zero multi-eraser cloning, zero crumbs (no triggerErase), 1 dirty repaintCells, 90 ms settle, 1 220 ms broad-rub!
  rig.animClockMs = 1050;
  spies.events.length = 0;
  const e5 = fsm.commitErase([10, 11, 12, 13, 14]);
  assert.equal(e5.folded, true);
  assert.equal(e5.priority, CANCEL_PRIORITY.L1_BULK_STATE_MUTATION);
  assert.equal(e5.settleMs, 90);
  assert.equal(e5.broadRubMs, 220);
  assert.equal(fsm.getSnapshot().handMode, HAND_MODES.HAND_HIDDEN, 'Bulk fold preserves 1-atomic-hand law (no multi-eraser)');
  assert.equal(fsm.getCellState(10), CELL_STATES.BULK_MUTATION_FOLD);
  assert.equal(spies.events.some((e) => e.op === 'triggerErase'), false, 'Bulk fold bypasses per-cell eraser/crumb pool');
  assert.equal(spies.events.some((e) => e.op === 'repaintCells' && e.cells.length === 5), true);
  assert.equal(spies.events.some((e) => e.op === 'playCue' && e.cueId === 'sfx_eraser_bulk_rub'), true);

  // Settles cleanly after 90 ms paper-settle pass
  fsm.animAt(1140);
  assert.equal(fsm.getCellState(10), CELL_STATES.IDLE_EMPTY);

  // Undo hold-burst > 4 steps folds cleanly & rate-limits audio <= 12/s (>= 83.33 ms interval)
  rig.animClockMs = 2000;
  const u1 = fsm.commitUndoRedo({ cells: [1], burstDepth: 1 });
  assert.equal(u1.folded, false);
  assert.equal(u1.audioThrottled, false);
  rig.animClockMs = 2030; // only 30 ms later (< 83.33 ms) -> audio throttled!
  const u2 = fsm.commitUndoRedo({ cells: [2], burstDepth: 2 });
  assert.equal(u2.audioThrottled, true);
  rig.animClockMs = 2120; // >= 83.33 ms later -> burstDepth 5 triggers Bulk-Mutation Fold + broad rub
  const u5 = fsm.commitUndoRedo({ cells: [3, 4], burstDepth: 5 });
  assert.equal(u5.folded, true);
  assert.equal(u5.audioThrottled, false);
});

test('W4-S2-01: Deterministic animAt(ms) scrubbing, Victory 140 ms stamp compression (t=275 ms sync), 0.0px board shift & skip arm guard', () => {
  const rig = createRigContext({ animClockMs: 1000 });
  const spies = createSpies();
  const fsm = createMotionFsm({
    rigContext: rig,
    canvas: spies.canvas,
    audio: spies.audio,
    uiMotion: spies.uiMotion,
    initialPhase: DESK_PHASES.DESK_ACTIVE,
  });

  // Trigger Victory on 81st digit '8' (normally 220 ms, MUST compress to 160 ms leaving 45 ms breath before t=220 ms drop!)
  const vStart = fsm.triggerVictory({ cell: 80, digit: 8, newlyUnlockedClipping: 1 });
  assert.equal(vStart.phase, DESK_PHASES.VICTORY_ANTICIPATE);
  assert.equal(vStart.contactAtMs, 1275);
  assert.equal(vStart.shearAtMs, 2250);

  // Ambient house sweeps suppressed during Victory
  const swSup = fsm.triggerHouseSweeps([{ houseIndex: 0, type: 'house_sweep' }]);
  assert.equal(swSup.suppressed, true);
  assert.equal(swSup.fired, 0);

  // Scrub to t = 1190 (elapsed 190 ms: inside 175..220 ms dead-calm press breath!)
  // Live AudioContext playCue MUST NOT fire during animAt(), while logTrace records deterministically!
  spies.events.length = 0;
  const sBreath = fsm.animAt(1190);
  assert.equal(sBreath.phase, DESK_PHASES.VICTORY_ANTICIPATE);
  assert.equal(sBreath.activeStrokes, 0, '81st digit 8 compressed to 160 ms must be settled before breath');
  assert.equal(sBreath.handMode, HAND_MODES.HAND_HIDDEN, '15 ms fast nib tuck finished by t=175 ms');
  assert.equal(sBreath.victoryPose.boardShiftPx, 0);
  assert.equal(spies.events.some((e) => e.op === 'playCue'), false, 'animAt MUST bypass live AudioContext output');
  assert.equal(fsm.getAudioEvents().some((e) => e.cueId === 'sfx_stamp_victory'), false, 'CD-WF4-02: NO premature airborne stamp audio at t=190ms');

  // Scrub to t = 1220 (drop starts, still airborne -> still NO stamp audio!)
  const sDrop = fsm.animAt(1220);
  assert.equal(sDrop.phase, DESK_PHASES.VICTORY_STAMP_IMPACT);
  assert.equal(sDrop.victoryPose.stampContact, false);
  assert.equal(sDrop.victoryPose.boardShiftPx, 0);
  assert.equal(fsm.getAudioEvents().some((e) => e.cueId === 'sfx_stamp_victory'), false, 'CD-WF4-02: NO airborne stamp audio at t=220ms');

  // Scrub to exact t = 1275 (elapsed 275 ms: platen contact squash scaleX=1.02, scaleY=0.94 synced identically to sfx_stamp_victory!)
  const sContact = fsm.animAt(1275);
  assert.equal(sContact.phase, DESK_PHASES.VICTORY_STAMP_IMPACT);
  assert.equal(sContact.victoryPose.stampContact, true);
  assert.equal(sContact.victoryPose.scaleX, 1.02);
  assert.equal(sContact.victoryPose.scaleY, 0.94);
  assert.equal(sContact.victoryPose.boardShiftPx, 0, 'Strict 0.0px board shift');
  const stampAudio = fsm.getAudioEvents().find((e) => e.cueId === 'sfx_stamp_victory');
  assert.ok(stampAudio, 'sfx_stamp_victory fires at exact t=275 ms platen contact');
  assert.equal(stampAudio.offsetMs, 275);
  assert.equal(stampAudio.suppressedLive, true);
  assert.equal(spies.events.some((e) => e.op === 'logTrace' && e.entry.cueId === 'sfx_stamp_victory'), true);

  // Victory skip rejected before t=360 ms; accepted at t>=360 ms with 250 ms Keepsake CTA ghost-click arm guard!
  assert.equal(fsm.skipVictory().ok, false, 'Cannot skip Victory before t=360 ms');
  fsm.animAt(1400); // elapsed 400 ms -> VICTORY_RIBBON_SETTLE
  assert.equal(fsm.getSnapshot().deskPhase, DESK_PHASES.VICTORY_RIBBON_SETTLE);
  assert.equal(fsm.getAudioEvents().some((e) => e.cueId === 'sfx_clipping_shear'), false);

  const skipRes = fsm.skipVictory({ programmatic: false });
  assert.equal(skipRes.ok, true);
  assert.equal(fsm.getSnapshot().deskPhase, DESK_PHASES.SOLVED_SUMMARY);
  assert.equal(fsm.getAudioEvents().some((e) => e.cueId === 'sfx_clipping_shear'), true, 'Skip before Beat-2 fires gated shear once');
  assert.equal(fsm.isKeepsakeCtaArmed(), false, 'CD-WF5-09: Keepsake CTA inert during 250 ms ghost-click arm guard');
  fsm.animAt(1400 + 250);
  assert.equal(fsm.isKeepsakeCtaArmed(), true, 'Keepsake CTA armed after 250 ms');
  assert.equal(fsm.isIdle(), true);

  // Verify Beat-2 scissor shear is STRICTLY gated on newlyUnlockedClipping !== null (W6-S5-04)
  fsm.runSystemBarrier('newGame', { nextPhase: DESK_PHASES.DESK_ACTIVE });
  fsm.clearAudioEvents();
  rig.animClockMs = 5000;
  fsm.triggerVictory({ cell: 80, digit: 3, newlyUnlockedClipping: null });
  fsm.animAt(5000 + FSM_TIMING.victoryTotalMs + 5);
  assert.equal(fsm.getSnapshot().deskPhase, DESK_PHASES.SOLVED_SUMMARY);
  assert.equal(fsm.getAudioEvents().some((e) => e.cueId === 'sfx_clipping_shear'), false, 'Replay/28-of-28 with null clipping MUST NOT fire scissor shear');

  // Verify live stepLive dt clamping (<= 33.3 ms) & > 200 ms governor spike ignore flag
  const spikeRes = fsm.stepLive(450);
  assert.equal(spikeRes.dtAppliedMs, 33.3);
  assert.equal(spikeRes.ignoredByGovernor, true);
  const normRes = fsm.stepLive(16);
  assert.equal(normRes.dtAppliedMs, 16);
  assert.equal(normRes.ignoredByGovernor, false);

  // Verify evalVictoryTimeline monotonic release & 140 ms compression window
  const midRelease = evalVictoryTimeline(332.5, false);
  assert.ok(midRelease.scaleX >= 1.0 && midRelease.scaleX <= 1.02 && midRelease.scaleY >= 0.94 && midRelease.scaleY <= 1.0);
  assert.equal(evalVictoryTimeline(0, true).phase, DESK_PHASES.SOLVED_SUMMARY);
});

test('W4-S2-01: L0 System Barriers, Victory-Pause anti-soft-lock, drawerAutoPause, Cover buffer, Hint debounce, L5 isIdle & Live Reduced Motion', () => {
  const rig = createRigContext({ animClockMs: 0, motionPref: 'system', reducedMotion: false });
  const spies = createSpies();
  const envModern = createFakeMediaEnv(false, { legacySafari: false });
  const fsm = createMotionFsm({
    rigContext: rig,
    canvas: spies.canvas,
    audio: spies.audio,
    uiMotion: spies.uiMotion,
    onAnnounce: spies.onAnnounce,
  });

  // 1. Cover fold 200 ms + <= 220 ms input buffer replays queued input on settle
  assert.equal(fsm.openDesk().phase, DESK_PHASES.FOLD_OPENING);
  let bufferedRan = false;
  rig.animClockMs = 80;
  const bufRes = fsm.bufferOrExecuteCoverInput(() => { bufferedRan = true; });
  assert.equal(bufRes.buffered, true);
  assert.equal(bufferedRan, false);
  fsm.animAt(200);
  assert.equal(fsm.getSnapshot().deskPhase, DESK_PHASES.DESK_READY_MOVE0);
  assert.equal(bufferedRan, true, 'Buffered input during Cover fold replays cleanly on settle');

  // 2. Live matchMedia('(prefers-reduced-motion: reduce)') listener + Pressroom override (System | Reduced | Full)
  fsm.attachMediaListeners(envModern);
  assert.equal(envModern.mqlListenerCount(), 1);
  assert.equal(rig.reducedMotion, false);

  // Start an active stroke, then toggle OS prefers-reduced-motion ON mid-solve!
  fsm.commitDigitStroke({ cell: 12, digit: 4 });
  fsm.setModifier('shift', true);
  assert.equal(fsm.getSnapshot().activeStrokes, 1);
  spies.events.length = 0;

  envModern.setReducedMotion(true);
  assert.equal(rig.reducedMotion, true, 'Live OS prefers-reduced-motion toggle updates RigContext');
  assert.equal(fsm.getSnapshot().activeStrokes, 0, 'L0_SYSTEM_BARRIER flushes active strokes immediately on live RM toggle');
  assert.equal(fsm.getCellState(12), CELL_STATES.SETTLED_PLAYER);
  assert.equal(fsm.getSnapshot().modifiers.shift, false, 'L0_SYSTEM_BARRIER clears held modifiers');
  assert.equal(spies.events.some((e) => e.op === 'flushToSettled'), true);
  assert.equal(spies.events.some((e) => e.op === 'setReducedMotion' && e.val === true), true);

  // Pressroom Motion: Full overrides OS reduced-motion; Motion: Reduced overrides OS full
  fsm.setMotionPref('full');
  assert.equal(rig.reducedMotion, false);
  assert.equal(resolveEffectiveReducedMotion('full', true), false);
  assert.equal(resolveEffectiveReducedMotion('reduced', false), true);
  assert.equal(resolveEffectiveReducedMotion('system', true), true);
  fsm.setMotionPref('system');
  assert.equal(rig.reducedMotion, true);
  envModern.setReducedMotion(false);
  assert.equal(rig.reducedMotion, false);

  // Verify Safari legacy addListener / removeListener fallback works cleanly too!
  const envSafari = createFakeMediaEnv(true, { legacySafari: true });
  fsm.attachMediaListeners(envSafari);
  assert.equal(envModern.mqlListenerCount(), 0, 'Re-attaching cleans up previous listeners');
  assert.equal(envSafari.mqlListenerCount(), 1);
  assert.equal(rig.reducedMotion, true);
  envSafari.setReducedMotion(false);
  assert.equal(rig.reducedMotion, false);

  // 3. drawerAutoPause single-dismissal vs explicit PAUSED_CURTAIN (CD-WF5-01)
  const dOpen = fsm.openDrawer('editions');
  assert.equal(dOpen.phase, DESK_PHASES.PAUSED_CURTAIN);
  assert.equal(dOpen.drawerAutoPaused, true);
  assert.equal(dOpen.explicitPaused, false);
  const dClose = fsm.closeDrawer();
  assert.equal(dClose.autoResumed, true);
  assert.equal(dClose.phase, DESK_PHASES.DESK_ACTIVE);

  // Explicit Pause -> openDrawer -> closeDrawer stays PAUSED until explicit resume()
  fsm.pause();
  fsm.openDrawer('settings');
  assert.equal(fsm.closeDrawer().autoResumed, false);
  assert.equal(fsm.getSnapshot().deskPhase, DESK_PHASES.PAUSED_CURTAIN);
  assert.equal(fsm.resume().phase, DESK_PHASES.DESK_ACTIVE);

  // 4. Hint State A + 350 ms non-buffered Stage-3 debounce (CD-WF4-04) + sweep suppression
  rig.animClockMs = 1000;
  fsm.openHintInspect({ stage: 2, compactSheet: true });
  assert.equal(fsm.getSnapshot().deskPhase, DESK_PHASES.HINT_INSPECT_A);
  assert.equal(fsm.triggerHouseSweeps([{ houseIndex: 0 }]).suppressed, true);
  rig.animClockMs = 1200; // < 1350 ms -> dropped, NOT buffered!
  const earlyApply = fsm.requestApplyHintStage3();
  assert.equal(earlyApply.ok, false);
  assert.equal(earlyApply.debounced, true);
  assert.equal(fsm.getSnapshot().deskPhase, DESK_PHASES.HINT_INSPECT_A);
  rig.animClockMs = 1350; // >= 350 ms -> applies cleanly!
  assert.equal(fsm.requestApplyHintStage3().ok, true);
  assert.equal(fsm.getSnapshot().deskPhase, DESK_PHASES.DESK_ACTIVE);

  // 5. L5 passive ambient loop NEVER holds isIdle() false (CD-WF3-11)
  fsm.flushToSettled();
  fsm.setPassiveAmbientActive(true);
  assert.equal(fsm.isIdle(), true, 'L5 passive ambient music/breeze must NEVER hold isIdle() false');

  // 6. Pure Newsprint suppresses 9/9 digit retire & Vein focus resonance
  updateRigContext({ pureNewsprint: true }, rig);
  assert.equal(fsm.triggerDigitRetire(5).suppressed, true);
  assert.equal(fsm.triggerHouseSweeps([{ houseIndex: 0 }], { conflictFirst: false }).suppressed, true);
  fsm.clearAudioEvents();
  fsm.triggerFocusSelect(M_ALPHA_CENTER_CELL, { mode: 'vein', prevCell: 0 });
  assert.equal(fsm.getAudioEvents().some((e) => e.cueId === 'sfx_vein_focus_hum'), false);
  updateRigContext({ pureNewsprint: false }, rig);

  // 7. Victory-Pause anti-soft-lock: pausing during VICTORY_ANTICIPATE cleanly settles SOLVED_SUMMARY!
  rig.animClockMs = 3000;
  fsm.triggerVictory({ cell: 80, digit: 9, newlyUnlockedClipping: null });
  assert.equal(fsm.getSnapshot().deskPhase, DESK_PHASES.VICTORY_ANTICIPATE);
  const vpRes = fsm.pause();
  assert.equal(vpRes.settledVictory, true);
  assert.equal(fsm.getSnapshot().deskPhase, DESK_PHASES.SOLVED_SUMMARY);

  // 8. visibilitychange(hidden) auto-pauses active desk with 0 ms instant opaque cover
  fsm.runSystemBarrier('newGame', { nextPhase: DESK_PHASES.DESK_ACTIVE });
  assert.equal(spies.events.some((e) => e.op === 'abortAllPools'), true);
  envSafari.document.visibilityState = 'hidden';
  envSafari.document.hidden = true;
  envSafari.document.emit('visibilitychange');
  assert.equal(fsm.getSnapshot().deskPhase, DESK_PHASES.PAUSED_CURTAIN);
  assert.equal(fsm.isIdle(), true, 'visibilitychange pauses with 0 ms instant cover');

  // 9. Vein 9/9 precedence + multi-house coalescing + Rung-4 yield
  fsm.resume();
  fsm.triggerRung4Pulse();
  assert.equal(fsm.getSnapshot().overlays.rung4Active, true);
  fsm.commitDigitStroke({ cell: 2, digit: 1 });
  assert.equal(fsm.getSnapshot().overlays.rung4Active, false, 'Rung-4 pulse yields immediately on player action');
  fsm.clearAudioEvents();
  const v9 = fsm.triggerHouseSweeps([{ houseIndex: 0 }, { houseIndex: VEIN_HOUSE_INDEX, type: 'vein_sweep' }]);
  assert.equal(v9.hasVein, true);
  assert.equal(v9.fired, 1);
  assert.equal(fsm.getAudioEvents().some((e) => e.cueId === 'sfx_vein_complete'), true);

  fsm.dispose();
  assert.equal(envSafari.mqlListenerCount(), 0, 'dispose() detaches all media listeners');
});

// ============================================================================
// W6-S5-02: selectionSource Auto-Focus Promotion, Same-Digit Truth Table,
//           Two-Thumb Pointer Isolation & Global Double-Tap Retirement
// ============================================================================

function createMemoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

test('W6-S5-02: selectionSource Visit-1 auto-focus tap promotion (no deselect, no clock arm) & second-tap deselect', () => {
  const rig = createRigContext({ animClockMs: 100 });
  const spies = createSpies();
  const fsm = createMotionFsm({
    rigContext: rig,
    canvas: spies.canvas,
    audio: spies.audio,
    onAnnounce: spies.onAnnounce,
    initialPhase: DESK_PHASES.DESK_READY_MOVE0,
  });

  // Visit-1 Turn-1 Single auto-focuses cell 14 with selectionSource='auto' (clock remains Move-0!)
  const af = fsm.setAutoFocus(14);
  assert.equal(af.selectedCell, 14);
  assert.equal(af.selectionSource, SELECTION_SOURCES.AUTO);
  assert.equal(af.armedClock, false);
  assert.equal(fsm.getSnapshot().deskPhase, DESK_PHASES.DESK_READY_MOVE0);

  // Tap 1 on auto-focused cell 14 (via touch boardPointerDown/Up) -> PROMOTES to 'user' WITHOUT deselecting!
  fsm.boardPointerDown({ pointerId: 1, cell: 14, pointerType: 'touch' });
  const tap1 = fsm.boardPointerUp({ pointerId: 1, cell: 14 });
  assert.equal(tap1.selectedCell, 14, 'W6-S5-02: Tapping auto-focused cell MUST NOT deselect it');
  assert.equal(tap1.selectionSource, SELECTION_SOURCES.USER);
  assert.equal(tap1.promotedFromAuto, true);
  assert.equal(tap1.deselected, false);
  assert.equal(fsm.getSnapshot().deskPhase, DESK_PHASES.DESK_READY_MOVE0, 'Auto-focus promotion never arms Move-0 clock');

  // Tap 2 on now user-selected cell 14 -> cleanly deselects to -1, unlocking 0 ms unselected Digit-First parity!
  fsm.boardPointerDown({ pointerId: 2, cell: 14, pointerType: 'touch' });
  const tap2 = fsm.boardPointerUp({ pointerId: 2, cell: 14 });
  assert.equal(tap2.selectedCell, -1);
  assert.equal(tap2.deselected, true);
  assert.equal(fsm.getSnapshot().selectedCell, -1);

  // Also verify mouse pointerdown promotion on Rung-4 (4,4) auto-focus (no double-toggle on pointerup!)
  fsm.setAutoFocus(M_ALPHA_CENTER_CELL);
  const mDown = fsm.boardPointerDown({ pointerId: 3, cell: M_ALPHA_CENTER_CELL, pointerType: 'mouse' });
  assert.equal(mDown.selectRes.promotedFromAuto, true);
  assert.equal(mDown.selectRes.selectedCell, M_ALPHA_CENTER_CELL);
  const mUp = fsm.boardPointerUp({ pointerId: 3, cell: M_ALPHA_CENTER_CELL });
  assert.equal(mUp.selectedCell, M_ALPHA_CENTER_CELL);
  assert.equal(mUp.selectionSource, SELECTION_SOURCES.USER);
  assert.equal(mUp.committedOnDown, true);
});

test('W6-S5-02: Same-Digit Action Truth Table across all 3 modes (pure + live createGameState integration)', () => {
  // 1. Pure truth-table assertions
  assert.equal(resolveSameDigitAction({ digit: 5, cellDigit: 5, isGiven: false, pencilMode: false, digitFirstLocked: 0 }).action, 'noop_same_digit');
  assert.equal(resolveSameDigitAction({ digit: 5, cellDigit: 5, isGiven: false, pencilMode: false, digitFirstLocked: 5 }).action, 'toggle_erase');
  assert.equal(resolveSameDigitAction({ digit: 5, cellDigit: 3, isGiven: false, pencilMode: false, digitFirstLocked: 5 }).action, 'place_digit');
  assert.equal(resolveSameDigitAction({ digit: 5, cellDigit: 0, isGiven: false, pencilMode: true, digitFirstLocked: 0 }).action, 'toggle_note');
  assert.equal(resolveSameDigitAction({ digit: 5, cellDigit: 3, isGiven: false, pencilMode: true, digitFirstLocked: 0 }).action, 'noop_occupied_cell');
  assert.equal(resolveSameDigitAction({ digit: 5, cellDigit: 5, isGiven: true, pencilMode: true, digitFirstLocked: 0 }).action, 'refuse_given');
  assert.equal(resolveSameDigitAction({ digit: 5, cellDigit: 5, isGiven: true, pencilMode: false, digitFirstLocked: 0 }).action, 'noop_matching_given');
  assert.equal(resolveSameDigitAction({ digit: 5, cellDigit: 4, isGiven: true, pencilMode: false, digitFirstLocked: 0 }).action, 'refuse_given');

  // 2. End-to-end integration with real createGameState (R7 hidden own-cell note preservation on Digit-First toggle-erase!)
  const rig = createRigContext({ animClockMs: 500 });
  const spies = createSpies();
  const game = createGameState({ storage: createMemoryStorage(), dateKey: '2026-12-04' });
  game.openDaily({ mode: 'classic', tier: 'easy' });
  const st0 = game.getState();

  const emptyCell = st0.givens.findIndex((v) => v === 0);
  const givenCell = st0.givens.findIndex((v) => v !== 0);
  const givenDigit = st0.givens[givenCell];
  const otherDigit = (givenDigit % 9) + 1;
  assert.ok(emptyCell >= 0 && givenCell >= 0);

  // Pick a legal candidate digit for emptyCell (non-peer-blocked)
  let legalD = 0;
  for (let d = 1; d <= 9; d++) {
    const r = game.toggleNote(emptyCell, d);
    if (r.ok) { legalD = d; game.toggleNote(emptyCell, d); break; }
  }
  assert.ok(legalD >= 1);

  const fsm = createMotionFsm({
    rigContext: rig,
    canvas: spies.canvas,
    audio: spies.audio,
    gameState: game,
    onAnnounce: spies.onAnnounce,
    initialPhase: DESK_PHASES.DESK_ACTIVE,
  });

  // Mode 3a: Notes ON + empty cell -> toggles candidate ON
  fsm.selectCell(emptyCell);
  fsm.togglePencilMode(true);
  const nOn = fsm.tapDigitPad(legalD);
  assert.equal(nOn.action, 'toggle_note');
  assert.equal((game.getState().manualNotes[emptyCell] & (1 << (legalD - 1))) !== 0, true, 'Candidate added');

  // Place digit legalD (Notes OFF) -> keeps hidden note underneath
  fsm.togglePencilMode(false);
  const placed = fsm.tapDigitPad(legalD);
  assert.equal(placed.action, 'place_digit');
  assert.equal(game.getState().grid[emptyCell], legalD);
  const undoAfterPlace = game.getState().undoDepth;

  // Mode 1: Cell-First + Notes OFF + matching mutable digit -> IDEMPOTENT NO-OP (zero erase, zero undo frame!)
  rig.animClockMs = 900; // > 280 ms so not a double-tap
  const cfSame = fsm.tapDigitPad(legalD);
  assert.equal(cfSame.action, 'noop_same_digit');
  assert.equal(game.getState().grid[emptyCell], legalD, 'Cell-First same digit must NOT erase');
  assert.equal(game.getState().undoDepth, undoAfterPlace);

  // Mode 3b: Notes ON + occupied mutable player cell -> safe non-destructive no-op with #sr-polite feedback!
  fsm.togglePencilMode(true);
  spies.announcements.length = 0;
  const occNote = fsm.tapDigitPad(legalD);
  assert.equal(occNote.action, 'noop_occupied_cell');
  assert.equal(game.getState().grid[emptyCell], legalD);
  assert.equal(spies.announcements.some((a) => a.politeness === 'polite' && /Erase before adding notes/.test(a.msg)), true);

  // Mode 3c: Notes ON + Given cell -> R4 Given refusal!
  fsm.selectCell(givenCell);
  const givNote = fsm.tapDigitPad(givenDigit);
  assert.equal(givNote.action, 'refuse_given');
  assert.equal(fsm.getCellState(givenCell), CELL_STATES.GIVEN_REFUSE_DETENT);

  // Mode 2: Digit-First [legalD] + Notes OFF + matching mutable cell -> TOGGLE-ERASE (resurfacing hidden R7 note!)
  fsm.togglePencilMode(false);
  fsm.selectCell(-1);
  fsm.tapDigitPad(legalD); // 0 ms unselected lock
  assert.equal(fsm.getSnapshot().digitFirstLocked, legalD);
  fsm.boardPointerDown({ pointerId: 10, cell: emptyCell, pointerType: 'touch' });
  const dfErase = fsm.boardPointerUp({ pointerId: 10, cell: emptyCell });
  assert.equal(dfErase.action, 'toggle_erase');
  assert.equal(game.getState().grid[emptyCell], 0, 'Digit-First matching mutable must toggle-erase');
  assert.equal((game.getState().manualNotes[emptyCell] & (1 << (legalD - 1))) !== 0, true, 'R7 hidden own-cell note resurfaces cleanly');

  // Matching Given in Digit-First -> benign no-op (ZERO refusal!); non-matching Given -> R4 refusal!
  fsm.setDigitFirstLock(givenDigit, 'test');
  fsm.clearAudioEvents();
  fsm.boardPointerDown({ pointerId: 11, cell: givenCell, pointerType: 'touch' });
  const dfMatchGiv = fsm.boardPointerUp({ pointerId: 11, cell: givenCell });
  assert.equal(dfMatchGiv.action, 'noop_matching_given');
  assert.equal(fsm.getAudioEvents().some((e) => e.cueId === 'sfx_given_refusal'), false, 'Matching Given suppresses refusal');

  fsm.setDigitFirstLock(otherDigit, 'test');
  fsm.boardPointerDown({ pointerId: 12, cell: givenCell, pointerType: 'touch' });
  const dfOtherGiv = fsm.boardPointerUp({ pointerId: 12, cell: givenCell });
  assert.equal(dfOtherGiv.action, 'refuse_given');
  assert.equal(fsm.getAudioEvents().some((e) => e.cueId === 'sfx_given_refusal'), true);
});

test('W6-S5-02: Global ban on destructive selected-cell 280 ms double-tap & all 4 zero-side-effect Digit-First lock paths', () => {
  const rig = createRigContext({ animClockMs: 1000 });
  const spies = createSpies();
  const fsm = createMotionFsm({
    rigContext: rig,
    canvas: spies.canvas,
    audio: spies.audio,
    onAnnounce: spies.onAnnounce,
    initialPhase: DESK_PHASES.DESK_READY_MOVE0,
  });

  const givens = new Uint8Array(81);
  const grid = new Uint8Array(81);
  givens[0] = 4; grid[0] = 4; // Given 4 at cell 0
  grid[1] = 3;                 // Mutable 3 at cell 1
  // Cell 2 is empty (0)
  grid[3] = 7;                 // Already-matching mutable 7 at cell 3
  fsm.syncBoardActors({ givens, grid });

  // 1. BANNED: Empty selected cell 2 + 280 ms double-tap (and triple-tap!) on 5 -> NEVER locks Digit-First!
  fsm.selectCell(2);
  const eTap1 = fsm.tapDigitPad(5);
  assert.equal(eTap1.action, 'place_digit');
  assert.equal(fsm.getSnapshot().digitFirstLocked, 0);
  rig.animClockMs = 1120; // 120 ms later <= 280 ms
  const eTap2 = fsm.tapDigitPad(5);
  assert.equal(eTap2.action, 'noop_same_digit');
  assert.equal(fsm.getSnapshot().digitFirstLocked, 0, 'CD-WF6-08: Destructive empty-cell 280 ms double-tap MUST NOT lock Digit-First');
  rig.animClockMs = 1220; // 100 ms later (triple tap!)
  fsm.tapDigitPad(5);
  assert.equal(fsm.getSnapshot().digitFirstLocked, 0, 'Even triple-tap after empty write MUST NOT lock Digit-First');

  // 2. BANNED: Non-matching mutable cell 1 (holds 3) + 280 ms double-tap on 8 -> NEVER locks Digit-First!
  rig.animClockMs = 2000;
  fsm.selectCell(1);
  assert.equal(fsm.tapDigitPad(8).action, 'place_digit');
  rig.animClockMs = 2120;
  assert.equal(fsm.tapDigitPad(8).action, 'noop_same_digit');
  assert.equal(fsm.getSnapshot().digitFirstLocked, 0, 'CD-WF6-08: Destructive overwrite 280 ms double-tap MUST NOT lock Digit-First');

  // 3. BANNED: Non-matching Given cell 0 (holds 4) + 280 ms double-tap on 9 -> fires refusal, NEVER locks!
  rig.animClockMs = 3000;
  fsm.selectCell(0);
  assert.equal(fsm.tapDigitPad(9).action, 'refuse_given');
  rig.animClockMs = 3120;
  assert.equal(fsm.tapDigitPad(9).action, 'refuse_given');
  assert.equal(fsm.getSnapshot().digitFirstLocked, 0, 'CD-WF6-08: Non-matching Given double-tap MUST NOT lock Digit-First');

  // 4. PERMITTED: Already-matching mutable cell 3 (holds 7 BEFORE Tap 1) + 280 ms double-tap on 7 -> clean non-destructive lock!
  rig.animClockMs = 4000;
  fsm.selectCell(3);
  const mTap1 = fsm.tapDigitPad(7);
  assert.equal(mTap1.action, 'noop_same_digit');
  assert.equal(fsm.getSnapshot().digitFirstLocked, 0);
  rig.animClockMs = 4150;
  const mTap2 = fsm.tapDigitPad(7);
  assert.equal(mTap2.action, 'lock_digit');
  assert.equal(mTap2.lockedBy, 'double_tap_matching');
  assert.equal(fsm.getSnapshot().digitFirstLocked, 7);

  // 5. PERMITTED: Already-matching Given cell 0 (holds 4 BEFORE Tap 1) + 280 ms double-tap on 4 -> ZERO Given refusal, clean lock!
  fsm.setDigitFirstLock(0, 'reset');
  fsm.clearAudioEvents();
  rig.animClockMs = 5000;
  fsm.selectCell(0);
  const gTap1 = fsm.tapDigitPad(4);
  assert.equal(gTap1.action, 'noop_matching_given');
  rig.animClockMs = 5140;
  const gTap2 = fsm.tapDigitPad(4);
  assert.equal(gTap2.action, 'lock_digit');
  assert.equal(gTap2.lockedBy, 'double_tap_matching');
  assert.equal(fsm.getSnapshot().digitFirstLocked, 4);
  assert.equal(fsm.getAudioEvents().some((e) => e.cueId === 'sfx_given_refusal'), false, 'Matching Given double-tap never fires refusal');

  // 6. All 4 Zero-Side-Effect Digit-First Lock Paths:
  // Path A: 0 ms unselected single tap (+ reinforcing unselected double-tap)
  fsm.setDigitFirstLock(0, 'reset');
  fsm.selectCell(-1);
  rig.animClockMs = 6000;
  const u1 = fsm.tapDigitPad(6);
  assert.equal(u1.lockedBy, 'unselected_tap');
  assert.equal(fsm.getSnapshot().digitFirstLocked, 6);
  rig.animClockMs = 6150; // within 280 ms without board activity -> stays locked!
  const u2 = fsm.tapDigitPad(6);
  assert.equal(u2.lockedBy, 'double_tap_unselected');
  assert.equal(fsm.getSnapshot().digitFirstLocked, 6);
  rig.animClockMs = 6500; // deliberate tap > 280 ms -> unlocks cleanly
  assert.equal(fsm.tapDigitPad(6).digitFirstLocked, 0);

  // Path B: >= 320 ms non-destructive long-press with 120..320 ms charge bar on an EMPTY selected cell AND a NON-MATCHING GIVEN (0 board write, 0 clock arm, 0 Given refusal!)
  const rigFresh = createRigContext({ animClockMs: 100 });
  const fsmFresh = createMotionFsm({ rigContext: rigFresh, nowFn: () => rigFresh.animClockMs, canvas: spies.canvas, audio: spies.audio, onAnnounce: spies.onAnnounce, initialPhase: DESK_PHASES.DESK_READY_MOVE0 });
  fsmFresh.syncBoardActors({ givens, grid });
  fsmFresh.selectCell(0); // Given 4 selected at Move-0
  spies.announcements.length = 0;
  fsmFresh.controlsPointerDown({ pointerId: 50, controlId: 'digit', digit: 9, x: 10, y: 10, pointerType: 'touch' });
  // 100 ms held -> inside 120 ms dead-zone (charge === 0)
  fsmFresh.animAt(200);
  assert.equal(fsmFresh.getLongPressState().charge, 0);
  assert.equal(fsmFresh.getLongPressState().activeBar, false);
  // 220 ms held -> 50% through 120..320 ms charge bar
  fsmFresh.animAt(320);
  assert.ok(Math.abs(fsmFresh.getLongPressState().charge - 0.5) < 0.02);
  assert.equal(fsmFresh.getSnapshot().digitFirstLocked, 0);
  // 320 ms held -> latches Digit 9 with ZERO board write, ZERO clock arm, ZERO Given refusal!
  fsmFresh.animAt(420);
  assert.equal(fsmFresh.getSnapshot().digitFirstLocked, 9);
  assert.equal(fsmFresh.getSnapshot().deskPhase, DESK_PHASES.DESK_READY_MOVE0, 'Long-press lock MUST NOT arm Move-0 clock');
  assert.equal(fsmFresh.getAudioEvents().some((e) => e.cueId === 'sfx_given_refusal'), false, 'Long-press on non-matching Given MUST NOT fire refusal');
  assert.equal(spies.announcements.some((a) => a.politeness === 'polite' && /Digit 9 locked/.test(a.msg)), true);
  // Lifting finger after long-press MUST NOT trigger a tap write or unlock!
  const lpUp = fsmFresh.controlsPointerUp({ pointerId: 50 });
  assert.equal(lpUp.lockedBy, 'long_press');
  assert.equal(lpUp.mutatesBoard, false);
  assert.equal(fsmFresh.getSnapshot().digitFirstLocked, 9);
  assert.equal(computeLongPressCharge(119).charge, 0);
  assert.equal(computeLongPressCharge(320).locked, true);

  // Path C: 'L' key toggleDigitLock + persistence across Pencil N toggle
  assert.equal(fsmFresh.togglePencilMode(true).digitFirstLocked, 9, 'Digit-First lock persists across Pencil N toggle');
  assert.equal(fsmFresh.toggleDigitLock().digitFirstLocked, 0);
  assert.equal(fsmFresh.toggleDigitLock(2).digitFirstLocked, 2);

  // Path D: Pressroom Input Style ('digit_first' | 'cell_first' | 'smart')
  fsmFresh.setInputStyle(INPUT_STYLES.CELL_FIRST);
  assert.equal(fsmFresh.getSnapshot().digitFirstLocked, 0, 'Always Cell-First releases lock');
  assert.equal(fsmFresh.toggleDigitLock(2).ok, false);
  fsmFresh.setInputStyle(INPUT_STYLES.DIGIT_FIRST);
  assert.equal(fsmFresh.tapDigitPad(6).lockedBy, 'always_digit_first');
  assert.equal(fsmFresh.getSnapshot().digitFirstLocked, 6);
});

test('W6-S5-02: Independent two-thumb pointer ownership, 12px glide/cancel slop, Hint State-A single-tap & 4-level Esc cascade', () => {
  const rig = createRigContext({ animClockMs: 1000 });
  const spies = createSpies();
  const metrics = computeBoardLayoutMetrics({ width: 375, height: 667, dpr: 2 });
  const fsm = createMotionFsm({
    rigContext: rig,
    canvas: spies.canvas,
    audio: spies.audio,
    onAnnounce: spies.onAnnounce,
    initialPhase: DESK_PHASES.DESK_ACTIVE,
  });

  const givens = new Uint8Array(81);
  const grid = new Uint8Array(81);
  fsm.syncBoardActors({ givens, grid });

  // 1. Overlapping two-thumb mobile play: boardPointerId=1 & controlsPointerId=2 run simultaneously with zero drops!
  const c15 = metrics.cellRect[15];
  const bDown = fsm.boardPointerDown({ pointerId: 1, x: c15.x + 10, y: c15.y + 10, pointerType: 'touch', metrics });
  assert.equal(bDown.ok, true);
  assert.equal(bDown.boardPointerId, 1);

  const cDown = fsm.controlsPointerDown({ pointerId: 2, controlId: 'digit', digit: 7, x: 50, y: 50, pointerType: 'touch' });
  assert.equal(cDown.ok, true);
  assert.equal(cDown.controlsPointerId, 2);
  assert.equal(cDown.boardPointerId, 1, 'Right thumb on Digit Pad never clobbers active left thumb on Board');
  assert.equal(fsm.getSnapshot().depressedControl.digit, 7, 'Frame-1 keycap depress ack active');

  // Left thumb lifts -> selects cell 15 while right thumb remains active on Digit 7
  const bUp = fsm.boardPointerUp({ pointerId: 1, x: c15.x + 10, y: c15.y + 10, metrics });
  assert.equal(bUp.selectedCell, 15);
  assert.equal(fsm.getSnapshot().controlsPointerId, 2);

  // Right thumb lifts -> inscribes 7 into cell 15 immediately!
  const cUp = fsm.controlsPointerUp({ pointerId: 2 });
  assert.equal(cUp.action, 'place_digit');
  assert.equal(cUp.cell, 15);
  assert.equal(cUp.digit, 7);
  assert.equal(fsm.shouldIgnoreSyntheticClick({pointerId: 2}, 'tray', 8), false);
  assert.equal(fsm.shouldIgnoreSyntheticClick({pointerId: 1}, 'grid', 15), true);
  assert.equal(fsm.shouldIgnoreSyntheticClick({}, 'tray', 7), false);
  assert.equal(fsm.shouldIgnoreSyntheticClick({pointerId: 2}, 'tray', 7), true, 'Touch pointerup deduplicates synthetic trailing click');

  // Isolated pointercancel: cancelling boardPointerId=3 leaves controlsPointerId=4 completely intact (and vice versa!)
  fsm.boardPointerDown({ pointerId: 3, cell: 20, pointerType: 'touch' });
  fsm.controlsPointerDown({ pointerId: 4, controlId: 'undo', x: 10, y: 10, pointerType: 'touch' });
  const bCan = fsm.boardPointerCancel({ pointerId: 3 });
  assert.equal(bCan.controlsPointerId, 4);
  assert.equal(fsm.getSnapshot().boardPointerId, null);
  assert.equal(fsm.getSnapshot().controlsPointerId, 4);
  const cCan = fsm.controlsPointerCancel({ pointerId: 4 });
  assert.equal(cCan.cancelled, true);
  assert.equal(fsm.getSnapshot().depressedControl, null);

  // 2. 12px touch slop: Cell-First drag glides Focus across Voronoi cells without inscribing; Digit-First drag cancels safely!
  const c0 = metrics.cellRect[cellIndex(0, 0)];
  const c2 = metrics.cellRect[cellIndex(0, 2)];
  fsm.boardPointerDown({ pointerId: 5, x: c0.x + 5, y: c0.y + 5, pointerType: 'touch', metrics });
  const mvGlide = fsm.boardPointerMove({ pointerId: 5, x: c2.x + 5, y: c2.y + 5, metrics });
  assert.equal(mvGlide.gliding, true);
  assert.equal(mvGlide.cell, cellIndex(0, 2));
  const upGlide = fsm.boardPointerUp({ pointerId: 5, x: c2.x + 5, y: c2.y + 5, metrics });
  assert.equal(upGlide.glidedToCell, cellIndex(0, 2));
  assert.equal(upGlide.inscribed, false);
  assert.equal(fsm.getSnapshot().selectedCell, cellIndex(0, 2));

  // Digit-First drag > 12px cancels inscription safely (0 fat-finger smearing!)
  fsm.setDigitFirstLock(3, 'test');
  fsm.boardPointerDown({ pointerId: 6, x: c0.x + 5, y: c0.y + 5, pointerType: 'touch', metrics });
  const mvDf = fsm.boardPointerMove({ pointerId: 6, x: c0.x + 5 + INPUT_TIMING.touchSlopPx + 4, y: c0.y + 5, metrics });
  assert.equal(mvDf.cancelledBySlop, true);
  const upDf = fsm.boardPointerUp({ pointerId: 6, x: c0.x + 25, y: c0.y + 5, metrics });
  assert.equal(upDf.cancelledBySlop, true);
  assert.equal(upDf.inscribed, false);

  // Controls drag > 12px cancels press & clears depressed state
  fsm.controlsPointerDown({ pointerId: 7, controlId: 'digit', digit: 5, x: 20, y: 20, pointerType: 'touch' });
  assert.equal(fsm.controlsPointerMove({ pointerId: 7, x: 40, y: 20 }).cancelledBySlop, true);
  assert.equal(fsm.getSnapshot().depressedControl, null);
  assert.equal(fsm.controlsPointerUp({ pointerId: 7 }).cancelledBySlop, true);

  // 3. Hint State-A Zero-Dead-Click (CD-WF4-04): 1 board tap simultaneously collapses HINT_INSPECT_A -> HINT_INSPECT_B AND acts on cell!
  fsm.setDigitFirstLock(0, 'reset');
  fsm.openHintInspect({ stage: 2, compactSheet: true });
  assert.equal(fsm.getSnapshot().deskPhase, DESK_PHASES.HINT_INSPECT_A);
  const hDown = fsm.boardPointerDown({ pointerId: 8, cell: 30, pointerType: 'touch' });
  assert.equal(hDown.collapsedHintA, true);
  assert.equal(fsm.getSnapshot().deskPhase, DESK_PHASES.HINT_INSPECT_B);
  const hUp = fsm.boardPointerUp({ pointerId: 8, cell: 30 });
  assert.equal(hUp.selectedCell, 30, 'Single tap in Hint State A collapses AND selects tapped cell');

  // 4. 4-Level Escape Cascade (drawer -> Hint -> Digit-First lock -> selection; NEVER pauses!)
  fsm.setDigitFirstLock(8, 'test');
  fsm.openDrawer('editions');
  assert.equal(fsm.handleEscape().level, 1, 'Esc Level 1 closes drawer & auto-resumes drawerAutoPause');
  assert.equal(fsm.getSnapshot().deskPhase, DESK_PHASES.HINT_INSPECT_B);
  assert.equal(fsm.handleEscape().level, 2, 'Esc Level 2 dismisses Hint');
  assert.equal(fsm.getSnapshot().deskPhase, DESK_PHASES.DESK_ACTIVE);
  assert.equal(fsm.handleEscape().level, 3, 'Esc Level 3 releases Digit-First lock');
  assert.equal(fsm.getSnapshot().digitFirstLocked, 0);
  assert.equal(fsm.handleEscape().level, 4, 'Esc Level 4 clears cell selection');
  assert.equal(fsm.getSnapshot().selectedCell, -1);
  assert.equal(fsm.handleEscape().level, 0, 'Root Esc NEVER triggers PAUSED_CURTAIN');
  assert.equal(fsm.getSnapshot().deskPhase, DESK_PHASES.DESK_ACTIVE);

  // 5. Repeat interval ramps (Arrows 220->65 ms, Undo 320->90 ms) & L0 barrier pointer cleanup
  assert.equal(computeRepeatIntervalMs('arrow', 0), 220);
  assert.equal(computeRepeatIntervalMs('arrow', 20), 65);
  assert.equal(computeRepeatIntervalMs('undo', 0), 320);
  assert.equal(computeRepeatIntervalMs('undo', 20), 90);
  fsm.boardPointerDown({ pointerId: 9, cell: 10, pointerType: 'touch' });
  fsm.controlsPointerDown({ pointerId: 10, controlId: 'hint', x: 0, y: 0, pointerType: 'touch' });
  fsm.runSystemBarrier('blur');
  assert.equal(fsm.getSnapshot().boardPointerId, null);
  assert.equal(fsm.getSnapshot().controlsPointerId, null);
  assert.equal(fsm.getSnapshot().depressedControl, null);
});

// ============================================================================
// Wave-7 Track B Regressions: W6-P-N01 (0 Hz Idle Clock Drift) &
//                             W6-P-N04 (Stage-0 Neutral Hint Handling)
// ============================================================================

test('W6-P-N01: inter-input timing uses wall/input clock (not frozen 0 Hz animClockMs) for undo throttle, stroke cascade & Vein velocity snap', () => {
  const rig = createRigContext({ animClockMs: 1000, reducedMotion: false });
  let wallMs = 1000;
  const spies = createSpies();
  const fsm = createMotionFsm({
    rigContext: rig,
    canvas: spies.canvas,
    audio: spies.audio,
    wallNowFn: () => wallMs,
    initialPhase: DESK_PHASES.DESK_ACTIVE,
  });

  // 1. Undo/Redo throttle at 0 Hz idle (rig.animClockMs stays frozen at 1000 while wallMs advances!)
  const u1 = fsm.commitUndoRedo({ cells: [1], burstDepth: 1 });
  assert.equal(u1.audioThrottled, false);
  // Rapid 30 ms tap (< 83.33 ms) still throttles!
  wallMs += 30;
  const uRapid = fsm.commitUndoRedo({ cells: [2], burstDepth: 1 });
  assert.equal(uRapid.audioThrottled, true);
  // 2 s later at 0 Hz idle (rig.animClockMs STILL 1000) -> MUST NOT be throttled!
  wallMs += 2000;
  const u2 = fsm.commitUndoRedo({ cells: [3], burstDepth: 1 });
  assert.equal(u2.audioThrottled, false);
  wallMs += 5000;
  const u3 = fsm.commitUndoRedo({ cells: [4], burstDepth: 1, isRedo: true });
  assert.equal(u3.audioThrottled, false);
  const undoCues = spies.events.filter((e) => e.op === 'playCue' && e.cueId === 'sfx_undo_redo');
  assert.equal(undoCues.length, 3, 'Deliberate Undo/Redo across 0 Hz idle must emit all 3 sfx_undo_redo cues');
  assert.equal(undoCues[2].payload.timeMs, wallMs, 'Audio cue timeMs must track inputNowMs(), not frozen animClockMs');

  // 2. Digit stroke cascade streak resets cleanly after real idle gap while preserving animation startMs = animClockMs!
  spies.events.length = 0;
  const s1 = fsm.commitDigitStroke({ cell: 10, digit: 8 });
  assert.equal(s1.cascadeStreak, 1);
  assert.equal(s1.durationMs, 220);
  // Advance animClockMs only 265 ms (simulating stroke + flick completion) while player thinks for 5 minutes!
  rig.animClockMs += 265;
  wallMs += 300000;
  const s2 = fsm.commitDigitStroke({ cell: 11, digit: 8 });
  assert.equal(s2.cascadeStreak, 1, '5-minute idle gap MUST reset cascadeStreak to 1 (not falsely compress)');
  assert.equal(s2.durationMs, 220, 'Digit 8 after idle gap must stay full 220 ms');
  const enq2 = spies.events.findLast((e) => e.op === 'enqueueStroke' && e.cell === 11);
  assert.equal(enq2.startMs, rig.animClockMs, 'Canvas animation timeline startMs MUST remain on rig.animClockMs');

  // 3. Vein focus velocity snap does NOT false-trigger across 0 Hz idle gaps
  const v1 = fsm.triggerFocusSelect(M_ALPHA_CENTER_CELL, { mode: 'vein', prevCell: -1 });
  assert.equal(v1.veinResonanceSnapped, false);
  wallMs += 2000; // rig.animClockMs stays frozen!
  const v2 = fsm.triggerFocusSelect(cellIndex(3, 3), { mode: 'vein', prevCell: M_ALPHA_CENTER_CELL });
  assert.equal(v2.veinResonanceSnapped, false, '2 s idle between Vein cells must NOT trigger >8 cps velocity snap');
  assert.ok(v2.velocityCps < 8, `expected velocityCps < 8, got ${v2.velocityCps}`);

  // 4. Reduced Motion undo/redo (where animClockMs stays permanently 0) still honors wall clock throttle cleanly
  fsm.setMotionPref('reduced');
  wallMs += 500;
  assert.equal(fsm.commitUndoRedo({ cells: [5], burstDepth: 1 }).audioThrottled, false);
  wallMs += 20;
  assert.equal(fsm.commitUndoRedo({ cells: [6], burstDepth: 1 }).audioThrottled, true);
  wallMs += 150;
  assert.equal(fsm.commitUndoRedo({ cells: [7], burstDepth: 1 }).audioThrottled, false);

  fsm.dispose();
});

test('W6-P-N04: openHintInspect({ stage: 0 }) stays neutral Stage 0 (no false escalation to Stage 1, neutral cue, sweeps unblocked)', () => {
  const rig = createRigContext({ animClockMs: 500 });
  const spies = createSpies();
  const fsm = createMotionFsm({
    rigContext: rig,
    canvas: spies.canvas,
    audio: spies.audio,
    initialPhase: DESK_PHASES.DESK_ACTIVE,
  });

  // Stage 0 diagnostic must keep stage === 0 via ?? (never coerce 0 -> 1 via ||)
  const r0 = fsm.openHintInspect({ stage: 0, compactSheet: true });
  assert.equal(r0.ok, true);
  assert.equal(r0.stage, 0);
  assert.equal(r0.stage3ArmAtMs, 0);
  assert.equal(fsm.getSnapshot().hintStage, 0);
  assert.equal(fsm.getSnapshot().deskPhase, DESK_PHASES.HINT_INSPECT_A);

  // Neutral paper fold cue emitted; NO false Stage-1 hint nudge or Stage-2 explain cue!
  assert.equal(spies.events.some((e) => e.op === 'playCue' && e.cueId === 'sfx_hint_nudge'), false);
  assert.equal(spies.events.some((e) => e.op === 'playCue' && e.cueId === 'sfx_hint_explain'), false);
  const foldCue = spies.events.find((e) => e.op === 'playCue' && e.cueId === 'sfx_paper_fold' && e.payload.stage === 0);
  assert.ok(foldCue, 'Stage 0 diagnostic must emit neutral sfx_paper_fold cue with stage === 0');

  // Stage 3 apply must reject on Stage 0; house sweeps must NOT be suppressed on neutral Stage 0
  assert.equal(fsm.requestApplyHintStage3().reason, 'not_stage2');
  const sw = fsm.triggerHouseSweeps([{ houseIndex: 0 }]);
  assert.equal(sw.suppressed, undefined);
  assert.equal(sw.fired, 1);

  // Explicit null/undefined stage still defaults to 1 via ??
  spies.events.length = 0;
  const rNull = fsm.openHintInspect({ stage: null, compactSheet: false });
  assert.equal(rNull.stage, 1);
  assert.equal(fsm.getSnapshot().hintStage, 1);
  assert.equal(spies.events.some((e) => e.op === 'playCue' && e.cueId === 'sfx_hint_nudge'), true);
  assert.equal(fsm.triggerHouseSweeps([{ houseIndex: 1 }]).suppressed, true, 'Stage 1+ still suppresses house sweeps');

  fsm.dispose();
});

// ============================================================================
// Wave-8 Track B Regressions: W6-S3-07 (Pure Newsprint Sweeps) &
//                             W6-S5-02 (Mouse Stationary Re-Click Deselect Parity)
// ============================================================================

test('W6-S3-07 (CD-WF6-32): Pure Newsprint suppresses house & Vein sweeps strictly independent of conflictFirst', () => {
  const rig = createRigContext({ animClockMs: 100, pureNewsprint: true });
  const spies = createSpies();
  const fsm = createMotionFsm({
    rigContext: rig,
    canvas: spies.canvas,
    audio: spies.audio,
    initialPhase: DESK_PHASES.DESK_ACTIVE,
  });

  // With pureNewsprint:true and default conflictFirst:true (OQ-WF1-03 independent!), sweeps MUST stay suppressed!
  const rDefault = fsm.triggerHouseSweeps([{ houseIndex: 0, type: 'house_sweep' }]);
  const rCfTrue = fsm.triggerHouseSweeps([{ houseIndex: 1, type: 'house_sweep' }], { conflictFirst: true });
  const rVein = fsm.triggerHouseSweeps([{ houseIndex: VEIN_HOUSE_INDEX, type: 'vein_sweep' }], { conflictFirst: true });
  assert.equal(rDefault.suppressed, true);
  assert.equal(rDefault.fired, 0);
  assert.equal(rCfTrue.suppressed, true);
  assert.equal(rCfTrue.fired, 0);
  assert.equal(rVein.suppressed, true);
  assert.equal(rVein.fired, 0);
  assert.equal(spies.events.some((e) => e.op === 'triggerSweep'), false);
  assert.equal(spies.events.some((e) => e.cueId === 'sfx_house_complete' || e.cueId === 'sfx_vein_complete'), false);

  // Standard mode (pureNewsprint: false) fires sweeps normally
  updateRigContext({ pureNewsprint: false }, rig);
  const rStd = fsm.triggerHouseSweeps([{ houseIndex: 0, type: 'house_sweep' }]);
  assert.equal(rStd.suppressed, undefined);
  assert.equal(rStd.fired, 1);
  assert.equal(spies.events.some((e) => e.op === 'triggerSweep' && e.houseIndex === 0), true);
  assert.equal(spies.events.some((e) => e.cueId === 'sfx_house_complete'), true);
  fsm.dispose();
});

test('W6-S5-02 (CD-WF6-34): Stationary mouse re-click toggles deselect (1:1 touch parity) while preserving 0 ms first-click & drag-glide', () => {
  const rig = createRigContext({ animClockMs: 100 });
  const spies = createSpies();
  const metrics = computeBoardLayoutMetrics({ width: 1280, height: 800, dpr: 2 });
  const fsm = createMotionFsm({
    rigContext: rig,
    canvas: spies.canvas,
    audio: spies.audio,
    initialPhase: DESK_PHASES.DESK_ACTIVE,
  });

  const c10 = metrics.cellRect[10];
  const c12 = metrics.cellRect[12];

  // 1. First mouse click on unselected cell 10 commits at 0 ms on pointerdown and stays selected on pointerup
  const d1 = fsm.boardPointerDown({ pointerId: 1, x: c10.x + 10, y: c10.y + 10, pointerType: 'mouse', metrics });
  assert.equal(d1.selectRes.selectedCell, 10, '0 ms desktop selection latency on pointerdown');
  assert.equal(fsm.getSnapshot().selectedCell, 10);
  const u1 = fsm.boardPointerUp({ pointerId: 1, x: c10.x + 10, y: c10.y + 10, metrics });
  assert.equal(u1.selectedCell, 10);
  assert.equal(u1.committedOnDown, true);

  // 2. Stationary mouse re-click on already user-selected cell 10 deselects cleanly on pointerup (Myst 0 ms Digit-First parity!)
  const d2 = fsm.boardPointerDown({ pointerId: 2, x: c10.x + 10, y: c10.y + 10, pointerType: 'mouse', metrics });
  assert.equal(d2.selectRes, null, 'Re-click waits for stationary pointerup so drag-glide stays uninterrupted');
  assert.equal(fsm.getSnapshot().selectedCell, 10);
  const u2 = fsm.boardPointerUp({ pointerId: 2, x: c10.x + 10, y: c10.y + 10, metrics });
  assert.equal(u2.deselected, true, 'CD-WF6-34: Stationary mouse re-click on selected cell deselects');
  assert.equal(u2.selectedCell, -1);
  assert.equal(fsm.getSnapshot().selectedCell, -1);

  // Single-clicking digit 6 immediately locks Digit-First with 0 ms hold
  const lock6 = fsm.tapDigitPad(6);
  assert.equal(lock6.action, 'lock_digit');
  assert.equal(lock6.lockedBy, 'unselected_tap');
  assert.equal(fsm.getSnapshot().digitFirstLocked, 6);
  fsm.setDigitFirstLock(0, 'reset');

  // 3. Mouse drag-glide starting from an already user-selected cell stays uninterrupted (does NOT deselect!)
  fsm.selectCell(10, { source: SELECTION_SOURCES.USER, toggleDeselect: false });
  fsm.boardPointerDown({ pointerId: 3, x: c10.x + 10, y: c10.y + 10, pointerType: 'mouse', metrics });
  const mv = fsm.boardPointerMove({ pointerId: 3, x: c12.x + 10, y: c12.y + 10, metrics });
  assert.equal(mv.gliding, true);
  assert.equal(mv.cell, 12);
  const uGlide = fsm.boardPointerUp({ pointerId: 3, x: c12.x + 10, y: c12.y + 10, metrics });
  assert.equal(uGlide.glidedToCell, 12);
  assert.equal(uGlide.inscribed, false);
  assert.equal(fsm.getSnapshot().selectedCell, 12);

  // 4. Auto-focus (Visit-1) first mouse click promotes to USER without deselecting; second stationary click deselects!
  fsm.setAutoFocus(14);
  const ad = fsm.boardPointerDown({ pointerId: 4, cell: 14, pointerType: 'mouse' });
  assert.equal(ad.selectRes.promotedFromAuto, true);
  const au = fsm.boardPointerUp({ pointerId: 4, cell: 14 });
  assert.equal(au.selectedCell, 14);
  assert.equal(au.committedOnDown, true);
  fsm.boardPointerDown({ pointerId: 5, cell: 14, pointerType: 'mouse' });
  const au2 = fsm.boardPointerUp({ pointerId: 5, cell: 14 });
  assert.equal(au2.deselected, true);
  assert.equal(au2.selectedCell, -1);

  fsm.dispose();
});

// ============================================================================
// Wave-10 Track B Regression: W6-P-N01 (CD-WF6-42) Solved-Slot FSM Hydration,
//                             Zero PAUSED_CURTAIN on Solved Drawers / Pause
// ============================================================================

test('W6-P-N01 (CD-WF6-42): hydrateSolvedState(true) settles SOLVED_SUMMARY idle, blocks PAUSED_CURTAIN on drawers/pause/blur, and supports editionSwitch barrier', () => {
  const rig = createRigContext({ animClockMs: 500 });
  const spies = createSpies();
  const fsm = createMotionFsm({
    rigContext: rig,
    canvas: spies.canvas,
    audio: spies.audio,
    uiMotion: spies.uiMotion,
    initialPhase: DESK_PHASES.DESK_ACTIVE,
  });

  // Dirty up active desk with live stroke, live note, and Stage-1 hint before hydrating a solved slot
  fsm.commitDigitStroke({ cell: 10, digit: 4 });
  fsm.commitNoteToggle({ cell: 11, digit: 7 });
  fsm.openHintInspect({ stage: 1, compactSheet: true });
  assert.equal(fsm.isIdle(), false);

  // 1. Hydrate solved state -> aborts pools, enters SOLVED_SUMMARY, guarantees isIdle() === true
  const hTrue = fsm.hydrateSolvedState(true);
  assert.equal(hTrue.ok, true);
  assert.equal(hTrue.phase, DESK_PHASES.SOLVED_SUMMARY);
  assert.equal(hTrue.solved, true);
  assert.equal(hTrue.idle, true);
  const snSolved = fsm.getSnapshot();
  assert.equal(snSolved.deskPhase, DESK_PHASES.SOLVED_SUMMARY);
  assert.equal(snSolved.solvedCommitted, true);
  assert.equal(snSolved.victoryStartMs, -1);
  assert.equal(snSolved.victoryBeat2Ready, true);
  assert.equal(snSolved.explicitPaused, false);
  assert.equal(snSolved.drawerAutoPaused, false);
  assert.equal(snSolved.hintStage, 0);
  assert.equal(snSolved.activeStrokes, 0);
  assert.equal(snSolved.activeNotes, 0);
  assert.equal(fsm.isIdle(), true);

  // 2. Opening Scrapbook, Editions, or Pressroom on a hydrated solved slot NEVER enters PAUSED_CURTAIN!
  for (const drw of ['scrapbook', 'editions', 'pressroom']) {
    const dOpen = fsm.openDrawer(drw);
    assert.equal(dOpen.ok, true);
    assert.equal(dOpen.drawer, drw);
    assert.equal(dOpen.phase, DESK_PHASES.SOLVED_SUMMARY, `openDrawer('${drw}') on solved slot MUST keep SOLVED_SUMMARY (never PAUSED_CURTAIN)`);
    assert.equal(dOpen.drawerAutoPaused, false);
    assert.equal(dOpen.explicitPaused, false);
    assert.equal(fsm.getSnapshot().deskPhase, DESK_PHASES.SOLVED_SUMMARY);
    assert.equal(fsm.getSnapshot().activeDrawer, drw);

    const dClose = fsm.closeDrawer();
    assert.equal(dClose.ok, true);
    assert.equal(dClose.closed, drw);
    assert.equal(dClose.phase, DESK_PHASES.SOLVED_SUMMARY, `closeDrawer() on solved slot MUST stay SOLVED_SUMMARY`);
    assert.equal(fsm.getSnapshot().activeDrawer, null);
    assert.equal(fsm.getSnapshot().deskPhase, DESK_PHASES.SOLVED_SUMMARY);
  }

  // 3. Explicit pause() on a hydrated solved slot is cleanly rejected without PAUSED_CURTAIN or audio pause barrier
  spies.events.length = 0;
  const pRes = fsm.pause();
  assert.equal(pRes.ok, false);
  assert.equal(pRes.reason, 'already_solved');
  assert.equal(pRes.phase, DESK_PHASES.SOLVED_SUMMARY);
  assert.equal(fsm.getSnapshot().deskPhase, DESK_PHASES.SOLVED_SUMMARY);
  assert.equal(fsm.getSnapshot().explicitPaused, false);
  assert.equal(spies.events.some((e) => e.op === 'onSystemBarrier' && e.reason === 'pause'), false);

  // 4. Tab hide / blur on a hydrated solved slot NEVER drops PAUSED_CURTAIN
  fsm.runSystemBarrier('visibilitychange');
  assert.equal(fsm.getSnapshot().deskPhase, DESK_PHASES.SOLVED_SUMMARY);
  fsm.runSystemBarrier('blur');
  assert.equal(fsm.getSnapshot().deskPhase, DESK_PHASES.SOLVED_SUMMARY);

  // 5. hydrateSolvedState(false) resets solved flags and returns SOLVED_SUMMARY -> DESK_READY_MOVE0
  const hFalse = fsm.hydrateSolvedState(false);
  assert.equal(hFalse.ok, true);
  assert.equal(hFalse.solved, false);
  assert.equal(hFalse.phase, DESK_PHASES.DESK_READY_MOVE0);
  assert.equal(fsm.getSnapshot().solvedCommitted, false);
  assert.equal(fsm.getSnapshot().victoryBeat2Ready, false);

  // 6. runSystemBarrier('editionSwitch', { solved: true, nextPhase: SOLVED_SUMMARY }) hydrates cleanly
  fsm.commitDigitStroke({ cell: 5, digit: 3 });
  const barRes = fsm.runSystemBarrier('editionSwitch', { solved: true, nextPhase: DESK_PHASES.SOLVED_SUMMARY });
  assert.equal(barRes.aborted, true);
  assert.equal(barRes.solved, true);
  assert.equal(fsm.getSnapshot().deskPhase, DESK_PHASES.SOLVED_SUMMARY);
  assert.equal(fsm.getSnapshot().solvedCommitted, true);
  assert.equal(fsm.isIdle(), true);
  assert.equal(fsm.openDrawer('scrapbook').phase, DESK_PHASES.SOLVED_SUMMARY);
  assert.equal(fsm.closeDrawer().phase, DESK_PHASES.SOLVED_SUMMARY);

  fsm.dispose();
});


