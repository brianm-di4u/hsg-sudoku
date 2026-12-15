import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/state.js';
import { findUnfinishedDraftSlot, resolveCoverPrimaryAction } from '../src/ui/broadsheet-ui.js';

const dateKey = '2026-12-12';
for (const kind of ['classic', 'vein', 'free', 'primer']) {
  const daily = ['classic', 'vein'].includes(kind);
  const start = g => daily ? g.openDaily({ mode: kind, tier: 'easy' })
    : kind === 'free' ? g.openFreeIssue({ mode: 'vein' }) : g.openIntroAlpha();
  const replace = g => daily ? g.openDaily({ mode: kind, tier: 'medium' })
    : kind === 'free' ? g.openIntroAlpha() : g.openFreeIssue({ mode: 'classic', tier: 'hard' });

  for (const work of ['preview', 'Undo', 'nudge', 'note']) test(kind + ' protection after ' + work, () => {
    let bytes, now = 50000;
    const storage = { getItem: () => bytes, setItem: (_, v) => { bytes = v; } };
    const open = () => createGameState({ storage, dateKey, nowFn: () => now });
    let game = open();
    start(game);
    const { grid, puzzleInstanceId: id, activeSlotIndex } = game.getState();
    const cell = grid.indexOf(0);
    if (work === 'Undo') {
      assert.ok(game.placeDigit(cell, 9).ok);
      now += 3400;
      assert.ok(game.undo().ok);
    } else if (work === 'nudge') assert.equal(game.requestHint().stage, 1);
    else if (work === 'note') {
      for (let n = 1; n <= 9; n++) if (game.toggleNote(cell, n).ok) break;
      assert.ok(game.getState().manualNotes[cell]);
    }
    game.leaveDesk();
    game = open();
    const saved = JSON.parse(bytes);
    if (work === 'preview') {
      assert.equal(findUnfinishedDraftSlot(game.getState()), null);
      assert.ok(replace(game).ok);
      assert.equal(game.getState().attemptFlags[id], undefined);
      return;
    }
    assert.equal(resolveCoverPrimaryAction(game.getState()).slotIndex, activeSlotIndex);
    for (const day of [12, 13]) {
      game.setDateKey('2026-12-' + day);
      const choice = replace(game);
      assert.ok(choice.needsConfirmation);
      assert.match(choice.confirmation.message, /history/i);
      game.cancelPendingAction();
      assert.deepEqual(JSON.parse(bytes).slots, saved.slots);
    }
    game.switchToSlot(activeSlotIndex);
    if (work === 'Undo') {
      assert.equal(game.getState().elapsedMs, 3400);
      assert.ok(game.redo().ok);
      assert.equal(game.getState().grid[cell], 9);
    }
    if (work === 'nudge') assert.equal(game.getState().nudgesUsed, 1);
    assert.ok(replace(game).needsConfirmation);
    assert.ok(game.confirmPendingAction().ok);
    const after = open().getState();
    assert.notEqual(after.puzzleInstanceId, id);
    assert.equal(after.attemptFlags[id].everRestarted, true);
    assert.equal(after.attemptFlags[id].everAssisted, work === 'nudge');
  });
}
