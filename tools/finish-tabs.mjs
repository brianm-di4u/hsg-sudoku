// Run prepare before queuing browser, using a private fixture directory.
// Run browser in one functional reservation. Chromium requests are intercepted.
import { createGameState } from '../src/core/state.js';
import { solveMvr } from '../src/core/transforms.js';
import { SAVE_KEY } from '../src/core/save.js';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const [, , operation, dir] = process.argv;
const file = name => join(dir, name);
const issue = '2026-12-12', key = issue + '|easy';
const start = new Date(2026, 11, 12, 23, 59, 40).valueOf();
function prepare() {
  mkdirSync(dir);
  let raw;
  const storage = { getItem: () => raw, setItem: (_, v) => { raw = v; } };
  const game = createGameState({ storage, dateKey: issue, nowFn: () => start });
  game.setPrefs({ motionPref: 'reduced', sfxEnabled: false });
  const moves = [];
  for (const [i, mode] of ['classic', 'vein', 'classic'].entries()) {
    if (i === 2) game.openFreeIssue({ mode, tier: 'easy' });
    else game.openDaily({ mode, tier: 'easy' });
    const { grid } = game.getState(), solution = solveMvr(grid, mode);
    const cells = grid.flatMap((v, j) => v ? [] : [j]);
    const cell = cells.pop();
    moves.push({ cell, digit: solution[cell] });
    for (const j of cells) game.placeDigit(j, solution[j]);
  }
  writeFileSync(file('inputs.json'), JSON.stringify({ doc: JSON.parse(raw), moves }));
}
const host = `<script>
window.outbox=[];
addEventListener('message', e => {
 if(e.origin!==location.origin||e.data.channel!=='hsg-scores-v1')return;
 outbox.push(e.data);
 if(e.data.type==='hello')e.source.postMessage({channel:e.data.channel,type:'ready',game:'sudoku'},location.origin);
});
</script>`;
const origin = 'https://sudoku.test';
const final = frame => frame.waitForFunction(() => __game.getState().lastCompletion && __game.getState().screen === 'solved');
const control = (f, cmd, opt) => f.evaluate(([c, o]) => { __game.act(c, o); }, [cmd, opt]);
function inspect() {
  const st = __game.getState();
  const text = id => document.getElementById(id)?.textContent;
  return { id: st.puzzleInstanceId, receipt: st.lastCompletion, practice: st.practiceReplay, seal: text('solved-ribbon-seal'),
    kicker: text('keepsake-clip-kicker'), title: text('keepsake-clip-title'), clock: text('solved-ribbon-time'),
    clips: st.unlockedClippings, outbox: parent.outbox.slice(), held: held.length,
    share: Array.from(document.querySelectorAll('button')).some(b => b.textContent === 'Share Score' && !b.hidden) };
}
async function run(browser, [aIndex, bIndex, aTime, bTime, delivery, prior]) {
  const { doc, moves } = JSON.parse(readFileSync(file('inputs.json')));
  const context = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block' });
  const errors = [];
  context.on('page', p => p.on('pageerror', e => errors.push(String(e))));
  context.setDefaultTimeout(5000);
  try {
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) { errors.push(url.href); return route.abort(); }
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: host });
      if (url.pathname === '/index.html') return route.fulfill({ path: 'index.html' });
      if (url.pathname.startsWith('/assets/')) return route.fulfill({ path: '.' + url.pathname });
      return route.abort();
    });
    await context.addInitScript(({ start, key }) => {
      window.testNow = start;
      Date.now = () => testNow;
      window.held = [];
      addEventListener('storage', e => {
        if (e.isTrusted && e.key === key) { e.stopImmediatePropagation(); held.push({ key, newValue: e.newValue }); }
      }, true);
    }, { start, key: SAVE_KEY });
    if (prior) {
      doc.clippings.unlocked = [1];
      doc.ledgers.classic.totalSolves = 1;
      doc.ledgers.classic.cleanInkSolves = 1;
      doc.ledgers.classic.bestTimesMs.easy = prior;
    }
    async function mount(i, reload = false) {
      const page = await context.newPage();
      await page.goto(origin);
      await page.evaluate(({ key, save, i }) => {
        const d = save || JSON.parse(localStorage.getItem(key));
        d.activeSlotIndex = i;
        localStorage.setItem(key, JSON.stringify(d));
        const f = document.createElement('iframe');
        f.width = 1100; f.height = 720; f.src = '/index.html';
        document.body.appendChild(f);
      }, { key: SAVE_KEY, save: reload ? null : doc, i });
      const f = page.frames()[1];
      await f.waitForFunction(() => !!window.__game);
      await control(f, 'openDesk');
      if (!reload) await control(f, 'selectCell', { cell: moves[i].cell, toggleDeselect: false });
      return f;
    }
    const a = await mount(aIndex), b = await mount(bIndex);
    const race = delivery === 'race', same = aIndex === bIndex;
    if (race) {
      await a.page().evaluate(() => new Promise(resolve => navigator.locks.request('hsg-sudoku:finish',
        () => new Promise(release => { window.release = release; resolve(); }))));
    } else await control(b, 'pause', { instant: true });
    const enter = async (f, i, ms) => {
      await f.evaluate(([n, cell]) => {
        window.testNow += n;
        document.querySelectorAll('[role=gridcell]')[cell].focus();
      }, [ms, moves[i].cell]);
      assert.equal(await f.evaluate(() => __game.getState().selectedCell), moves[i].cell);
      await f.page().keyboard.press('Digit' + moves[i].digit);
      assert.ok(await f.evaluate(() => __game.getState().solved), 'trusted key committed');
    };
    if (race) {
      await Promise.all([enter(a, aIndex, aTime), enter(b, bIndex, bTime)]);
      await a.waitForFunction(async () => (await navigator.locks.query()).pending.filter(l => l.name === 'hsg-sudoku:finish').length === 2);
      assert.equal(await a.evaluate(() => __game.getState().lastCompletion), null);
      await a.page().evaluate(() => release());
    } else {
      await enter(a, aIndex, aTime);
      await final(a);
      if (delivery === 'before') {
        await b.waitForFunction(() => held.some(e => JSON.parse(e.newValue).ledgers.classic.dailyFirstFinishLock['2026-12-12|easy']));
        await b.evaluate(() => held.splice(0).forEach(e => dispatchEvent(new StorageEvent('storage', e))));
      }
      await b.evaluate(() => { window.testNow += 30000; });
      await control(b, 'resume');
      await enter(b, bIndex, bTime);
    }
    await Promise.all([final(a), final(b)]);
    const results = await Promise.all([a.evaluate(inspect), b.evaluate(inspect)]);
    const disk = async () => a.evaluate(key => JSON.parse(localStorage.getItem(key)), SAVE_KEY);
    const saved = await disk(), ledger = saved.ledgers.classic;
    for (const f of [a, b]) await f.evaluate(() => held.splice(0).reverse().forEach(e => dispatchEvent(new StorageEvent('storage', e))));
    const after = await Promise.all([a.evaluate(inspect), b.evaluate(inspect)]);
    const reloads = [];
    for (const i of [aIndex, bIndex]) reloads.push(await (await mount(i, true)).evaluate(inspect));
    const other = await mount(1, true);
    await control(other, 'selectCell', { cell: moves[1].cell, toggleDeselect: false });
    await enter(other, 1, 7000);
    await final(other);
    const later = await disk();
    const summary = { aIndex, bIndex, aTime, bTime, delivery, prior, results, after, reloads,
      revision: saved.revision, ledger, clippings: saved.clippings, slots: saved.slots.map(s => [s.puzzleInstanceId, s.solved, s.elapsedMs, s.newlyUnlockedClippingId]),
      independent: later.ledgers.vein, errors };
    writeFileSync(file([aIndex,bIndex,aTime,bTime,delivery].join('-') + '.json'), JSON.stringify(summary, null, 2));
    assert.deepEqual(errors, []);
    const wins = results.filter(r => !r.practice);
    assert.equal(wins.length, same ? 1 : 2);
    assert.deepEqual(results.map(r => r.receipt.elapsedMs), [aTime, bTime]);
    assert.deepEqual(after.map(r => r.receipt), results.map(r => r.receipt));
    assert.ok(results.every(r => r.receipt.dateKey === (r.id.startsWith('free:') ? null : issue)));
    assert.ok(results.every(r => !r.outbox.some(m => m.type === 'share')));
    for (const r of results) {
      if (r.practice) assert.ok(!r.share && !r.receipt.newlyUnlockedClippingId && /Practice Replay/.test(r.seal) && /PRACTICE REPLAY/.test(r.kicker));
      else assert.ok(r.receipt.newlyUnlockedClippingId && /Clean Ink/.test(r.seal) && /NEW PRESS CLIPPING/.test(r.kicker));
    }
    for (const r of reloads) {
      const win = wins.find(w => w.id === r.id);
      assert.deepEqual([r.seal, r.title, r.clock], [win.seal, win.title, win.clock]);
    }
    assert.equal(ledger.totalSolves, wins.length + Number(!!prior));
    assert.equal(ledger.cleanInkSolves, ledger.totalSolves);
    assert.equal(ledger.bestTimesMs.easy, Math.min(prior || Infinity, ...wins.map(w => w.receipt.elapsedMs)));
    assert.equal(ledger.dailyFirstFinishLock[key].elapsedMs, wins.find(w => w.receipt.dateKey).receipt.elapsedMs);
    assert.deepEqual(Object.keys(ledger.dailyCompleted), [issue]);
    assert.equal(saved.clippings.unlocked.length, ledger.totalSolves);
    assert.equal(new Set(saved.clippings.claimedInstanceIds).size, wins.length);
    assert.equal(later.ledgers.vein.totalSolves, 1);
    assert.equal(later.ledgers.vein.dailyFirstFinishLock[key].elapsedMs, 7000);
    assert.equal(later.clippings.unlocked.length, ledger.totalSolves + 1);
    console.log('PASS', aIndex, bIndex, aTime, bTime, delivery, prior);
  } catch (error) {
    console.error({ aIndex, bIndex, aTime, bTime, delivery, errors });
    for (const p of context.pages()) for (const f of p.frames().slice(1)) {
      console.error(await f.evaluate(() => {
        const s = window.__game?.getState();
        return [s?.screen, s?.deskPhase, s?.selectedCell, s?.grid.indexOf(0), s?.puzzleInstanceId, s?.lastCompletion];
      }).catch(String));
    }
    throw error;
  } finally {
    await context.close();
  }
}
if (operation === 'prepare') prepare();
else {
  assert.equal(operation, 'browser');
  assert.equal(process.env.HSG_TEST_QUEUE_HELD, '1');
  const { chromium } = await import('../shared/test-harness/node_modules/playwright/index.mjs');
  const browser = await chromium.launch({ args: ['--disable-gpu'] });
  try {
    for (const scenario of [
      [0,0,19000,11000,'held'], [0,0,11000,19000,'held'], [0,0,6000,4000,'before',3000],
      [0,0,4000,6000,'held'], [0,0,6000,4000,'race'], [0,2,6000,4000,'held'],
      [2,0,4000,6000,'held',5000], [0,2,4000,6000,'race'],
    ]) await run(browser, scenario);
  } finally { await browser.close(); }
}
