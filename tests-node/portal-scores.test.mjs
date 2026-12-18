import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { createGameState } from '../src/core/state.js';
import { SAVE_KEY } from '../src/core/save.js';
import { solveMvr } from '../src/core/transforms.js';
import { buildOfflineShareCard } from '../src/ui/broadsheet-ui.js';
import { bindPortalScores } from '../src/ui/portal-scores.js';

const header = { channel: 'hsg-scores-v1', game: 'sudoku' };
const ready = { ...header, type: 'ready' };
const closed = { ...header, type: 'closed' };
const dateKey = '2026-12-12';
const url = 'https://www.hsargames.com/g/sudoku/';

function storage() {
  const store = new Map();
  return { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k), store };
}

function play(save = storage()) {
  let now = Date.UTC(2026, 11, 12);
  const gs = createGameState({ nowFn: () => now, storage: save, dateKey });
  // Feed actual placements through state.js, using the bundled solver only as a test fixture.
  function finish(ms, afterFirst = () => {}) {
    const st = gs.getState();
    const key = solveMvr(st.givens, st.mode);
    const cells = st.grid.flatMap((v, i) => v ? [] : [i]);
    let move;
    for (const [i, c] of cells.entries()) {
      move = gs.placeDigit(c, key[c]);
      assert.ok(move.ok);
      if (!i) {
        now += ms;
        afterFirst(gs, n => { now += n; });
      }
    }
    assert.equal(gs.getState().solved, true);
    return move.completion;
  }
  return { gs, finish, save };
}

function fixture(get = () => null, path = url, parentMode = 'host') {
  const win = new EventTarget();
  const sent = [], focused = [], listeners = [];
  const host = { postMessage(data, target) {
    if (parentMode === 'throws') throw new Error('Unavailable');
    assert.equal(target, win.location.origin);
    sent.push(structuredClone(data));
  } };
  win.parent = parentMode === 'top' ? win : parentMode === 'missing' ? undefined : host;
  win.location = new URL(path);
  win.crypto = webcrypto;
  const nodes = new Map();
  function element(id) {
    if (!nodes.has(id)) {
      const label = id === 'keepsake-share-btn'
        ? { textContent:readFileSync(new URL('../src/index.html',import.meta.url),'utf8').match(/id="keepsake-share-btn"[^>]*aria-label="Copy Proof Card".*?<span>([^<]+)/)[1] }
        : {}, classes = new Set();
      nodes.set(id, {
        id, hidden: true, querySelector: () => label,
        setAttribute(k, v) { this[k] = v; },
        closest() { return this.hidden || this.inert; },
        parentElement: { classList: { add: k => classes.add(k), remove: k => classes.delete(k),
          toggle: (k, on) => on ? classes.add(k) : classes.delete(k) } },
      });
    }
    return nodes.get(id);
  }
  function listen(target, type, fn) {
    target.addEventListener(type, fn);
    listeners.push(() => target.removeEventListener(type, fn));
  }
  function message(data, props = {}) {
    win.dispatchEvent(Object.assign(new Event('message'), { data, origin: win.location.origin, source: win.parent, ...props }));
  }
  const actions = bindPortalScores(win, get, element, listen, node => focused.push(node.id));
  return { ...actions, win, message, sent, focused, listeners, high: element('cover-scores'),
    direct: element('cover-scores-link'), score: element('keepsake-score'), proof: element('keepsake-share-btn') };
}

