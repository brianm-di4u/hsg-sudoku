import test from 'node:test';
import assert from 'node:assert/strict';
import { createRigContext } from '../src/core/rig-context.js';
import { createMotionFsm, DESK_PHASES } from '../src/render/motion-fsm.js';

for(const restored of [false,true]) test('Read-only sheet, restored='+restored,()=>{
  const f=createMotionFsm({rigContext:createRigContext(),initialPhase:DESK_PHASES.DESK_ACTIVE,selectedCell:80});
  const down={pointerId:1,cell:4};
  f.boardPointerDown(down);
  f.controlsPointerDown({pointerId:2,controlId:'digit',digit:7});
  if(restored) f.hydrateSolvedState(true);
  else f.triggerVictory({cell:80,digit:9});
  for (const time of [0,400,1600]) {
    f.animAt(time);
    const events=f.getAudioEvents();
    assert.equal(f.getSnapshot().boardPointerId,null);
    assert.equal(f.getSnapshot().controlsPointerId,null);
    f.boardPointerUp(down);
    f.controlsPointerUp({pointerId:2});
    f.boardPointerDown({...down,pointerType:'mouse'});
    f.boardPointerMove({...down,x:55});
    f.boardPointerUp(down);
    f.selectCell(4);
    f.tapDigitPad(2);
    f.executeDigitOnCell(4,2);
    f.handleEscape();
    assert.equal(f.getSnapshot().selectedCell,80);
    assert.deepEqual(f.getAudioEvents(),events);
  }
});
