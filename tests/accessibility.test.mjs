export const tests = [
  {
    name: 'W5-S5-01: 1-stop WAI-ARIA roving grid (9 rows x 81 cells, <=0.5px sync), Skip link, inert Pause/Drawer focus traps & debounced live regions',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.state();
      await t.game('newGame', { mode: 'vein', tier: 'easy' });
      await t.waitIdle();

      // 1. Verify WAI-ARIA grid hierarchy: 1 role="grid" -> 9 role="row" -> 81 role="gridcell", 1 Tab stop, <=0.5px sync
      const gridAudit = await t.page.evaluate(() => {
        const grid = document.getElementById('grid-overlay');
        const rows = Array.from(grid.querySelectorAll(':scope > [role="row"]'));
        const cells = Array.from(grid.querySelectorAll('[role="gridcell"]'));
        const tab0 = cells.filter((c) => c.tabIndex === 0);
        const tabNeg = cells.filter((c) => c.tabIndex === -1);
        const well = document.getElementById('board-well').getBoundingClientRect();
        const lm = window.__game.layoutMetrics();
        const st = window.__game.getState();

        let maxAlignDelta = 0;
        let givenReadonlyOk = true;
        for (let i = 0; i < cells.length; i++) {
          const r = cells[i].getBoundingClientRect();
          const row = Math.floor(i / 9), col = i % 9;
          const expL = well.left + (col === 0 ? 0 : Math.floor((lm.colX[col - 1] + lm.cellCss + lm.colX[col]) / 2));
          const expT = well.top + (row === 0 ? 0 : Math.floor((lm.rowY[row - 1] + lm.cellCss + lm.rowY[row]) / 2));
          maxAlignDelta = Math.max(maxAlignDelta, Math.abs(r.left - expL), Math.abs(r.top - expT));
          const isGiven = (st.givens[i] | 0) !== 0;
          if (isGiven && cells[i].getAttribute('aria-readonly') !== 'true') givenReadonlyOk = false;
          if (!isGiven && cells[i].hasAttribute('aria-readonly')) givenReadonlyOk = false;
        }
        const hubLabel = cells[40].getAttribute('aria-label') || '';
        const timerAttr = document.getElementById('hdr-timer').getAttribute('aria-live');
        const timerRole = document.getElementById('hdr-timer').getAttribute('role');
        return {
          gridRole: grid.getAttribute('role'),
          rowCount: rows.length,
          rowsOrdered: rows.every((r, idx) => r.getAttribute('aria-rowindex') === String(idx + 1) && r.querySelectorAll('[role="gridcell"]').length === 9),
          cellCount: cells.length,
          tab0Count: tab0.length,
          tabNegCount: tabNeg.length,
          maxAlignDelta,
          givenReadonlyOk,
          hubLabel,
          timerRole,
          timerAttr,
        };
      });
      t.equal(gridAudit.gridRole, 'grid', 'Grid container carries role="grid"');
      t.equal(gridAudit.rowCount, 9, 'Grid owns exact 9 direct role="row" containers');
      t.equal(gridAudit.rowsOrdered, true, 'All 9 rows have aria-rowindex 1..9 and 9 gridcells each');
      t.equal(gridAudit.cellCount, 81, '81 role="gridcell" buttons mounted');
      t.equal(gridAudit.tab0Count, 1, '1-stop roving tabindex: exactly 1 cell holds tabindex="0"');
      t.equal(gridAudit.tabNegCount, 80, '80 cells hold tabindex="-1"');
      t.expect(gridAudit.maxAlignDelta <= 0.5, `Canvas-to-ARIA alignment <= 0.5px (got ${gridAudit.maxAlignDelta.toFixed(2)}px)`);
      t.equal(gridAudit.givenReadonlyOk, true, 'Givens carry aria-readonly="true" and mutable cells omit it');
      t.expect(gridAudit.hubLabel.includes('Thermal Vein Hub'), `Center cell (4,4) labels Thermal Vein Hub (${gridAudit.hubLabel})`);
      t.equal(gridAudit.timerRole, 'timer', 'Timer has role="timer"');
      t.equal(gridAudit.timerAttr, 'off', 'Timer has aria-live="off" (zero 1 Hz speech spam)');

      // 2. Skip-to-Board link focuses active roving gridcell & Arrow/Home/End move single tabindex="0"
      await t.page.evaluate(() => document.querySelector('.skip-link').click());
      const afterSkip = await t.page.evaluate(() => ({
        role: document.activeElement?.getAttribute('role'),
        tabIndex: document.activeElement?.tabIndex,
      }));
      t.equal(afterSkip.role, 'gridcell', 'Skip to Board moves focus directly onto active gridcell');
      t.equal(afterSkip.tabIndex, 0, 'Focused gridcell is the roving tabIndex="0" stop');

      await t.page.keyboard.press('Control+Home');
      await t.page.keyboard.press('ArrowRight');
      await t.page.keyboard.press('ArrowDown');
      const afterNav = await t.page.evaluate(() => {
        const cells = Array.from(document.querySelectorAll('#grid-overlay [role="gridcell"]'));
        return {
          activeCell: Number(document.activeElement?.dataset.cell),
          selectedCell: window.__game.getState().selectedCell,
          tab0Idx: cells.findIndex((c) => c.tabIndex === 0),
          tab0Count: cells.filter((c) => c.tabIndex === 0).length,
        };
      });
      t.equal(afterNav.activeCell, 10, 'Ctrl+Home -> ArrowRight -> ArrowDown lands on cell 10 (R2C2)');
      t.equal(afterNav.selectedCell, 10, 'Selected cell syncs with roving focus');
      t.equal(afterNav.tab0Idx, 10, 'Roving tabindex="0" tracks active cell 10');
      t.equal(afterNav.tab0Count, 1, 'Exactly 1 tabindex="0" cell remains after navigation');

      // 3. Strict inert Pause Curtain trap & focus restoration
      await t.page.focus('#btn-pause');
      await t.page.click('#btn-pause');
      const pauseTrap = await t.page.evaluate(() => ({
        curtainVisible: !document.getElementById('pause-curtain').hidden,
        topBarInert: document.getElementById('desk-top-bar').hasAttribute('inert'),
        gridInert: document.getElementById('grid-overlay').hasAttribute('inert'),
        railInert: document.getElementById('desk-rail').hasAttribute('inert'),
        gridAriaHidden: document.getElementById('grid-overlay').getAttribute('aria-hidden'),
        activeId: document.activeElement?.id,
      }));
      t.equal(pauseTrap.curtainVisible, true, 'Pause Curtain opens');
      t.equal(pauseTrap.topBarInert && pauseTrap.gridInert && pauseTrap.railInert, true, 'All background desk regions carry strict inert under Pause Curtain');
      t.equal(pauseTrap.gridAriaHidden, 'true', 'Grid carries aria-hidden="true" under Pause Curtain');
      t.equal(pauseTrap.activeId, 'btn-resume', 'Pause Curtain moves focus to Resume Edition');

      // Shift+Tab wraps cleanly inside Pause Curtain without escaping to inert background
      await t.page.keyboard.press('Shift+Tab');
      const wrappedInPause = await t.page.evaluate(() => Boolean(document.getElementById('pause-curtain').contains(document.activeElement)));
      t.equal(wrappedInPause, true, 'Shift+Tab traps focus strictly inside Pause Curtain');

      await t.page.keyboard.press('Escape');
      const afterResume = await t.page.evaluate(() => ({
        curtainHidden: document.getElementById('pause-curtain').hidden,
        gridInert: document.getElementById('grid-overlay').hasAttribute('inert'),
        activeId: document.activeElement?.id,
      }));
      t.equal(afterResume.curtainHidden, true, 'Escape resumes Pause Curtain');
      t.equal(afterResume.gridInert, false, 'inert cleared from grid on resume');
      t.equal(afterResume.activeId, 'btn-pause', 'Focus restores to trigger #btn-pause on resume');

      // 4. Strict inert Drawer trap & focus restoration
      const menuSelector = t.viewport === 'desktop' ? '#btn-menu' : '#btn-menu';
      await t.page.focus(menuSelector);
      await t.page.click(menuSelector);
      const drawerTrap = await t.page.evaluate(() => ({
        deskInert: document.getElementById('broadsheet-desk').hasAttribute('inert'),
        deskAriaHidden: document.getElementById('broadsheet-desk').getAttribute('aria-hidden'),
        insideDrawer: Boolean(document.getElementById('drawer-pressroom').contains(document.activeElement)),
      }));
      t.equal(drawerTrap.deskInert, true, 'Background #broadsheet-desk carries strict inert while Pressroom Drawer is open');
      t.equal(drawerTrap.deskAriaHidden, 'true', 'Background #broadsheet-desk carries aria-hidden="true" under Drawer');
      t.equal(drawerTrap.insideDrawer, true, 'Focus moves inside Pressroom Drawer on open');

      await t.page.keyboard.press('Escape');
      const afterDrawerClose = await t.page.evaluate(() => ({
        deskInert: document.getElementById('broadsheet-desk').hasAttribute('inert'),
        activeId: document.activeElement?.id,
        paused: window.__game.getState().paused,
      }));
      t.equal(afterDrawerClose.deskInert, false, 'inert removed from #broadsheet-desk on Drawer close');
      t.equal(afterDrawerClose.paused, false, 'drawerAutoPause auto-resumes in 1 action');
      t.equal(afterDrawerClose.activeId, 'btn-menu', 'Focus restores cleanly to trigger #btn-menu');
    },
  },
  {
    name: 'W6-P-N03: Enter/Space gridcell parity, Arrows+Numpad, WASD, Occupied-Cell Pencil ON, Ctrl+C guard & WCAG 2.1.4 Single-Key OFF',
    viewports: ['desktop'],
    async run(t) {
      await t.state();
      await t.game('newGame', { mode: 'classic', tier: 'easy' });
      await t.waitIdle();

      // Locate one empty mutable cell, one Given cell, and a legal candidate digit
      const fixtures = await t.page.evaluate(() => {
        const st = window.__game.getState();
        const emptyCell = st.givens.findIndex((v) => v === 0);
        const givenCell = st.givens.findIndex((v) => v !== 0);
        const givenDigit = st.givens[givenCell];
        const row = Math.floor(emptyCell / 9), col = emptyCell % 9;
        const br = Math.floor(row / 3) * 3, bc = Math.floor(col / 3) * 3;
        const used = new Set();
        for (let i = 0; i < 9; i++) {
          used.add(st.grid[row * 9 + i]);
          used.add(st.grid[i * 9 + col]);
          used.add(st.grid[(br + Math.floor(i / 3)) * 9 + (bc + (i % 3))]);
        }
        let legalD = 1;
        for (let d = 1; d <= 9; d++) if (!used.has(d)) { legalD = d; break; }
        const conflictD = givenDigit;
        return { emptyCell, givenCell, givenDigit, legalD, conflictD };
      });

      // 1. Enter/Space on gridcell in Cell-First: NEVER deselects, announces full state via #sr-polite
      await t.game('act', 'selectCell', { cell: fixtures.emptyCell, source: 'user', toggleDeselect: false });
      await t.page.evaluate((idx) => document.querySelector(`[data-cell="${idx}"]`).focus(), fixtures.emptyCell);
      await t.page.keyboard.press('Enter');
      const afterEnterCf = await t.page.evaluate((idx) => ({
        sel: window.__game.getState().selectedCell,
        focused: Number(document.activeElement?.dataset.cell),
        sr: document.getElementById('sr-polite').textContent.trim(),
        expectedRow: Math.floor(idx / 9) + 1,
      }), fixtures.emptyCell);
      t.equal(afterEnterCf.sel, fixtures.emptyCell, 'Cell-First Enter preserves selection (NEVER deselects)');
      t.equal(afterEnterCf.focused, fixtures.emptyCell, 'Cell-First Enter keeps focus on gridcell');
      t.expect(afterEnterCf.sr.includes(`Row ${afterEnterCf.expectedRow}`), `Cell-First Enter announces cell state via #sr-polite ("${afterEnterCf.sr}")`);

      // 2. Enter/Space in Digit-First commits & toggle-erases locked digit
      await t.game('act', 'lockDigit', fixtures.legalD);
      await t.page.keyboard.press('Space');
      t.equal((await t.state()).grid[fixtures.emptyCell], fixtures.legalD, 'Digit-First Space commits locked digit on empty cell');
      await t.page.keyboard.press('Enter');
      t.equal((await t.state()).grid[fixtures.emptyCell], 0, 'Digit-First Enter toggle-erases matching mutable digit');
      await t.game('act', 'lockDigit', 0);

      // 3. Ctrl+C global modifier guard MUST NOT fire Proofread or forfeit Clean Ink!
      await t.page.keyboard.press('Control+c');
      const afterCtrlC = await t.state();
      t.equal(afterCtrlC.proofreadCount, 0, 'Ctrl+C MUST NOT fire Editorial Proofread');
      t.equal(afterCtrlC.cleanInkEligible, true, 'Ctrl+C preserves Clean Ink seal');

      // 4. Occupied-cell Pencil ON & Shift+Digit1-9 -> safe no-op with #sr-polite feedback (respecting 250ms throttle); Given -> R4 refusal + #sr-assertive
      await t.page.keyboard.press(`Digit${fixtures.legalD}`);
      t.equal((await t.state()).grid[fixtures.emptyCell], fixtures.legalD, 'Digit key places player digit');
      await t.page.keyboard.press(`Shift+Digit${(fixtures.legalD % 9) + 1}`);
      await t.page.waitForFunction(() => /Erase before adding notes/i.test(document.getElementById('sr-polite')?.textContent || ''), null, { timeout: 2000 });
      const occCheck = await t.page.evaluate((idx) => ({
        val: window.__game.getState().grid[idx],
        sr: document.getElementById('sr-polite').textContent.trim(),
      }), fixtures.emptyCell);
      t.equal(occCheck.val, fixtures.legalD, 'Shift+Digit on occupied player cell is a safe no-op');
      t.expect(/Erase before adding notes/i.test(occCheck.sr), `Occupied player cell Shift+Digit announces #sr-polite ("${occCheck.sr}")`);

      await t.game('act', 'selectCell', { cell: fixtures.givenCell, source: 'user', toggleDeselect: false });
      await t.page.evaluate((idx) => document.querySelector(`[data-cell="${idx}"]`).focus(), fixtures.givenCell);
      await t.page.keyboard.press(`Shift+Digit${(fixtures.givenDigit % 9) + 1}`);
      await t.page.waitForFunction(() => /Printed given/i.test(document.getElementById('sr-assertive')?.textContent || ''), null, { timeout: 2000 });
      const givCheck = await t.page.evaluate(() => document.getElementById('sr-assertive').textContent.trim());
      t.expect(/Printed given/i.test(givCheck), `Shift+Digit on Given fires R4 refusal #sr-assertive ("${givCheck}")`);

      // 5. 'Arrows + Numpad' preset end-to-end
      await t.game('act', 'setPrefs', { keyboardPreset: 'arrows_numpad' });
      await t.game('act', 'selectCell', { cell: fixtures.emptyCell, source: 'user', toggleDeselect: false });
      await t.page.evaluate((idx) => document.querySelector(`[data-cell="${idx}"]`).focus(), fixtures.emptyCell);
      await t.page.keyboard.press('Numpad0');
      t.equal((await t.state()).grid[fixtures.emptyCell], 0, 'Arrows+Numpad Numpad0 erases cell');
      await t.page.keyboard.press('NumpadAdd');
      t.equal((await t.state()).pencilMode, true, 'Arrows+Numpad NumpadAdd toggles Notes ON');
      await t.page.keyboard.press(`Numpad${fixtures.legalD}`);
      t.equal(((await t.state()).manualNotes[fixtures.emptyCell] & (1 << (fixtures.legalD - 1))) !== 0, true, 'Arrows+Numpad Numpad1-9 toggles note when Notes ON');
      await t.page.keyboard.press('NumpadMultiply');
      t.equal((await t.state()).pencilMode, false, 'Arrows+Numpad NumpadMultiply toggles Notes OFF');
      await t.page.keyboard.press('NumpadSubtract');
      t.equal((await t.state()).manualNotes[fixtures.emptyCell], 0, 'Arrows+Numpad NumpadSubtract runs Undo');
      await t.page.keyboard.press('NumpadDivide');
      t.expect((await t.state()).pendingConfirmation?.message.includes('Clean Ink'), 'Divide asks before spending');
      await t.page.keyboard.press('Shift+Tab');
      await t.page.keyboard.press('Enter');
      t.equal((await t.state()).consultDock.kind, 'HINT_A', 'Arrows+Numpad NumpadDivide triggers Smart Hint');
      // 3rd hint press caps at Stage 2 (never auto-applies Stage 3)
      await t.page.keyboard.press('NumpadDivide');
      t.equal((await t.state()).consultDock.stage, 2, '2nd Hint advances to Stage 2');
      await t.page.keyboard.press('NumpadDivide');
      t.equal((await t.state()).consultDock.stage, 2, '3rd Hint caps strictly at Stage 2 (never auto-applies Stage 3)');
      await t.page.keyboard.press('Escape');
      await t.page.keyboard.press('Escape');

      // 6. Left-handed 'WASD' preset end-to-end
      await t.game('act', 'setPrefs', { keyboardPreset: 'wasd' });
      await t.page.keyboard.press('Control+Home');
      await t.page.keyboard.press('d');
      await t.page.keyboard.press('s');
      t.equal((await t.state()).selectedCell, 10, 'WASD d+s moves from R1C1 to R2C2 (cell 10)');
      await t.page.keyboard.press('q');
      t.equal((await t.state()).pencilMode, true, 'WASD Q toggles Notes ON');
      await t.page.keyboard.press('q');
      t.equal((await t.state()).pencilMode, false, 'WASD Q toggles Notes OFF');
      await t.game('act', 'selectCell', { cell: fixtures.emptyCell, source: 'user', toggleDeselect: false });
      await t.page.keyboard.press(`Digit${fixtures.legalD}`);
      await t.page.keyboard.press('x');
      t.equal((await t.state()).digitFirstLocked, fixtures.legalD, 'WASD X locks selected digit');
      await t.page.keyboard.press('x');
      t.equal((await t.state()).digitFirstLocked, 0, 'WASD X unlocks digit');
      await t.page.keyboard.press('e');
      t.equal((await t.state()).grid[fixtures.emptyCell], 0, 'WASD E erases cell');
      await t.page.keyboard.press('r');
      t.equal((await t.state()).grid[fixtures.emptyCell], fixtures.legalD, 'WASD R runs Undo');
      await t.page.keyboard.press('t');
      t.equal((await t.state()).grid[fixtures.emptyCell], 0, 'WASD T runs Redo');
      await t.page.keyboard.press('f');
      t.equal((await t.state()).consultDock.kind, 'HINT_A', 'WASD F opens Hint');
      await t.page.keyboard.press('g');
      t.equal((await t.state()).proofreadCount >= 1, true, 'WASD G runs Editorial Proofread');
      await t.page.keyboard.press('Escape');
      await t.page.keyboard.press('p');
      t.equal((await t.state()).paused, true, 'WASD P pauses edition');
      await t.page.keyboard.press('p');
      t.equal((await t.state()).paused, false, 'WASD P resumes edition');

      // 7. WCAG 2.1.4 Single-Key Shortcuts: OFF disables single letters while keeping Arrows/Digits/Backspace/Ctrl+Z/Y
      await t.game('act', 'setPrefs', { keyboardPreset: 'standard', singleKeyShortcuts: false });
      const beforeOff = await t.state();
      await t.page.keyboard.press('n');
      await t.page.keyboard.press('p');
      await t.page.keyboard.press('h');
      const afterOffLetters = await t.state();
      t.equal(afterOffLetters.pencilMode, beforeOff.pencilMode, 'Single-Key OFF ignores N');
      t.equal(afterOffLetters.paused, false, 'Single-Key OFF ignores P');
      t.equal(afterOffLetters.consultDock.kind, 'IDLE', 'Single-Key OFF ignores H');

      await t.page.keyboard.press('ArrowRight');
      t.expect((await t.state()).selectedCell !== beforeOff.selectedCell, 'Single-Key OFF keeps Arrow navigation active');
      await t.game('act', 'selectCell', { cell: fixtures.emptyCell, source: 'user', toggleDeselect: false });
      await t.page.keyboard.press(`Digit${fixtures.legalD}`);
      t.equal((await t.state()).grid[fixtures.emptyCell], fixtures.legalD, 'Single-Key OFF keeps Digits active');
      await t.page.keyboard.press('Control+z');
      t.equal((await t.state()).grid[fixtures.emptyCell], 0, 'Single-Key OFF keeps Ctrl+Z Undo active');
      await t.game('act', 'setPrefs', { singleKeyShortcuts: true });
    },
  },
  {
    name: 'W5-S5-03: Live dark & light forced-colors Canvas+DOM woodcut polarity sync, Large Print 1.25x & 125/150/200% font-only zoom reflow',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.state();
      await t.game('newGame', { mode: 'vein', tier: 'easy' });
      await t.waitIdle();

      // Helper: sample Canvas cell background luminance, woodcut filter & HCM active button polarity (W6-S4-01 / W6-P-N03)
      const sampleHcmState = () => t.page.evaluate(() => {
        let probeImg = document.getElementById('test-woodcut-probe');
        if (!probeImg) {
          probeImg = document.createElement('img');
          probeImg.id = 'test-woodcut-probe';
          probeImg.className = 'woodcut-img';
          probeImg.alt = '';
          document.getElementById('cover-engraving-slot').appendChild(probeImg);
        }
        let hlProbe = document.getElementById('test-hcm-hl-probe');
        if (!hlProbe) {
          hlProbe = document.createElement('button');
          hlProbe.id = 'test-hcm-hl-probe';
          hlProbe.style.cssText = 'position:fixed;left:-9999px;background:Highlight;color:HighlightText;border:3px solid Highlight';
          document.body.appendChild(hlProbe);
        }
        const cv = document.getElementById('broadsheet-canvas');
        const ctx = cv.getContext('2d');
        const lm = window.__game.layoutMetrics();
        const sx = Math.min(cv.width - 1, Math.round((lm.colX[0] + 6) * lm.effectiveDpr));
        const sy = Math.min(cv.height - 1, Math.round((lm.topBleedPx + lm.rowY[0] + 6) * lm.effectiveDpr));
        const px = ctx.getImageData(sx, sy, 1, 1).data;
        const luma = 0.2126 * px[0] + 0.7152 * px[1] + 0.0722 * px[2];
        const st = window.__game.getState();
        const hlCs = getComputedStyle(hlProbe);
        const bodyBg = getComputedStyle(document.body).backgroundColor;
        const readBtn = (sel) => {
          const el = document.querySelector(sel);
          if (!el) return null;
          const cs = getComputedStyle(el);
          const kbd = el.querySelector('.kbd-hint');
          const kbdVisible = Boolean(kbd && getComputedStyle(kbd).display !== 'none' && kbd.textContent.trim().length > 0);
          return {
            bg: cs.backgroundColor,
            fg: cs.color,
            bw: parseFloat(cs.borderTopWidth) || 0,
            kbdColor: kbdVisible ? getComputedStyle(kbd).color : null,
          };
        };
        return {
          forcedColors: st.forcedColors,
          woodcutInvert: st.woodcutInvert,
          datasetInvert: document.documentElement.dataset.woodcutInvert,
          woodcutFilter: getComputedStyle(probeImg).filter,
          canvasRgb: [px[0], px[1], px[2]],
          canvasLuma: Math.round(luma),
          hlBg: hlCs.backgroundColor,
          hlFg: hlCs.color,
          bodyBg,
          notesBtn: readBtn('[data-ctrl="pencil"][aria-pressed="true"]'),
          hintBtn: readBtn('[data-ctrl="hint"][aria-pressed="true"]'),
          consultPrimary: readBtn('#consult-actions .btn-primary-sm'),
        };
      });

      // Turn Notes ON & open Smart Hint so W6-S4-01 active HCM button polarity is verified live
      await t.game('act', 'togglePencil', true);
      await t.game('act', 'hint');
      await t.waitIdle();

      // 1. Dark HCM (forcedColors: 'active', colorScheme: 'dark') with saved theme = 'daylight':
      //    Live matchMedia listener MUST automatically invert woodcuts, paint Canvas dark, and apply Highlight to active Notes/Hint/.btn-primary-sm
      await t.game('act', 'setTheme', 'daylight');
      await t.page.emulateMedia({ forcedColors: 'active', colorScheme: 'dark' });
      await t.waitFrames(2);
      const darkHcm = await sampleHcmState();
      t.equal(darkHcm.forcedColors, true, 'Dark HCM detects forced-colors: active');
      t.equal(darkHcm.woodcutInvert, true, 'Dark HCM forces woodcutInvert=true even when theme is daylight');
      t.equal(darkHcm.datasetInvert, 'true', 'data-woodcut-invert="true" applied in dark HCM');
      t.expect(darkHcm.woodcutFilter.includes('hsg-night-woodcut'), `Dark HCM toggles #hsg-night-woodcut filter (${darkHcm.woodcutFilter})`);
      t.expect(darkHcm.canvasLuma < 80, `Dark HCM Canvas eliminates cream glare (canvas rgb=${darkHcm.canvasRgb.join(',')}, luma=${darkHcm.canvasLuma})`);
      t.expect(darkHcm.hlBg !== darkHcm.bodyBg, `W6-S4-01 Dark HCM Highlight (${darkHcm.hlBg}) distinct from Canvas (${darkHcm.bodyBg})`);
      if (darkHcm.notesBtn) {
        t.equal(darkHcm.notesBtn.bg, darkHcm.hlBg, `W6-S4-01 Dark HCM active Notes uses Highlight bg (${darkHcm.notesBtn.bg} vs ${darkHcm.hlBg})`);
        t.equal(darkHcm.notesBtn.fg, darkHcm.hlFg, 'W6-S4-01 Dark HCM active Notes uses HighlightText fg');
        t.expect(darkHcm.notesBtn.bw >= 2.5, `W6-S4-01 Dark HCM active Notes has 3px Highlight border (${darkHcm.notesBtn.bw}px)`);
        if (darkHcm.notesBtn.kbdColor) t.equal(darkHcm.notesBtn.kbdColor, darkHcm.hlFg, 'W6-S4-01 Dark HCM active Notes .kbd-hint uses HighlightText');
      }
      if (darkHcm.hintBtn) {
        t.equal(darkHcm.hintBtn.bg, darkHcm.hlBg, `W6-S4-01 Dark HCM active Hint uses Highlight bg (${darkHcm.hintBtn.bg} vs ${darkHcm.hlBg})`);
        t.equal(darkHcm.hintBtn.fg, darkHcm.hlFg, 'W6-S4-01 Dark HCM active Hint uses HighlightText fg');
        t.expect(darkHcm.hintBtn.bw >= 2.5, `W6-S4-01 Dark HCM active Hint has 3px Highlight border (${darkHcm.hintBtn.bw}px)`);
      }
      t.expect(Boolean(darkHcm.consultPrimary), 'W6-S4-01 Dark HCM Consult Dock .btn-primary-sm mounted');
      if (darkHcm.consultPrimary) {
        t.equal(darkHcm.consultPrimary.bg, darkHcm.hlBg, 'W6-S4-01 Dark HCM .btn-primary-sm uses Highlight bg');
        t.equal(darkHcm.consultPrimary.fg, darkHcm.hlFg, 'W6-S4-01 Dark HCM .btn-primary-sm uses HighlightText fg');
      }
      if (t.viewport === 'desktop') await t.shot('w5s503-dark-hcm-desktop');

      // 2. Light HCM (forcedColors: 'active', colorScheme: 'light') with saved theme = 'night_lamp':
      //    Live matchMedia listener MUST automatically disable woodcut invert, paint Canvas light, and preserve Highlight on active Notes/Hint/.btn-primary-sm
      await t.game('act', 'setTheme', 'night_lamp');
      await t.page.emulateMedia({ forcedColors: 'active', colorScheme: 'light' });
      await t.waitFrames(2);
      const lightHcm = await sampleHcmState();
      t.equal(lightHcm.forcedColors, true, 'Light HCM detects forced-colors: active');
      t.equal(lightHcm.woodcutInvert, false, 'Light HCM forces woodcutInvert=false even when theme is night_lamp');
      t.equal(lightHcm.datasetInvert, 'false', 'data-woodcut-invert="false" applied in light HCM');
      t.equal(lightHcm.woodcutFilter, 'none', 'Light HCM disables #hsg-night-woodcut filter');
      t.expect(lightHcm.canvasLuma > 180, `Light HCM Canvas renders light OS surface (canvas rgb=${lightHcm.canvasRgb.join(',')}, luma=${lightHcm.canvasLuma})`);
      if (lightHcm.notesBtn) {
        t.equal(lightHcm.notesBtn.bg, lightHcm.hlBg, `W6-S4-01 Light HCM active Notes uses Highlight bg (${lightHcm.notesBtn.bg} vs ${lightHcm.hlBg})`);
        t.equal(lightHcm.notesBtn.fg, lightHcm.hlFg, 'W6-S4-01 Light HCM active Notes uses HighlightText fg');
        t.expect(lightHcm.notesBtn.bw >= 2.5, `W6-S4-01 Light HCM active Notes has 3px Highlight border (${lightHcm.notesBtn.bw}px)`);
      }
      if (lightHcm.hintBtn) {
        t.equal(lightHcm.hintBtn.bg, lightHcm.hlBg, `W6-S4-01 Light HCM active Hint uses Highlight bg (${lightHcm.hintBtn.bg} vs ${lightHcm.hlBg})`);
        t.equal(lightHcm.hintBtn.fg, lightHcm.hlFg, 'W6-S4-01 Light HCM active Hint uses HighlightText fg');
      }
      if (lightHcm.consultPrimary) {
        t.equal(lightHcm.consultPrimary.bg, lightHcm.hlBg, 'W6-S4-01 Light HCM .btn-primary-sm uses Highlight bg');
        t.equal(lightHcm.consultPrimary.fg, lightHcm.hlFg, 'W6-S4-01 Light HCM .btn-primary-sm uses HighlightText fg');
      }
      if (t.viewport === 'desktop') await t.shot('w5s503-light-hcm-desktop');

      // Restore normal media, Daylight theme, dismiss Hint & turn Notes OFF
      await t.page.emulateMedia({ forcedColors: 'none', colorScheme: 'light' });
      await t.game('act', 'setTheme', 'daylight');
      await t.game('act', 'dismissConsult');
      await t.game('act', 'togglePencil', false);
      const restored = await sampleHcmState();
      t.equal(restored.forcedColors, false, 'Exiting HCM restores forcedColors=false');
      t.equal(restored.woodcutInvert, false, 'Restored Daylight sets woodcutInvert=false');
      await t.page.evaluate(() => {
        document.getElementById('test-woodcut-probe')?.remove();
        document.getElementById('test-hcm-hl-probe')?.remove();
      });

      // 3. Large Print 1.25x reflow check (zero horizontal overflow, >=44px external controls)
      await t.game('act', 'setPrefs', { largePrint: true });
      const lp = await t.page.evaluate(() => ({
        attr: document.documentElement.dataset.largePrint,
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        minActionH: Math.min(...Array.from(document.querySelectorAll('#desk-controls .keycap-action')).map((b) => b.getBoundingClientRect().height)),
      }));
      t.equal(lp.attr, 'true', 'Large Print 1.25x attribute active');
      t.expect(lp.overflowX <= 0, `Large Print 1.25x zero horizontal overflow (ox=${lp.overflowX})`);
      t.expect(lp.minActionH >= 43.5, `Large Print 1.25x preserves >=44px Action Bar buttons (${lp.minActionH.toFixed(1)}px)`);
      await t.game('act', 'setPrefs', { largePrint: false });

      // 4. 125% (20px rem), 150% (24px rem), and 200% (32px rem) font-only zoom reflow
      const zoomCases = [
        { pct: 125, rootPx: 20, tier: 'compact_icon', expectIconPx: 16, expectIconsHidden: false },
        { pct: 150, rootPx: 24, tier: 'text_only', expectIconPx: 0, expectIconsHidden: true },
        { pct: 200, rootPx: 32, tier: 'text_only', expectIconPx: 0, expectIconsHidden: true },
      ];
      for (const z of zoomCases) {
        await t.page.evaluate((px) => {
          document.documentElement.style.fontSize = `${px}px`;
        }, z.rootPx);
        await t.game('act', 'syncTheme');
        const zm = await t.page.evaluate(() => {
          const actions = Array.from(document.querySelectorAll('#desk-controls .keycap-action'));
          const icons = actions.map((b) => b.querySelector('.icon'));
          const labels = actions.map((b) => Array.from(b.querySelectorAll('.act-label')).find((s) => getComputedStyle(s).display !== 'none'));
          // W6-S4-02: check zero intra-word splits (single-word labels stay single-line) & >=6px horizontal bezel clearance
          const labelGeom = actions.map((btn, idx) => {
            const sp = labels[idx];
            if (!sp) return { text: '', wrappedSingleWord: false, minInsetX: 99 };
            const br = btn.getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(sp);
            const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0.5 && r.height > 0.5);
            const txt = sp.textContent.trim();
            const isSingleWord = !/\s/.test(txt);
            const minLeft = rects.length ? Math.min(...rects.map((r) => r.left)) : br.left + 8;
            const maxRight = rects.length ? Math.max(...rects.map((r) => r.right)) : br.right - 8;
            return {
              text: txt,
              wrappedSingleWord: isSingleWord && rects.length > 1,
              minInsetX: Number(Math.min(minLeft - br.left, br.right - maxRight).toFixed(1)),
            };
          });
          const visBtns = Array.from(document.querySelectorAll('#desk-controls button, #consult-dock button'))
            .filter((b) => {
              const r = b.getBoundingClientRect();
              return r.width > 0 && r.height > 0 && getComputedStyle(b).visibility !== 'hidden';
            });
          return {
            zoomTier: document.documentElement.dataset.zoomTier,
            iconWidth: icons[0] ? Math.round(icons[0].getBoundingClientRect().width) : 0,
            allIconsHidden: icons.every((ic) => getComputedStyle(ic).display === 'none'),
            labelFontPx: labels[0] ? parseFloat(getComputedStyle(labels[0]).fontSize) : 0,
            minBtnH: Math.min(...actions.map((b) => b.getBoundingClientRect().height)),
            maxCtrlBottom: visBtns.length ? Number(Math.max(...visBtns.map((b) => b.getBoundingClientRect().bottom)).toFixed(1)) : 0,
            innerH: window.innerHeight,
            overflowX: document.documentElement.scrollWidth - window.innerWidth,
            labelGeom,
          };
        });
        t.equal(zm.zoomTier, z.tier, `${z.pct}% font zoom (${z.rootPx}px rem) sets data-zoom-tier="${z.tier}"`);
        t.expect(Math.abs(zm.labelFontPx - z.rootPx * 0.6875) <= 0.6, `${z.pct}% zoom Action Bar caption scales in rem (${zm.labelFontPx.toFixed(1)}px vs ${(z.rootPx * 0.6875).toFixed(1)}px)`);
        if (z.expectIconsHidden) {
          t.equal(zm.allIconsHidden, true, `${z.pct}% zoom (>=22px rem) hides Action Bar icons cleanly`);
        } else {
          t.equal(zm.iconWidth, z.expectIconPx, `${z.pct}% zoom (>=19px rem) steps Action Bar icons to 16px (${zm.iconWidth}px)`);
        }
        t.expect(zm.minBtnH >= 43.5, `${z.pct}% zoom preserves >=44px Action Bar buttons (${zm.minBtnH.toFixed(1)}px)`);
        t.expect(zm.overflowX <= 0, `${z.pct}% font zoom produces zero horizontal overflow (ox=${zm.overflowX})`);
        t.expect(zm.maxCtrlBottom <= zm.innerH + 1, `W6-S5-01: ${z.pct}% zoom keeps every visible control within viewport height (${zm.maxCtrlBottom} <= ${zm.innerH})`);
        if (z.pct === 200) {
          const splitWords = zm.labelGeom.filter((g) => g.wrappedSingleWord);
          const clippedBezels = zm.labelGeom.filter((g) => g.minInsetX < 6);
          t.equal(splitWords.length, 0, `W6-S4-02: 200% zoom has zero mid-word label splits (${JSON.stringify(splitWords)})`);
          t.equal(clippedBezels.length, 0, `W6-S4-02: 200% zoom preserves >=6px bezel clearance (${JSON.stringify(clippedBezels)})`);
          await t.shot(`w5s503-zoom-200-${t.viewport}`);
        }
      }

      // 5. W6-S5-01 / W6-P-N03: 200% zoom vertical containment sweep across 390x844, 360x680 (idle + Hint dock) & 640x360 mobile_landscape
      if (t.viewport === 'desktop') {
        const sweep = [
          { name: '390x844', w: 390, h: 844, checkHint: true, expectTwoState: true },
          { name: '360x680', w: 360, h: 680, checkHint: true, expectTwoState: true },
          { name: '640x360', w: 640, h: 360, checkHint: false, expectTwoState: true },
        ];
        try {
          await t.page.evaluate(() => { document.documentElement.style.fontSize = '32px'; });
          for (const vp of sweep) {
            await t.page.setViewportSize({ width: vp.w, height: vp.h });
            await t.game('act', 'syncTheme');
            await t.waitFrames(2);
            const idleGeom = await t.page.evaluate(() => {
              const btns = Array.from(document.querySelectorAll('#desk-controls button, #desk-top-bar button, #landscape-active-bar button'))
                .filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
              return {
                hintDockMode: window.__game.layoutMetrics().hintDockMode,
                maxBottom: btns.length ? Number(Math.max(...btns.map((b) => b.getBoundingClientRect().bottom)).toFixed(1)) : 0,
                minH: btns.length ? Number(Math.min(...btns.map((b) => b.getBoundingClientRect().height)).toFixed(1)) : 0,
                overflowX: document.documentElement.scrollWidth - window.innerWidth,
                innerH: window.innerHeight,
              };
            });
            if (vp.expectTwoState) {
              t.equal(idleGeom.hintDockMode, 'two_state', `W6-S5-01 (${vp.name} @200%): routes Consult Dock to two_state`);
            }
            t.expect(idleGeom.overflowX <= 0, `W6-S5-01 (${vp.name} @200% idle): zero horizontal overflow (ox=${idleGeom.overflowX})`);
            t.expect(idleGeom.maxBottom <= idleGeom.innerH + 1, `W6-S5-01 (${vp.name} @200% idle): all controls inside viewport (${idleGeom.maxBottom} <= ${idleGeom.innerH})`);
            t.expect(idleGeom.minH >= 43.5, `W6-S5-01 (${vp.name} @200% idle): all buttons >=44px (${idleGeom.minH}px)`);
            if (vp.checkHint) {
              await t.game('act', 'hint');
              await t.waitFrames(2);
              const hintGeom = await t.page.evaluate(() => {
                const dock = document.getElementById('consult-dock');
                const btns = Array.from(document.querySelectorAll('#consult-dock button'))
                  .filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
                return {
                  controlsHidden: Boolean(document.getElementById('desk-controls')?.hidden),
                  dockBottom: dock ? Number(dock.getBoundingClientRect().bottom.toFixed(1)) : 0,
                  maxBtnBottom: btns.length ? Number(Math.max(...btns.map((b) => b.getBoundingClientRect().bottom)).toFixed(1)) : 0,
                  innerH: window.innerHeight,
                };
              });
              t.equal(hintGeom.controlsHidden, true, `W6-S5-01 (${vp.name} @200% Hint): two_state swaps #desk-controls while Consult Dock is open`);
              t.expect(hintGeom.dockBottom <= hintGeom.innerH + 1 && hintGeom.maxBtnBottom <= hintGeom.innerH + 1, `W6-S5-01 (${vp.name} @200% Hint): Consult Dock stays above fold (dock=${hintGeom.dockBottom}, btn=${hintGeom.maxBtnBottom} <= ${hintGeom.innerH})`);
              await t.shot(`w10-zoom-200-${vp.name}-hint`);
              await t.game('act', 'dismissConsult');
            } else {
              await t.shot(`w10-zoom-200-${vp.name}`);
            }
          }
        } finally {
          await t.page.setViewportSize({ width: t.vp.width, height: t.vp.height });
        }
      }

      // Reset root fontSize cleanly
      await t.page.evaluate(() => { document.documentElement.style.fontSize = ''; });
      await t.game('act', 'syncTheme');
    },
  },
];
