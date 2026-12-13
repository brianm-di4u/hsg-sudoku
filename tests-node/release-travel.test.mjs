import test from 'node:test';
import assert from 'node:assert/strict';
import { createRigContext } from '../src/core/rig-context.js';
import { createMotionFsm, DESK_PHASES } from '../src/render/motion-fsm.js';

const board = { pointerId: 1, cell: 0, x: 18, y: 18 };
const tray = { pointerId: 2, controlId: 'digit', digit: 9, x: 40, y: 40 };

function fixture() {
  let clock = 1;
  const edits = [];
  const fsm = createMotionFsm({
    rigContext: createRigContext(), wallNowFn: () => clock,
    initialPhase: DESK_PHASES.DESK_READY_MOVE0, selectedCell: 0,
    onAction: { placeDigit: (c, d) => edits.push([c, d]) },
  });
  return { fsm, edits, advance: ms => { clock += ms; } };
}

for (const [pointerType, limit] of [['touch', 12], ['mouse', 14]]) {
  test(`${pointerType} locked travel includes the release, with a sticky cancel and an inclusive ${limit}px boundary`, () => {
    const { fsm, edits } = fixture();
    fsm.setDigitFirstLock(4);
    for (const [move, up] of [[0, 35], [5, 38], [0, limit + 1], [limit + 1, 0]]) {
      fsm.boardPointerDown({ ...board, pointerType });
      if (move) fsm.boardPointerMove({ ...board, x: board.x + move });
      const result = fsm.boardPointerUp({ ...board, x: board.x + up, cell: 1 });
      assert.deepEqual(edits, [], `move=${move} up=${up}`);
      assert.equal(result.cancelledBySlop, true);
      assert.equal(fsm.getSnapshot().boardPointerId, null);
    }
    fsm.boardPointerDown({ ...board, pointerType });
    fsm.boardPointerUp({ ...board, x: board.x + limit });
    assert.deepEqual(edits, [[0, 4]]);
  });

  test(`${pointerType} sparse glide selects without stamping`, () => {
    const { fsm, edits } = fixture();
    fsm.boardPointerDown({ ...board, pointerType });
    assert.equal(fsm.boardPointerUp({ ...board, cell: 1, x: 56 }).glidedToCell, 1);
    assert.equal(fsm.getSnapshot().selectedCell, 1);
    assert.deepEqual(edits, []);
  });

  for (const delay of [319, 321]) {
    test(`${pointerType} distant up at ${delay}ms cannot resolve a tap or delayed hold`, () => {
      const { fsm, advance, edits } = fixture();
      for (const dx of [200, limit + 1]) {
        fsm.controlsPointerDown({ ...tray, pointerType });
        advance(delay);
        const result = fsm.controlsPointerUp({ ...tray, x: tray.x + dx, insideButton: false });
        assert.deepEqual(edits, []);
        assert.equal(fsm.getSnapshot().digitFirstLocked, 0);
        assert.equal(result.cancelledBySlop, true);
        assert.equal(fsm.getSnapshot().depressedControl, null);
        assert.equal(fsm.getLongPressState().active, false);
      }
      fsm.controlsPointerDown({ ...tray, pointerType });
      advance(delay);
      fsm.controlsPointerUp({ ...tray, x: tray.x + limit });
      assert.deepEqual(edits, delay < 320 ? [[0, 9]] : []);
      assert.equal(fsm.getSnapshot().digitFirstLocked, delay < 320 ? 0 : 9);
    });
  }
}

test('mouse allowance coexists with sticky peak displacement and separate owners', () => {
  const { fsm, edits } = fixture();
  fsm.boardPointerDown(board);
  for (const insideButton of [false, true]) {
    fsm.controlsPointerDown({ ...tray, pointerType: 'mouse' });
    fsm.controlsPointerMove({ ...tray, x: 64, insideButton });
    fsm.controlsPointerUp({ ...tray, x: 60, insideButton: true });
    assert.deepEqual(edits, insideButton ? [[0, 9]] : []);
    assert.equal(fsm.getSnapshot().boardPointerId, board.pointerId);
  }
  fsm.controlsPointerDown(tray);
  fsm.boardPointerCancel(board);
  assert.equal(fsm.getSnapshot().controlsPointerId, tray.pointerId);
  fsm.controlsPointerCancel(tray);
});

for (const interrupt of ['drawer', 'pause', 'resize']) {
  test(`${interrupt} drops two pending owners and modifiers but keeps an earlier intentional lock`, () => {
    const { fsm, advance, edits } = fixture();
    for (const digit of [0, 6]) {
      fsm.setDigitFirstLock(digit);
      fsm.setModifier('shift', true);
      fsm.boardPointerDown(board);
      fsm.controlsPointerDown(tray);
      advance(180);
      if (!digit) assert.equal(fsm.getLongPressState().activeBar, true);
      if (interrupt === 'drawer') fsm.openDrawer('pressroom');
      else if (interrupt === 'pause') fsm.pause();
      else fsm.runSystemBarrier('resize');
      const s = fsm.getSnapshot();
      assert.deepEqual([s.boardPointerId, s.controlsPointerId, s.depressedControl, s.modifiers.shift], [null, null, null, false]);
      assert.equal(fsm.getLongPressState().active, false);
      advance(400);
      assert.ok(fsm.controlsPointerUp(tray).ignored);
      if (interrupt === 'drawer') fsm.closeDrawer();
      if (interrupt === 'pause') fsm.resume();
      assert.ok(fsm.boardPointerUp(board).ignored);
      assert.equal(fsm.getSnapshot().digitFirstLocked, digit);
      assert.deepEqual(edits, []);
    }
  });
}