test('portal accepts only a matching parent, has one listener and returns focus only after explicit opens', () => {
  const f = fixture();
  assert.deepEqual(f.sent, [{ ...header, type: 'hello' }]);
  assert.equal(f.listeners.length, 1);
  f.open();
  f.share();
  for (const junk of [null, 1, 'ready', [], {}, { ...ready, channel: 'v0' }, { ...ready, game: 'other' },
    { ...ready, type: 'share' }, { ...ready, type: ['ready'] }]) f.message(junk);
  f.message(ready, { origin: 'https://different.example' });
  f.message(ready, { source: {} });
  assert.ok(f.high.hidden && f.direct.hidden && f.score.hidden);
  f.message(ready);
  f.message(ready);
  f.sync();
  f.message(closed);
  assert.equal(f.listeners.length, 1);
  assert.equal(f.sent.length, 1);
  assert.equal(f.high.hidden, false);
  assert.ok(f.score.hidden && f.direct.hidden);
  f.high.inert = true;
  f.open();
  f.high.inert = false;
  f.open();
  assert.deepEqual(f.sent.slice(1), [{ ...header, type: 'open' }]);
  f.message(closed, { origin: 'null' });
  f.message(closed, { source: {} });
  assert.deepEqual(f.focused, []);
  f.message(closed);
  f.message(closed);
  assert.deepEqual(f.focused, ['cover-scores']);
  f.open();
  f.listeners[0]();
  f.message(closed);
  assert.equal(f.focused.length, 1);
});

