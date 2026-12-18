import test from 'node:test';
import assert from 'node:assert/strict';
import {createMotionFsm} from '../src/render/motion-fsm.js';
import {createGameState} from '../src/core/state.js';

test('Vein links follow eligibility, not ordinary pair order',()=>{
  const g=createGameState({storage:{getItem:()=>null,setItem(){}}});
  g.openIntroAlpha();
  g.placeDigit(40,1);
  const {conflictPairs:pairs,conflicts}=g.getState();
  assert.equal(conflicts.filter(Boolean).length,5);
  assert.equal(pairs.length,4);
  const links=[], sounds=[];
  const fsm=createMotionFsm({canvas:{triggerVeinArc(a,b){links.push([a,b]);}},
    audio:{playCue(id){sounds.push(id);}}});
  const more={a:40,b:66,isVeinNonCollinear:true};
  const run=(ps,want)=>{
    links.length=sounds.length=0;
    const res=fsm.triggerDiagnostic({kind:'conflict',pairs:ps});
    assert.deepEqual(links,want);
    assert.equal(res.firedVeinArc,!!want.length);
    assert.deepEqual(sounds,[want.length?'sfx_conflict_vein_arc':'sfx_conflict_duplicate']);
  };
  run(pairs,[[14,40]]);
  run(pairs.slice(0,3),[]);
  run([...pairs,pairs[3],more,{...more,b:70}],[[14,40],[40,66]]);
  run([more,...pairs],[[40,66],[14,40]]);
});
