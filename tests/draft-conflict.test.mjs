// Queue real same-origin notices until both tabs have edited the same blank sheet.
function delayStorage() {
  const held = window.delayedNotices = [];
  window.addEventListener('storage', e => {
    if (!e.isTrusted || e.key !== 'hsg-sudoku:save:v1') return;
    e.stopImmediatePropagation();
    held.push({ key: e.key, oldValue: e.oldValue, newValue: e.newValue });
  }, true);
}

const act = (page, action, options) => page.evaluate(([cmd, opts]) => window.__game.act(cmd, opts), [action, options]);
const bytes = page => page.evaluate(() => localStorage.getItem('hsg-sudoku:save:v1'));
const marks = s => s.manualNotes.slice(0, 2);
async function release(page, revision) {
  await page.waitForFunction(rev => window.delayedNotices.some(n => JSON.parse(n.newValue)?.revision === rev), revision);
  return page.evaluate(() => window.delayedNotices.splice(0).reverse().map(n => {
    window.dispatchEvent(new StorageEvent('storage', n));
    return JSON.parse(n.newValue)?.revision;
  }));
}

function compare(choice, redo) {
  return {
    name: choice + ' keeps the selected ' + (redo ? 'Redo stack' : 'one-note draft') + ' across a two-tab reload',
    reducedMotion: true,
    initScript: delayStorage,
    async run(t) {
      const b = t.page;
      const issue = { mode: 'classic', tier: 'easy', dateKey: '2026-12-12' };
      await t.game('newGame', { ...issue, mode: 'vein' });
      await t.game('newGame', { ...issue, free: true, issueId: 7 });
      await t.game('newGame', issue);
      await act(b, 'pause');
      const start = JSON.parse(await bytes(b));
      const a = await b.context().newPage();
      await a.goto(b.url());
      await a.waitForFunction(() => !!window.__game);
      await act(a, 'openDesk');
      await act(b, 'resume');
      t.expect((await act(a, 'toggleNote', { cell: 0, digit: 9 })).ok, 'A pencils 9');
      if (redo) await act(a, 'undo');
      await act(a, 'pause');
      const original = await bytes(a), disk = JSON.parse(original);
      t.expect((await act(b, 'toggleNote', { cell: 1, digit: 5 })).ok, 'B pencils 5');
      if (redo) await act(b, 'undo');
      await act(b, 'pause');
      t.expect(await bytes(b) === original, 'no competing write before delivery');
      const delivered = await release(b, disk.revision);
      const state = await t.state();
      t.equal(state.saveStatus.tabConflict?.diskRevision, disk.revision, 'newest notice survives older arrivals');
      t.equal(marks(state), redo ? [0, 0] : [0, 16], 'local branch available');
      t.equal(marks(disk.slots[0]), redo ? [0, 0] : [256, 0], 'latest branch available');
      await act(b, 'openDrawer', 'pressroom');
      const buttons = b.locator('#pressroom-wire-actions button');
      const actions = await buttons.allTextContents();
      t.equal(actions, ['Load Latest', 'Keep Local'], 'both named choices before adoption');
      t.log(JSON.stringify({ delivered, actions, local: marks(state), remote: marks(disk.slots[0]), rev: [start.revision, disk.revision] }));
      if (!actions.includes(choice)) throw new Error('Missing draft decision');
      const stale = await buttons.first().elementHandle();
      await act(a, 'setPrefs', { theme: 'night_lamp' });
      const changed = await bytes(a);
      await release(b, JSON.parse(changed).revision);
      await stale.evaluate(el => el.click());
      t.expect(!!(await t.state()).saveStatus.tabConflict && await bytes(b) === changed, 'detached old controls cannot resolve the new choice');
      await a.close();
      if (!redo) await t.shot('draft-' + choice);
      let oldRestart;
      if (choice === 'Load Latest') {
        await b.click('#set-btn-restart');
        oldRestart = await b.locator('#set-restart-confirm [data-act=confirmRestart]').elementHandle();
      }
      const button = buttons.filter({ hasText: choice });
      if (t.viewport === 'mobile') await button.tap(); else await button.press('Enter');
      if (oldRestart) {
        const adopted = await bytes(b);
        await oldRestart.evaluate(el => el.click());
        t.expect(await bytes(b) === adopted && !(await t.state()).restarted, 'old Restart cannot touch adopted draft');
      }
      const chosen = await t.state();
      t.equal(chosen.saveStatus.tabConflict, null, 'resolved on explicit choice');
      t.equal(chosen.prefs.theme, choice === 'Load Latest' ? 'night_lamp' : 'daylight', 'only adoption replaces preferences');
      const saved = JSON.parse(await bytes(b));
      t.equal(saved.slots.slice(1), start.slots.slice(1), 'independent Daily Vein and Free remain unchanged');
      t.log(JSON.stringify({ choice, revision: saved.revision, notes: marks(saved.slots[0]), undo: saved.slots[0].undoStack, redo: saved.slots[0].redoStack }));
      await b.reload();
      await b.waitForFunction(() => !!window.__game);
      await act(b, 'openDesk');
      const after = await t.state(), result = choice === 'Load Latest' ? [256, 0] : [0, 16];
      t.equal([after.undoDepth, after.redoDepth], redo ? [0, 1] : [1, 0], 'selected history restored');
      t.equal(after.activeRules, start.slots[0].rules, 'rules survive reload');
      if (redo) await act(b, 'redo');
      t.equal(marks(await t.state()), result, 'matching note for the chosen action');
      await act(b, 'undo');
      t.equal(marks(await t.state()), [0, 0], 'Undo removes the matching note');
    },
  };
}

export const tests = ['Load Latest', 'Keep Local'].flatMap(choice => [compare(choice, false), compare(choice, true)]);