test('no handshake or score buttons outside web frames, and a direct view-only link on the hosted game', () => {
  for (const [path, mode] of [['file:///G:/sudoku/index.html', 'host'], ['file:///index.html', 'top'],
    [url, 'missing'], ['https://www.hsargames.com/g/else/', 'top'], ['http://localhost/g/sudoku/', 'top'],
    ['https://www.hsargames.com.example/g/sudoku/', 'top'], [url, 'throws']]) {
    const f = fixture(undefined, path, mode);
    f.message(ready);
    f.open();
    f.share();
    assert.equal(f.sent.length, 0);
    assert.ok(f.high.hidden && f.direct.hidden && f.score.hidden);
  }
  for (const path of [url, url + 'index.html?art=0']) {
    const f = fixture(undefined, path, 'top');
    assert.equal(f.direct.hidden, false);
    assert.ok(f.high.hidden && f.score.hidden);
    assert.equal(f.listeners.length, 0);
    assert.equal(f.sent.length, 0);
  }
  const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
  assert.match(html, /<a id="cover-scores-link"[^>]*href="\/scores\/\?game=sudoku"[^>]*hidden>(?:<svg[^>]*><use href="#[^"]+"\/><\/svg>)?(?:<span>)?High Scores(?:<\/span>)?<\/a>/);
  assert.match(html, /<button id="keepsake-score"[^>]*data-act="shareScore"[^>]*hidden>(?:<svg[^>]*><use href="#[^"]+"\/><\/svg>)?(?:<span>)?Share Score(?:<\/span>)?<\/button>/);
  assert.match(html, /<button id="cover-scores"[^>]*data-act="openScores"[^>]*hidden>(?:<svg[^>]*><use href="#[^"]+"\/><\/svg>)?(?:<span>)?High Scores(?:<\/span>)?<\/button>/);
});

test('every timed board, mode, difficulty and earned seal matches the ledger with no automatic sharing', () => {
  const ids = new Set();
  for (const board of ['daily', 'free']) for (const mode of ['classic', 'vein']) {
    for (const tier of ['easy', 'medium', 'hard', 'expert']) for (const pureNewsprint of [false, true]) {
      const { gs, finish } = play();
      gs.setPrefs({ pureNewsprint });
      gs[board === 'daily' ? 'openDaily' : 'openFreeIssue']({ mode, tier });
      const f = fixture(gs.getEarnedTime);
      const comp = finish(71234);
      assert.ok(comp.cleanInk && !comp.practiceReplay);
      assert.equal(comp.pureNewsprint, pureNewsprint);
      const ledger = gs.getState().ledgers[mode];
      assert.equal(ledger.bestTimesMs[tier], 71234);
      if (board === 'daily') assert.equal(ledger.dailyCompleted[dateKey][tier].elapsedMs, 71234);
      f.share();
      assert.equal(f.score.hidden, true);
      f.message(ready);
      assert.equal(f.score.hidden, false);
      assert.equal(f.sent.length, 1);
      f.share();
      const runId = f.sent.at(-1).runId;
      assert.ok(runId && !ids.has(runId));
      ids.add(runId);
      const dimensions = { variant: mode, difficulty: tier, rules: pureNewsprint ? 'pure-newsprint' : 'standard' };
      if (board === 'daily') dimensions.date = dateKey;
      assert.deepEqual(f.sent.at(-1), { ...header, type: 'share', board, dimensions, value: 71234, runId });
      f.message(closed);
      assert.deepEqual(f.focused, ['keepsake-score']);
      f.sync();
      f.share();
      assert.deepEqual(f.sent[1], f.sent[2]);
    }
  }
  assert.equal(ids.size, 32);
});

test('original Daily date, live elapsed time and earned seal survive pauses, midnight and a mid-solve Pure toggle', () => {
  const { gs, finish } = play();
  gs.openDaily({ mode: 'vein', tier: 'hard' });
  const f = fixture(gs.getEarnedTime, 'http://localhost:4321/g/sudoku/');
  f.message(ready);
  const comp = finish(999, (s, advance) => {
    s.pause();
    advance(90000000);
    s.setDateKey('2026-12-13');
    s.resume();
    s.setActiveSlotRule('pureNewsprint', true);
    advance(1);
  });
  assert.equal(comp.elapsedMs, 1000);
  assert.equal(comp.pureNewsprint, false);
  f.sync();
  f.share();
  assert.equal(f.sent.at(-1).value, 1000);
  assert.deepEqual(f.sent.at(-1).dimensions, { variant: 'vein', difficulty: 'hard', rules: 'standard', date: dateKey });
});

test('never clamp or fabricate times, and never change local Best Time eligibility', () => {
  for (const ms of [0, 999, 1000, 86400000, 86400001]) {
    const { gs, finish } = play();
    gs.openFreeIssue();
    finish(ms);
    const f = fixture(gs.getEarnedTime);
    f.message(ready);
    f.share();
    const valid = ms === 1000 || ms === 86400000;
    assert.equal(f.score.hidden, !valid);
    assert.equal(f.sent.length, valid ? 2 : 1);
    if (valid) assert.equal(f.sent[1].value, ms);
    assert.equal(gs.getState().ledgers.classic.bestTimesMs.easy, ms || null);
  }
  for (const patch of [{ dateKey: '2026-02-30' }, { tier: 'unknown' }, { mode: 'other' },
    { elapsedMs: '1000' }, { elapsedMs: 1000.5 }, { elapsedMs: undefined }, { elapsedMs: NaN }, { pureNewsprint: 'yes' }]) {
    const f = fixture(() => ({ mode: 'classic', tier: 'easy', dateKey, elapsedMs: 1000, pureNewsprint: false, ...patch }));
    f.message(ready);
    f.share();
    assert.ok(f.score.hidden);
    assert.equal(f.sent.length, 1);
  }
});

test('assistance, restart, Relaxed, Primer, replay and the test solve hook never produce a score', () => {
  for (const how of ['proofread', 'auto', 'hint', 'restart', 'relaxed', 'switch', 'primer', 'replay', 'test']) {
    const { gs, finish } = play();
    const f = fixture(gs.getEarnedTime);
    f.message(ready);
    if (how === 'primer') gs.openIntroAlpha();
    else gs.openDaily({ mode: 'classic', tier: 'easy' });
    if (how === 'proofread') gs.proofreadBoard();
    if (how === 'auto') gs.setActiveSlotRule('autoCheck', true);
    if (how === 'hint') gs.requestHint();
    if (how === 'restart') gs.restartIssue();
    if (how === 'relaxed') gs.setActiveSlotRule('relaxed', true);
    if (how === 'replay') {
      finish(2000);
      gs.openDaily({ tier: 'medium' });
      gs.openDaily({ tier: 'easy', confirmed: true });
    }
    const comp = how === 'test' ? gs.solveActiveDirectlyForTest()
      : finish(3200, s => { if (how === 'switch') s.setActiveSlotRule('relaxed', true); });
    if (how === 'test') assert.ok(comp.cleanInk && comp.elapsedMs >= 1000);
    if (how === 'replay') assert.equal(comp.practiceReplay, true);
    if (how === 'relaxed' || how === 'switch') assert.equal(comp.elapsedMs, null);
    f.sync();
    f.share();
    assert.ok(f.score.hidden, how);
    assert.equal(f.sent.length, 1, how);
    assert.equal(f.proof['aria-label'], undefined);
    assert.ok(buildOfflineShareCard(gs.getState()).includes('Central Avenue Sudoku'));
  }
});

test('a slot change drops stale shares, preserves unique IDs, and never writes portal data to saves or Proof Cards', () => {
  const { gs, finish, save } = play();
  const f = fixture(gs.getEarnedTime);
  f.message(ready);
  gs.openDaily({ tier: 'easy' });
  finish(45678);
  const text = buildOfflineShareCard(gs.getState());
  const before = [...save.store.entries()];
  f.sync();
  assert.equal(f.proof.querySelector('span').textContent, 'Proof Card');
  f.share();
  f.message(closed);
  assert.deepEqual([...save.store.entries()], before);
  assert.equal(buildOfflineShareCard(gs.getState()), text);
  gs.openFreeIssue();
  f.share(); // challenge changed before the next UI refresh
  f.sync();
  assert.equal(f.sent.length, 2);
  assert.ok(f.score.hidden);
  assert.equal(f.proof.querySelector('span').textContent, 'Proof Card');
  finish(45678);
  f.sync();
  f.share();
  assert.equal(f.sent[2].board, 'free');
  assert.notEqual(f.sent[2].runId, f.sent[1].runId);
  gs.switchToSlot(0);
  f.sync();
  f.share();
  assert.deepEqual(f.sent[3], f.sent[1]);
  assert.ok(![...save.store.values()].some(v => v.includes('runId') || v.includes(f.sent[1].runId)));
  const restored = play(save).gs;
  restored.switchToSlot(0);
  assert.equal(restored.getState().ledgers.classic.bestTimesMs.easy, 45678);
  assert.equal(buildOfflineShareCard(restored.getState()), text);
  const stale = fixture(restored.getEarnedTime);
  stale.message(ready);
  stale.share();
  assert.equal(stale.sent.length, 1);
  assert.ok(stale.score.hidden);
  gs.restartIssue();
  gs.solveActiveDirectlyForTest();
  f.share();
  f.sync();
  assert.equal(f.sent.length, 4);
  assert.ok(f.score.hidden);
});

test('a local best is optional, and a resumed draft can earn a fresh finish even without randomUUID', () => {
  const { gs, finish, save } = play();
  gs.openFreeIssue();
  finish(3500);
  gs.openFreeIssue();
  const st = gs.getState(), c = st.grid.indexOf(0);
  gs.placeDigit(c, solveMvr(st.givens, st.mode)[c]);
  const resumed = play(save);
  resumed.gs.switchToSlot(2);
  const f = fixture(resumed.gs.getEarnedTime);
  f.win.crypto = { getRandomValues: bytes => webcrypto.getRandomValues(bytes) };
  const comp = resumed.finish(7000);
  f.message(ready);
  f.share();
  f.share();
  assert.equal(comp.elapsedMs, 7000);
  assert.equal(resumed.gs.getState().ledgers.classic.bestTimesMs.easy, 3500);
  assert.equal(f.sent[1].value, 7000);
  assert.match(f.sent[1].runId, /^[0-9a-f]{32}$/);
  assert.deepEqual(f.sent[1], f.sent[2]);
});

// Two independent game instances, one shared store. Hold notifications until the test dispatches them.
function almostDone(mode, save = storage()) {
  let now = Date.UTC(2026, 11, 12, 23, 59, 58);
  const make = tabId => createGameState({ nowFn: () => now, storage: save, dateKey, tabId });
  const a = make('A');
  a.setPrefs({ pureNewsprint: true });
  a.openDaily({ mode, tier: 'easy' });
  const { grid } = a.getState(), sol = solveMvr(grid, mode);
  const cells = grid.flatMap((v, i) => v ? [] : [i]), last = cells.pop();
  for (const cell of cells) {
    a.placeDigit(cell, sol[cell]);
    now += 10;
  }
  const b = make('B');
  b.enterDesk();
  const finish = (gs, delay = 3500) => {
    gs.setDateKey('2026-12-13');
    now += delay;
    return gs.placeDigit(last, sol[last]).completion;
  };
  const event = () => ({ key: SAVE_KEY, newValue: save.getItem(SAVE_KEY) });
  const disk = () => JSON.parse(event().newValue);
  return { a, b, make, save, finish, event, disk };
}

for (const mode of ['classic', 'vein']) {
  test(`${mode} Daily closes once across midnight, in either tab order, even for a faster stale attempt`, () => {
    for (const reverse of [false, true]) for (const how of ['timed', 'assisted', 'relaxed', 'assisted-repeat']) {
      const { a, b, finish, event, disk, make } = almostDone(mode);
      const [first, other] = reverse ? [b, a] : [a, b];
      other.setDrawerAutoPaused(true);
      if (how === 'assisted') first.proofreadBoard({ confirmed: true });
      if (how === 'relaxed') first.setActiveSlotRule('relaxed', true);
      const f = fixture(first.getEarnedTime);
      f.message(ready);
      const win = finish(first, 7000), update = event(), original = disk();
      const eligible = how === 'timed' || how === 'assisted-repeat';
      assert.equal(win.practiceReplay, false);
      assert.equal(win.newlyUnlockedClippingId, 1);
      assert.equal(win.dateKey, dateKey);
      assert.equal(win.elapsedMs === null, how === 'relaxed');
      const ledger = original.ledgers[mode];
      assert.equal(ledger.bestTimesMs.easy, eligible ? win.elapsedMs : null);
      assert.equal(ledger.cleanInkSolves, how === 'assisted' ? 0 : 1);
      assert.equal(ledger.pureNewsprintSolves, ledger.cleanInkSolves);
      const card = buildOfflineShareCard(first.getState());
      f.sync();
      assert.equal(f.sent.length, 1);
      f.share();
      assert.equal(f.sent.length, eligible ? 2 : 1);
      if (eligible) {
        assert.equal(f.sent[1].dimensions.date, dateKey);
        assert.equal(f.sent[1].dimensions.rules, 'pure-newsprint');
        assert.equal(f.sent[1].value, win.elapsedMs);
        assert.ok(f.sent[1].runId);
      }
      other.setDrawerAutoPaused(false);
      if (how === 'assisted-repeat') other.proofreadBoard({ confirmed: true });
      const replay = finish(other);
      if (eligible) assert.ok(replay.elapsedMs < win.elapsedMs);
      assert.equal(replay.practiceReplay, true);
      assert.equal(replay.newlyUnlockedClippingId, null);
      assert.equal(replay.newlyUnlockedClipping, null);
      assert.equal(other.getState().pendingConfirmation, null);
      assert.match(buildOfflineShareCard(other.getState()), /Practice Replay/);
      assert.ok(!other.getEarnedTime());
      const stale = fixture(other.getEarnedTime);
      stale.message(ready);
      stale.share();
      assert.equal(stale.sent.length, 1);
      first.handleStorageEvent(event());
      other.handleStorageEvent(update);
      assert.ok(!other.getEarnedTime());
      assert.deepEqual(disk().ledgers, original.ledgers);
      assert.deepEqual(disk().clippings, original.clippings);
      assert.equal(disk().ledgers[mode].totalSolves, 1);
      f.message(closed);
      f.sync();
      f.share();
      assert.equal(f.sent.length, eligible ? 3 : 1);
      if (eligible) assert.deepEqual(f.sent[1], f.sent[2]);
      assert.equal(buildOfflineShareCard(first.getState()), card);
      assert.ok(!event().newValue.includes('runId'));
      const cold = make('cold');
      cold.enterDesk();
      assert.ok(!cold.getEarnedTime());
      assert.deepEqual(cold.getState().ledgers[mode], ledger);
    }
  });

  test(`${mode} delayed Daily preserves other drafts and the first lock even without retained attempt flags`, () => {
    const { a, b, finish, disk, save } = almostDone(mode);
    finish(a);
    a.openFreeIssue({ mode, tier: 'medium' });
    a.placeDigit(a.getState().grid.indexOf(0), 2);
    a.openDaily({ mode, tier: 'hard', dateKey: '2026-12-13' });
    a.placeDigit(a.getState().grid.indexOf(0), 4);
    const latest = disk();
    latest.attemptFlags = {};
    latest.clippings.claimedInstanceIds = [];
    save.setItem(SAVE_KEY, JSON.stringify(latest));
    const replay = finish(b);
    assert.ok(replay.practiceReplay);
    assert.equal(replay.newlyUnlockedClippingId, null);
    assert.equal(b.getState().dateKey, dateKey);
    b.persistNow();
    assert.deepEqual(disk().slots, latest.slots);
    assert.deepEqual(disk().ledgers, latest.ledgers);
    assert.deepEqual(disk().clippings, latest.clippings);
  });

  test(`${mode} held assist, restart and duplicate tab IDs cannot bypass the Daily ledger`, () => {
    for (const action of ['assist', 'restart']) {
      const { a, b, finish, disk } = almostDone(mode);
      if (action === 'assist') b.proofreadBoard({ confirmed: true });
      else b.restartIssue();
      const first = finish(a);
      assert.ok(!first.practiceReplay && !first.cleanInk && !first.pureNewsprint);
      assert.equal(first.restarted, action === 'restart');
      assert.equal(disk().ledgers[mode].bestTimesMs.easy, null);
      assert.match(buildOfflineShareCard(a.getState()), action === 'restart' ? /Restarted/ : /Assisted/);
      assert.ok(!a.getEarnedTime());
      if (action === 'assist') {
        const replay = finish(b);
        assert.ok(replay.practiceReplay && !replay.newlyUnlockedClippingId && !b.getEarnedTime());
        assert.equal(disk().ledgers[mode].totalSolves, 1);
      }
    }
    const { a, finish, make, disk } = almostDone(mode);
    const duplicateId = make('A');
    duplicateId.enterDesk();
    finish(a);
    const before = disk(), replay = finish(duplicateId);
    assert.ok(replay.practiceReplay && !replay.newlyUnlockedClippingId && !duplicateId.getEarnedTime());
    assert.deepEqual(disk().ledgers, before.ledgers);
  });
}

test('a genuine Daily can finish during another save, but an earlier official lock withdraws the offer', () => {
  const { a, b, finish, disk } = almostDone('classic');
  b.openFreeIssue({ mode: 'vein', tier: 'hard' });
  const original = disk();
  const first = finish(a), live = a.getEarnedTime();
  assert.equal(live.dateKey, dateKey);
  assert.equal(live.elapsedMs, first.elapsedMs);
  assert.deepEqual(disk().slots[2], original.slots[2]);
  a.resolveTabConflict('keep_local');
  assert.equal(a.getEarnedTime(), live);
  const earlier = disk();
  earlier.tabId = 'external';
  earlier.revision++;
  earlier.ledgers.classic.dailyFirstFinishLock[dateKey + '|easy'].completedAt--;
  a.handleStorageEvent({ key: SAVE_KEY, newValue: JSON.stringify(earlier) });
  assert.ok(!a.getEarnedTime());
});

test('Daily rechecks the winning claim, keeps local play and withholds unverified scores under restricted storage', () => {
  for (const issue of ['normal', 'blocked', 'revoked', 'future', 'quota']) {
    const source = storage();
    let reads = 0, writes = 0, blocked = issue === 'blocked', full = false;
    const save = {
      getItem(k) {
        reads++;
        if (blocked) throw Object.assign(new Error('Denied'), { name: 'SecurityError' });
        return source.getItem(k);
      },
      setItem(k, v) {
        writes++;
        if (full) throw Object.assign(new Error('Full'), { name: 'QuotaExceededError' });
        source.setItem(k, v);
      },
    };
    const { a, finish, make } = almostDone('classic', save);
    const expected = blocked ? 0 : a.getState().moveCount + 2; // setPrefs and openDaily
    assert.equal(writes, expected);
    make('cold').enterDesk();
    assert.equal(writes, expected);
    if (issue === 'future') source.setItem(SAVE_KEY, JSON.stringify({ schemaVersion: 99, extra: true }));
    if (issue === 'revoked') blocked = true;
    if (issue === 'quota') full = true;
    const before = source.getItem(SAVE_KEY);
    reads = writes = 0;
    const result = finish(a), st = a.getState();
    assert.ok(result.cleanInk && !result.practiceReplay);
    assert.equal(st.ledgers.classic.totalSolves, 1);
    assert.equal(!!a.getEarnedTime(), issue === 'normal');
    assert.match(buildOfflineShareCard(st), /Pure Newsprint/);
    assert.equal(reads, issue === 'blocked' ? 0 : issue === 'normal' || full ? 2 : 1);
    assert.equal(writes, issue === 'normal' ? 1 : full ? 6 : 0);
    assert.equal(st.saveStatus.quotaExceeded, full);
    assert.equal(st.saveReadOnly, blocked || issue === 'future');
    if (issue !== 'normal') assert.equal(source.getItem(SAVE_KEY), before);
    if (full) {
      full = false;
      const live = a.getEarnedTime();
      assert.equal(a.persistNow().saved, true);
      assert.equal(a.getEarnedTime(), live);
    }
  }
});

test('mixed input survives Undo, slot changes, external adoption and reload without changing the private best', () => {
  const save = storage();
  let synthetic = false;
  const first = createGameState({ storage:save, tabId:'first', dateKey, testInput:()=>synthetic });
  first.openDaily({tier:'easy'});
  const other = createGameState({ storage:save, tabId:'second', dateKey });
  other.enterDesk();
  synthetic = true;
  first.placeDigit(0,9);
  synthetic = false;
  first.undo();
  first.openFreeIssue();
  first.switchToSlot(0);
  other.handleStorageEvent({key:SAVE_KEY,newValue:save.getItem(SAVE_KEY)});
  assert.ok(other.resolveTabConflict('load_latest').ok);
  const id = first.getState().puzzleInstanceId;
  assert.ok(other.getState().attemptFlags[id].testInput);
  other.persistNow();
  const {gs,finish}=play(save);
  gs.enterDesk();
  assert.equal(gs.getState().puzzleInstanceId,id);
  assert.equal(gs.getState().grid[0],0);
  const receipt = finish(4600);
  assert.ok(receipt.cleanInk && !receipt.practiceReplay);
  assert.equal(gs.getState().ledgers.classic.bestTimesMs.easy,receipt.elapsedMs);
  assert.ok(!gs.getEarnedTime());
  const f = fixture(gs.getEarnedTime);
  f.message(ready); f.share();
  assert.deepEqual(f.sent,[{...header,type:'hello'}]);
});

test('older drafts have no verified input history and stay private', () => {
  const {gs,save}=play();
  gs.openDaily({tier:'easy'});
  const old=JSON.parse(save.getItem(SAVE_KEY));
  delete old.slots[0].playerIssue;
  save.setItem(SAVE_KEY,JSON.stringify(old));
  const resumed=play(save);
  resumed.gs.enterDesk();
  assert.ok(resumed.finish(3000).cleanInk);
  assert.ok(!resumed.gs.getEarnedTime());
});

test('only a blank toggle with a free clash repair can still share after Redo', () => {
  for (const digit of [9,2,null]) {
    const {gs,finish}=play();
    gs.openDaily({tier:'easy'});
    if (digit) {gs.placeDigit(0,digit); gs.undo();}
    gs.setActiveSlotRule('autoCheck',true);
    if (digit) gs.redo();
    gs.setActiveSlotRule('autoCheck',false);
    if (!digit) gs.placeDigit(0,1);
    gs.undo();
    const result=finish(4567);
    const f=fixture(gs.getEarnedTime);
    f.message(ready);
    f.share();
    assert.equal(result.cleanInk,!digit);
    assert.equal(f.score.hidden,!!digit);
    assert.equal(f.sent.length,digit ? 1 : 2);
  }
});
