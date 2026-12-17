import { createGameState } from '../src/core/state.js';
import { SAVE_KEY, CORRUPTED_SAVE_BANNER } from '../src/core/save.js';
import { solveMvr } from '../src/core/transforms.js';

function edition() {
  let bytes;
  const game = createGameState({
    storage: { setItem: (_, value) => { bytes = value; }, getItem: () => bytes },
    dateKey: '2026-12-12', nowFn: () => Date.UTC(2026, 11, 12, 12), tabId: 'fixture',
  });
  game.openDaily({ mode: 'vein', tier: 'easy' });
  const { grid } = game.getState(), solution = solveMvr(grid, 'vein');
  grid.forEach((d, i) => { if (!d) game.placeDigit(i, solution[i]); });
  game.openDaily({ mode: 'classic', tier: 'easy' });
  game.placeDigit(0, 9);
  return JSON.parse(bytes);
}

export const tests = Object.entries({
  missing: slot => delete slot.grid,
  altered: slot => slot.grid[4] = 7,
  nullUndo: slot => slot.undoStack.push(null),
  clueUndo: slot => slot.undoStack.push({ k: 'd', c: 4, p: 7, n: 1 }),
  rewind: slot => slot.lastCleanBoardSnapshot.g = '7'.repeat(81),
  newer: (_, doc) => doc.schemaVersion++,
}).map(([kind, corrupt]) => ({
  name: 'Reload protected drafts with ' + kind,
  reducedMotion: true,
  async run(t) {
    const doc = edition();
    corrupt(doc.slots[0], doc);
    const bytes = JSON.stringify(doc);
    const read = () => t.page.evaluate(key => localStorage.getItem(key), SAVE_KEY);
    await t.page.addInitScript(([key, value]) => localStorage.setItem(key, value), [SAVE_KEY, bytes]);
    await t.page.reload();
    await t.page.waitForFunction(() => !!window.__game);
    const st = await t.state();
    t.equal(await read(), bytes, 'no write at boot');
    t.log('before ' + bytes);
    await t.shot('reload-' + kind);
    t.expect(await t.page.isVisible('#cover-wire-text'), 'notice visible on Cover');
    const notice = await t.page.textContent('#cover-wire-text');
    if (kind === 'newer') {
      t.expect(st.saveReadOnly && notice.includes('read-only'), 'newer version protected');
      await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: '2026-12-12' });
      await t.game('act', 'placeDigit', { cell: 0, digit: 9 });
      t.equal(await read(), bytes, 'newer bytes untouched');
    } else {
      t.equal(notice, CORRUPTED_SAVE_BANNER, 'reader sees repair explanation');
      t.expect(st.saveStatus.repaired && !st.cleanInkEligible && !st.solved, 'no compromised result');
      t.equal(st.grid[4], 1, 'fixed clue restored');
      t.equal(st.unlockedClippings, [1], 'article retained');
      await t.game('act', 'openDesk');
      for (const action of ['undo', 'redo', 'rewindToLastClean']) {
        await t.game('act', action);
        const current = await t.state();
        t.equal(current.grid[4], 1, action + ' respects print');
        t.expect(!current.solved, 'draft stays playable');
      }
      await t.game('act', 'pause');
      const after = JSON.parse(await read());
      t.equal(after.slots[1], doc.slots[1], 'other issue intact');
      t.equal(after.clippings, doc.clippings, 'article identity preserved');
      t.equal(after.slots[0].grid[4], 1, 'correct clue on disk');
    }
    t.log('after ' + await read());
  },
}));
