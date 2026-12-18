// Exercise the actual DOM listeners with sparse streams that native pointer interpolation
// normally fills in. Use a real tap as a positive control in each viewport.
const issue = { mode: 'classic', tier: 'easy', dateKey: '2026-12-12' };
const idle = [null, null, null, false, 0, 0, false, false, 'HAND_HIDDEN'];

function travel({ pointerType, boardTests }) {
  const g = window.__game;
  const cell = document.querySelector('.grid-cell[data-cell="0"]');
  const key = document.querySelector('#desk-controls [data-digit="9"]');
  const initial = g.getState().grid.join('');
  const results = [];
  // Freeze the input clock only during these synchronous event sequences. The hold
  // timer cannot dispatch in the middle of one sequence, even at 321 ms.
  let clock = performance.now();
  // Pointer travel is relative to the original contact. Measuring the key again
  // after it depresses would add the face's 2.5px movement to a horizontal drag.
  const origins = new Map();
  const send = (target, type, dx = 0, id = target === key ? 42 : 41, dy = 0) => {
    if (type === 'down') origins.set(target, target.getBoundingClientRect());
    const r = origins.get(target);
    const event = new PointerEvent('pointer' + type, {
      bubbles: true, pointerId: id, pointerType,
      clientX: r.left + (target === key ? r.width / 2 : 18) + dx,
      clientY: r.top + (target === key ? r.height / 2 : 18) + dy,
    });
    target.dispatchEvent(event);
    return [event.clientX, event.clientY];
  };
  const report = (name, owner, expectedLock) => {
    const s = g.getState();
    results.push({
      name, owner, expectedLock, lock: s.digitFirstLocked, focus: s.selectedCell,
      unchanged: s.grid.join('') === initial,
      state: [s.boardPointerId, s.controlsPointerId, s.depressedControl,
        key.classList.contains('is-depressed'), s.moveCount, s.undoDepth, s.firstMoveArmed, s.timerRunning, s.handMode],
      charge: key.querySelector('.digit-charge').style.transform,
    });
  };
  const limit = pointerType === 'mouse' ? 14 : 12;
  const snap = () => g.getState();
  Object.defineProperty(performance, 'now', { configurable: true, value: () => clock });
  try {
    if (boardTests) {
      for (const [digit, move, up] of [[9, 0, 38], [9, 5, 38], [9, limit + 1, 0], [4, 0, 35], [4, 5, 35], [6, 0, limit + 1]]) {
        g.act('lockDigit', digit);
        send(cell, 'down');
        const owner = snap().boardPointerId;
        if (move) send(cell, 'move', move);
        send(cell, 'up', up);
        report('board ' + [digit, move, up], owner, digit);
      }
      g.act('lockDigit', 0);
      send(cell, 'down');
      const owner = snap().boardPointerId;
      send(cell, 'up', cell.getBoundingClientRect().width);
      report('glide', owner, 0);
    } else {
      g.act('selectCell', { cell: 0, toggleDeselect: false });
      for (const [dx, delay, returnInside] of [[200, 319], [200, 321], [200, 0, true], [pointerType === 'mouse' ? 200 : 35, 0]]) {
        send(key, 'down');
        const owner = snap().controlsPointerId;
        if (returnInside) send(key, 'move', dx);
        clock += delay;
        send(key, 'up', returnInside ? 0 : dx);
        report('key ' + [dx, delay, !!returnInside], owner, 0);
      }
      for (const action of ['drawer', 'pause', 'resize', 'pin']) {
        const prior = action === 'pin' ? 6 : 0;
        g.act('lockDigit', prior);
        send(cell, 'down');
        send(key, 'down');
        const owner = [snap().boardPointerId, snap().controlsPointerId];
        if (action === 'pause') g.act('pause');
        else if (action === 'resize') window.dispatchEvent(new Event('resize'));
        else document.getElementById('btn-menu').click();
        clock += 400;
        report(action + ' covered', owner, prior);
        send(key, 'up');
        if (action === 'pause') g.act('resume');
        else if (action !== 'resize') g.act('closeDrawer');
        send(cell, 'up');
        report(action + ' returned', owner, prior);
      }
      g.act('lockDigit', 0);
      g.act('selectCell', { cell: 0, toggleDeselect: false });
      send(cell, 'down');
      send(key, 'down');
      send(cell, 'cancel');
      const owner = snap().controlsPointerId;
      send(key, 'cancel');
      report('cancel board', owner, 0);
      send(key, 'down');
      send(cell, 'down');
      send(key, 'cancel');
      const boardOwner = snap().boardPointerId;
      send(cell, 'cancel');
      report('cancel key', boardOwner, 0);
      if (pointerType === 'touch') {
        send(key, 'down');
        const owner = snap().controlsPointerId;
        send(key, 'up', 12, 42, 2.5);
        report('key diagonal 12,2.5', owner, 0);
      }
      const from = send(key, 'down');
      // An unrelated release cannot clear the original key bounds.
      send(key, 'up', 200, 43);
      const to = send(key, 'up', pointerType === 'mouse' ? 18 : 12);
      return { results, from, to };
    }
    return results;
  } finally { delete performance.now; }
}

