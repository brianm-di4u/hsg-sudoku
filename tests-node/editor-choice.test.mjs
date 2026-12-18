import test from 'node:test';
import assert from 'node:assert/strict';
import {createGameState} from '../src/core/state.js';
for (const pureNewsprint of [false,true]) for (const relaxedDefault of [false,true]) {
  for (const action of ['requestHint','proofreadBoard']) test([action,pureNewsprint,relaxedDefault].join(' '),()=>{
    const reads=[];
    const g=createGameState({dateKey:'2026-12-12',onSolutionRead:r=>reads.push(r),nowFn:()=>10000});
    g.setPrefs({pureNewsprint,relaxedDefault});
    g.openDaily({mode:'classic',tier:'easy'});
    const request=()=>g[action]({preview:true});
    const before=g.getState();
    reads.length=0;
    const q=request();
    assert.ok(q.needsConfirmation);
    assert.equal(/Pure Newsprint/.test(q.confirmation.message),pureNewsprint);
    assert.equal(/best/.test(q.confirmation.message),!relaxedDefault);
    assert.deepEqual(reads,[]);
    g.cancelPendingAction();
    assert.deepEqual(g.getState(),before);
    request();
    assert.ok(g.confirmPendingAction().ok);
    assert.equal(g.confirmPendingAction().ok,false);
    const paid=g.getState();
    assert.equal(paid.nudgesUsed+paid.proofreadCount,1);
    assert.equal(paid.cleanInkEligible,false);
    assert.equal(paid.timerRunning,!relaxedDefault);
    assert.ok(request().ok);
    console.log(action,q.confirmation.message,reads);
  });
  test('visible repair '+pureNewsprint+' '+relaxedDefault,()=>{
    const reads=[];
    const g=createGameState({dateKey:'2026-12-12',onSolutionRead:r=>reads.push(r)});
    g.setPrefs({pureNewsprint,relaxedDefault});
    g.openDaily({mode:'classic',tier:'easy'});
    g.placeDigit(0,6);
    reads.length=0;
    assert.equal(g.requestHint({preview:true}).stage,0);
    assert.deepEqual(reads,[]);
    g.undo();
    assert.equal(g.getState().cleanInkEligible,true);
    assert.equal(g.getState().pureNewsprintEligible,pureNewsprint);
  });
}
