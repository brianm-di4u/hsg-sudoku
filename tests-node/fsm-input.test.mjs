import test from 'node:test';
import assert from 'node:assert/strict';

import { createRigContext, updateRigContext } from '../src/core/rig-context.js';
import { M_ALPHA_CENTER_CELL, VEIN_HOUSE_INDEX } from '../src/core/houses.js';
import {
  CANCEL_PRIORITY,
  CELL_STATES,
  DESK_PHASES,
  FSM_TIMING,
  HAND_MODES,
  createMotionFsm,
  evalVictoryTimeline,
  resolveEffectiveReducedMotion,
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
