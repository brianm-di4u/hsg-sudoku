const key = 'hsg-sudoku:save:v1';
const easy = { mode: 'classic', tier: 'easy', dateKey: '2026-12-12' };
export const tests = ['hard', 'vein', 'later', 'same'].map(kind => ({
  name: 'Load Latest discards the active explanation for ' + kind,
  reducedMotion: true,
  async run(t) {
    const p = t.page;
    const press = s => t.viewport === 'mobile' ? p.tap(s) : p.click(s);
    await t.game('newGame', easy);
    await press('[data-ctrl=hint]');
    if ((await t.state()).pendingConfirmation) await press('#consult-actions button:first-child');
    t.equal((await t.state()).consultDock.stage, 1, 'accepted nudge before explaining');
    await press('#consult-actions button:first-child');
    const old = await p.locator('#consult-actions button:first-child').elementHandle();
    t.equal((await t.state()).consultDock.hint.placements[0].digit, 9, 'explaining nine');
    await t.shot('explain-' + kind);
    await t.game('act', 'openDrawer', 'pressroom');
    const b = await p.context().newPage();
    try {
      await b.goto(p.url());
      await b.waitForFunction(() => !!window.__game);
      await b.evaluate(({kind, easy}) => {
        const g = window.__game;
        if (kind === 'same') {
          g.act('openDesk');
          g.act('placeDigit', {cell:0,digit:9});
          g.act('placeDigit', {cell:1,digit:5});
        } else if (kind === 'later') g.newGame({...easy,dateKey:'2026-12-17'});
        else {
          g.newGame({...easy,tier:'hard'});
          if (kind === 'vein') g.newGame({...easy,mode:'vein'});
        }
        g.act('pause');
      }, {kind, easy});
    } finally { await b.close(); }
    await p.waitForFunction(k => window.__game.getState().saveStatus.tabConflict?.diskRevision === JSON.parse(localStorage.getItem(k)).revision, key);
    if (kind !== 'same') await t.shot('choice-' + kind);
    await press('#pressroom-wire-actions button:first-child');
    await t.game('act','closeDrawer');
    await old.evaluate(el => el.click());
    const loaded = await t.state();
    t.expect(!loaded.saveStatus.tabConflict && loaded.consultDock.kind === 'IDLE', 'resolved and hint removed');
    t.equal(loaded.grid[0], {hard:1,vein:2,later:8,same:9}[kind], 'new issue or user entry');
    t.equal((await t.game('act','applyHint')).ok, false, 'cannot apply the old deduction');
    const after = await t.state();
    for (const name of ['manualNotes','undoDepth','hintsUsed','nudgesUsed','grid','hintEliminatedMask']) t.equal(after[name],loaded[name],name);
    t.log(JSON.stringify([kind,loaded.deskPhase,loaded.grid.slice(0,2),loaded.undoDepth,loaded.hintsUsed,await p.evaluate(()=>document.activeElement.id)]));
    await t.shot('loaded-' + kind);
    // Install after pagehide's final save, immediately before hydration.
    if (kind === 'hard') await p.addInitScript(k => {
      const doc = JSON.parse(localStorage.getItem(k));
      doc.slots[0].grid[0] = 9;
      localStorage.setItem(k, JSON.stringify(doc));
      window.damagedClue = JSON.parse(localStorage.getItem(k)).slots[0].grid[0];
    }, key);
    await p.reload();
    await p.waitForFunction(() => !!window.__game);
    if (kind === 'hard') t.equal(await p.evaluate(() => window.damagedClue), 9, 'damaged clue reached hydration');
    await t.game('act','openDesk');
    const restored = await t.state();
    t.equal(restored.grid, loaded.grid, 'printed values survive reload or repair');
    await press('[data-ctrl=hint]');
    if ((await t.state()).pendingConfirmation) await press('#consult-actions button:first-child');
    t.equal((await t.state()).consultDock.stage, 1, 'accepted nudge before explaining');
    await press('#consult-actions button:first-child');
    t.equal((await t.state()).consultDock.stage, 2, 'fresh explanation');
  },
}));
