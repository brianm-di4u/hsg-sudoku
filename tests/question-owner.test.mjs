const daily = { mode: 'classic', tier: 'easy', dateKey: '2026-12-12' };
const bytes = t => t.page.evaluate(() => localStorage.getItem('hsg-sudoku:save:v1'));
const press = (t, sel) => t.viewport === 'mobile' ? t.page.tap(sel) : t.page.click(sel);
async function inspect(t, id) {
  const data = await t.page.evaluate(id => {
    const s = window.__game.getState(), slip = document.getElementById(id);
    return { question: slip.hidden ? null : slip.innerText, focus: document.activeElement.id || document.activeElement.innerText,
      safe: document.activeElement === slip.querySelector('button'), issue: s.puzzleInstanceId,
      slots: s.slots.map(slot => slot?.label), restarted: s.restarted, removals: window.removals };
  }, id);
  t.log(JSON.stringify(data));
  return data;
}
async function start(t) {
  await t.game('newGame', { ...daily, mode: 'vein' });
  await t.game('newGame', daily);
  await t.game('act', 'toggleNote', { cell: 0, digit: 9 });
  await t.game('act', 'pause', { instant: true });
}
export const tests = [{
  name: 'Pause owns Restart through Resume, keyboard and a switch to another issue',
  reducedMotion: true,
  async run(t) {
    await start(t);
    const id = 'pause-restart-confirm';
    for (const key of [false, true]) {
      await press(t, '#pause-btn-restart');
      t.expect((await inspect(t, id)).safe, 'Keep focused');
      if (!key) await t.shot('restart-before');
      if (key) await t.page.keyboard.press('p'); else await press(t, '#btn-resume');
      await t.game('act', 'pause', { instant: true });
      t.equal((await inspect(t, id)).question, null, 'Resume retires Restart');
      await t.page.evaluate(() => document.querySelector('#pause-restart-go').click());
      t.equal((await t.state()).manualNotes[0], 256, 'stale activation ignored');
    }
    await press(t, '#pause-btn-restart');
    await press(t, '#pause-btn-editions');
    await press(t, '.slot-btn:nth-child(2)');
    t.equal((await t.state()).mode, 'vein', 'switched issue');
    await t.game('act', 'pause', { instant: true });
    await t.page.keyboard.press('Escape');
    t.expect(!(await t.state()).paused, 'Escape reaches the current curtain');
    await t.game('act', 'pause', { instant: true });
    await t.shot('restart-after');
    await press(t, '#pause-btn-restart');
    t.expect((await inspect(t, id)).question.includes('Vein'), 'fresh question names current issue');
    await press(t, '#pause-restart-go');
    t.expect((await t.state()).restarted, 'fresh activation works');
  },
}, {
  name: 'Settings questions never intercept dismissal from How to Play',
  reducedMotion: true,
  async run(t) {
    await start(t);
    await t.game('backGuard', { android: true });
    await t.page.evaluate(() => {
      window.removals = 0;
      Storage.prototype.removeItem = () => window.removals++;
    });
    for (const id of ['set-restart-confirm', 'set-clear-step1', 'set-clear-step2']) {
      await press(t, '#pause-btn-pressroom');
      const original = await bytes(t);
      await press(t, id.includes('restart') ? '#set-btn-restart' : '#set-btn-clear-all');
      if (id.endsWith('2')) await press(t, '[data-act=clearStep2]');
      t.expect((await inspect(t, id)).safe, 'safe choice first');
      if (id.endsWith('2')) await t.shot('before-how-to');
      await press(t, '#tab-colophon');
      await press(t, '#tab-settings');
      t.equal((await inspect(t, id)).question, null, 'no revival');
      await t.page.evaluate(id => document.querySelector('#' + id + ' button:last-child').click(), id);
      t.expect(await bytes(t) === original && !(await t.state()).restarted, 'no stale action');
      await press(t, '#tab-colophon');
      if (id.endsWith('2')) {
        await t.page.waitForFunction(() => window.__game.backGuard().armed);
        await t.page.evaluate(() => history.back());
        await t.page.waitForFunction(() => window.__game.backGuard().caught);
      } else await t.page.keyboard.press('Escape');
      t.expect(await t.page.isHidden('#drawer-pressroom'), 'dismissed current drawer');
      t.equal((await inspect(t, id)).removals, 0, 'no removal');
    }
    await t.shot('after-back');
  },
}];
