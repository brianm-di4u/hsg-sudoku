const key = 'hsg-sudoku:save:v1';
const issue = { mode: 'classic', tier: 'easy', dateKey: '2026-12-12' };
const bytes = t => t.page.evaluate(k => localStorage.getItem(k), key);
const activate = (t, selector) => t.viewport === 'mobile' ? t.page.tap(selector) : t.page.press(selector, 'Enter');
const snapshot = async t => {
  const s = await t.state(), ui = await t.page.evaluate(() => ({
    focus: document.activeElement.id, error: document.getElementById('clear-error')?.innerText,
    live: document.getElementById('sr-assertive').textContent, calls: window.calls,
  }));
  const record = { ...ui, issue: s.puzzleInstanceId, paused: s.paused, elapsed: s.elapsedMs, timer: s.timerRunning,
    note: s.manualNotes[0], history: s.undoDepth, clips: s.activeClipCount };
  t.log(JSON.stringify(record));
  return record;
};
async function reload(t) {
  await t.page.reload();
  await t.page.waitForFunction(() => !!window.__game);
}
export const tests = ['denied', 'newer', 'writable', 'blocked'].map(kind => ({
  name: 'two clear decisions with storage ' + kind,
  reducedMotion: true,
  initScript: kind === 'blocked' ? () => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } });
  } : undefined,
  async run(t) {
    const blocked = kind === 'blocked', refused = ['denied', 'newer'].includes(kind);
    await t.game('newGame', issue);
    if (refused) {
      await t.game('act', 'pause');
      await t.page.evaluate(k => {
        const save = JSON.parse(localStorage.getItem(k));
        save.clippings.unlocked = [1];
        localStorage.setItem(k, JSON.stringify(save));
      }, key);
      await reload(t);
      await t.game('act', 'openDesk');
    }
    await t.game('act', 'toggleNote', { cell: 0, digit: 9 });
    await t.game('act', 'pause', { instant: true });
    await activate(t, '#pause-btn-pressroom');
    await t.page.evaluate(deny => {
      window.calls = 0;
      const remove = Storage.prototype.removeItem;
      Storage.prototype.removeItem = function (k) {
        window.calls++;
        if (deny) throw new DOMException('denied', 'SecurityError');
        remove.call(this, k);
      };
    }, kind === 'denied');
    const start = await snapshot(t), initial = !blocked && await bytes(t);
    t.equal(start.note, 256, 'marked issue');
    for (const cancel of [1, 2, 0]) {
      await activate(t, '#set-btn-clear-all');
      if (cancel !== 1) await activate(t, '[data-act=clearStep2]');
      const id = '#set-clear-step' + (cancel || 2);
      const message = await t.page.innerText(id);
      t.log(message);
      t.equal(/session/i.test(message), blocked, 'honest scope');
      t.expect(await t.page.$eval(id, el => el.querySelector('button') === document.activeElement), 'safe answer first');
      if (!cancel) break;
      await activate(t, id + ' button:first-child');
      t.expect((blocked || await bytes(t) === initial) && (await snapshot(t)).note === 256, 'cancel preserves data');
    }
    if (kind === 'newer') await t.page.evaluate(k => localStorage.setItem(k, JSON.stringify({ schemaVersion: 99, future: 1 })), key);
    const original = !blocked && await bytes(t);
    await t.shot(kind + '-question');
    await activate(t, '#set-clear-confirm');
    const after = await snapshot(t);
    await t.shot(kind + '-result');
    t.equal(after.calls, +(kind === 'denied' || kind === 'writable'), 'exact removal calls');
    if (refused) {
      t.expect(!!after.error && after.error === after.live && await t.page.isVisible('#clear-error'), 'visible and announced refusal');
      t.equal(after.focus, 'set-btn-clear-all', 'focus on safe opener');
      t.equal([after.paused, after.timer, after.elapsed, after.note, after.history, after.clips], [true, false, start.elapsed, 256, 1, 1], 'paused draft preserved');
      t.expect(await bytes(t) === original, 'disk unchanged');
      await t.page.keyboard.press('Escape');
      t.expect((await t.state()).paused, 'explicit pause retained after dismissal');
    } else {
      t.equal(after.focus, 'cover-primary-cta', 'focus on fresh cover');
      t.expect(!after.issue && (blocked || await bytes(t) === null), 'clear respected scope');
    }
    await reload(t);
    const restored = await snapshot(t);
    if (kind === 'denied') t.equal([restored.note, restored.history, restored.clips], [256, 1, 1], 'reopened draft');
    else if (kind === 'newer') t.expect(await bytes(t) === original, 'newer bytes preserved');
    else {
      t.expect(!restored.issue, 'empty on reload');
      await t.game('newGame', issue);
      t.expect((await t.game('act', 'toggleNote', { cell: 0, digit: 9 })).ok, 'can play again');
    }
  },
}));
