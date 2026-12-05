// 22-Viewport Visual & Layout Matrix Playwright Suite for Central Avenue Sudoku (W3-B05 / W6-S4-11).
// Verifies:
//   (1) Full 22-viewport geometry invariants (0px scroll, 0px horizontal overflow, >=44x44px external targets,
//       <=0.5px Canvas-to-ARIA Voronoi alignment, exact 48/44/56px Post-Solve ribbons, 0.0px solved board shift);
//   (2) Core 7-viewport visual screenshots (320x568, 375x553, 360x580, 640x360, 844x335, 768x541, 1280x800)
//       across Daylight, Night Lamp, High Contrast, Cover + storageBlocked, and scene('solved');
//   (3) Live WCAG t.contrastReport() audit across Cover, Active Desk, and Solved in Daylight & Night Lamp.

const FIXED_DATE = '2026-12-04';

const MATRIX_22_VIEWPORTS = [
  { label: '320x568', w: 320, h: 568, lr: 0, sb: 0, ribbonH: 48 },
  { label: '360x580', w: 360, h: 580, lr: 0, sb: 0, ribbonH: 48 },
  { label: '360x640', w: 360, h: 640, lr: 0, sb: 0, ribbonH: 48 },
  { label: '375x553', w: 375, h: 553, lr: 0, sb: 0, ribbonH: 48 },
  { label: '390x640-sb34', w: 390, h: 640, lr: 0, sb: 34, ribbonH: 48 },
  { label: '390x664-sb20', w: 390, h: 664, lr: 0, sb: 20, ribbonH: 48 },
  { label: '390x720', w: 390, h: 720, lr: 0, sb: 0, ribbonH: 48 },
  { label: '414x780', w: 414, h: 780, lr: 0, sb: 0, ribbonH: 48 },
  { label: '640x360', w: 640, h: 360, lr: 0, sb: 0, ribbonH: 44, landscape: true },
  { label: '667x355', w: 667, h: 355, lr: 0, sb: 0, ribbonH: 44, landscape: true },
  { label: '844x335-ios', w: 844, h: 335, lr: 44, sb: 21, ribbonH: 44, landscape: true },
  { label: '844x360', w: 844, h: 360, lr: 0, sb: 0, ribbonH: 44, landscape: true },
  { label: '853x480', w: 853, h: 480, lr: 0, sb: 0, ribbonH: 44, landscape: true },
  { label: '768x541', w: 768, h: 541, lr: 0, sb: 0, ribbonH: 56 },
  { label: '800x600', w: 800, h: 600, lr: 0, sb: 0, ribbonH: 56 },
  { label: '853x600', w: 853, h: 600, lr: 0, sb: 0, ribbonH: 56 },
  { label: '768x700', w: 768, h: 700, lr: 0, sb: 0, ribbonH: 56 },
  { label: '768x1024', w: 768, h: 1024, lr: 0, sb: 0, ribbonH: 56 },
  { label: '960x600', w: 960, h: 600, lr: 0, sb: 0, ribbonH: 56 },
  { label: '1024x768', w: 1024, h: 768, lr: 0, sb: 0, ribbonH: 56 },
  { label: '1160x541', w: 1160, h: 541, lr: 0, sb: 0, ribbonH: 56 },
  { label: '1280x800', w: 1280, h: 800, lr: 0, sb: 0, ribbonH: 56 },
];

async function setViewportWithInsets(page, { w, h, lr = 0, sb = 0 }) {
  await page.setViewportSize({ width: w, height: h });
  await page.evaluate(({ lrVal, sbVal }) => {
    const rs = document.documentElement.style;
    if (lrVal) { rs.setProperty('--safe-left', `${lrVal}px`); rs.setProperty('--safe-right', `${lrVal}px`); }
    else { rs.removeProperty('--safe-left'); rs.removeProperty('--safe-right'); }
    if (sbVal) rs.setProperty('--safe-bottom', `${sbVal}px`);
    else rs.removeProperty('--safe-bottom');
    window.dispatchEvent(new Event('resize'));
  }, { lrVal: lr, sbVal: sb });
}

