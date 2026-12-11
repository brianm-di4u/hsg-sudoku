// Android: a tap that drifts inside the system Back-gesture strip at either side edge is read as Back and leaves the game
// (REPORT 2026-12-10). On Android no control may start inside that strip and the board keeps its squares out of it, a stray
// Back while a puzzle is live is caught once (the puzzle pauses and a toast says how to leave), and the board repaints itself
// after the GPU process drops its canvases. The short landscape player (863x256) fits its tray and pause card on every platform.

const GUARD = 32; // CSS px kept clear for buttons (Android's strip is 24 dp by default, ~32 dp at high sensitivity)
const PIECE = 24; // board squares: at least the default strip
const SIZES = [[412, 915], [915, 412], [863, 256]];

const settle = (t, ms = 150) => t.page.waitForTimeout(ms);
async function sizeTo(t, w, h) {
  await t.page.setViewportSize({ width: w, height: h });
  await t.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await settle(t, 200);
}
// Every visible control and board square, with its distance to each viewport edge. Content scrolled out of a drawer is
// reported too; `scrolled` marks it so only side distances are checked there.
const controls = (t) => t.page.evaluate(() => [...document.querySelectorAll('button, [role="tab"], [role="switch"], a[href], input, select, textarea, .grid-cell')]
  .filter((e) => {
    if (e.closest('[hidden]') || e.classList.contains('skip-link')) return false;
    const s = getComputedStyle(e), q = e.getBoundingClientRect();
    return q.width > 2 && q.height > 2 && s.visibility !== 'hidden' && s.display !== 'none';
  })
  .map((e) => {
    const q = e.getBoundingClientRect(), sc = e.closest('.drawer-body, .pause-curtain');
    return { id: e.id || (e.dataset.ctrl ? `ctrl:${e.dataset.ctrl}${e.dataset.digit || ''}` : e.className.toString().split(' ').slice(0, 2).join('.')), cell: e.classList.contains('grid-cell'),
      l: q.left, r: innerWidth - q.right, t: q.top, b: innerHeight - q.bottom, w: q.width, scrolled: !!(sc && sc.scrollHeight > sc.clientHeight + 1) };
  }));
async function checkEdges(t, tag, { vertical = true } = {}) {
  const vw = await t.page.evaluate(() => innerWidth), cs = await controls(t);
  t.expect(cs.length > 0, `${tag}: controls found`);
  let bad = 0;
  for (const c of cs) {
    const need = c.cell ? PIECE : (c.w > vw * 0.6 ? 12 : GUARD);
    if (!(c.l >= need - 0.5 && c.r >= need - 0.5) && bad++ < 6) t.fail(`${tag}: ${c.id} (w ${c.w.toFixed(0)}) is ${c.l.toFixed(1)} / ${c.r.toFixed(1)} px from the left / right edge (needs ${need})`);
    if (vertical && !c.scrolled && !(c.t >= -0.5 && c.b >= -0.5) && bad++ < 6) t.fail(`${tag}: ${c.id} is off-screen (top ${c.t.toFixed(0)}, bottom ${c.b.toFixed(0)})`);
  }
  const over = await t.page.evaluate(() => document.scrollingElement.scrollWidth - innerWidth);
  t.expect(over <= 1, `${tag}: no horizontal overflow (${over}px)`);
}

