import test from 'node:test';
import assert from 'node:assert/strict';
import { createMotionFsm, DESK_PHASES } from '../src/render/motion-fsm.js';
import { createRigContext } from '../src/core/rig-context.js';

for(const start of [0,152.05,152.3,171.07]) test('Consent from exact press release at '+start,()=>{
  const f=createMotionFsm({rigContext:createRigContext({animClockMs:start}),initialPhase:DESK_PHASES.DESK_ACTIVE,wallNowFn:()=>0});
  f.triggerVictory();
  f.animAt(start+359.99);
  assert.equal(f.skipVictory().ok,false);
  f.animAt(start+360);
  assert.equal(f.getSnapshot().deskPhase,DESK_PHASES.VICTORY_RIBBON_SETTLE);
  assert.equal(f.isKeepsakeCtaArmed(),false,'not settled');
  assert.equal(f.skipVictory().ok,true,'release boundary');
  f.animAt(start+609);
  assert.equal(f.isKeepsakeCtaArmed(),false,'249 ms');
  f.animAt(start+610);
  assert.equal(f.isKeepsakeCtaArmed(),true,'250 ms');
  assert.equal(f.skipVictory().ok,false,'no second skip');
  f.openDrawer('pressroom');
  assert.equal(f.isKeepsakeCtaArmed(),false,'covered');
});
