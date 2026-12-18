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
      const vRes = await t.game('act', 'triggerVictory', { newlyUnlockedClipping: 1 });
      const baseClock = vRes.victoryStartMs ?? (await t.state()).animClockMs;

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

      // Victory-skip >= 360 ms enforces 250 ms real wall-clock Keepsake CTA arm guard at 0 Hz idle (CD-WF6-13, zero animAt teleport)
      await t.game('newGame', { mode: 'classic', tier: 'easy' });
      const skipRes0 = await t.game('act', 'triggerVictory');
      const skipBase = skipRes0.victoryStartMs ?? (await t.state()).animClockMs;
      await t.game('act', 'animAt', skipBase + 380);
      await t.game('act', 'animAt', null);
      const skipRes = await t.game('act', 'skipVictory', { programmatic: false });
      t.equal(skipRes.ok, true, 'Victory skip succeeds at t=380ms (>=360ms)');
      await t.page.click('#keepsake-clipping-btn');
      t.equal((await t.state()).activeDrawer, null, '250ms ghost-click arm guard blocks premature Keepsake CTA click');
      await t.page.waitForTimeout(290);
      await t.page.click('#keepsake-clipping-btn');
      t.equal((await t.state()).activeDrawer, 'scrapbook', 'Keepsake CTA arms cleanly after 250ms real wall-clock wait at 0 Hz idle');
      await t.page.click('#btn-close-pressroom');

      // Mobile Landscape 844x335 diagonal FLIP + 44px Post-Solve Right-Pane ribbon
      if (t.viewport === 'mobile') {
        await t.page.setViewportSize({ width: 844, height: 335 });
        await t.game('newGame', { mode: 'vein', tier: 'easy' });
        const landBefore = await t.page.evaluate(() => document.getElementById('board-well').getBoundingClientRect().top);
        const landRes0 = await t.game('act', 'triggerVictory');
        const landBase = landRes0.victoryStartMs ?? (await t.state()).animClockMs;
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
  {
    name: 'W6-S2-12: 320x568 emergency header (<=312px), >=356px Scotch double-rule, zero 143F mobile slug & fluid 44px landscape strip',
    viewports: ['mobile'],
    async run(t) {
      await t.state();

      // 1. 320x568 emergency <356px portrait header (<=312px total: 98-104 + 106-112 + 44+2+44)
      await t.page.setViewportSize({ width: 320, height: 568 });
      await t.game('newGame', { mode: 'vein', tier: 'medium', dateKey: '2026-12-04' });
      await t.game('act', 'dismissConsult');
      await t.waitIdle();
      await t.shot('w6s212-active-320x568');

      const n320 = await t.page.evaluate(() => {
        const bar = document.getElementById('active-header-bar').getBoundingClientRect();
        const zoneL = document.getElementById('btn-edition').getBoundingClientRect();
        const zoneC = document.getElementById('hdr-ledger').getBoundingClientRect();
        const pauseR = document.getElementById('btn-pause').getBoundingClientRect();
        const menuR = document.getElementById('btn-menu').getBoundingClientRect();
        const l1 = document.getElementById('hdr-edition-l1').textContent.trim();
        const l2 = document.getElementById('hdr-edition-l2').textContent.trim();
        const l2FontPx = parseFloat(getComputedStyle(document.getElementById('hdr-edition-l2')).fontSize);
        const pureFontPx = parseFloat(getComputedStyle(document.getElementById('hdr-pure-badge')).fontSize);
        const mastheadVis = getComputedStyle(document.getElementById('desktop-masthead-band')).display !== 'none';
        const deskText = document.getElementById('desk-top-bar').innerText + ' ' + document.getElementById('whisper-strip').innerText;
        return {
          barW: Math.round(bar.width), barH: Math.round(bar.height),
          zoneLW: Math.round(zoneL.width), zoneLH: Math.round(zoneL.height),
          zoneCW: Math.round(zoneC.width), zoneCH: Math.round(zoneC.height),
          pauseW: Math.round(pauseR.width), menuW: Math.round(menuR.width),
          zoneRGap: Math.round(menuR.left - pauseR.right),
          l1, l2, l2FontPx, pureFontPx, mastheadVis,
          has143Slug: /143°?F|47 Vents/i.test(deskText),
          overlapLC: zoneL.right > zoneC.left + 0.5,
          overlapCR: zoneC.right > pauseR.left + 0.5,
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      t.expect(n320.barW <= 312, `320x568 header total width <= 312px (${n320.barW}px)`);
      t.equal(n320.barH, 48, '320x568 active header height is exact 48px');
      t.expect(n320.zoneLW >= 98 && n320.zoneLW <= 104 && n320.zoneLH === 44, `Zone L 98-104x44px (${n320.zoneLW}x${n320.zoneLH})`);
      t.expect(n320.zoneCW >= 106 && n320.zoneCW <= 112 && n320.zoneCH === 44, `Zone C 106-112x44px (${n320.zoneCW}x${n320.zoneCH})`);
      t.expect(n320.pauseW >= 44 && n320.menuW >= 44 && n320.zoneRGap >= 2, `Zone R 44+2+44 (${n320.pauseW}+${n320.zoneRGap}+${n320.menuW})`);
      t.equal(n320.l1, 'VEIN ▾', '320px Zone L line 1 displays VEIN ▾');
      t.equal(n320.l2, 'Dec 4·M', '320px Zone L line 2 pins compact Dec 4·M');
      t.expect(n320.l2FontPx >= 11 && n320.pureFontPx >= 11, `CD-WF5-03: 320px header labels >= 11px (l2=${n320.l2FontPx}px, pure=${n320.pureFontPx}px)`);
      t.equal(n320.overlapLC, false, 'Zero overlap between Zone L and Zone C at 320px');
      t.equal(n320.overlapCR, false, 'Zero overlap between Zone C and Zone R at 320px');
      t.equal(n320.mastheadVis, false, 'Zero active mobile mini-masthead (CD-WF5-04)');
      t.equal(n320.has143Slug, false, 'Zero 143°F whisper slug in active mobile chrome (CD-WF5-04)');
      t.expect(n320.overflowX <= 0, `Zero horizontal overflow at 320x568 (${n320.overflowX})`);

      // 2. >=356px portrait header (360x580 & 375x553): 'Dec 4 · Med' + Scotch double-rule bottom border
      for (const [w, h] of [[360, 580], [375, 553]]) {
        await t.page.setViewportSize({ width: w, height: h });
        await t.game('newGame', { mode: 'vein', tier: 'medium', dateKey: '2026-12-04' });
        const std = await t.page.evaluate(() => {
          const bar = document.getElementById('active-header-bar');
          const cs = getComputedStyle(bar);
          const after = getComputedStyle(bar, '::after');
          return {
            l2: document.getElementById('hdr-edition-l2').textContent.trim(),
            borderBottomW: parseFloat(cs.borderBottomWidth),
            afterH: parseFloat(after.height),
            scrollY: document.documentElement.scrollHeight - window.innerHeight,
            overflowX: document.documentElement.scrollWidth - window.innerWidth,
          };
        });
        t.equal(std.l2, 'Dec 4 · Med', `${w}x${h} displays standard Dec 4 · Med`);
        t.expect(std.borderBottomW >= 2 && std.afterH >= 0.9, `${w}x${h} renders Scotch double-rule bottom border`);
        t.expect(std.overflowX <= 0 && std.scrollY <= 1, `${w}x${h} fits with 0px scroll (ox=${std.overflowX}, sy=${std.scrollY})`);
      }
      await t.shot('w6s212-active-375x553');

      // 3. Fluid Mobile Landscape 44px Right-Pane strip (640x360, 667x355, 844x335 lr=44 sb=21)
      const landCases = [
        { w: 640, h: 360, lr: 0, sb: 0, expectCompact: true },
        { w: 667, h: 355, lr: 0, sb: 0, expectCompact: false },
        { w: 844, h: 335, lr: 44, sb: 21, expectCompact: false },
      ];
      for (const c of landCases) {
        await t.page.setViewportSize({ width: c.w, height: c.h });
        await t.page.evaluate(({ lr, sb }) => {
          document.documentElement.style.setProperty('--safe-left', `${lr}px`);
          document.documentElement.style.setProperty('--safe-right', `${lr}px`);
          document.documentElement.style.setProperty('--safe-bottom', `${sb}px`);
          window.dispatchEvent(new Event('resize'));
        }, { lr: c.lr, sb: c.sb });
        await t.game('newGame', { mode: 'vein', tier: 'medium', dateKey: '2026-12-04' });
        const land = await t.page.evaluate(() => {
          const strip = document.getElementById('landscape-active-bar').getBoundingClientRect();
          const ed = document.getElementById('btn-land-edition');
          const edR = ed.getBoundingClientRect();
          const ledR = document.getElementById('land-ledger').getBoundingClientRect();
          const pauseR = document.getElementById('btn-land-pause').getBoundingClientRect();
          const menuR = document.getElementById('btn-land-menu').getBoundingClientRect();
          const lm = window.__game.layoutMetrics();
          return {
            rightPaneW: lm.rightPaneWidthPx,
            stripH: Math.round(strip.height),
            edW: Math.round(edR.width), edH: Math.round(edR.height),
            pauseW: Math.round(pauseR.width), menuW: Math.round(menuR.width),
            edLabel1: document.getElementById('land-ed-l1').textContent.trim(),
            edLabel2Hidden: document.getElementById('land-ed-l2').hidden,
            edL2FontPx: parseFloat(getComputedStyle(document.getElementById('land-ed-l2')).fontSize),
            landStampFontPx: parseFloat(getComputedStyle(document.getElementById('land-solved-stamp')).fontSize),
            veinTextHidden: document.getElementById('land-vein-count').hidden,
            ariaLabel: ed.getAttribute('aria-label'),
            overlapEdLed: edR.right > ledR.left + 0.5,
            overlapLedPause: ledR.right > pauseR.left + 0.5,
            overflowX: document.documentElement.scrollWidth - window.innerWidth,
          };
        });
        t.equal(land.stripH, 44, `${c.w}x${c.h} landscape Right-Pane strip is exact 44px`);
        t.expect(land.edH >= 44 && land.pauseW >= 44 && land.menuW >= 44, `${c.w}x${c.h} strip buttons >= 44px`);
        t.equal(land.overlapEdLed, false, `${c.w}x${c.h} zero overlap Edition <-> Ledger`);
        t.equal(land.overlapLedPause, false, `${c.w}x${c.h} zero overlap Ledger <-> Pause`);
        t.expect(land.overflowX <= 0, `${c.w}x${c.h} zero horizontal overflow`);
        t.expect(land.edL2FontPx >= 11 && land.landStampFontPx >= 11, `${c.w}x${c.h} CD-WF5-03 landscape captions >= 11px (l2=${land.edL2FontPx}px, stamp=${land.landStampFontPx}px)`);
        t.expect(land.ariaLabel.includes('Thermal Vein') && land.ariaLabel.includes('Dec 4'), `${c.w}x${c.h} full static aria-label preserved`);
        if (c.expectCompact || land.rightPaneW < 285) {
          t.equal(land.edLabel1, 'Med ▾', `${c.w}x${c.h} (<285px) collapses to Med ▾`);
          t.equal(land.edLabel2Hidden, true, `${c.w}x${c.h} (<285px) hides line 2`);
          t.equal(land.veinTextHidden, false, `${c.w}x${c.h} (<285px) keeps compact 0/9 Vein count visible (W6-S4-05)`);
        }
      }
      await t.shot('w6s212-active-landscape-844x335');

      // >=125% zoom (Large Print 1.25x) also collapses landscape strip cleanly
      await t.game('act', 'setPrefs', { largePrint: true });
      const zoomCheck = await t.page.evaluate(() => ({
        compactAttr: document.documentElement.dataset.compactLandStrip,
        edLabel1: document.getElementById('land-ed-l1').textContent.trim(),
        veinTextHidden: document.getElementById('land-vein-count').hidden,
      }));
      t.equal(zoomCheck.compactAttr, 'true', '>=125% scale collapses landscape strip cleanly');
      t.equal(zoomCheck.edLabel1, 'Med ▾', '>=125% scale collapses edition button to Med ▾');
      t.equal(zoomCheck.veinTextHidden, false, '>=125% scale keeps compact 0/9 Vein count visible (W6-S4-05)');

      // Reset safe insets and largePrint
      await t.game('act', 'setPrefs', { largePrint: false });
      await t.page.evaluate(() => {
        document.documentElement.style.removeProperty('--safe-left');
        document.documentElement.style.removeProperty('--safe-right');
        document.documentElement.style.removeProperty('--safe-bottom');
      });
    },
  },
  {
    name: 'W6-P-N04: Cover+Banner 320x568/375x553 compression, compact Landscape chips, Band-3 768x541 Large-Print dock & <517px fallback',
    viewports: ['mobile'],
    async run(t) {
      await t.state();

      // 1. Standard 320x568 Cover: T-01 clamp(17px,5.4vw,24px), woodcut <= 36px, 0px scroll
      await t.page.setViewportSize({ width: 320, height: 568 });
      const c320 = await t.page.evaluate(() => {
        const titleSize = parseFloat(getComputedStyle(document.getElementById('cover-masthead')).fontSize);
        const almanacFontPx = parseFloat(getComputedStyle(document.getElementById('cover-almanac')).fontSize);
        const woodH = document.getElementById('cover-engraving-slot').getBoundingClientRect().height;
        const sheetH = document.querySelector('.cover-sheet').getBoundingClientRect().height;
        return {
          titleSize, almanacFontPx, woodH, sheetH,
          scrollY: document.documentElement.scrollHeight - window.innerHeight,
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      t.expect(c320.titleSize >= 17 && c320.titleSize <= 24.5, `320x568 T-01 title clamped 17..24px (${c320.titleSize.toFixed(1)}px)`);
      t.expect(c320.almanacFontPx >= 11, `CD-WF5-03: 320x568 .cover-almanac >= 11px (${c320.almanacFontPx}px)`);
      t.expect(c320.woodH <= 36.5, `320x568 Cover woodcut <= 36px (${c320.woodH.toFixed(1)}px)`);
      t.expect(c320.scrollY <= 1 && c320.overflowX <= 0, `320x568 Cover fits with 0px scroll (sy=${c320.scrollY}, ox=${c320.overflowX})`);

      // 2. Decision-1 Forward-Schema Wire Banner (schemaVersion: 99) replacing woodcut on 320x568, 375x553 & 640x360
      await t.page.evaluate(() => {
        localStorage.setItem('hsg-sudoku:save:v1', JSON.stringify({
          schemaVersion: 99, revision: 1, tabId: 'future', updatedAt: Date.now(),
        }));
      });
      await t.page.reload({ waitUntil: 'load' });
      await t.state();

      for (const [w, h] of [[320, 568], [375, 553]]) {
        await t.page.setViewportSize({ width: w, height: h });
        const bRes = await t.page.evaluate(() => {
          const woodHidden = document.getElementById('cover-engraving-slot').hidden;
          const wireVisible = !document.getElementById('cover-wire-banner').hidden;
          const sheetH = Math.round(document.querySelector('.cover-sheet').getBoundingClientRect().height);
          return {
            woodHidden, wireVisible, sheetH,
            scrollY: document.documentElement.scrollHeight - window.innerHeight,
            overflowX: document.documentElement.scrollWidth - window.innerWidth,
          };
        });
        t.equal(bRes.woodHidden, true, `${w}x${h}: Decision-1 Wire Banner replaces Cover woodcut`);
        t.equal(bRes.wireVisible, true, `${w}x${h}: Decision-1 Wire Banner visible`);
        t.expect(bRes.sheetH <= 510, `${w}x${h}: Cover+Banner height <= 510px (${bRes.sheetH}px)`);
        t.expect(bRes.scrollY <= 1 && bRes.overflowX <= 0, `${w}x${h}: Cover+Banner 0px scroll (sy=${bRes.scrollY}, ox=${bRes.overflowX})`);
      }
      await t.shot('w6pn04-cover-banner-375x553');

      // 3. Compact Landscape Cover (640x360, vw<720px): all 3 compact chips on one 44px row + left-col Banner <= 296px
      await t.page.setViewportSize({ width: 640, height: 360 });
      await t.game('act', 'setPrefs', { pureNewsprint: true });
      const lc = await t.page.evaluate(() => {
        const chips = ['chip-relaxed', 'chip-pure', 'chip-night'].map((id) => {
          const el = document.getElementById(id);
          const r = el.getBoundingClientRect();
          const visLabel = Array.from(el.querySelectorAll('span')).find((s) => getComputedStyle(s).display !== 'none')?.textContent.trim();
          return { id, top: Math.round(r.top), h: Math.round(r.height), label: visLabel };
        });
        const brandColH = Math.round(document.querySelector('.cover-col-brand').getBoundingClientRect().height);
        return {
          chips, brandColH,
          scrollY: document.documentElement.scrollHeight - window.innerHeight,
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      t.equal(lc.chips.map((c) => c.label).join(','), 'Relaxed,Pure,Night', '640x360 compact landscape chips show Relaxed/Pure/Night');
      t.expect(Math.max(...lc.chips.map((c) => c.top)) - Math.min(...lc.chips.map((c) => c.top)) <= 2, 'All 3 landscape Cover chips sit on one 44px row');
      t.expect(lc.brandColH <= 296, `640x360 landscape left-column Banner <= 296px (${lc.brandColH}px)`);
      t.expect(lc.scrollY <= 1 && lc.overflowX <= 0, `640x360 landscape Cover+Banner 0px scroll (sy=${lc.scrollY}, ox=${lc.overflowX})`);
      await t.shot('w6pn04-cover-landscape-640x360');

      // Clear forward-schema test seed and reload cleanly
      await t.page.evaluate(() => localStorage.removeItem('hsg-sudoku:save:v1'));
      await t.page.reload({ waitUntil: 'load' });
      await t.state();

      // 4. Band-3 768x541 Stacked Portrait Tablet with Large Print 1.25x & Hint State-A
      await t.page.setViewportSize({ width: 768, height: 541 });
      await t.game('newGame', { mode: 'classic', tier: 'easy' });
      await t.game('act', 'setPrefs', { largePrint: true });
      await t.game('act', 'hint');
      await t.shot('w6pn04-tablet-768x541-largeprint-hint');
      const tab = await t.page.evaluate(() => {
        const shellPadTop = parseFloat(getComputedStyle(document.getElementById('app-shell')).paddingTop);
        const dock = document.getElementById('consult-dock');
        const prose = document.querySelector('.consult-prose-scroll');
        const ctas = Array.from(document.querySelectorAll('#consult-actions button'));
        return {
          bp: window.__game.layoutMetrics().breakpoint,
          shellPadTop,
          dockVisible: !dock.hidden,
          bodyText: document.getElementById('consult-body').textContent.trim(),
          proseOverflowY: getComputedStyle(prose).overflowY,
          ctaCount: ctas.length,
          allCtasPinnedInView: ctas.every((b) => {
            const r = b.getBoundingClientRect();
            return r.height >= 43.5 && r.bottom <= window.innerHeight + 1;
          }),
          scrollY: document.documentElement.scrollHeight - window.innerHeight,
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      t.equal(tab.bp, 'tablet_portrait', '768x541 classifies as Band-3 tablet_portrait');
      t.equal(tab.shellPadTop, 4, 'Band-3 768x541 clamps veranda top margin to 4px');
      t.equal(tab.dockVisible, true, 'Hint State-A Consult Dock visible on 768x541');
      t.expect(tab.bodyText.length > 10, `Hint State-A renders real nudge prose ("${tab.bodyText}")`);
      t.equal(tab.proseOverflowY, 'auto', 'Band-3 State-A prose has overflow-y: auto');
      t.expect(tab.ctaCount >= 2 && tab.allCtasPinnedInView, 'Band-3 Large-Print 1.25x CTAs stay >=44px and unclipped inside viewport');
      t.expect(tab.scrollY <= 1 && tab.overflowX <= 0, `768x541 Large Print 1.25x fits with 0px scroll (sy=${tab.scrollY}, ox=${tab.overflowX})`);
      await t.game('act', 'setPrefs', { largePrint: false });
      await t.game('act', 'dismissConsult');

      // 5. Band-4 <517px split-screen emergency board scale-down (375x505) & <500px graceful scroll (375x480)
      await t.page.setViewportSize({ width: 375, height: 553 });
      const lm553 = await t.game('layoutMetrics');
      t.equal(lm553.emergencyCompact, false, '375x553 (>=517px) does NOT trigger emergency board scale-down');
      t.expect(lm553.cellCss >= 33, `375x553 preserves cellCss >= 33px (${lm553.cellCss}px)`);

      await t.page.setViewportSize({ width: 375, height: 505 });
      const lm505 = await t.game('layoutMetrics');
      t.equal(lm505.emergencyCompact, true, '375x505 (<517px) permits Band-4 emergency board scale-down');
      t.expect(lm505.cellCss >= 24 && lm505.cellCss < 33, `375x505 emergency cellCss in [24..32] (${lm505.cellCss}px)`);

      await t.page.setViewportSize({ width: 375, height: 480 });
      await t.game('layoutMetrics');
      const fb480 = await t.page.evaluate(() => ({
        scrollFallback: document.documentElement.dataset.scrollFallback,
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        minKeyH: Math.min(...Array.from(document.querySelectorAll('#desk-controls button')).map((b) => b.getBoundingClientRect().height)),
      }));
      t.equal(fb480.scrollFallback, 'true', '375x480 (<500px) engages graceful vertical scroll fallback');
      t.expect(fb480.overflowX <= 0, '375x480 keeps zero horizontal overflow');
      t.expect(fb480.minKeyH >= 43.5, `375x480 preserves >=44px external controls (${fb480.minKeyH.toFixed(1)}px)`);
    },
  },
  {
    name: 'W6-S2-01: 6-state Consult Dock (Visit-1 t=22s, Rung-2 Notes pulse, Rung-4 #513 Slot-3, BOARD_FULL_CONFLICT), Visit-1 Cover Chips & Pressroom 3 sections',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      // 1. Progressive Visit-1 Cover Move-0 Chips (totalSolves===0 hides Pure Newsprint)
      const boot = await t.state();
      t.equal(boot.screen, 'cover', 'Starts on Cover');
      const v1Chips = await t.page.evaluate(() => ({
        relaxedVis: !document.getElementById('chip-relaxed').hidden,
        nightVis: !document.getElementById('chip-night').hidden,
        pureHidden: document.getElementById('chip-pure').hidden,
      }));
      t.equal(v1Chips.relaxedVis && v1Chips.nightVis, true, 'Visit-1 Cover shows Relaxed & Night Lamp chips');
      t.equal(v1Chips.pureHidden, true, 'Visit-1 Cover hides Pure Newsprint chip until totalSolves >= 1');

      // 2. Visit-1 Turn-1 Single pre-focus (selectionSource=auto) + t=22s ONBOARDING_WHISPER + 0.0px shift on spareH=0 phones + yields on firstMoveArm
      if (t.viewport === 'mobile') await t.page.setViewportSize({ width: 375, height: 553 });
      await t.page.click('#cover-primary-cta');
      await t.waitIdle();
      const v1Desk = await t.state();
      t.expect(v1Desk.selectedCell >= 0 && v1Desk.givens[v1Desk.selectedCell] === 0, `Visit-1 pre-focuses empty Turn-1 Single (cell ${v1Desk.selectedCell})`);
      t.equal(v1Desk.selectionSource, 'auto', 'Visit-1 Turn-1 Single pre-focus sets selectionSource="auto"');
      t.equal(v1Desk.firstMoveArmed, false, 'Visit-1 auto-focus does not arm Move-0 clock');

      const yBeforeWhisper = await t.page.evaluate(() => document.getElementById('board-well').getBoundingClientRect().top);
      const adv = await t.game('act', 'advanceIdleMs', 22000);
      t.equal(adv.whisperFired, true, 't=22s idle fires Visit-1 ONBOARDING_WHISPER');
      const whisperUi = await t.page.evaluate(() => {
        const yAfter = document.getElementById('board-well').getBoundingClientRect().top;
        const dock = document.getElementById('consult-dock');
        const swap = document.getElementById('header-swap-ribbon');
        const sr = document.getElementById('sr-polite').textContent.trim();
        return {
          yAfter,
          dockState: dock.dataset.dockState,
          dockVisible: !dock.hidden,
          swapVisible: !swap.hidden,
          swapKind: swap.dataset.swapKind,
          swapText: document.getElementById('header-swap-text').textContent.trim(),
          dockText: document.getElementById('consult-body').textContent.trim(),
          sr,
        };
      });
      t.expect(Math.abs(whisperUi.yAfter - yBeforeWhisper) < 0.5, `0.0px board shift when ONBOARDING_WHISPER mounts (${yBeforeWhisper} -> ${whisperUi.yAfter})`);
      if (t.viewport === 'mobile') {
        t.equal(whisperUi.swapVisible && whisperUi.swapKind === 'whisper', true, '375x553 (spareH=0) mounts ONBOARDING_WHISPER via Header-Swap with 0.0px shift');
        t.expect(whisperUi.swapText.includes('only one legal number'), 'Visit-1 whisper copy matches Turn-1 Single');
      } else {
        t.equal(whisperUi.dockVisible && whisperUi.dockState === 'ONBOARDING_WHISPER', true, 'Desktop mounts ONBOARDING_WHISPER inside Consult Dock');
        t.expect(whisperUi.dockText.includes('only one legal number'), 'Visit-1 whisper copy matches Turn-1 Single');
      }
      t.expect(whisperUi.sr.includes('only one legal number'), 'Visit-1 whisper announces via #sr-polite');
      if (t.viewport === 'desktop') await t.shot('w6s201-visit1-whisper-desktop');

      // Yields immediately on firstMoveArm (placing a legal non-conflicting digit)
      const legalDigit = await t.page.evaluate((idx) => {
        const st = window.__game.getState();
        const r = Math.floor(idx / 9), c = idx % 9;
        const br = Math.floor(r / 3) * 3, bc = Math.floor(c / 3) * 3;
        const used = new Set();
        for (let k = 0; k < 9; k++) {
          used.add(st.grid[r * 9 + k]);
          used.add(st.grid[k * 9 + c]);
          used.add(st.grid[(br + Math.floor(k / 3)) * 9 + (bc + (k % 3))]);
        }
        for (let d = 1; d <= 9; d++) if (!used.has(d)) return d;
        return 1;
      }, v1Desk.selectedCell);
      await t.game('act', 'placeDigit', { cell: v1Desk.selectedCell, digit: legalDigit });
      const afterMove = await t.state();
      t.equal(afterMove.firstMoveArmed, true, 'First move arms edition');
      t.equal(afterMove.onboardingWhisper, null, 'ONBOARDING_WHISPER yields immediately on firstMoveArm');

      // 3. Restored Rung-2 First Medium Notes keycap pulse + #sr-polite
      await t.game('newGame', { mode: 'classic', tier: 'medium' });
      const rung2 = await t.page.evaluate(() => ({
        pulseAttr: document.querySelector('#desk-controls [data-ctrl="pencil"]')?.dataset.rung2Pulse,
        sr: document.getElementById('sr-polite').textContent.trim(),
        whisperKind: window.__game.getState().onboardingWhisper?.kind || null,
      }));
      t.equal(rung2.pulseAttr, 'true', 'First Medium issue pulses Notes keycap (data-rung2-pulse="true")');
      t.equal(rung2.whisperKind, 'rung2', 'First Medium mounts Rung-2 ONBOARDING_WHISPER');
      t.expect(/notes/i.test(rung2.sr), 'Rung-2 announces Notes cue via #sr-polite');
      await t.game('act', 'dismissConsult');

      // 4. Slot-3 Curated Intro Seed #513 ('Alpha Fault Primer') routing for veinSolves===0 leaving Slot 2 Daily untouched
      await t.game('scene', 'cover');
      await t.page.click('#cover-bypass-vein');
      await t.waitIdle();
      const primer = await t.state();
      t.equal(primer.isIntroSeed, true, 'veinSolves===0 Cover Vein CTA routes to curated Intro Seed #513');
      t.equal(primer.activeSlotIndex, 2, 'Intro Seed #513 mounts strictly in Slot 3 (index 2)');
      t.equal(primer.slots[1], null, 'Slot 2 (Thermal Vein Daily) remains completely untouched');
      t.equal(primer.selectedCell, 40, 'Alpha Fault Primer pre-focuses center cell (4,4) index 40');
      t.equal(primer.selectionSource, 'auto', 'Alpha Fault Primer pre-focus uses selectionSource="auto"');
      t.equal(primer.onboardingWhisper?.kind, 'rung4', 'Alpha Fault Primer mounts Rung-4 whisper');
      await t.game('act', 'openDrawer', 'editions');
      const veinCopy = await t.page.textContent('#ed-vein-summary');
      t.expect(veinCopy.includes('9 chamfered sage squares form one extra 1–9 group'), 'Edition Switcher preserves Thermal Vein chamfered-square summary (W6-S2-03)');
      await t.game('act', 'closeDrawer');

      // 5. Complete 1 solve -> Cover promotes Pure Newsprint chip + 1-line caption
      await t.game('act', 'triggerVictory');
      await t.game('act', 'animAt', (await t.state()).animClockMs + 1600);
      await t.game('act', 'animAt', null);
      await t.game('scene', 'cover');
      const v2Chips = await t.page.evaluate(() => ({
        pureVisible: !document.getElementById('chip-pure').hidden,
        captionHiddenBefore: document.getElementById('cover-pure-caption').hidden,
      }));
      t.equal(v2Chips.pureVisible, true, 'totalSolves >= 1 promotes Pure Newsprint chip onto Cover');
      t.equal(v2Chips.captionHiddenBefore, true, 'Pure Newsprint caption stays hidden while OFF');
      await t.page.click('#chip-pure');
      const capAfter = await t.page.evaluate(() => ({
        visible: !document.getElementById('cover-pure-caption').hidden,
        text: document.getElementById('cover-pure-caption').textContent.trim(),
      }));
      t.equal(capAfter.visible, true, 'Toggling Pure Newsprint ON reveals 1-line caption');
      t.equal(capAfter.text, 'Pure Newsprint: No peer highlights, digit counts, or auto-note cleanup.', 'Exact Pure Newsprint 1-line caption');
      await t.page.click('#chip-pure'); // reset Pure OFF

      // 6. Pressroom Tab 1: exact 3 Scotch-ruled sections, Desk Handedness label & Keyboard Controls disclosure
      await t.game('act', 'openDrawer', 'pressroom');
      const tab1 = await t.page.evaluate(() => {
        const secs = Array.from(document.querySelectorAll('#panel-settings .scotch-section'));
        const headings = secs.map((s) => s.querySelector('.section-heading')?.textContent.trim());
        const handedLabel = Array.from(document.querySelectorAll('#panel-settings .setting-label')).map((e) => e.textContent.trim());
        const discBtn = document.getElementById('btn-kbd-disclosure');
        return {
          sectionCount: secs.length,
          headings,
          hasHandedLabel: handedLabel.includes('Desk Handedness (Wide / Landscape)'),
          hasKbdDisclosure: Boolean(discBtn),
          kbdExpanded: discBtn?.getAttribute('aria-expanded'),
        };
      });
      t.equal(tab1.sectionCount, 3, 'Pressroom Tab 1 has exact 3 Scotch-ruled editorial sections');
      t.equal(tab1.headings.join('|'), 'Edition & Solving|Comfort & Accessibility|Issue & Device', 'Exact 3 Pressroom Tab 1 section titles');
      t.equal(tab1.hasHandedLabel, true, 'Desk Handedness labeled "Desk Handedness (Wide / Landscape)"');
      t.equal(tab1.hasKbdDisclosure, true, 'Keyboard Controls disclosure button mounted');
      await t.page.click('#btn-kbd-disclosure');
      const toggledExp = await t.page.getAttribute('#btn-kbd-disclosure', 'aria-expanded');
      t.equal(toggledExp, tab1.kbdExpanded === 'true' ? 'false' : 'true', 'Keyboard Controls 1-tap disclosure toggles cleanly');
      await t.game('act', 'closeDrawer');

      // 7. BOARD_FULL_CONFLICT Consult Dock state (81 filled with a duplicate clash)
      await t.game('newGame', { mode: 'classic', tier: 'easy' });
      const bfc = await t.page.evaluate(() => {
        const g = window.__game;
        // Solve 80 cells via applyHint / legal placements, then place a duplicate in the last empty cell
        let st = g.getState();
        let guard = 0;
        while (guard++ < 90) {
          const empties = [];
          for (let i = 0; i < 81; i++) if (st.grid[i] === 0) empties.push(i);
          if (empties.length <= 1) break;
          g.act('hint');
          g.act('hint');
          g.act('applyHint');
          st = g.getState();
        }
        const lastEmpty = st.grid.findIndex((v) => v === 0);
        if (lastEmpty >= 0) {
          // Pick a digit already present in the same row to force BOARD_FULL_CONFLICT
          const r = Math.floor(lastEmpty / 9);
          let clashDigit = 1;
          for (let c = 0; c < 9; c++) {
            const v = st.grid[r * 9 + c];
            if (v > 0) { clashDigit = v; break; }
          }
          g.act('placeDigit', { cell: lastEmpty, digit: clashDigit });
        }
        const dock = document.getElementById('consult-dock');
        const btnLabels = Array.from(document.querySelectorAll('#consult-actions button')).map((b) => b.textContent.trim());
        return {
          dockKind: g.getState().consultDock?.kind,
          dockAttr: dock.dataset.dockState,
          dockVisible: !dock.hidden,
          btnLabels,
        };
      });
      t.equal(bfc.dockKind, 'BOARD_FULL_CONFLICT', '81 filled cells with clash enters BOARD_FULL_CONFLICT state');
      t.equal(bfc.dockAttr, 'BOARD_FULL_CONFLICT', 'Consult Dock mounts BOARD_FULL_CONFLICT');
      t.equal(bfc.dockVisible, true, 'BOARD_FULL_CONFLICT Consult Dock is visible');
      t.equal(bfc.btnLabels.join('|'), 'Jump to Clash|Proofread Board', 'BOARD_FULL_CONFLICT exposes Jump to Clash & Proofread Board');
      await t.page.click('#consult-actions button');
      t.expect((await t.state()).selectedCell >= 0, 'Jump to Clash focuses a conflicting cell');
    },
  },
  {
    name: 'W6-S4-09 follow-up: Move-0 Pure Proofread guard, openDirectToDesk 0-write boot, >=11px labels, SFX graphite audition & >=60m timer',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle();

      // 1. Move-0 Pure Newsprint Proofread inline confirmation guard (CD-WF6-01, wf-6 §2.2)
      await t.game('act', 'setPrefs', { pureNewsprint: true });
      await t.game('newGame', { free: true, mode: 'classic', tier: 'easy' });
      await t.waitIdle();
      const pn0 = await t.state();
      t.equal(pn0.pureNewsprintEligible, true, 'Pure Newsprint Move-0 starts eligible');
      t.equal(pn0.cleanInkEligible, true, 'Clean Ink starts eligible');
      t.equal(pn0.proofreadCount, 0, 'proofreadCount starts 0');

      // Clicking Check button opens inline confirmation without reading solution[] or forfeiting seals
      await t.page.click('#desk-controls [data-ctrl="proofread"]');
      const promptInfo = await t.page.evaluate(() => {
        const st = window.__game.getState();
        const dock = document.getElementById('consult-dock');
        const body = document.getElementById('consult-body')?.textContent?.trim() || '';
        const btns = Array.from(document.querySelectorAll('#consult-actions button')).map((b) => b.textContent.trim());
        return {
          pendingKind: st.pendingConfirmation?.kind || null,
          proofreadCount: st.proofreadCount,
          cleanInk: st.cleanInkEligible,
          pure: st.pureNewsprintEligible,
          dockVisible: Boolean(dock && !dock.hidden),
          body,
          btns,
          scrollY: document.documentElement.scrollHeight - window.innerHeight,
        };
      });
      t.equal(promptInfo.pendingKind, 'proofread_pure_newsprint', 'UI Check triggers proofread_pure_newsprint pendingConfirmation');
      t.equal(promptInfo.dockVisible, true, 'Consult Dock shows Move-0 Pure Newsprint confirmation');
      t.expect(promptInfo.body.includes('forfeits Clean Ink & Pure Newsprint seals'), `Exact confirmation copy ("${promptInfo.body}")`);
      t.equal(promptInfo.btns.join('|'), 'Check Board Now|Keep Solving', 'Confirmation exposes Check Board Now & Keep Solving');
      t.equal(promptInfo.proofreadCount, 0, 'Unconfirmed Check does NOT run Proofread');
      t.equal(promptInfo.cleanInk && promptInfo.pure, true, 'Unconfirmed Check preserves Clean Ink & Pure Newsprint');
      t.expect(promptInfo.scrollY <= 1, `Move-0 confirmation causes 0px scroll (sy=${promptInfo.scrollY})`);

      // Clicking [Keep Solving] cancels cleanly preserving seals
      await t.page.click('#consult-actions button:nth-child(2)');
      const afterCancel = await t.state();
      t.equal(afterCancel.pendingConfirmation, null, '[Keep Solving] clears pendingConfirmation');
      t.equal(afterCancel.proofreadCount, 0, 'Cancel leaves proofreadCount=0');
      t.equal(afterCancel.cleanInkEligible && afterCancel.pureNewsprintEligible, true, 'Cancel preserves Clean Ink & Pure Newsprint');

      // Pressing C key on desktop opens guard and Escape cancels cleanly
      if (t.viewport === 'desktop') {
        await t.page.keyboard.press('c');
        t.equal((await t.state()).pendingConfirmation?.kind, 'proofread_pure_newsprint', 'Keyboard C opens Pure Proofread confirmation');
        await t.page.keyboard.press('Escape');
        t.equal((await t.state()).pendingConfirmation, null, 'Escape cancels Pure Proofread confirmation');
        t.equal((await t.state()).cleanInkEligible, true, 'Escape cancel preserves Clean Ink');
      }

      // Clicking Check -> [Check Board Now] executes Proofread & forfeits seals
      await t.page.click('#desk-controls [data-ctrl="proofread"]');
      await t.page.click('#consult-actions button:first-child');
      const afterConfirm = await t.state();
      t.equal(afterConfirm.pendingConfirmation, null, 'Confirm clears pendingConfirmation');
      t.equal(afterConfirm.proofreadCount, 1, 'Confirmed Check increments proofreadCount=1');
      t.equal(afterConfirm.cleanInkEligible, false, 'Confirmed Check forfeits Clean Ink');
      t.equal(afterConfirm.pureNewsprintEligible, false, 'Confirmed Check forfeits Pure Newsprint');
      t.expect(afterConfirm.consultDock?.kind === 'PROOFREAD_CLEAN' || afterConfirm.consultDock?.kind === 'PROOFREAD_ERRORS', 'Confirmed Check shows Proofread result');
      await t.game('act', 'dismissConsult');
      await t.game('act', 'setPrefs', { pureNewsprint: false });

      // 2. CD-WF5-03 >=11px micro-labels & coarse-pointer .kbd-hint rule
      const typoAudit = await t.page.evaluate(() => {
        const fsOf = (sel) => {
          const el = document.querySelector(sel);
          return el ? parseFloat(getComputedStyle(el).fontSize) : 0;
        };
        const cssText = Array.from(document.querySelectorAll('style')).map((s) => s.textContent).join('\n');
        return {
          digitRem: fsOf('#desk-controls .digit-rem'),
          pauseEyebrow: fsOf('.pause-eyebrow'),
          keepsakeKicker: fsOf('#keepsake-clip-kicker'),
          swState: fsOf('#qs-sfx-toggle .sw-state'),
          kbdHint: fsOf('#desk-controls .kbd-hint'),
          hasCoarseKbdRule: /@media\s*\(hover:\s*none\)\s*and\s*\(pointer:\s*coarse\)\s*\{[^}]*\.kbd-hint[^}]*display:\s*none/i.test(cssText),
        };
      });
      t.expect(typoAudit.digitRem >= 11, `CD-WF5-03 .digit-rem >= 11px (${typoAudit.digitRem}px)`);
      t.expect(typoAudit.pauseEyebrow >= 11, `CD-WF5-03 .pause-eyebrow >= 11px (${typoAudit.pauseEyebrow}px)`);
      t.expect(typoAudit.keepsakeKicker >= 11, `CD-WF5-03 .keepsake-clip-kicker >= 11px (${typoAudit.keepsakeKicker}px)`);
      t.expect(typoAudit.swState >= 11, `CD-WF5-03 .sw-state >= 11px (${typoAudit.swState}px)`);
      t.equal(typoAudit.hasCoarseKbdRule, true, 'CD-WF5-03 coarse-pointer media query hides .kbd-hint');
      if (t.viewport === 'desktop') {
        t.expect(typoAudit.kbdHint >= 11 && typoAudit.kbdHint <= 12, `Desktop .kbd-hint calibrated to >=11px WCAG floor (${typoAudit.kbdHint}px)`);
      }

      // 3. Pressroom SFX slider auditions with #2 graphite tap (sfx_inscribe_digit) in S5b, never sfx_ui_keycap
      await t.page.click('#btn-menu');
      const sfxAudit = await t.page.evaluate(() => {
        const beforeLen = window.__game.audioTrace().length;
        const sl = document.getElementById('qs-sfx-slider');
        sl.value = '85';
        sl.dispatchEvent(new Event('input', { bubbles: true }));
        const added = window.__game.audioTrace().slice(beforeLen);
        return {
          musicState: window.__game.getState().audioState.musicState,
          hasGraphiteAudition: added.some((e) => e.cueId === 'sfx_inscribe_digit' && e.auditionTap === true),
          hasKeycapDoubleTap: added.some((e) => e.cueId === 'sfx_ui_keycap'),
        };
      });
      t.equal(sfxAudit.musicState, 'S5b_AUDIO_AUDITION', 'SFX slider transitions Pause muffle to S5b_AUDIO_AUDITION');
      t.equal(sfxAudit.hasGraphiteAudition, true, 'SFX slider fires #2 graphite audition tap (sfx_inscribe_digit)');
      t.equal(sfxAudit.hasKeycapDoubleTap, false, 'SFX slider never fires redundant sfx_ui_keycap');
      // Also check .clip-era >= 11px inside Scrapbook tab
      await t.page.click('#tab-scrapbook');
      const clipEraPx = await t.page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('#scrapbook-grid .clip-era')).fontSize));
      t.expect(clipEraPx >= 11, `CD-WF5-03 .clip-era >= 11px (${clipEraPx}px)`);
      await t.page.click('#btn-close-pressroom');

      // 4. openDirectToDesk returning-player boot with 0 localStorage writes + >=60m timer formatting (desktop)
      if (t.viewport === 'desktop') {
        const draftPick = await t.page.evaluate(() => {
          const st = window.__game.getState();
          const cell = st.givens.findIndex((v) => v === 0);
          return { cell, digit: 1 };
        });
        await t.game('act', 'placeDigit', draftPick);
        await t.game('act', 'setPrefs', { openDirectToDesk: true });
        // Patch elapsedMs=3,900,000 ms (1:05:00) inside initScript right before boot (after prior pagehide flush) and spy on boot writes
        await t.page.addInitScript(() => {
          const raw = localStorage.getItem('hsg-sudoku:save:v1');
          if (raw) {
            const doc = JSON.parse(raw);
            const s = doc.slots && doc.slots[doc.activeSlotIndex];
            if (s) s.elapsedMs = 3900000;
            localStorage.setItem('hsg-sudoku:save:v1', JSON.stringify(doc));
          }
          window.__bootSetItemCount = 0;
          const orig = Storage.prototype.setItem;
          Storage.prototype.setItem = function (...args) {
            window.__bootSetItemCount += 1;
            return orig.apply(this, args);
          };
        });
        await t.page.reload({ waitUntil: 'load' });
        await t.waitIdle();
        const directBoot = await t.page.evaluate(() => ({
          screen: window.__game.getState().screen,
          timerRunning: window.__game.getState().timerRunning,
          elapsedAtBoot: window.__game.getState().elapsedMs,
          deskHidden: document.getElementById('broadsheet-desk').hidden,
          coverHidden: document.getElementById('front-cover').hidden,
          bootWrites: window.__bootSetItemCount,
          timerText: document.getElementById('hdr-timer')?.textContent?.trim(),
        }));
        t.equal(directBoot.screen, 'desk', 'CD-WF2-09: openDirectToDesk boots returning player directly to Desk');
        t.equal(directBoot.timerRunning, true, 'OD-W3-04: reload into active firstMoveArmed draft immediately arms timerRunning=true');
        t.equal(directBoot.deskHidden, false, 'Desk visible immediately on openDirectToDesk boot');
        t.equal(directBoot.coverHidden, true, 'Cover bypassed cleanly on openDirectToDesk boot');
        t.equal(directBoot.bootWrites, 0, 'Ruling 10: openDirectToDesk boot performs 0 localStorage writes');
        t.expect(/^1:05:0\d$/.test(directBoot.timerText), `Timer formats >=60m cleanly (${directBoot.timerText})`);
        // Verify live 1 Hz timer display ticks upward without requiring any extra move
        await t.page.waitForFunction(
          (initialText) => {
            const cur = document.getElementById('hdr-timer')?.textContent?.trim();
            return Boolean(cur && cur !== initialText);
          },
          directBoot.timerText,
          { timeout: 3000 },
        );
        const ticked = await t.page.evaluate(() => ({
          timerText: document.getElementById('hdr-timer')?.textContent?.trim(),
          elapsedMs: window.__game.getState().elapsedMs,
        }));
        t.expect(ticked.elapsedMs > directBoot.elapsedAtBoot, `OD-W3-04: reloaded draft elapsedMs advances live (${directBoot.elapsedAtBoot} -> ${ticked.elapsedMs}, label=${ticked.timerText})`);

        // 5. OD-W3-04: Keyboard M dual-mutes SFX & Music and restores prior Music state cleanly on unmute
        await t.game('act', 'setPrefs', { sfxEnabled: true, musicEnabled: true });
        await t.page.keyboard.press('m');
        const mutedBoth = await t.state();
        t.equal(mutedBoth.sfxEnabled, false, 'OD-W3-04: M shortcut mutes SFX');
        t.equal(mutedBoth.musicEnabled, false, 'OD-W3-04: M shortcut also mutes Music when Music was ON');
        t.equal(mutedBoth.audioState.sfxEnabled, false, 'WebAudio sfxEnabled synced OFF');
        t.equal(mutedBoth.audioState.musicEnabled, false, 'WebAudio musicEnabled synced OFF');

        await t.page.keyboard.press('m');
        const restoredBoth = await t.state();
        t.equal(restoredBoth.sfxEnabled, true, 'OD-W3-04: second M press restores SFX ON');
        t.equal(restoredBoth.musicEnabled, true, 'OD-W3-04: second M press preserves prior Music ON state');

        // When Music was OFF, M mutes SFX and unmute keeps Music OFF (OQ-WF4-01 safety)
        await t.game('act', 'setPrefs', { sfxEnabled: true, musicEnabled: false });
        await t.page.keyboard.press('m');
        t.equal((await t.state()).sfxEnabled, false, 'M mutes SFX when Music is OFF');
        await t.page.keyboard.press('m');
        const restoredSfxOnly = await t.state();
        t.equal(restoredSfxOnly.sfxEnabled, true, 'Unmute restores SFX ON');
        t.equal(restoredSfxOnly.musicEnabled, false, 'Unmute keeps Music OFF when Music was previously OFF');

        // 6. OD-W3-04: Custom dry-matte .pica-slider appearance & >=44px touch target across Daylight & Night Lamp
        await t.page.click('#btn-menu');
        const sliderAudit = await t.page.evaluate(() => {
          const sfx = document.getElementById('qs-sfx-slider');
          const cs = getComputedStyle(sfx);
          const r = sfx.getBoundingClientRect();
          return {
            appearance: cs.appearance || cs.webkitAppearance,
            height: Math.round(r.height),
            width: Math.round(r.width),
          };
        });
        t.equal(sliderAudit.appearance, 'none', 'OD-W3-04: .pica-slider removes native OS range chrome (appearance: none)');
        t.expect(sliderAudit.height >= 44 && sliderAudit.width >= 44, `OD-W3-04: .pica-slider preserves >=44px touch target (${sliderAudit.width}x${sliderAudit.height})`);
        await t.shot('odw304-pressroom-sliders-daylight');
        await t.game('act', 'setTheme', 'night_lamp');
        await t.shot('odw304-pressroom-sliders-night');
        await t.game('act', 'setTheme', 'daylight');
        await t.page.click('#btn-close-pressroom');
      }
    },
  },
  {
    name: 'W6-S1-12 / Wave-5E: Real-time idle guards, blur/pause timer fairness, 0px keypad jump, 390x844 Proofread & Stage-2 numerals',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.game('newGame', { mode: 'classic', tier: 'easy' });
      await t.waitIdle();

      // 1. Desktop 0px keypad shift when Hint / Proofread mounts & intact State-B header (W6-S1-10 / CD-WF6-16)
      if (t.viewport === 'desktop') {
        const beforeY = await t.page.evaluate(() => Math.round(document.getElementById('desk-controls').getBoundingClientRect().top));
        await t.page.click('[data-ctrl="hint"]');
        if ((await t.state()).pendingConfirmation) await t.page.locator('#consult-actions button').first().click();
        await t.page.waitForTimeout(120);
        const afterHintY = await t.page.evaluate(() => Math.round(document.getElementById('desk-controls').getBoundingClientRect().top));
        t.equal(afterHintY, beforeY, `Desktop keypad Y stays anchored 0px when Hint opens (${beforeY} -> ${afterHintY})`);

        // Advance to Stage-2 (Explain Why) and verify Stage-3 350ms real wall-clock debounce at 0 Hz idle (W6-S5-04 / CD-WF6-13)
        const explainBtn = t.page.locator('#consult-actions button', { hasText: /Explain|Show/i }).first();
        if (await explainBtn.count()) await explainBtn.click();
        await t.waitIdle();
        const immediateApply = await t.page.evaluate(() => window.__game.act('applyHint', { fromUi: true }));
        t.equal(immediateApply.debounced || immediateApply.ok === false, true, 'Stage-3 Hint Apply rejects immediate click (<350ms real time)');
        await t.page.waitForTimeout(390);
        // Click Let Me Try and confirm Desktop #active-header-bar stays visible (CD-WF6-16)
        const letMeTryBtn = t.page.locator('#consult-actions button', { hasText: /Let Me Try/i }).first();
        if (await letMeTryBtn.count()) {
          await letMeTryBtn.click();
          const hdrVisible = await t.page.evaluate(() => !document.getElementById('active-header-bar').hidden);
          t.equal(hdrVisible, true, 'Desktop Hint State-B preserves #active-header-bar intact');
        }
        const closeBtn = t.page.locator('#consult-close-btn');
        if (await closeBtn.isVisible()) await closeBtn.click();

        // 2. Real-time blur auto-pause & Pause->Restart timer resume (W6-S3-01 / W6-P-N02 / CD-WF6-14)
        await t.page.evaluate(() => {
          const st = window.__game.getState();
          const emptyIdx = st.givens.findIndex((g) => g === 0);
          window.__game.act('selectCell', emptyIdx);
          window.__game.act('placeDigit', { cell: emptyIdx, digit: 1 });
          window.dispatchEvent(new Event('blur'));
        });
        const pausedAfterBlur = await t.page.evaluate(() => ({
          paused: window.__game.getState().paused,
          curtainHidden: document.getElementById('pause-curtain').hidden,
        }));
        t.equal(pausedAfterBlur.paused, true, 'Window blur auto-pauses active desk');
        t.equal(pausedAfterBlur.curtainHidden, false, 'Window blur mounts #pause-curtain immediately');
        await t.page.click('#pause-btn-restart');
        await t.page.click('#pause-restart-go');
        const afterRestart = await t.state();
        t.equal(afterRestart.paused, false, 'Pause -> Restart Issue clears paused state (CD-WF6-14)');

        // 3. Idle real-time 320ms Digit-First long-press lock without destructive digit placement (W6-P-N01 / CD-WF6-13)
        await t.waitIdle();
        const emptyCountBefore = await t.page.evaluate(() => window.__game.getState().grid.filter((v) => v === 0).length);
        const key5 = t.page.locator('[data-ctrl="digit"][data-digit="5"]');
        const box5 = await key5.boundingBox();
        await t.page.mouse.move(box5.x + box5.width / 2, box5.y + box5.height / 2);
        await t.page.mouse.down();
        await t.page.waitForTimeout(370);
        await t.page.mouse.up();
        const afterHold = await t.page.evaluate(() => ({
          locked: window.__game.getState().digitFirstLocked,
          emptyCount: window.__game.getState().grid.filter((v) => v === 0).length,
        }));
        t.equal(afterHold.locked, 5, 'Idle >=320ms real-time hold locks Digit-First on 5');
        t.equal(afterHold.emptyCount, emptyCountBefore, 'Long-press release does not destructively inscribe a digit');
      }

      // 4. Mobile Portrait 390x844 Proofread >=36px prose & 0px overlap with .desk-controls (W6-S5-01 / CD-WF6-16)
      if (t.viewport === 'mobile') {
        await t.page.setViewportSize({ width: 390, height: 844 });
        await t.game('newGame', { mode: 'classic', tier: 'easy' });
        await t.page.evaluate(() => {
          const st = window.__game.getState();
          let n = 0;
          for (let i = 0; i < 81 && n < 3; i++) {
            if (!st.givens[i]) { window.__game.act('selectCell', i); window.__game.act('placeDigit', { cell: i, digit: ((i % 9) + 1) }); n++; }
          }
        });
        await t.page.click('[data-ctrl="proofread"]');
        if ((await t.state()).pendingConfirmation) await t.page.locator('#consult-actions button').first().click();
        await t.page.waitForTimeout(200);
        const dockGeo = await t.page.evaluate(() => {
          const dock = document.getElementById('consult-dock').getBoundingClientRect();
          const prose = document.querySelector('#consult-dock .consult-prose-scroll').getBoundingClientRect();
          const ctrls = document.getElementById('desk-controls').getBoundingClientRect();
          return {
            dockHidden: document.getElementById('consult-dock').hidden,
            proseH: Math.round(prose.height),
            gapToControls: Math.round(ctrls.top - dock.bottom),
          };
        });
        t.equal(dockGeo.dockHidden, false, 'Mobile 390x844 Proofread dock visible');
        t.expect(dockGeo.proseH >= 36, `Mobile 390x844 Proofread prose height >=36px (got ${dockGeo.proseH}px)`);
        t.expect(dockGeo.gapToControls >= 0, `Mobile 390x844 Proofread dock has 0px overlap with .desk-controls (gap=${dockGeo.gapToControls}px)`);
      }
    },
  },
];

import { solveMvr } from '../src/core/transforms.js';

for (const theme of ['daylight','night_lamp']) for (const kind of ['art','plain','forced']) {
  tests.push({
    name: `First Medium invitation survives dismissal on the Notes face, ${theme} ${kind}`,
    url:'index.html?art='+(kind==='plain'?0:1),
    initScript:()=>localStorage.clear(),
    async run(t) {
      const { page } = t;
      if (t.viewport === 'mobile') await page.setViewportSize({width:320,height:568});
      const act = (...args) => t.game('act',...args);
      const button = page.locator('#desk-controls [data-ctrl="pencil"]');
      const open = () => t.game('newGame',{mode:'classic',tier:'medium',dateKey:'2026-12-12'});
      const label = [t.viewport,theme,kind].join('-');
      await page.emulateMedia({forcedColors:kind==='forced'?'active':'none',colorScheme:theme==='daylight'?'light':'dark',
        reducedMotion:kind==='art'?'no-preference':'reduce'});
      await act('setPrefs',{theme,inputStyle:'smart'});
      await open();
      await t.waitIdle();
      async function face(state, cue, pressed) {
        const info = await button.evaluate(b=>{
          const mark = getComputedStyle(b,'::after'), style=getComputedStyle(b);
          const targets = [b,...document.querySelectorAll('#active-header-bar button, #header-swap-ribbon button')].map(x=>x.getBoundingClientRect())
            .filter(r=>r.width).map(r=>[r.width,r.height]);
          return {rails:mark.borderInlineStartStyle, width:mark.borderInlineStartWidth,ink:mark.borderInlineStartColor,
            pressed:b.ariaPressed, background:style.backgroundColor, image:style.borderImageSource.split('/').pop(),
            focus:b.matches(':focus-visible') && style.outlineStyle!=='none',targets};
        });
        t.log(JSON.stringify({label,state,info}));
        t.equal([info.rails,info.width,info.pressed],[cue?'double':'none',cue?'3px':'0px',String(pressed)],label+' '+state);
        t.expect(info.targets.length>1 && info.targets.every(([w,h])=>w>=44 && h>=44),label+' Notes and header contacts');
        await t.shot(label+'-'+state);
        return info;
      }
      const idle=await face('invited',true,false);
      await act('dismissConsult');
      await page.keyboard.press('Tab');
      await button.focus();
      t.expect((await face('focused',true,false)).focus,'focus outline separate from rails');
      await button.press('Enter');
      const active=await face('active',false,true);
      t.expect(active.background!==idle.background || active.image!==idle.image,'distinct pressed face');
      const start=await t.state(), cell=start.grid.indexOf(0), digit=solveMvr(start.givens,'classic')[cell];
      await act('selectCell',{cell,toggleDeselect:false});
      await page.locator('#desk-controls [data-digit="'+digit+'"]').click();
      t.equal((await t.state()).manualNotes[cell],1<<(digit-1),'one legal note');
      await act('togglePencil',false);
      await open();
      await t.waitIdle();
      await face('return',false,false);
    }
  });
}