function check(t, records) {
  for (const r of records) {
    t.log(JSON.stringify(r));
    const owner = /covered|returned/.test(r.name) ? [41, 42] : /^(board|glide|cancel key)/.test(r.name) ? 41 : 42;
    t.equal(r.owner, owner, r.name + ' active owner');
    t.equal(r.state, idle, r.name + ' no outstanding contact, edit, clock or hand');
    t.equal(r.lock, r.expectedLock, r.name + ' pin');
    t.expect(r.unchanged && r.charge === 'scaleX(0)', r.name + ' clear charge, unchanged grid');
    if (r.name === 'glide') t.equal(r.focus, 1, 'sparse glide selects second cell only');
  }
}

function singleMark(t, state) {
  t.equal([state.grid[0], state.moveCount, state.undoDepth, state.firstMoveArmed, state.timerRunning, state.depressedControl],
    [9, 1, 1, true, true, null], 'one mark after a fresh valid gesture');
}

export const tests = [
  {
    name: 'Release travel across the exposed board edge',
    async run(t) {
      const mobile = t.viewport === 'mobile';
      const pointerType = mobile ? 'touch' : 'mouse';
      for (const [width, height, day] of (mobile ? [[320, 568, 12], [390, 844, 13], [430, 932, 14]] : [[1280, 800, 12]])) {
        await t.page.setViewportSize({ width, height });
        const s = await t.game('newGame', { ...issue, dateKey: '2026-12-' + day });
        t.equal(s.grid.slice(0, 2), [0, 0], 'two exposed cells');
        await t.waitIdle();
        t.log(width, height, pointerType);
        check(t, await t.page.evaluate(travel, { pointerType, boardTests: true }));
        await t.game('act', 'lockDigit', 9);
        const edge = t.page.locator('.grid-cell[data-cell="0"]');
        if (mobile) await edge.tap(); else await edge.click();
        singleMark(t, await t.state());
        await t.waitIdle();
        await t.shot('release-' + width);
      }
    },
  },
  {
    name: 'Release travel before pending key resolution, cover and ownership',
    async run(t) {
      if (t.viewport === 'mobile') await t.page.setViewportSize({ width: 320, height: 568 });
      await t.game('newGame', issue);
      await t.waitIdle();
      const pointerType = t.viewport === 'mobile' ? 'touch' : 'mouse';
      const { results, from, to } = await t.page.evaluate(travel, { pointerType });
      check(t, results);
      t.log('valid key', JSON.stringify({ from, to }));
      t.equal([to[0] - from[0], to[1] - from[1]], [pointerType === 'touch' ? 12 : 18, 0], 'pure horizontal travel');
      singleMark(t, await t.state());
    },
  },
];
