import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/state.js';

for (const full of [true, false]) test(full ? 'Quota exhaustion preserves both sheets' : 'Only disk history is trimmed at tier five', () => {
  let bytes, limit = Infinity;
  const storage = {
    getItem: () => bytes,
    setItem(_, value) {
      const { slots, activeSlotIndex } = JSON.parse(value);
      if (value.length > limit || (Number.isFinite(limit) && slots[activeSlotIndex].undoStack.length))
        throw Object.assign(new Error(), { name: 'QuotaExceededError' });
      bytes = value;
    },
  };
  const open = () => createGameState({ storage, dateKey: '2026-12-12', nowFn: () => 18000 });
  const g = open();
  g.openFreeIssue();
  const parked = g.getState().grid.indexOf(0);
  assert.ok(g.placeDigit(parked, 2).ok);
  g.openDaily({ tier: 'easy' });
  assert.ok(g.toggleNote(0, 9).ok);
  assert.ok(g.placeDigit(0, 9).ok);
  assert.ok(g.undo().ok);
  const before = bytes, note = g.getState().manualNotes[0];
  limit = full ? 0 : before.length;
  const result = g.persistNow();
  assert.equal(result.compactedTier, 5);
  assert.equal(result.saved, !full);
  assert.equal(g.getState().saveStatus.quotaExceeded, full);
  if (full) {
    assert.match(g.getState().saveStatus.bannerMessage, /full/i);
    assert.equal(bytes, before);
  } else {
    for (const slot of JSON.parse(bytes).slots.filter(Boolean))
      assert.deepEqual([slot.undoStack, slot.redoStack], [[], []]);
  }
  const s = g.getState();
  assert.deepEqual([s.undoDepth, s.redoDepth], [1, 1]);
  assert.equal(result.doc.slots[0].redoStack.length, 1);
  assert.ok(g.redo().ok);
  assert.equal(g.getState().grid[0], 9);
  assert.ok(g.undo().ok);
  assert.equal(g.getState().manualNotes[0], note);
  assert.ok(g.toggleNote(0, 9).ok);
  assert.ok(g.undo().ok);
  g.switchToSlot(2);
  assert.ok(g.undo().ok);
  assert.equal(g.getState().grid[parked], 0);
  assert.ok(g.redo().ok);
  assert.equal(g.getState().grid[parked], 2);
  g.switchToSlot(0);
  if (full) assert.equal(bytes, before);
  limit = Infinity;
  assert.equal(g.persistNow().compactedTier, 0);
  assert.equal(g.getState().saveStatus.quotaExceeded, false);
  const restored = open().getState();
  assert.deepEqual(restored.grid, s.grid);
  assert.equal(restored.manualNotes[0], note);
  assert.equal(restored.cleanInkEligible, true);
  assert.equal(restored.redoDepth, 1);
});
