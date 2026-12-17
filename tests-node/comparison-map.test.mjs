import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/state.js';
import { solveMvr } from '../src/core/transforms.js';
import { buildOfflineShareCard } from '../src/ui/broadsheet-ui.js';

for (const count of [0,1,11,44,'auto','clean','rub','nudge']) test('Press Proof scope '+count,()=>{
  const map=new Map(), dateKey='2026-12-12';
  let now=Date.UTC(2026,11,12,12);
  const load=()=>createGameState({dateKey,nowFn:()=>now,
    storage:{getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)}});
  const game=load();
  game.openDaily({mode:'classic',tier:'easy'});
  const {givens}=game.getState(), solution=solveMvr(givens,'classic');
  const blanks=givens.flatMap((v,i)=>v?[]:[i]), events=Array(9).fill(0);
  const box=i=>3*Math.floor(i/27)+Math.floor(i%9/3);
  const paid=!['clean','rub'].includes(count);
  if (count==='auto') game.setActiveSlotRule('autoCheck',true);
  if (!paid) {
    game.placeDigit(0,1);
    if (count==='rub') { game.eraseCell(0); events[0]=1; }
    else game.undo();
  }
  if (count==='nudge') {
    const {hint}=game.requestHint();
    const i=game.getState().boxEvents.indexOf(2);
    assert.ok(hint && i>=0);
    events[i]=2;
  }
  const write=i=>{assert.ok(game.placeDigit(i,solution[i]).ok); now+=1000;};
  if (typeof count==='number') {
    for (const i of blanks.slice(0,count)) {write(i); events[box(i)]=2;}
    assert.deepEqual(game.proofreadBoard({confirmed:true}).wrongCells,[]);
    now+=1000;
  }
  for (const i of blanks) {
    if (game.getState().grid[i]) continue;
    write(i);
    if (count==='auto') events[box(i)]=2;
  }
  for (const s of [game.getState(),load().getState()]) {
    const card=buildOfflineShareCard(s);
    console.log({count,events:s.boxEvents,best:s.ledgers.classic.bestTimesMs.easy,card});
    assert.ok(s.solved);
    assert.deepEqual(s.boxEvents,events);
    assert.deepEqual(s.lastCompletion.boxEvents,events);
    assert.ok(!s.proofreadErrors.some(Boolean));
    assert.equal(s.ledgers.classic.bestTimesMs.easy,paid?null:s.elapsedMs);
    assert.equal(s.cleanInkEligible,!paid);
    if (paid) assert.ok(!game.getEarnedTime());
    if (!count) assert.match(card,/Sheet assisted/);
    else assert.deepEqual(card.split('\n').slice(2,5).join(' ').split(' '),events.map(v=>'■◩◪'[v]));
    if (paid) assert.doesNotMatch(card,/(■ ■ ■\n){3}/);
  }
});
test('Legacy unattributed assistance and known rub survive all rules',()=>{
  for (const mode of ['classic','vein']) for (const relaxedTouched of [true,false]) {
    const st={mode,tier:'easy',cleanInkEligible:false,relaxedTouched,boxEvents:[1,...Array(8).fill(0)]};
    const card=buildOfflineShareCard(st);
    assert.match(card,/Sheet assisted/);
    assert.match(card,/◩/);
    assert.doesNotMatch(card,/[■◆◈◪]/);
    assert.match(buildOfflineShareCard({...st,cleanInkEligible:true,pureNewsprintEligible:true}),/Pure Newsprint/);
  }
});
test('Proofread separates correct comparisons from wrong marks',()=>{
  const g=createGameState({storage:null,dateKey:'2026-12-12'});
  g.openDaily({mode:'classic',tier:'easy'});
  const j=g.getState().grid.findIndex((v,i)=>!v&&i%9>2);
  g.placeDigit(0,9);
  g.placeDigit(j,solveMvr(g.getState().givens,'classic')[j]%9+1);
  assert.deepEqual(g.proofreadBoard({confirmed:true}).wrongCells,[j]);
  const s=g.getState();
  assert.equal(s.boxEvents.filter(v=>v===2).length,2);
  assert.deepEqual(s.proofreadErrors.flatMap((v,i)=>v?[i]:[]),[j]);
});
