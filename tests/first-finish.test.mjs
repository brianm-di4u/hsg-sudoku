import { solveMvr } from '../src/core/transforms.js';

async function almost(page, issueId) {
  const { grid } = await page.evaluate(issueId => window.__game.newGame({
    free: true, issueId, tier: 'easy', mode: 'classic',
  }), issueId);
  const solution = solveMvr(grid, 'classic');
  const moves = grid.flatMap((v, cell) => v ? [] : [{ cell, digit: solution[cell] }]);
  const final = moves.pop();
  await page.evaluate(moves => {
    for (const move of moves) window.__game.act('placeDigit', move);
  }, moves);
  return final;
}

async function complete(page, move) {
  await page.evaluate(move => {
    window.pressTime += 4000;
    window.__game.act('placeDigit', move);
  }, move);
  await page.waitForFunction(() => !!window.__game.getState().lastCompletion);
  await page.waitForFunction(() => !document.querySelector('#keepsake-tray').hidden);
  return page.evaluate(() => window.__game.getState().lastCompletion);
}

export const tests = [{
  name: 'Two different Free finishes retain independent credit, reader destinations and duplicate replay proof',
  reducedMotion: true,
  initScript: () => {
    window.pressTime = new Date(2026, 11, 12, 10).valueOf();
    Date.now = () => window.pressTime;
    window.addEventListener('storage', e => e.stopImmediatePropagation(), true);
  },
  async run(t) {
    const a = t.page, move = await almost(a, 41);
    const fork = async () => {
      const p = await a.context().newPage();
      await p.goto(a.url());
      await p.waitForFunction(() => !!window.__game);
      await p.evaluate(() => window.__game.act('openDesk'));
      return p;
    };
    const b = await fork(), c = await fork();
    try {
      const next = await almost(b, 42);
      const first = await complete(b, next);
      const distinct = await complete(a, move);
      const replay = await complete(c, move);
      const save = await a.evaluate(() => JSON.parse(localStorage.getItem('hsg-sudoku:save:v1')));
      t.log(JSON.stringify({ first, distinct, replay, clippings: save.clippings, ledger: save.ledgers.classic }));
      t.equal([first.newlyUnlockedClippingId, distinct.newlyUnlockedClippingId, replay.newlyUnlockedClippingId],
        [1, 8, null], 'two grants then no grant');
      t.equal(save.ledgers.classic.totalSolves, 2, 'two first credits');
      t.equal([first.elapsedMs, distinct.elapsedMs, replay.elapsedMs], [4000, 4000, 4000], 'every input used the controlled clock');
      t.equal(save.slots[2].puzzleInstanceId, first.puzzleInstanceId, 'conflicting Free slot left to its owner');
      t.equal(replay.practiceReplay, true, 'second 41 is practice');
      t.expect((await c.textContent('#keepsake-clip-title')).includes('Practice Replay'), 'no third clipping');
      await t.shot('distinct-free-result');
      for (const p of [b, a]) {
        const headline = await p.textContent('#keepsake-clip-title');
        await p.click('#keepsake-clipping-btn');
        t.equal(await p.textContent('#scrapbook-reader .clip-reader-title'), headline, 'reader opens the earned article');
      }
      await t.shot('distinct-free-reader');
      await c.click('#keepsake-share-btn');
      t.expect((await c.inputValue('#keepsake-share-text')).includes('Practice Replay'), 'private card keeps the practice label');
    } finally { await c.close(); await b.close(); }
  },
}];
