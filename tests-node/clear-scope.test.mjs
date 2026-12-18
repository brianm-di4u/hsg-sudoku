import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/state.js';
import { createEmptySave } from '../src/core/save.js';

const dateKey = '2026-12-12';
for (const newer of [false, true]) test('refuse erase and preserve history, newer=' + newer, () => {
  const doc = createEmptySave('seed', 1000);
  doc.clippings.unlocked.push(1);
  let bytes = JSON.stringify(doc), calls = 0;
  const storage = { getItem: () => bytes, setItem: (_, text) => { bytes = text; },
    removeItem() { calls++; throw new Error('denied'); } };
  const open = () => createGameState({ storage, dateKey, nowFn: () => 2000 });
  const gs = open();
  gs.openDaily({ tier: 'easy' });
  gs.toggleNote(0, 9);
  gs.pause();
  gs.setDrawerAutoPaused(true);
  if (newer) bytes = JSON.stringify({ ...JSON.parse(bytes), schemaVersion: 99 });
  const original = bytes;
  const result = gs.clearAllData(), state = gs.getState();
  assert.deepEqual([result.ok, result.reason, calls], newer ? [false, 'forward_schema', 0] : [false, 'remove_failed', 1]);
  assert.deepEqual([state.paused, state.timerRunning, state.manualNotes[0], state.undoDepth, state.activeClipCount], [true, false, 256, 1, 1]);
  assert.equal(bytes, original);
  const restored = open();
  if (newer) assert.equal(restored.getState().saveStatus.readOnlyReason, 'forward_schema');
  else {
    const s = restored.getState();
    assert.deepEqual([s.manualNotes[0], s.undoDepth, s.activeClipCount], [256, 1, 1]);
    restored.undo();
    assert.equal(restored.getState().manualNotes[0], 0);
  }
});
test('storage unavailable from boot explicitly identifies a session reset', () => {
  const gs = createGameState({ storage: null, dateKey });
  gs.openDaily({ tier: 'easy' });
  assert.equal(gs.getState().saveStatus.sessionOnly, true);
  assert.deepEqual(gs.clearAllData(), { ok: true, cleared: true, sessionOnly: true });
});
