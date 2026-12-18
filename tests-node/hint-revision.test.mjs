import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/state.js';
import { applyHintStep } from '../src/core/human-solver.js';
import { SAVE_KEY } from '../src/core/save.js';

const dateKey = '2026-12-12';
function fixture() {
  let value;
  const storage = { getItem: () => value, setItem: (_, v) => { value = v; } };
  const open = tabId => createGameState({ storage, tabId, dateKey, nowFn: () => 20000 });
  return { open, storage };
}
function explain(game) {
  assert.equal(game.requestHint().stage, 1);
  return game.advanceHintToExplain().hint;
}
test('reject the entire placement if an occupied cell or printed clue is among its targets', () => {
  for (const [grid, givens] of [[[0, 3], [0, 0]], [[0, 0], [0, 1]]]) {
    const original = grid.slice();
    const hint = { kind: 'placement', placements: [{ cell: 0, digit: 1 }, { cell: 1, digit: 5 }] };
    assert.equal(applyHintStep({ grid, givens, hint }).applied, false);
    assert.deepEqual(grid, original);
  }
});

test('a changed candidate expires the old explanation even when the original target is empty', () => {
  const g = fixture().open('a');
  const { slot } = g.openDaily({ tier: 'easy' });
  explain(g);
  slot.manualNotes[1] = 16;
  const previous = g.getState();
  assert.equal(g.applyActiveHint().ok, false);
  assert.equal(g.getState().consultDock.kind, 'IDLE');
  assert.deepEqual(g.getState().grid, previous.grid);
  assert.equal(g.getState().hintsUsed, previous.hintsUsed);
});

test('restore immutable clues on hydration and on each imported undo / redo frame', () => {
  const { storage, open } = fixture();
  const g = open('a');
  g.openFreeIssue();
  g.placeDigit(g.getState().grid.indexOf(0), 5);
  g.openDaily({ tier: 'hard' });
  assert.equal(g.getState().givens[0], 1);
  g.placeDigit(1, 2);
  const doc = JSON.parse(storage.getItem());
  const slot = doc.slots[0];
  slot.grid[0] = 9;
  slot.undoStack.push({ k:'d', c:0, p:7, n:9 });
  doc.ledgers.classic.bestTimesMs.easy = 75750;
  storage.setItem(SAVE_KEY, JSON.stringify(doc));
  const b = open('b');
  const check = state => {
    state.givens.forEach((d,i) => { if (d) assert.equal(state.grid[i], d); });
    assert.equal(state.grid[1], 2);
    assert.equal(state.ledgers.classic.bestTimesMs.easy, 75750);
  };
  check(b.getState());
  b.undo(); check(b.getState());
  b.redo(); check(b.getState());
  const idx = b.getState().grid.indexOf(0);
  b.placeDigit(idx, 4); b.undo(); check(open('c').getState());
  assert.deepEqual(JSON.parse(storage.getItem()).slots[2], doc.slots[2]);
});

for (const kind of ['hard', 'vein', 'later', 'same', 'elimination']) test('Load Latest invalidates ' + kind + ' explanation', () => {
  const { storage, open } = fixture();
  const a = open('a');
  const elimination = kind === 'elimination';
  a.openDaily(elimination ? { tier:'expert', mode:'vein' } : {tier:'easy'});
  if (elimination) for (let step = 1; step < 36; step++) {
    explain(a);
    assert.ok(a.applyActiveHint().ok);
  }
  const hint = explain(a);
  if (elimination) {
    console.log(hint.eliminations);
    assert.equal(hint.eliminations[0].cell, 55);
    assert.equal(hint.eliminations[0].mask, 16);
    const normal = fixture();
    normal.storage.setItem(SAVE_KEY, storage.getItem());
    const copy = normal.open('copy');
    explain(copy);
    assert.ok(copy.applyActiveHint().ok);
    assert.equal(copy.getState().hintEliminatedMask[55] & 16, 16);
  } else assert.equal(hint.placements[0].cell, 0);
  a.setDrawerAutoPaused(true);
  const b = open('b');
  if (kind === 'hard' || kind === 'vein') {
    b.openDaily({ tier: 'hard', confirmed: true });
    if (kind === 'vein') b.openDaily({mode:'vein',tier:'easy'});
  } else if (kind === 'later') b.openDaily({tier:'easy',dateKey:'2026-12-17',confirmed:true});
  else if (elimination) b.undo();
  else { b.placeDigit(0, 9); b.placeDigit(1, 5); }
  a.handleStorageEvent({ key: SAVE_KEY, newValue: storage.getItem() });
  assert.equal(a.resolveTabConflict('load_latest').adopted, true);
  a.setDrawerAutoPaused(false);
  const loaded = a.getState();
  assert.equal(loaded.consultDock.kind, 'IDLE');
  assert.equal(loaded.pendingConfirmation, null);
  assert.equal(a.applyActiveHint().ok, false);
  assert.equal(a.advanceHintToExplain().ok, false);
  assert.deepEqual(a.getState(), loaded);
  if (!elimination) {
    assert.equal(loaded.grid[0], {hard:1, vein:2, later:8, same:9}[kind]);
    explain(a);
    assert.ok(a.applyActiveHint().ok);
    assert.ok(a.undo().ok);
    assert.deepEqual(a.getState().grid, loaded.grid);
  }
});