export const tests = [
  {
    name: 'android-01 controls and board squares stay out of the Back-gesture strips',
    viewports: ['mobile'],
    initScript: () => { const ua = 'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36'; Object.defineProperty(Navigator.prototype, 'userAgent', { get: () => ua }); },
    async run(t) {
      await t.waitIdle();
      t.expect(await t.page.evaluate(() => document.documentElement.classList.contains('android')), 'an Android user agent sets html.android at startup');
      t.expect((await t.game('backGuard')).android, 'the Back guard is on for Android');
      for (const [w, h] of SIZES) {
        for (const left of (w > h ? [false, true] : [false])) {
          const tag = `${w}x${h}${left ? ' left-handed' : ''}`;
          await t.game('act', 'setPrefs', { deskHandedness: left ? 'left' : 'right' });
          await t.game('scene', 'cover');
          await sizeTo(t, w, h);
          await checkEdges(t, `${tag} cover`);
          if (!left) await t.shot(`android-${w}x${h}-cover`);
          await t.game('newGame', { mode: 'classic', tier: 'hard' });
          await t.waitIdle();
          await checkEdges(t, `${tag} desk (tip open)`);
          if (!left) await t.shot(`android-${w}x${h}-desk`);
          await t.game('act', 'dismissConsult');
          await t.waitIdle();
          await checkEdges(t, `${tag} desk`);
          for (const s of ['paused', 'settings', 'editions', 'scrapbook']) {
            await t.game('scene', s);
            await t.waitIdle(); await settle(t, 250);
            await checkEdges(t, `${tag} ${s}`, { vertical: s === 'paused' });
            if (!left && w === 412 && s === 'settings') await t.shot(`android-${w}x${h}-settings`);
          }
          await t.game('scene', 'desk');
          await t.waitIdle();
        }
      }
      await t.game('act', 'setPrefs', { deskHandedness: 'right' });
      // Off Android the same page keeps its original margins.
      await sizeTo(t, 412, 915);
      const on = await t.game('layoutMetrics');
      await t.game('backGuard', { android: false });
      await settle(t, 200);
      const off = await t.game('layoutMetrics');
      t.expect(on.safeInsets.left >= GUARD && on.safeInsets.right >= GUARD, `Android 412px: the layout keeps ${GUARD}px side insets (${JSON.stringify(on.safeInsets)})`);
      t.equal([off.safeInsets.left, off.safeInsets.right], [0, 0], 'off Android the side insets go back to 0');
      t.expect(off.boardPx > on.boardPx, `off Android the board uses the full width again (${off.boardPx} > ${on.boardPx})`);
    },
  },
  {
    name: 'android-02 the short landscape player fits its tray and pause card on every platform',
    viewports: ['mobile'],
    async run(t) {
      await t.waitIdle();
      t.expect(!(await t.page.evaluate(() => document.documentElement.classList.contains('android'))), 'not Android here');
      await t.game('newGame', { mode: 'classic', tier: 'hard' });
      await t.game('act', 'dismissConsult');
      for (const [w, h] of [[863, 256], [915, 412]]) {
        await sizeTo(t, w, h);
        await t.waitIdle();
        const tray = await t.page.evaluate(() => [...document.querySelectorAll('#desk-controls [data-ctrl]')].map((e) => { const q = e.getBoundingClientRect(); return [e.dataset.ctrl + (e.dataset.digit || ''), q.top, innerHeight - q.bottom, q.height]; }));
        t.equal(tray.length, 15, `${w}x${h}: 15 tray keys`);
        for (const [id, top, bottom, kh] of tray) {
          t.expect(top >= -0.5 && bottom >= -0.5, `${w}x${h}: ${id} inside the viewport (top ${top.toFixed(0)}, bottom ${bottom.toFixed(0)})`);
          t.expect(kh >= 43.5, `${w}x${h}: ${id} keeps a 44px touch target (${kh.toFixed(1)})`);
        }
        const order = (await t.state()).controlsOrder;
        t.equal(order[0], w === 863 ? 'undo' : 'digit:1', `${w}x${h}: tray order ${w === 863 ? 'follows the portrait 5x3 tray' : 'keeps the landscape 3x3 pad'}`);
        const pageOver = await t.page.evaluate(() => document.scrollingElement.scrollHeight - innerHeight);
        if (w === 863) t.expect(pageOver <= 1, `${w}x${h}: the desk needs no page scroll (${pageOver}px)`);
        if (w === 863) await t.shot('tray-863x256');
        await t.game('scene', 'paused');
        await t.waitIdle(); await settle(t, 250);
        const pc = await t.page.evaluate(() => {
          const c = document.getElementById('pause-curtain'), r = c.getBoundingClientRect();
          return { over: c.scrollHeight - c.clientHeight, btns: [...c.querySelectorAll('button')].filter((b) => b.getClientRects().length && !b.closest('[hidden]')).map((b) => { const q = b.getBoundingClientRect(); return [b.id, q.top - r.top, r.bottom - q.bottom]; }) };
        });
        t.expect(pc.over <= 1, `${w}x${h}: the pause card fits without scrolling (${pc.over}px over)`);
        for (const [id, top, bottom] of pc.btns) t.expect(top >= -0.5 && bottom >= -0.5, `${w}x${h}: pause ${id} fully shown (top ${top.toFixed(0)}, bottom ${bottom.toFixed(0)})`);
        if (w === 863) await t.shot('pause-863x256');
        await t.game('act', 'resume');
      }
    },
  },
  {
    name: 'android-03 one stray Back is caught while a puzzle is live',
    viewports: ['mobile'],
    async run(t) {
      // Put a page before the game so a Back that is not caught has somewhere to go.
      const url = t.page.url();
      await t.page.goto('about:blank');
      await t.page.goto(url, { waitUntil: 'load' });
      await t.page.waitForFunction(() => !!window.__game, null, { timeout: 10000 });
      await t.game('newGame', { mode: 'classic', tier: 'easy' });
      await t.game('act', 'dismissConsult');
      await t.waitIdle();
      const bg = (o) => t.game('backGuard', o);
      const tapCell = async (c) => { await t.page.click(`.grid-cell[data-cell="${c}"]`); await settle(t); };
      const board = () => t.page.evaluate(() => { const s = window.__game.getState(); return [Array.from(s.grid).join(''), s.puzzleInstanceId, s.moveCount]; });
      const toast = () => t.page.evaluate(() => { const e = document.getElementById('ui-toast'); return e.hidden ? '' : e.textContent; });

      t.expect(!(await bg()).android, 'off Android the guard is off');
      await tapCell(40);
      let g = await bg();
      t.expect(!g.armed && !g.onEntry, `off Android a press adds no history entry ${JSON.stringify(g)}`);

      await bg({ android: true });
      await t.waitIdle();
      t.expect(!(await bg()).armed, 'not armed before a press');
      await tapCell(40);
      g = await bg();
      t.expect(g.armed && g.onEntry && g.live && g.arms === 1, `a press on a live puzzle arms the guard ${JSON.stringify(g)}`);
      const before = await board();

      await t.page.evaluate(() => history.back());
      await settle(t, 350);
      g = await bg();
      let s = await t.state();
      t.expect(g.caught === 1 && !g.armed, `the first Back is caught ${JSON.stringify(g)}`);
      t.equal(s.screen, 'paused', 'the puzzle pauses');
      t.equal(await board(), before, 'the puzzle is untouched');
      t.expect(/again to leave/.test(await toast()), 'a toast says how to leave');
      t.equal(t.page.url(), url, 'still on the game page');
      await t.shot('back-caught');

      // The next press re-arms; Back closes an open drawer before anything else, with no toast.
      await t.page.click('#btn-resume');
      await settle(t, 300);
      t.expect((await bg()).armed, 'Resume re-armed the guard');
      await t.page.click('#btn-menu');
      await t.waitIdle(); await settle(t, 300);
      t.equal((await t.state()).drawerOpen, 'pressroom', 'Pressroom open');
      await t.page.evaluate(() => history.back());
      await settle(t, 350);
      s = await t.state();
      t.equal([s.drawerOpen, s.screen], [null, 'desk'], 'Back closed the drawer and stayed on the desk');
      t.equal(await toast(), '', 'no toast when Back closed a drawer');
      t.equal((await bg()).caught, 2, 'counted as a caught Back');

      // A swipe whose first touch closed the drawer through its backdrop: the Back that follows only steps off the entry.
      await t.page.click('#btn-menu');
      await t.waitIdle(); await settle(t, 300);
      t.expect((await bg()).armed, 'armed with the drawer open');
      await t.page.evaluate(() => { document.getElementById('drawer-backdrop').click(); history.back(); });
      await settle(t, 350);
      s = await t.state();
      t.equal([s.drawerOpen, s.screen, await toast()], [null, 'desk', ''], 'no pause and no toast right after the backdrop closed the drawer');

      // Unarmed, Back leaves as usual.
      t.expect(!(await bg()).armed, 'not armed again until the next press');
      await t.page.evaluate(() => { setTimeout(() => history.back(), 0); }); // the page goes away under the call, so let it return first
      await t.page.waitForURL('about:blank', { timeout: 5000 });
      t.equal(t.page.url(), 'about:blank', 'the next Back leaves the page');
    },
  },
  {
    name: 'android-04 the guard steps aside on the cover and after a solve',
    viewports: ['mobile'],
    async run(t) {
      await t.waitIdle();
      const bg = (o) => t.game('backGuard', o);
      await bg({ android: true });
      await t.page.mouse.click(5, 5);
      await settle(t);
      t.expect(!(await bg()).armed, 'a press on the cover does not arm');

      await t.game('newGame', { mode: 'classic', tier: 'easy' });
      await t.game('act', 'dismissConsult');
      await t.waitIdle();
      await t.page.click('.grid-cell[data-cell="40"]');
      await settle(t);
      t.expect((await bg()).armed, 'armed on a live puzzle');
      const len = await t.page.evaluate(() => history.length);

      await t.game('scene', 'cover');
      await settle(t, 300);
      let g = await bg();
      t.expect(!g.armed && !g.onEntry && !g.live, `the cover disarms and steps off the entry ${JSON.stringify(g)}`);
      t.equal(g.caught, 0, 'stepping off is not counted as a caught Back');
      await t.page.mouse.click(5, 5);
      await settle(t);
      t.expect(!(await bg()).armed, 'a press on the cover does not arm');
      t.equal(await t.page.evaluate(() => history.length), len, 'no extra history entries');

      await t.game('newGame', { mode: 'classic', tier: 'easy' });
      await t.game('act', 'dismissConsult');
      await t.waitIdle();
      await t.page.keyboard.press('ArrowRight');
      await settle(t);
      t.expect((await bg()).armed, 'a key press arms too');
      await t.game('act', 'triggerVictory');
      await settle(t, 300);
      g = await bg();
      t.expect((await t.state()).solved && !g.armed && !g.onEntry && !g.live, `a solve disarms ${JSON.stringify(g)}`);
      await t.page.mouse.click(5, 5);
      await settle(t);
      t.expect(!(await bg()).armed, 'a press on a solved puzzle does not arm');
      t.equal(await t.page.evaluate(() => history.length), len, 'still no extra history entries');
      await bg({ android: false });
    },
  },
  {
    name: 'android-05 the board repaints after the canvas context comes back',
    viewports: ['mobile'],
    async run(t) {
      await t.game('newGame', { mode: 'classic', tier: 'easy' });
      await t.game('act', 'dismissConsult');
      await t.waitIdle();
      const loss = () => t.game('canvasLoss');
      const rebuilds = async () => (await t.game('perfStats')).settledCacheRebuilds;
      const inkSpread = () => t.page.evaluate(() => {
        const c = document.getElementById('broadsheet-canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let n = 0, s = 0, s2 = 0;
        for (let i = 0; i < d.length; i += 4 * 97) { const v = d[i] + d[i + 1] + d[i + 2]; n++; s += v; s2 += v * v; }
        return Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2));
      });
      const b0 = await loss(), r0 = await rebuilds();
      t.equal([b0.lost, b0.recoveries, b0.settled], [false, 0, true], 'board cache in place before the loss');

      await t.page.evaluate(() => document.getElementById('broadsheet-canvas').dispatchEvent(new Event('contextlost')));
      t.expect((await loss()).lost, 'contextlost noted');
      // Play on while the context is gone: nothing may throw, and the move must show once it is back.
      const [cell, digit] = await t.page.evaluate(() => {
        const g = Array.from(window.__game.getState().grid);
        for (let c = 0; c < 81; c++) {
          if (g[c]) continue;
          const r = Math.floor(c / 9), k = c % 9, br = r - (r % 3), bk = k - (k % 3), used = new Set();
          for (let i = 0; i < 9; i++) { used.add(g[r * 9 + i]); used.add(g[i * 9 + k]); used.add(g[(br + Math.floor(i / 3)) * 9 + bk + (i % 3)]); }
          for (let d = 1; d <= 9; d++) if (!used.has(d)) return [c, d];
        }
        return [-1, 0];
      });
      t.expect(cell >= 0, 'found an open square for a legal digit');
      const placed = await t.game('act', 'placeDigit', { cell, digit });
      t.expect(placed && placed.ok !== false, `a move while lost goes through ${JSON.stringify(placed && { ok: placed.ok, reason: placed.reason })}`);
      // Simulate the browser's blank canvas after the loss.
      await t.page.evaluate(() => { const c = document.getElementById('broadsheet-canvas'); c.getContext('2d').clearRect(0, 0, c.width, c.height); });
      t.expect((await inkSpread()) < 1, 'the canvas is blank while lost');

      await t.page.evaluate(() => document.getElementById('broadsheet-canvas').dispatchEvent(new Event('contextrestored')));
      await t.waitIdle();
      const b1 = await loss();
      t.equal([b1.lost, b1.recoveries, b1.settled], [false, 1, true], 'one recovery, board cache rebuilt');
      t.expect((await rebuilds()) > r0, 'the settled board was repainted from state');
      t.expect((await inkSpread()) > 20, 'the board is drawn again');
      t.equal(await t.page.evaluate((c) => window.__game.getState().grid[c], cell), digit, 'the move made while lost is kept');
      await t.shot('after-context-restore');

      // A loss noticed only when the tab comes back (visibilitychange) recovers the same way.
      await t.page.evaluate(() => document.getElementById('broadsheet-canvas').dispatchEvent(new Event('contextlost')));
      await t.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await t.waitIdle();
      const b2 = await loss();
      t.equal([b2.lost, b2.recoveries], [false, 2], 'visibilitychange re-check recovers a lost board');
    },
  },
];