async function seedRichWorkedBoard(t) {
  await t.game('newGame', { free: true, mode: 'vein', tier: 'easy' });
  const moves = await t.page.evaluate(() => {
    const st = window.__game.getState();
    const out = [];
    for (let i = 0; i < 81 && out.length < 3; i++) {
      if ((st.givens[i] | 0) !== 0 || (st.grid[i] | 0) !== 0) continue;
      const r = Math.floor(i / 9), c = i % 9, br = Math.floor(r / 3) * 3, bc = Math.floor(c / 3) * 3;
      const used = new Set();
      for (let k = 0; k < 9; k++) {
        used.add(st.grid[r * 9 + k]); used.add(st.grid[k * 9 + c]);
        used.add(st.grid[(br + Math.floor(k / 3)) * 9 + (bc + (k % 3))]);
      }
      const legal = [];
      for (let d = 1; d <= 9; d++) if (!used.has(d)) legal.push(d);
      if (legal.length >= 2) out.push({ cell: i, d1: legal[0], d2: legal[1] });
    }
    return out;
  });
  if (moves[0]) await t.game('act', 'placeDigit', { cell: moves[0].cell, digit: moves[0].d1 });
  if (moves[1]) {
    await t.game('act', 'toggleNote', { cell: moves[1].cell, digit: moves[1].d1 });
    await t.game('act', 'toggleNote', { cell: moves[1].cell, digit: moves[1].d2 });
  }
  if (moves[2]) await t.game('act', 'selectCell', { cell: moves[2].cell, source: 'user', toggleDeselect: false });
  await t.waitIdle();
}

async function auditViewportGeometry(page, expectLandscape = false) {
  return page.evaluate((isLand) => {
    const lm = window.__game.layoutMetrics();
    const well = document.getElementById('board-well')?.getBoundingClientRect();
    const cells = Array.from(document.querySelectorAll('#grid-overlay .grid-cell'));
    let maxAlignDelta = 0;
    if (well && cells.length === 81) {
      for (let i = 0; i < 81; i++) {
        const r = cells[i].getBoundingClientRect();
        const row = Math.floor(i / 9), col = i % 9;
        const expL = well.left + (col === 0 ? 0 : Math.floor((lm.colX[col - 1] + lm.cellCss + lm.colX[col]) / 2));
        const expT = well.top + (row === 0 ? 0 : Math.floor((lm.rowY[row - 1] + lm.cellCss + lm.rowY[row]) / 2));
        maxAlignDelta = Math.max(maxAlignDelta, Math.abs(r.left - expL), Math.abs(r.top - expT));
      }
    }
    const undersized = [];
    for (const el of document.querySelectorAll('button, input[type="range"]')) {
      if (el.closest('#grid-overlay') || el.closest('[hidden]')) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      if (r.width < 43.5 || r.height < 43.5) {
        undersized.push({ id: el.id || el.dataset.ctrl || el.textContent.trim().slice(0, 14), w: +r.width.toFixed(1), h: +r.height.toFixed(1) });
      }
    }
    const ribbonEl = document.getElementById(isLand ? 'landscape-solved-ribbon' : 'solved-ribbon');
    const ribbonH = ribbonEl && !ribbonEl.hidden ? Math.round(ribbonEl.getBoundingClientRect().height) : 0;
    const menuEl = document.getElementById(isLand ? 'btn-land-solved-menu' : 'btn-solved-menu');
    const menuRect = menuEl && !menuEl.closest('[hidden]') ? menuEl.getBoundingClientRect() : null;
    return {
      cellCss: lm.cellCss,
      boardPx: lm.boardPx,
      bp: lm.breakpoint,
      boardLeft: well ? well.left : 0,
      boardTop: well ? well.top : 0,
      maxAlignDelta,
      undersized,
      ribbonH,
      solvedMenuOk: menuRect ? (menuRect.width >= 43.5 && menuRect.height >= 43.5) : false,
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      scrollY: document.documentElement.scrollHeight - window.innerHeight,
    };
  }, expectLandscape);
}

