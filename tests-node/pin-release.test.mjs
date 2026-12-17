import test from 'node:test';
import assert from 'node:assert/strict';
import { createRigContext } from '../src/core/rig-context.js';
import { createMotionFsm, DESK_PHASES } from '../src/render/motion-fsm.js';

for (const inputStyle of ['digit_first','smart','cell_first']) {
  for (const gap of [100,280,281,600,1000]) test(inputStyle + ' repeat at ' + gap, () => {
    let clock = 1;
    const f = createMotionFsm({ inputStyle, wallNowFn: () => clock, rigContext: createRigContext(),
      initialPhase: DESK_PHASES.DESK_READY_MOVE0 });
    const a = f.tapDigitPad(6);
    clock += gap;
    const b = f.tapDigitPad(6);
    if (inputStyle === 'cell_first') {
      assert.equal(a.reason, 'no_cell_selected');
      assert.equal(b.reason, 'no_cell_selected');
    } else {
      assert.equal(a.digitFirstLocked, 6);
      assert.equal(b.action, inputStyle === 'smart' && gap <= 280 ? 'lock_digit' : 'unlock_digit');
    }
    f.handleEscape();
    assert.equal(f.getSnapshot().digitFirstLocked, 0);
    if (inputStyle !== 'digit_first') return;
    f.selectCell(0);
    for (const pencil of [false,true]) {
      f.togglePencilMode(pencil);
      for (const d of [4,5,9,8,3]) assert.equal(f.tapDigitPad(d).digitFirstLocked,d);
      clock += gap;
      assert.equal(f.tapDigitPad(3).digitFirstLocked,0);
    }
  });
}
