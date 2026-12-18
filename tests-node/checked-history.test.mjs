import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/state.js';
import { solveMvr } from '../src/core/transforms.js';
import { buildOfflineShareCard } from '../src/ui/broadsheet-ui.js';

for (const digit of [9, 2, null]) test('December 12 Classic Easy, checked Redo or free repair: ' + digit, () => {
  const reads = [], map = new Map(), dateKey = '2026-12-12';
  let now = Date.UTC(2026, 11, 12, 12);
  const open = () => createGameState({
    nowFn: () => now, dateKey, onSolutionRead: reason => reads.push(reason),
    storage: { getItem: k => map.get(k) ?? null, setItem: (k,v) => map.set(k,v) },
  });
  let gs = open();
  const paid = !!digit;
  gs.openDaily({ mode:'classic', tier:'easy' });
  const start = gs.getState(), answer = solveMvr(start.givens, 'classic');
  assert.equal(answer[0],9);
  if (paid) { gs.placeDigit(0,digit); gs.undo(); }
  gs.setActiveSlotRule('autoCheck',true);
  assert.equal(reads.includes('auto_check'),false);
  assert.ok(gs.getState().cleanInkEligible && !gs.getState().autoCheckUsed);
  if (paid) {
    gs.redo();
    const checked = gs.getState();
    console.log({digit,reads,charged:checked.autoCheckUsed,clean:checked.cleanInkEligible,box:checked.boxEvents[0],caret:checked.proofreadErrors[0]});
    assert.equal(reads.filter(x=>x==='auto_check').length,1);
    assert.equal(checked.proofreadErrors[0], Number(digit===2));
    assert.equal(checked.cleanInkEligible,false);
    assert.equal(checked.autoCheckUsed,true);
    assert.equal(checked.boxEvents[0],2);
    assert.equal(checked.pureNewsprintEligible,false);
    assert.equal(checked.attemptFlags[start.puzzleInstanceId].everAssisted,true);
  }
  gs.setActiveSlotRule('autoCheck',false);
  if (!paid) gs.placeDigit(0,start.givens.slice(0,9).find(Boolean));
  gs.undo();
  if (paid) gs.redo();
  gs = open();
  gs.enterDesk();
  assert.equal(gs.getState().cleanInkEligible,!paid);
  assert.equal(gs.getState().autoCheckUsed,paid);
  assert.equal(gs.getState().boxEvents[0],paid ? 2 : 0);
  for (let i=0;i<81;i++) if (gs.getState().grid[i]!==answer[i]) {
    now += 100;
    assert.ok(gs.placeDigit(i,answer[i]).ok);
  }
  for (const st of [gs.getState(),open().getState()]) {
    const card = buildOfflineShareCard(st);
    console.log(card);
    assert.ok(st.solved);
    assert.equal(st.cleanInkEligible,!paid);
    assert.equal(st.ledgers.classic.bestTimesMs.easy,paid ? null : st.elapsedMs);
    assert.match(card,paid ? /Assisted · Auto-Check/ : /Clean Ink/);
  }
});

test('a correct new comparison and a toggle on a populated sheet leave a permanent box record', () => {
  for (const first of [true,false]) {
    const gs = createGameState({storage:null,dateKey:'2026-12-12'});
    gs.openDaily({ mode:'classic',tier:'easy' });
    if (first) gs.setActiveSlotRule('autoCheck',true);
    gs.placeDigit(0,9);
    if (!first) gs.setActiveSlotRule('autoCheck',true);
    assert.equal(gs.getState().boxEvents[0],2);
    assert.equal(gs.getState().proofreadErrors[0],0);
  }
});
