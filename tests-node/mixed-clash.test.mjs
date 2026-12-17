import test from 'node:test';
import assert from 'node:assert/strict';
import {createGameState} from '../src/core/state.js';
test('Each diagnosis covers one visible group and jumps to its editable participant',()=>{
  const reads=[];
  const g=createGameState({dateKey:'2026-12-12',onSolutionRead:r=>reads.push(r)});
  g.openDaily({mode:'classic',tier:'easy'});
  g.placeDigit(0,6);
  g.placeDigit(1,1);
  for (const [cell,digit] of [[1,1],[0,6]]) {
    reads.length=0;
    const {hint}=g.requestHint();
    const st=g.getState();
    console.log(hint);
    assert.equal(hint.digit,digit);
    assert.match(hint.summary,new RegExp('Duplicate '+digit));
    assert.match(hint.detail,new RegExp('conflicting '+digit+'s'));
    assert.deepEqual(hint.cells.map(i=>st.grid[i]),[digit,digit]);
    assert.equal(hint.houses.length,1);
    assert.equal(g.jumpToFirstClash().cell,cell);
    assert.deepEqual(reads,[]);
    assert.equal(st.cleanInkEligible,true);
    g.eraseCell(cell);
  }
});
