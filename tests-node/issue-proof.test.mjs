import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/state.js';
import { solveMvr } from '../src/core/transforms.js';
import { buildOfflineShareCard } from '../src/ui/broadsheet-ui.js';

for (const aid of ['nudge', 'check', 'rub']) test('Classic receipt survives Vein ' + aid + ', replay and reload', () => {
  const map = new Map(), dateKey = '2026-12-12';
  let now = Date.UTC(2026,11,12,12);
  const load = () => createGameState({ nowFn:()=>now, dateKey,
    storage:{ getItem:k=>map.get(k) ?? null, setItem:(k,v)=>map.set(k,v) } });
  let game = load();
  const state = () => game.getState();
  const finish = duration => {
    const { givens, mode } = state(), solution = solveMvr(givens,mode);
    for (const [i,v] of givens.entries()) if (!v) {
      assert.ok(game.placeDigit(i,solution[i]).ok);
      now += duration;
      duration = 0;
    }
    const s = state();
    assert.equal(s.solved,true);
    return { card:buildOfflineShareCard(s), receipt:s.lastCompletion };
  };
  game.openDaily({mode:'classic',tier:'easy'});
  const classic = finish(45000), earned = game.getEarnedTime();
  assert.equal(earned.elapsedMs,45000);
  assert.match(classic.card,/0:45 · Clean Ink\n(■ ■ ■\n){3}/);
  assert.equal(classic.receipt.newlyUnlockedClipping,1);
  game.openDaily({mode:'vein',tier:'easy'});
  if (aid === 'nudge') assert.equal(game.requestHint().stage,1);
  if (aid === 'check') game.setActiveSlotRule('autoCheck',true);
  if (aid === 'rub') {
    const cell = state().grid.indexOf(0);
    game.placeDigit(cell,1);
    game.eraseCell(cell);
  }
  const vein = finish(67000);
  assert.match(vein.card,aid==='check' ? /Auto-Check/ : aid==='rub' ? /◩/ : /Nudges: 1/);
  assert.equal(vein.receipt.newlyUnlockedClipping,2);
  const ledgers = structuredClone(state().ledgers);
  function visit(slot,expected,reloaded) {
    assert.ok(game.switchToSlot(slot).ok);
    const st = state();
    assert.equal(st.puzzleInstanceId,expected.receipt.puzzleInstanceId);
    assert.equal(buildOfflineShareCard(st),expected.card);
    assert.deepEqual(st.lastCompletion,expected.receipt);
    assert.equal(st.newlyUnlockedClippingId,expected.receipt.newlyUnlockedClipping);
    assert.equal(st.practiceReplay,expected.receipt.practiceReplay);
    assert.deepEqual(st.unlockedClippings,[1,2]);
    assert.deepEqual(st.ledgers,ledgers);
    assert.equal(game.getEarnedTime(),reloaded ? undefined : slot ? second : earned);
  }
  const second = game.getEarnedTime();
  visit(0,classic,false);
  visit(1,vein,false);
  game = load();
  visit(0,classic,true);
  visit(1,vein,true);
  game.restartIssue();
  assert.equal(state().lastCompletion,null);
  const replay = finish(12000);
  assert.match(replay.card,/Practice Replay/);
  assert.equal(replay.receipt.newlyUnlockedClipping,null);
  visit(0,classic,true);
  visit(1,replay,true);
  game = load();
  visit(0,classic,true);
  visit(1,replay,true);
});
