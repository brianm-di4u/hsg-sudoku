export const tests = [
  {
    name: 'W6-S4-09: 16-surface desk, 81 Voronoi <=0.5px sync, >=44px external targets, single-mount M-09, handedness & atomic theme',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const cover = await t.state();
      t.equal(cover.ready, true, 'boots ready');
      await t.checkLayout();
      await t.shot(`w6s409-cover-${t.viewport}`);

      // Click primary Cover CTA to enter Active Desk
      await t.page.click('#cover-primary-cta');
      await t.waitIdle();
      await t.checkLayout();
      await t.shot(`w6s409-desk-day-${t.viewport}`);

      const audit = await t.page.evaluate(() => {
        const g = window.__game;
        const st = g.getState();
        const lm = g.layoutMetrics();
        const well = document.getElementById('board-well').getBoundingClientRect();
        const cells = Array.from(document.querySelectorAll('#grid-overlay .grid-cell'));
        let maxAlignDelta = 0;
        for (let i = 0; i < cells.length; i++) {
          const r = cells[i].getBoundingClientRect();
          const row = Math.floor(i / 9), col = i % 9;
          const expectedLeft = well.left + (col === 0 ? 0 : Math.floor((lm.colX[col - 1] + lm.cellCss + lm.colX[col]) / 2));
          const expectedTop = well.top + (row === 0 ? 0 : Math.floor((lm.rowY[row - 1] + lm.cellCss + lm.rowY[row]) / 2));
          maxAlignDelta = Math.max(maxAlignDelta, Math.abs(r.left - expectedLeft), Math.abs(r.top - expectedTop));
        }

        // Check >= 44x44px on every visible interactive button outside #grid-overlay
        const externalBtns = Array.from(document.querySelectorAll('button, input[type="range"]'))
          .filter((el) => !el.closest('#grid-overlay') && !el.closest('[hidden]'));
        const undersized = [];
        for (const b of externalBtns) {
          const r = b.getBoundingClientRect();
          if (r.width === 0 && r.height === 0) continue;
          if (r.width < 43.5 || r.height < 43.5) {
            undersized.push({ id: b.id || b.dataset.ctrl || b.textContent.trim().slice(0, 16), w: +r.width.toFixed(1), h: +r.height.toFixed(1) });
          }
        }

        const ctrlBtns = Array.from(document.querySelectorAll('#desk-controls [data-ctrl]'));
        const digitBtns = Array.from(document.querySelectorAll('#desk-controls .keycap-digit'));
        return {
          cellCount: cells.length,
          maxAlignDelta,
          undersized,
          ctrlCount: ctrlBtns.length,
          controlsOrder: st.controlsOrder,
          anyDigitDisabled: digitBtns.some((b) => b.hasAttribute('disabled')),
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
        };
      });

      t.equal(audit.cellCount, 81, '81 flush Voronoi gridcells mounted');
      t.expect(audit.maxAlignDelta <= 0.5, `Voronoi gridcell alignment <= 0.5px (got ${audit.maxAlignDelta.toFixed(2)}px)`);
      t.equal(audit.ctrlCount, 15, 'Single-mount #desk-controls holds exact 15 buttons');
      t.equal(audit.anyDigitDisabled, false, 'Digit keycaps never carry HTML disabled attribute (CD-WF5-03)');
      t.equal(audit.undersized.length, 0, `100% visible external controls >= 44x44px (undersized: ${JSON.stringify(audit.undersized)})`);
      t.expect(audit.overflowX <= 0, `Zero horizontal overflow (overflowX=${audit.overflowX})`);

      if (t.viewport === 'desktop') {
        t.equal(audit.controlsOrder[0], 'digit:1', 'Desktop single-mount order starts with digit:1');
        t.equal(audit.controlsOrder[9], 'undo', 'Desktop single-mount actions follow digits');
      } else {
        t.equal(audit.controlsOrder[0], 'undo', 'Mobile portrait single-mount order starts with Action Bar');
        t.equal(audit.controlsOrder[5], 'digit:1', 'Mobile portrait 5+5 Digit Pad follows Action Bar');
        t.equal(audit.controlsOrder[14], 'erase', 'Mobile portrait Erase terminates 5+5 Digit Pad');
      }

      // Desktop Left/Right Handedness flip via CSS order (zero DOM reparenting)
      if (t.viewport === 'desktop') {
        const rightPos = await t.page.evaluate(() => ({
          railX: document.getElementById('desk-rail').getBoundingClientRect().left,
          boardX: document.getElementById('board-well').getBoundingClientRect().left,
        }));
        t.expect(rightPos.railX > rightPos.boardX, 'Default right-handed desktop puts rail to right of board');
        await t.game('act', 'setPrefs', { deskHandedness: 'left' });
        const leftPos = await t.page.evaluate(() => ({
          railX: document.getElementById('desk-rail').getBoundingClientRect().left,
          boardX: document.getElementById('board-well').getBoundingClientRect().left,
          attr: document.documentElement.dataset.handedness,
        }));
        t.equal(leftPos.attr, 'left', 'data-handedness="left" applied');
        t.expect(leftPos.railX < leftPos.boardX, 'Left-handed desktop mirrors rail to left of board');
        await t.game('act', 'setPrefs', { deskHandedness: 'right' });
      }

      // Atomic 0ms applyTheme() + Night Lamp + 11-class data-motion="reduced"
      await t.game('act', 'setTheme', 'night_lamp');
      await t.shot(`w6s409-desk-night-${t.viewport}`);
      const nightCheck = await t.page.evaluate(() => ({
        theme: document.documentElement.dataset.theme,
        scheme: getComputedStyle(document.documentElement).colorScheme,
        meta: document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
      }));
      t.equal(nightCheck.theme, 'night_lamp', 'data-theme="night_lamp"');
      t.equal(nightCheck.scheme, 'dark', 'color-scheme="dark"');
      t.equal(nightCheck.meta, '#1C1815', 'theme-color matches Night Lamp sheet');

      await t.game('act', 'setPrefs', { motionPref: 'reduced' });
      const rmCheck = await t.page.evaluate(() => ({
        motion: document.documentElement.dataset.motion,
        keyDur: getComputedStyle(document.querySelector('#desk-controls .keycap-digit')).transitionDuration,
      }));
      t.equal(rmCheck.motion, 'reduced', 'data-motion="reduced" set via pref');
      t.equal(rmCheck.keyDur, '0s', '11-class reduced motion collapses CSS transitions to 0s');
      await t.game('act', 'setPrefs', { motionPref: 'full' });
      await t.game('act', 'setTheme', 'daylight');

      // Zero settledCacheRebuilds on Consult Dock / Drawer opens + Pause Curtain 100% opaque + 1-tap drawerAutoPause close
      const rebuildsBefore = (await t.game('perfStats')).settledCacheRebuilds;
      await t.page.click('#btn-menu');
      const drawerOpenInfo = await t.page.evaluate(() => {
        const curtain = document.getElementById('pause-curtain');
        const well = document.getElementById('board-well');
        const cr = curtain.getBoundingClientRect();
        const wr = well.getBoundingClientRect();
        const st = getComputedStyle(curtain);
        return {
          drawerVisible: !document.getElementById('drawer-pressroom').hidden,
          curtainVisible: !curtain.hidden,
          curtainOpacity: parseFloat(st.opacity),
          coversBoard: Math.abs(cr.width - wr.width) <= 1 && Math.abs(cr.height - wr.height) <= 1,
          quickStripVisible: document.getElementById('pressroom-quick-strip').getBoundingClientRect().height > 80,
          drawerAutoPaused: window.__game.getState().drawerAutoPaused,
        };
      });
      t.equal(drawerOpenInfo.drawerVisible, true, 'Pressroom drawer opens from header Menu');
      t.equal(drawerOpenInfo.curtainVisible, true, 'Opaque Pause Curtain conceals board under drawer');
      t.equal(drawerOpenInfo.curtainOpacity, 1, 'Pause Curtain is 100% opaque');
      t.equal(drawerOpenInfo.coversBoard, true, 'Pause Curtain covers exact 9x9 boardRect');
      t.equal(drawerOpenInfo.quickStripVisible, true, '0-scroll Pressroom Top Quick Strip visible immediately');
      t.equal(drawerOpenInfo.drawerAutoPaused, true, 'drawerAutoPaused tracks drawer pause cleanly');
      if (t.viewport === 'desktop') await t.shot('w6s409-pressroom-desktop');

      await t.page.click('#btn-close-pressroom');
      const afterClose = await t.state();
      t.equal(afterClose.activeDrawer, null, 'Pressroom closes cleanly');
      t.equal(afterClose.paused, false, 'drawerAutoPause auto-resumes in 1 click (no stranded Pause Curtain)');
      t.equal((await t.game('perfStats')).settledCacheRebuilds, rebuildsBefore, 'Zero settledCacheRebuilds when opening/closing drawer');
    },
  },
  {
    name: 'W6-S4-09: Post-Solve 48/44/56px Ribbons, 0.0px board shift, t=1009/1010/1011/1250 1-stamp FLIP, diagonal Landscape & 250ms skip guard',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.state();
      await t.game('newGame', { mode: 'vein', tier: 'easy' });
      const beforeBoard = await t.page.evaluate(() => {
        const r = document.getElementById('board-well').getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height };
      });
      const baseClock = (await t.state()).animClockMs;
      await t.game('act', 'triggerVictory', { newlyUnlockedClipping: 1 });

      const sampleStamps = async (offsetMs) => {
        await t.game('act', 'animAt', baseClock + offsetMs);
        return t.page.evaluate(() => {
          const cvEl = document.getElementById('broadsheet-canvas');
          const ctx = cvEl.getContext('2d');
          const cx = Math.round(cvEl.width * 0.25), cy = Math.round(cvEl.height * 0.35);
          const w = Math.round(cvEl.width * 0.50), h = Math.round(cvEl.height * 0.30);
          const d = ctx.getImageData(cx, cy, w, h).data;
          let red = 0;
          for (let i = 0; i < d.length; i += 4) if (d[i] > 130 && d[i] > d[i + 1] + 55 && d[i] > d[i + 2] + 55) red++;
          const flip = document.getElementById('victory-flip-stamp');
          const ribbon = document.getElementById('solved-ribbon');
          const rStamp = document.getElementById('solved-ribbon-stamp');
          const well = document.getElementById('board-well').getBoundingClientRect();
          const flipRect = flip && !flip.hidden ? flip.getBoundingClientRect() : null;
          return {
            canvasRedPx: red,
            flipVisible: Boolean(flip && !flip.hidden && getComputedStyle(flip).display !== 'none'),
            ribbonStampVisible: Boolean(rStamp && !rStamp.closest('[hidden]') && parseFloat(getComputedStyle(rStamp).opacity) > 0.9),
            ribbonH: ribbon ? Math.round(ribbon.getBoundingClientRect().height) : 0,
            boardX: well.left,
            boardY: well.top,
            flipRect: flipRect ? { left: flipRect.left, top: flipRect.top, width: flipRect.width, height: flipRect.height } : null,
            vf: window.__game.victoryFlipState(),
          };
        });
      };

      const s1009 = await sampleStamps(1009);
      t.expect(s1009.canvasRedPx > 20, `t=1009ms: Canvas owns Crimson-Brick stamp (${s1009.canvasRedPx} px)`);
      t.equal(s1009.flipVisible, false, 't=1009ms: DOM FLIP stamp hidden');
      t.equal(s1009.ribbonStampVisible, false, 't=1009ms: DOM ribbon stamp hidden');

      const s1010 = await sampleStamps(1010);
      t.equal(s1010.canvasRedPx, 0, 't=1010ms: Canvas stamp cleared cleanly');
      t.equal(s1010.flipVisible, true, 't=1010ms: DOM FLIP stamp owns exact 1-stamp frame');
      t.equal(s1010.ribbonStampVisible, false, 't=1010ms: DOM ribbon stamp still hidden during FLIP');
      t.expect(Math.abs(s1010.vf.flip.left - s1010.vf.sourceRect.left) <= 0.5 && Math.abs(s1010.vf.flip.top - s1010.vf.sourceRect.top) <= 0.5, 't=1010ms: <=0.5px FLIP rect continuity');

      const s1011 = await sampleStamps(1011);
      t.equal(s1011.canvasRedPx, 0, 't=1011ms: Canvas stamp remains clear');
      t.equal(s1011.flipVisible, true, 't=1011ms: DOM FLIP stamp glides toward ribbon');

      const s1250 = await sampleStamps(1250);
      t.equal(s1250.canvasRedPx, 0, 't=1250ms: Zero duplicate stamp on Canvas');
      t.equal(s1250.flipVisible, false, 't=1250ms: Floating FLIP stamp hidden on arrival');
      t.equal(s1250.ribbonStampVisible, true, 't=1250ms: Settled Post-Solve DOM ribbon displays mini-stamp');

      const s1600 = await sampleStamps(1600);
      t.equal(Math.abs(s1600.boardX - beforeBoard.x) < 0.5 && Math.abs(s1600.boardY - beforeBoard.y) < 0.5, true, `0.0px board shift across Victory (${beforeBoard.y} -> ${s1600.boardY})`);
      t.equal(s1600.ribbonH, t.viewport === 'desktop' ? 56 : 48, `Exact Post-Solve ribbon height (${s1600.ribbonH}px)`);
      await t.shot(`w6s409-solved-${t.viewport}`);

      // Live Zone-R 44x44px Menu button works on Post-Solve ribbon & offline Share Card leaks 0 solution digits
      await t.game('act', 'animAt', null);
      await t.page.click('#keepsake-share-btn');
      const shareText = await t.page.inputValue('#keepsake-share-text');
      t.expect(shareText.includes('The Central Avenue Press'), 'Offline Share Card renders broadsheet proof header');
      t.equal(/[1-9]{9}/.test(shareText), false, 'Offline Share Card leaks zero board digits');
      await t.page.click('#keepsake-share-close');

      await t.page.click('#btn-solved-menu');
      t.equal((await t.state()).activeDrawer, 'pressroom', 'Live Post-Solve Zone-R Menu opens Pressroom');
      await t.page.click('#btn-close-pressroom');

      // Victory-skip >= 360 ms enforces 250 ms Keepsake CTA arm guard
      await t.game('newGame', { mode: 'classic', tier: 'easy' });
      const skipBase = (await t.state()).animClockMs;
      await t.game('act', 'triggerVictory');
      await t.game('act', 'animAt', skipBase + 380);
      const skipRes = await t.game('act', 'skipVictory', { programmatic: false });
      t.equal(skipRes.ok, true, 'Victory skip succeeds at t=380ms (>=360ms)');
      await t.page.click('#keepsake-clipping-btn');
      t.equal((await t.state()).activeDrawer, null, '250ms ghost-click arm guard blocks premature Keepsake CTA click');
      await t.game('act', 'animAt', skipBase + 380 + 260);
      await t.game('act', 'animAt', null);
      await t.page.click('#keepsake-clipping-btn');
      t.equal((await t.state()).activeDrawer, 'scrapbook', 'Keepsake CTA arms cleanly after 250ms');
      await t.page.click('#btn-close-pressroom');

      // Mobile Landscape 844x335 diagonal FLIP + 44px Post-Solve Right-Pane ribbon
      if (t.viewport === 'mobile') {
        await t.page.setViewportSize({ width: 844, height: 335 });
        await t.game('newGame', { mode: 'vein', tier: 'easy' });
        const landBefore = await t.page.evaluate(() => document.getElementById('board-well').getBoundingClientRect().top);
        const landBase = (await t.state()).animClockMs;
        await t.game('act', 'triggerVictory');
        await t.game('act', 'animAt', landBase + 1100);
        const landMid = await t.page.evaluate(() => {
          const vf = window.__game.victoryFlipState();
          const ribbon = document.getElementById('landscape-solved-ribbon');
          const topBarHidden = getComputedStyle(document.getElementById('desk-top-bar')).display === 'none';
          return {
            isDiagonal: Boolean(vf.flip?.isDiagonal),
            dx: vf.flip?.dx || 0,
            dy: vf.flip?.dy || 0,
            ribbonH: ribbon ? Math.round(ribbon.getBoundingClientRect().height) : 0,
            topBarHidden,
            boardTop: document.getElementById('board-well').getBoundingClientRect().top,
          };
        });
        t.equal(landMid.topBarHidden, true, 'Mobile Landscape hides top bar above left 9x9 board');
        t.equal(landMid.isDiagonal, true, 'Mobile Landscape Victory FLIP travels diagonally to Right-Pane strip');
        t.expect(Math.abs(landMid.dx) > 24 && Math.abs(landMid.dy) > 12, `Diagonal delta dx=${landMid.dx.toFixed(1)}, dy=${landMid.dy.toFixed(1)}`);
        t.equal(landMid.ribbonH, 44, 'Mobile Landscape Post-Solve Right-Pane ribbon is exact 44px');
        t.expect(Math.abs(landMid.boardTop - landBefore) < 0.5, 'Mobile Landscape 0.0px board shift across Victory');
        await t.game('act', 'animAt', landBase + 1600);
        await t.shot('w6s409-solved-landscape-844x335');
        await t.game('act', 'animAt', null);
        await t.page.click('#btn-land-solved-menu');
        t.equal((await t.state()).activeDrawer, 'pressroom', 'Mobile Landscape Post-Solve Zone-R Menu opens Pressroom');
        await t.page.click('#btn-close-pressroom');
      }
    },
  },
];