export const tests = [
  {
    name: 'W6-S4-11: Full 22-viewport geometry gate (0px scroll, >=44px controls, <=0.5px Voronoi sync & 0.0px solved shift)',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle();
      await t.game('act', 'setDate', FIXED_DATE);

      for (const vp of MATRIX_22_VIEWPORTS) {
        await setViewportWithInsets(t.page, vp);
        await t.game('newGame', { free: true, mode: 'vein', tier: 'easy' });
        await t.waitIdle();

        const desk = await auditViewportGeometry(t.page, Boolean(vp.landscape));
        t.expect(desk.cellCss >= 33, `${vp.label}: cellCss >= 33px (got ${desk.cellCss}px)`);
        t.expect(desk.overflowX <= 0, `${vp.label} desk: zero horizontal overflow (ox=${desk.overflowX})`);
        t.expect(desk.scrollY <= 1, `${vp.label} desk: 0px vertical scroll (sy=${desk.scrollY})`);
        t.expect(desk.maxAlignDelta <= 0.5, `${vp.label} desk: Voronoi sync <= 0.5px (got ${desk.maxAlignDelta.toFixed(2)}px)`);
        t.equal(desk.undersized.length, 0, `${vp.label} desk: 100% external controls >=44x44px (${JSON.stringify(desk.undersized)})`);

        // Transition to scene('solved') and verify 0.0px board shift, 0px scroll & exact 48/44/56px settled ribbon
        await t.game('scene', 'solved');
        await t.waitIdle();
        const solved = await auditViewportGeometry(t.page, Boolean(vp.landscape));
        t.expect(Math.abs(solved.boardLeft - desk.boardLeft) < 0.5 && Math.abs(solved.boardTop - desk.boardTop) < 0.5,
          `${vp.label} solved: 0.0px board shift (${desk.boardLeft},${desk.boardTop} -> ${solved.boardLeft},${solved.boardTop})`);
        t.equal(solved.ribbonH, vp.ribbonH, `${vp.label} solved: exact ${vp.ribbonH}px ribbon (got ${solved.ribbonH}px)`);
        t.equal(solved.solvedMenuOk, true, `${vp.label} solved: live Zone-R >=44x44px Menu preserved`);
        t.expect(solved.overflowX <= 0 && solved.scrollY <= 1, `${vp.label} solved: 0px scroll (ox=${solved.overflowX}, sy=${solved.scrollY})`);
        t.equal(solved.undersized.length, 0, `${vp.label} solved: 100% external controls >=44x44px (${JSON.stringify(solved.undersized)})`);
      }

      // Reset safe insets
      await setViewportWithInsets(t.page, { w: 1280, h: 800, lr: 0, sb: 0 });
    },
  },
  {
    name: 'W6-S4-11: Desktop, Tablet & Landscape visual matrix (1280x800, 768x541, 844x335, 640x360) across Daylight, Night Lamp, HC & Solved + WCAG contrast',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle();
      await t.game('act', 'setDate', FIXED_DATE);

      const wideTargets = [
        { slug: '1280x800', w: 1280, h: 800, lr: 0, sb: 0, landscape: false },
        { slug: '768x541', w: 768, h: 541, lr: 0, sb: 0, landscape: false },
        { slug: '844x335', w: 844, h: 335, lr: 44, sb: 21, landscape: true },
        { slug: '640x360', w: 640, h: 360, lr: 0, sb: 0, landscape: true },
      ];

      for (const vp of wideTargets) {
        await setViewportWithInsets(t.page, vp);

        // Daylight Cover
        await t.game('act', 'setPrefs', { theme: 'daylight', highContrast: false });
        await t.game('scene', 'cover');
        await t.waitIdle();
        await t.checkLayout({ allowScrollY: false });
        if (vp.slug === '1280x800') {
          await t.contrastReport({ fail: true });
          await t.shot(`vm-${vp.slug}-cover-daylight`);
        }

        // Daylight Desk (worked Thermal Vein board)
        await seedRichWorkedBoard(t);
        const dayDesk = await auditViewportGeometry(t.page, vp.landscape);
        t.expect(dayDesk.overflowX <= 0 && dayDesk.scrollY <= 1, `${vp.slug} Daylight Desk 0px scroll`);
        if (vp.slug === '1280x800') await t.contrastReport({ fail: true });
        await t.shot(`vm-${vp.slug}-desk-daylight`);

        // Night Lamp Desk
        await t.game('act', 'setTheme', 'night_lamp');
        await t.waitIdle();
        const nightVeranda = await t.page.evaluate(() => window.__game.getState().artStatus.verandaActive);
        t.equal(nightVeranda, false, `${vp.slug} Night Lamp keeps veranda-table inactive`);
        if (vp.slug === '1280x800') await t.contrastReport({ fail: true });
        await t.shot(`vm-${vp.slug}-desk-night`);

        // High Contrast (Daylight HC on 1280x800 & 768x541; Night HC on 844x335 & 640x360)
        const hcTheme = vp.landscape ? 'night_lamp' : 'daylight';
        await t.game('act', 'setPrefs', { theme: hcTheme, highContrast: true });
        await t.waitIdle();
        const hcCheck = await t.page.evaluate(() => ({
          attr: document.documentElement.dataset.highContrast,
          rh: getComputedStyle(document.documentElement).getPropertyValue('--rh').trim().toUpperCase(),
        }));
        t.equal(hcCheck.attr, 'true', `${vp.slug} High Contrast active`);
        t.equal(hcCheck.rh, hcTheme === 'night_lamp' ? '#8E8475' : '#786F5D', `${vp.slug} calibrated HC hairline token`);
        await t.shot(`vm-${vp.slug}-desk-hc-${hcTheme === 'night_lamp' ? 'night' : 'day'}`);

        // Reset HC and verify scene('solved') (0.0px shift, 0px scroll)
        await t.game('act', 'setPrefs', { theme: 'daylight', highContrast: false });
        const beforeSolved = await auditViewportGeometry(t.page, vp.landscape);
        await t.game('scene', 'solved');
        await t.waitIdle();
        const afterSolved = await auditViewportGeometry(t.page, vp.landscape);
        t.expect(Math.abs(afterSolved.boardTop - beforeSolved.boardTop) < 0.5 && Math.abs(afterSolved.boardLeft - beforeSolved.boardLeft) < 0.5,
          `${vp.slug} scene('solved') 0.0px board shift`);
        t.expect(afterSolved.overflowX <= 0 && afterSolved.scrollY <= 1, `${vp.slug} scene('solved') 0px scroll`);
        if (vp.slug === '1280x800') await t.contrastReport({ fail: true });
        await t.shot(`vm-${vp.slug}-solved-daylight`);
      }

      // Night Lamp Cover screenshot on 1280x800 verifying #hsg-night-woodcut filter
      await setViewportWithInsets(t.page, { w: 1280, h: 800, lr: 0, sb: 0 });
      await t.game('act', 'setTheme', 'night_lamp');
      await t.game('scene', 'cover');
      await t.waitIdle();
      await t.contrastReport({ fail: true });
      await t.shot('vm-1280x800-cover-night');
    },
  },
  {
    name: 'W6-S4-11: Mobile Portrait visual matrix (320x568, 375x553, 360x580) across Daylight, Night Lamp, High Contrast & scene(solved)',
    viewports: ['mobile'],
    async run(t) {
      await t.waitIdle();
      await t.game('act', 'setDate', FIXED_DATE);

      const portraitTargets = [
        { slug: '320x568', w: 320, h: 568 },
        { slug: '375x553', w: 375, h: 553 },
        { slug: '360x580', w: 360, h: 580 },
      ];

      for (const vp of portraitTargets) {
        await setViewportWithInsets(t.page, vp);

        // Daylight Cover (0px scroll, 0 B veranda on mobile)
        await t.game('act', 'setPrefs', { theme: 'daylight', highContrast: false });
        await t.game('scene', 'cover');
        await t.waitIdle();
        await t.checkLayout({ allowScrollY: false });
        if (vp.slug === '360x580') await t.contrastReport({ fail: true });
        await t.shot(`vm-${vp.slug}-cover-daylight`);

        // Daylight Desk
        await seedRichWorkedBoard(t);
        const dayDesk = await auditViewportGeometry(t.page, false);
        t.expect(dayDesk.overflowX <= 0 && dayDesk.scrollY <= 1, `${vp.slug} Daylight Desk 0px scroll`);
        t.equal(dayDesk.undersized.length, 0, `${vp.slug} Daylight Desk >=44x44px external targets`);
        if (vp.slug === '360x580') await t.contrastReport({ fail: true });
        await t.shot(`vm-${vp.slug}-desk-daylight`);

        // Night Lamp Desk
        await t.game('act', 'setTheme', 'night_lamp');
        await t.waitIdle();
        if (vp.slug === '360x580') await t.contrastReport({ fail: true });
        await t.shot(`vm-${vp.slug}-desk-night`);

        // High Contrast Desk
        const mobileHcTheme = vp.slug === '375x553' ? 'night_lamp' : 'daylight';
        await t.game('act', 'setPrefs', { theme: mobileHcTheme, highContrast: true });
        await t.waitIdle();
        await t.shot(`vm-${vp.slug}-desk-hc-${mobileHcTheme === 'night_lamp' ? 'night' : 'day'}`);

        // scene('solved') — exact 48px ribbon, 0.0px board shift, 0px scroll
        await t.game('act', 'setPrefs', { theme: 'daylight', highContrast: false });
        const beforeSolved = await auditViewportGeometry(t.page, false);
        await t.game('scene', 'solved');
        await t.waitIdle();
        const afterSolved = await auditViewportGeometry(t.page, false);
        t.equal(afterSolved.ribbonH, 48, `${vp.slug} scene('solved') exact 48px ribbon`);
        t.expect(Math.abs(afterSolved.boardTop - beforeSolved.boardTop) < 0.5, `${vp.slug} scene('solved') 0.0px board shift`);
        t.expect(afterSolved.overflowX <= 0 && afterSolved.scrollY <= 1, `${vp.slug} scene('solved') 0px scroll`);
        await t.shot(`vm-${vp.slug}-solved-daylight`);
      }
    },
  },
  {
    name: 'W6-S4-11: Cover + storageBlocked SecurityError resilience across all 7 target viewports (0px scroll, 0 console errors)',
    viewports: ['desktop', 'mobile'],
    initScript: () => {
      const blocked = () => {
        const err = new DOMException('Browser storage blocked for test', 'SecurityError');
        throw err;
      };
      Object.defineProperty(window, 'localStorage', {
        configurable: true,
        get: blocked,
      });
    },
    async run(t) {
      await t.waitIdle();
      const st = await t.state();
      t.equal(st.screen, 'cover', 'Cover boots cleanly when localStorage throws SecurityError');
      t.equal(st.saveReadOnly, true, 'reports saveReadOnly=true under storageBlocked');

      const targets = t.viewport === 'desktop'
        ? [
            { slug: '1280x800', w: 1280, h: 800, lr: 0, sb: 0 },
            { slug: '768x541', w: 768, h: 541, lr: 0, sb: 0 },
            { slug: '844x335', w: 844, h: 335, lr: 44, sb: 21 },
            { slug: '640x360', w: 640, h: 360, lr: 0, sb: 0 },
          ]
        : [
            { slug: '320x568', w: 320, h: 568, lr: 0, sb: 0 },
            { slug: '375x553', w: 375, h: 553, lr: 0, sb: 0 },
            { slug: '360x580', w: 360, h: 580, lr: 0, sb: 0 },
          ];

      for (const vp of targets) {
        await setViewportWithInsets(t.page, vp);
        const info = await t.page.evaluate(() => {
          const banner = document.getElementById('cover-wire-banner');
          const text = document.getElementById('cover-wire-text')?.textContent?.trim() || '';
          const woodHidden = Boolean(document.getElementById('cover-engraving-slot')?.hidden);
          const ackRect = document.getElementById('cover-wire-ack')?.getBoundingClientRect();
          return {
            bannerVisible: Boolean(banner && !banner.hidden),
            text,
            woodHidden,
            ackOk: Boolean(ackRect && ackRect.width >= 43.5 && ackRect.height >= 43.5),
            overflowX: document.documentElement.scrollWidth - window.innerWidth,
            scrollY: document.documentElement.scrollHeight - window.innerHeight,
          };
        });
        t.equal(info.bannerVisible, true, `${vp.slug} storageBlocked: Cover Wire Banner visible`);
        t.expect(/storage|save|private|progress/i.test(info.text), `${vp.slug} storageBlocked: banner matches copy regex ("${info.text}")`);
        t.equal(info.woodHidden, true, `${vp.slug} storageBlocked: Wire Banner cleanly replaces Cover woodcut`);
        t.equal(info.ackOk, true, `${vp.slug} storageBlocked: Acknowledge button >=44x44px`);
        t.expect(info.overflowX <= 0 && info.scrollY <= 1, `${vp.slug} storageBlocked: 0px scroll (ox=${info.overflowX}, sy=${info.scrollY})`);
        await t.shot(`vm-${vp.slug}-cover-storage-blocked`);
      }

      // Confirm gameplay still works smoothly in memory when storage is blocked
      await t.page.click('#cover-primary-cta');
      await t.waitIdle();
      const deskSt = await t.state();
      t.equal(deskSt.screen, 'desk', 'enters Desk cleanly in memory-only mode without storage');
    },
  },
];
