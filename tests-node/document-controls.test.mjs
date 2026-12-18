import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/state.js';
import { SAVE_KEY } from '../src/core/save.js';
import { createRigContext } from '../src/core/rig-context.js';
import { createMotionFsm } from '../src/render/motion-fsm.js';

const localPrefs = { motionPref: 'full', inputStyle: 'digit_first', musicEnabled: true, musicVolume: .25, sfxEnabled: false, sfxVolume: .55 };
const latestPrefs = { motionPref: 'reduced', inputStyle: 'cell_first', musicEnabled: false, musicVolume: .45, sfxEnabled: true, sfxVolume: .2, theme: 'night_lamp' };
const dateKey = '2026-12-12';
function fixture() {
  let bytes = null;
  const storage = {
    writes: 0,
    getItem: () => bytes,
    setItem(_, text) {
      if (this.blocked) throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' });
      this.writes++;
      bytes = text;
    },
    removeItem() { if (this.blocked) throw new Error('blocked'); bytes = null; },
  };
  const open = tabId => createGameState({ storage, tabId, dateKey, nowFn: () => 10000 });
  const a = open('local');
  a.openDaily({ tier: 'easy' });
  const cells = a.getState().grid.flatMap((d, i) => d ? [] : [i]);
  a.placeDigit(cells[0], 9);
  a.setPrefs(localPrefs);
  a.pause();
  a.setDrawerAutoPaused(true);
  const b = open('other');
  b.setPrefs(latestPrefs);
  b.placeDigit(cells[1], 2);
  b.pause();
  const value = bytes;
  const recv = a.handleStorageEvent({ key: SAVE_KEY, newValue: value });
  assert.equal(recv.kind, 'tab_conflict');
  assert.equal(a.getState().prefs.inputStyle, 'digit_first');
  storage.writes = 0;
  return { a, b, storage, value };
}

test('Load Latest adopts controls, board and paused draft without echoing a preference write', () => {
  const { a, storage, value } = fixture();
  a.resolveTabConflict('load_latest');
  const s = a.getState();
  assert.equal(storage.writes, 0);
  assert.equal(storage.getItem(), value);
  assert.deepEqual([s.prefs.inputStyle, s.prefs.motionPref, s.theme], ['cell_first', 'reduced', 'night_lamp']);
  assert.deepEqual([s.paused, s.drawerAutoPaused, s.timerRunning, s.undoDepth], [true, true, false, 2]);
  a.setDrawerAutoPaused(false);
  assert.equal(a.getState().timerRunning, false);
  a.resume();
  assert.equal(a.getState().timerRunning, true);
});

test('Keep Local retains local settings and a retryable draft if writes fail', () => {
  const { a, storage, value } = fixture();
  storage.blocked = true;
  a.resolveTabConflict('keep_local');
  const failed = a.getState();
  assert.ok(failed.saveStatus.tabConflict);
  assert.equal(storage.getItem(), value);
  assert.deepEqual([failed.prefs.inputStyle, failed.undoDepth, failed.paused], ['digit_first', 1, true]);
  storage.blocked = false;
  a.resolveTabConflict('keep_local');
  assert.equal(a.getState().saveStatus.tabConflict, null);
  assert.equal(JSON.parse(storage.getItem()).prefs.inputStyle, 'digit_first');
});

test('A rejected Keep Local and the first new edit cannot adopt an unsaved compacted document', () => {
  const { a, storage, value } = fixture();
  storage.blocked = true;
  a.resolveTabConflict('keep_local');
  a.setDrawerAutoPaused(false);
  a.resume();
  const cell = a.getState().grid.indexOf(0);
  a.placeDigit(cell, 9);
  const s = a.getState();
  assert.ok(s.saveStatus.quotaExceeded);
  assert.deepEqual([s.prefs.inputStyle, s.undoDepth, s.grid[cell]], ['digit_first', 2, 9]);
  a.undo();
  assert.equal(a.getState().undoDepth, 1);
  assert.equal(a.getState().grid[cell], 0);
  assert.equal(storage.getItem(), value);
});

test('No adoption or removal on a newer-schema visit with an earlier unresolved choice', () => {
  const { a, storage } = fixture();
  const bytes = '{"schemaVersion":99,"data":"untouched"}';
  storage.setItem(SAVE_KEY, bytes);
  a.handleStorageEvent({ key: SAVE_KEY, newValue: bytes });
  a.resolveTabConflict('load_latest');
  assert.equal(a.clearAllData().ok, false);
  const s = a.getState();
  assert.deepEqual([s.prefs.inputStyle, s.undoDepth, s.paused, s.saveReadOnly], ['digit_first', 1, true, true]);
  assert.match(s.saveStatus.bannerMessage, /read-only/);
  assert.equal(storage.getItem(), bytes);
});

test('A refused remove keeps the paused draft and previous preferences', () => {
  const { a, storage, value } = fixture();
  storage.blocked = true;
  assert.equal(a.clearAllData().ok, false);
  const s = a.getState();
  assert.deepEqual([s.paused, s.prefs.inputStyle, s.undoDepth], [true, 'digit_first', 1]);
  assert.equal(storage.getItem(), value);
});

for (const [choice, os, reduced] of [['latest', false, true], ['clear', true, true], ['remote', false, false]]) {
  test(`${choice} recomputes motion at adoption and drops stale input without changing drawer ownership`, () => {
    const { a, b } = fixture();
    const fsm = createMotionFsm({ rigContext: createRigContext(), inputStyle: 'digit_first', initialPhase: 'DESK_ACTIVE' });
    fsm.pause();
    fsm.openDrawer('pressroom');
    fsm.setDigitFirstLock(4);
    fsm.setModifier('shift', true);
    fsm.controlsPointerDown({ pointerId: 3, controlId: 'digit', digit: 8 });
    if (choice === 'clear') a.clearAllData();
    else if (choice === 'remote') {
      b.clearAllData();
      a.handleStorageEvent({ key: SAVE_KEY, newValue: null });
    } else a.resolveTabConflict('load_latest');
    const s = a.getState();
    fsm.adoptDocument(s, os);
    const sn = fsm.getSnapshot();
    assert.deepEqual([sn.reducedMotion, sn.motionPref, sn.inputStyle], [reduced, s.prefs.motionPref, s.prefs.inputStyle]);
    assert.deepEqual([sn.modifiers.shift, sn.digitFirstLocked, sn.controlsPointerId], [false, 0, null]);
    assert.ok(fsm.controlsPointerUp({ pointerId: 3 }).ignored);
    const latest = choice === 'latest';
    assert.deepEqual([sn.explicitPaused, sn.activeDrawer], [latest, latest ? 'pressroom' : null]);
    fsm.closeDrawer();
    assert.equal(fsm.getSnapshot().deskPhase, latest ? 'PAUSED_CURTAIN' : 'COVER_IDLE');
    if (latest) {
      fsm.resume();
      assert.equal(fsm.getSnapshot().deskPhase, 'DESK_ACTIVE');
      assert.equal(fsm.setDigitFirstLock(6).ok, false);
    }
    const { durationMs } = fsm.commitDigitStroke({ cell: 0, digit: 9 });
    assert.equal(durationMs === 0, reduced);
    console.log({ choice, os, reduced, durationMs, input: sn.inputStyle });
  });
}
