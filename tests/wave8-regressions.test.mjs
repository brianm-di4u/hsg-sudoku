// Wave-8 empirical regression gate covering CD-WF6-31..CD-WF6-35 (W8-B01..W8-B09):
// W6-P-N02 + W6-S5-01 (tall/medium mobile 3-button PROOFREAD_ERRORS unclipping + zero banned mobile masthead),
// W6-P-N04 + W6-S2-06 (Large Print >=1.2x consult scaling, compact inline bold prefix & scroll fade cue),
// W6-S6-04 (200% zoom hides .kbd-hint), W6-S4-02 + W6-S4-05 (844x390 Daylight slate-sage #3D4941 & Cover almanac ears),
// W6-S6-03 (Desk Night-Lamp toggle issues 0 B masthead-engraving-night.webp),
// W6-S1-02 + W6-S5-03 + W6-S4-06 (Night Hint navy vs Notes gold, Daylight recessed #C5B99E disabled key, Night prop falloff),
// W6-S1-03 (tall mobile Keepsake Gestalt left-align, centered tray & Beat thumb),
// W6-S2-02/03/04 + W6-S1-04 (Cover CTA dedup, Scrapbook scroll/Ledger jump, Edition-Switcher Vein Rung-4, modality-safe whispers),
// W6-S5-02 + W6-S5-04 + W6-S5-06 + W6-S3-03 + W6-S2-01 (mouse re-click deselect, pull-chain post-barrier, Pressroom tablist Arrow/Home/End, Pure Newsprint Hint confirm, Stage-0 Focus Stale Cell).

const FIXED_FRI = '2026-12-04';
const FIXED_MON = '2026-12-07';

async function triggerProofreadError(t) {
  const move = await t.page.evaluate(() => {
    const st = window.__game.getState();
    for (let i = 0; i < 81; i++) {
      if ((st.givens[i] | 0) !== 0 || (st.grid[i] | 0) !== 0) continue;
      const r = Math.floor(i / 9), c = i % 9, br = Math.floor(r / 3) * 3, bc = Math.floor(c / 3) * 3;
      const used = new Set();
      for (let k = 0; k < 9; k++) {
        used.add(st.grid[r * 9 + k] | 0);
        used.add(st.grid[k * 9 + c] | 0);
        used.add(st.grid[(br + Math.floor(k / 3)) * 9 + (bc + (k % 3))] | 0);
      }
      const legal = [];
      for (let d = 1; d <= 9; d++) if (!used.has(d)) legal.push(d);
      if (legal.length >= 2) return { cell: i, d1: legal[0], d2: legal[1] };
    }
    return null;
  });
  t.expect(move !== null, 'found cell with >=2 legal candidates for Proofread');
  await t.game('act', 'selectCell', { cell: move.cell, source: 'user', toggleDeselect: false });
  await t.game('act', 'placeDigit', { cell: move.cell, digit: move.d1 });
  let pr = await t.game('act', 'proofread');
  if (pr.clean) {
    await t.game('act', 'dismissConsult');
    await t.game('act', 'undo');
    await t.game('act', 'placeDigit', { cell: move.cell, digit: move.d2 });
    pr = await t.game('act', 'proofread');
  }
  await t.waitIdle();
  return pr;
}

export const tests = [
  {
    name: 'W8-B01 (W6-P-N02 / W6-S5-01 / W6-P-N04 / W6-S2-06): 3-btn Proofread unclipped across 360x680..390x844 & 768x541, no mobile masthead, Large Print >=1.2x & inline prefix',
    viewports: ['mobile'],
    async run(t) {
      await t.waitIdle();
      const targets = [
        { w: 360, h: 680, expectMode: 'two_state', mobile: true },
        { w: 390, h: 680, expectMode: 'two_state', mobile: true },
        { w: 390, h: 720, expectMode: 'two_state', mobile: true },
        { w: 390, h: 740, expectMode: 'inline', mobile: true },
        { w: 390, h: 844, expectMode: 'inline', mobile: true },
        { w: 768, h: 541, expectMode: 'two_state', mobile: false },
      ];

      for (const vp of targets) {
        await t.page.setViewportSize({ width: vp.w, height: vp.h });
        await t.game('act', 'setPrefs', { largePrint: false });
        await t.game('newGame', { mode: 'vein', tier: 'medium', dateKey: FIXED_FRI });
        await t.waitIdle();

        const before = await t.page.evaluate(() => ({
          lm: window.__game.layoutMetrics(),
          boardTop: document.getElementById('board-well')?.getBoundingClientRect().top || 0,
          mastheadDisplay: getComputedStyle(document.getElementById('desktop-masthead-band')).display,
          scrollY: document.documentElement.scrollHeight - window.innerHeight,
        }));

        t.equal(before.lm.hintDockMode, vp.expectMode, `${vp.w}x${vp.h} W6-P-N02: hintDockMode=${vp.expectMode}`);
        if (vp.mobile) {
          t.equal(before.mastheadDisplay, 'none', `${vp.w}x${vp.h} W6-P-N02: .desktop-masthead-band stays hidden on mobile_portrait`);
        }

        await triggerProofreadError(t);

        const audit = await t.page.evaluate(() => {
          const dock = document.getElementById('consult-dock');
          const dr = dock?.getBoundingClientRect();
          const btns = Array.from(document.querySelectorAll('#consult-actions button'));
          const btnAudit = btns.map((b) => {
            const r = b.getBoundingClientRect();
            return {
              text: b.textContent.trim(),
              h: +r.height.toFixed(1),
              w: +r.width.toFixed(1),
              clippedBottom: dr ? r.bottom > dr.bottom + 1.5 : true,
              clippedRight: dr ? r.right > dr.right + 1.5 : true,
              clippedTop: dr ? r.top < dr.top - 1.5 : true,
            };
          });
          const body = document.getElementById('consult-body');
          const prefix = body?.querySelector('.consult-inline-prefix');
          const kicker = document.getElementById('consult-kicker');
          const kickerHidden = kicker ? getComputedStyle(kicker).display === 'none' : true;
          return {
            kind: window.__game.getState().consultDock?.kind,
            dockHidden: Boolean(dock?.hidden),
            btnCount: btns.length,
            btnAudit,
            boardTop: document.getElementById('board-well')?.getBoundingClientRect().top || 0,
            scrollY: document.documentElement.scrollHeight - window.innerHeight,
            overflowX: document.documentElement.scrollWidth - window.innerWidth,
            bodyFontPx: body ? parseFloat(getComputedStyle(body).fontSize) : 0,
            kickerHidden,
            hasPrefix: Boolean(prefix && prefix.textContent.trim().length > 0),
          };
        });

        t.equal(audit.kind, 'PROOFREAD_ERRORS', `${vp.w}x${vp.h} W6-S5-01: PROOFREAD_ERRORS dock active`);
        t.equal(audit.dockHidden, false, `${vp.w}x${vp.h} W6-S5-01: #consult-dock visible`);
        t.equal(audit.btnCount, 3, `${vp.w}x${vp.h} W6-S5-01: all 3 Proofread buttons mounted`);
        for (const b of audit.btnAudit) {
          t.expect(b.h >= 43.5 && !b.clippedBottom && !b.clippedRight && !b.clippedTop,
            `${vp.w}x${vp.h} W6-S5-01: button "${b.text}" unclipped >=44px (${JSON.stringify(b)})`);
        }
        t.expect(Math.abs(audit.boardTop - before.boardTop) < 0.5,
          `${vp.w}x${vp.h} W6-S5-01: 0.0px board Y-shift (${before.boardTop} -> ${audit.boardTop})`);
        t.expect(audit.scrollY <= 1 && audit.overflowX <= 0,
          `${vp.w}x${vp.h} W6-S5-01: 0px page scroll (sy=${audit.scrollY}, ox=${audit.overflowX})`);
        if (audit.kickerHidden) {
          t.equal(audit.hasPrefix, true, `${vp.w}x${vp.h} W6-S2-06: compact dock injects bold inline prefix when kicker is hidden`);
        }

        if (vp.w === 390 && (vp.h === 844 || vp.h === 740 || vp.h === 680)) {
          await t.shot(`w8-${vp.w}x${vp.h}-proofread-3btn`);
        }

        // W6-P-N04: Large Print >=1.2x scaling check at 390x844
        if (vp.w === 390 && vp.h === 844) {
          const basePx = audit.bodyFontPx;
          await t.game('act', 'setPrefs', { largePrint: true });
          await t.waitIdle();
          const lp = await t.page.evaluate(() => {
            const dock = document.getElementById('consult-dock');
            const dr = dock?.getBoundingClientRect();
            const btns = Array.from(document.querySelectorAll('#consult-actions button'));
            const allFit = btns.every((b) => {
              const r = b.getBoundingClientRect();
              return r.height >= 43.5 && dr && r.bottom <= dr.bottom + 1.5 && r.right <= dr.right + 1.5;
            });
            return {
              bodyFontPx: parseFloat(getComputedStyle(document.getElementById('consult-body')).fontSize),
              allFit,
              scrollY: document.documentElement.scrollHeight - window.innerHeight,
            };
          });
          t.expect(lp.bodyFontPx / Math.max(1, basePx) >= 1.2,
            `390x844 W6-P-N04: #consult-body scales >=1.2x under Large Print (${basePx}px -> ${lp.bodyFontPx}px)`);
          t.equal(lp.allFit, true, '390x844 W6-P-N04: 3 Proofread buttons stay unclipped under Large Print');
          t.expect(lp.scrollY <= 1, `390x844 W6-P-N04: 0px scroll under Large Print (sy=${lp.scrollY})`);
          await t.game('act', 'setPrefs', { largePrint: false });
        }
      }

      // W6-S1-03: Tall mobile 390x844 Keepsake Gestalt left-aligned values, centered tray & Beat thumb
      await t.page.setViewportSize({ width: 390, height: 844 });
      await t.game('newGame', { mode: 'vein', tier: 'medium', dateKey: FIXED_FRI });
      await t.game('scene', 'solved');
      await t.waitIdle();
      const ks = await t.page.evaluate(() => {
        const cert = document.getElementById('keepsake-certificate');
        const dd = cert?.querySelector('.keepsake-ledger-dl dd');
        const thumb = document.getElementById('keepsake-clip-thumb');
        const tray = document.getElementById('keepsake-tray');
        return {
          isCompact: Boolean(cert?.classList.contains('is-compact')),
          ddAlign: dd ? getComputedStyle(dd).textAlign : '',
          trayMarginTop: tray ? parseFloat(getComputedStyle(tray).marginTop) : 0,
          thumbVisible: Boolean(thumb && !thumb.hidden && getComputedStyle(thumb).display !== 'none'),
          scrollY: document.documentElement.scrollHeight - window.innerHeight,
        };
      });
      t.equal(ks.isCompact, true, '390x844 W6-S1-03: compact Keepsake mounted');
      t.expect(ks.ddAlign === 'left' || ks.ddAlign === 'start', `390x844 W6-S1-03: Keepsake ledger dd left-aligned (got ${ks.ddAlign})`);
      t.expect(ks.scrollY <= 1, `390x844 W6-S1-03: 0px scroll on Keepsake (sy=${ks.scrollY})`);
      t.equal(ks.thumbVisible, true, '390x844 W6-S1-03: Beat gouache thumbnail visible on tall Keepsake');
      await t.shot('w8-390x844-keepsake');

      await t.page.setViewportSize({ width: t.vp.width, height: t.vp.height });
    },
  },
  {
    name: 'W8-B05 / W8-B06 / W8-B09 (W6-S4-02 / W6-S4-05 / W6-S1-02 / W6-S5-03 / W6-S4-06 / W6-S6-03 / W6-S6-04): Dual-polarity visuals, 844x390 surround, 200% zoom & 0 B Desk Night engraving',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle();
      // 1. W6-S6-03: Boot Daylight Cover -> enter Desk -> toggle Night Lamp -> 0 requests for masthead-engraving-night.webp
      await t.game('act', 'setTheme', 'daylight');
      await t.game('scene', 'cover');
      await t.waitIdle();
      await t.page.click('#cover-primary-cta');
      await t.waitForStable(2000);

      const deskNightReqs = [];
      const reqListener = (req) => {
        const u = req.url();
        if (u.includes('masthead-engraving-night.webp')) deskNightReqs.push(u);
      };
      t.page.on('request', reqListener);
      await t.game('act', 'setTheme', 'night_lamp');
      await t.waitIdle();
      t.equal(deskNightReqs.length, 0, `W6-S6-03: Desk Night-Lamp toggle fetches 0 B masthead-engraving-night.webp (got ${deskNightReqs.length})`);
      t.page.off('request', reqListener);

      // 2. W6-S1-02 & W6-S4-06: Night Lamp active Hint navy vs Notes gold + Night prop 0.64 brightness falloff
      await t.game('newGame', { mode: 'vein', tier: 'medium', dateKey: FIXED_FRI });
      await t.game('act', 'setTheme', 'night_lamp');
      await t.game('act', 'togglePencil', true);
      await t.game('act', 'hint');
      await t.waitIdle();
      const nightPolish = await t.page.evaluate(() => {
        const hintBtn = document.querySelector('[data-ctrl="hint"]');
        const notesBtn = document.querySelector('[data-ctrl="pencil"]');
        const propImg = document.querySelector('.desk-prop-img');
        const hBg = hintBtn ? getComputedStyle(hintBtn).borderImageSource : '';
        const nBg = notesBtn ? getComputedStyle(notesBtn).borderImageSource : '';
        const pFilter = propImg ? getComputedStyle(propImg).filter : '';
        return { hBg, nBg, pFilter, hPressed: hintBtn?.getAttribute('aria-pressed'), nPressed: notesBtn?.getAttribute('aria-pressed') };
      });
      t.expect(nightPolish.hBg.includes('action-key-navy.webp'), `W6-S1-02: Night active Hint uses action-key-navy.webp (got ${nightPolish.hBg})`);
      t.expect(nightPolish.nBg.includes('action-key-gold.webp'), `W6-S1-02: Night Notes ON uses action-key-gold.webp (got ${nightPolish.nBg})`);
      t.expect(nightPolish.pFilter.includes('brightness(0.64)'), `W6-S4-06: Night prop uses 0.64 falloff (got ${nightPolish.pFilter})`);
      await t.shot('w8-desktop-night-hint-notes');
      await t.game('act', 'dismissConsult');
      await t.game('act', 'togglePencil', false);

      // 3. W6-S5-03: Daylight disabled Undo keycap uses recessed #C5B99E
      await t.game('act', 'setTheme', 'daylight');
      await t.waitIdle();
      const dayDisabled = await t.page.evaluate(() => {
        const undo = document.querySelector('[data-ctrl="undo"]');
        const cs = undo ? getComputedStyle(undo) : null;
        return { bg: cs?.backgroundColor || '', borderImg: cs?.borderImageSource || '' };
      });
      t.equal(dayDisabled.bg, 'rgb(197, 185, 158)', `W6-S5-03: Daylight disabled key uses recessed #C5B99E (got ${dayDisabled.bg})`);
      t.equal(dayDisabled.borderImg, 'none', 'W6-S5-03: Daylight disabled key clears 3D border-image');
      await t.shot('w8-desktop-daylight-desk');

      // 4. W6-S6-04: 200% desktop font-only zoom hides .kbd-hint badges
      await t.page.evaluate(() => { document.documentElement.style.fontSize = '32px'; window.__game.act('syncTheme'); });
      await t.waitIdle();
      const zoomAudit = await t.page.evaluate(() => {
        const badges = Array.from(document.querySelectorAll('.kbd-hint'));
        return {
          zoomTier: document.documentElement.dataset.zoomTier,
          visibleCount: badges.filter((b) => getComputedStyle(b).display !== 'none').length,
        };
      });
      t.equal(zoomAudit.zoomTier, 'text_only', 'W6-S6-04: 200% zoom activates text_only tier');
      t.equal(zoomAudit.visibleCount, 0, `W6-S6-04: 200% desktop zoom hides all .kbd-hint badges (visible=${zoomAudit.visibleCount})`);
      await t.shot('w8-desktop-200pct-zoom');
      await t.page.evaluate(() => { document.documentElement.style.fontSize = ''; window.__game.act('syncTheme'); });

      // 5. W6-S4-02 & W6-S4-05: 844x390 Daylight mobile_landscape surround #3D4941 & Cover almanac ears
      await t.page.setViewportSize({ width: 844, height: 390 });
      await t.game('newGame', { mode: 'vein', tier: 'medium', dateKey: FIXED_FRI });
      await t.waitIdle();
      const landBg = await t.page.evaluate(() => ({
        bp: document.documentElement.dataset.bp,
        bg: getComputedStyle(document.getElementById('broadsheet-desk')).backgroundColor,
        scrollY: document.documentElement.scrollHeight - window.innerHeight,
      }));
      t.equal(landBg.bp, 'mobile_landscape', '844x390 activates mobile_landscape');
      t.equal(landBg.bg, 'rgb(61, 73, 65)', `W6-S4-02: 844x390 Daylight desk surround uses var(--tbl) #3D4941 (got ${landBg.bg})`);
      t.expect(landBg.scrollY <= 1, `844x390 Daylight desk 0px scroll (sy=${landBg.scrollY})`);
      await t.shot('w8-844x390-daylight-desk');

      await t.game('scene', 'cover');
      await t.waitIdle();
      const landCover = await t.page.evaluate(() => ({
        scrollY: document.documentElement.scrollHeight - window.innerHeight,
        earsText: `${document.getElementById('cover-vol-line')?.textContent?.trim() || ''} | ${document.getElementById('cover-spring-ear')?.textContent?.trim() || ''}`,
        datelineH: document.getElementById('cover-almanac')?.getBoundingClientRect().height || 0,
      }));
      t.expect(landCover.scrollY <= 1, `844x390 W6-S4-05: Cover 0px scroll (sy=${landCover.scrollY})`);
      t.expect(landCover.earsText.length > 5 && landCover.datelineH > 0 && landCover.datelineH <= 40,
        `844x390 W6-S4-05: Cover compact almanac ear row single-line (h=${landCover.datelineH}, ear="${landCover.earsText}")`);
      await t.shot('w8-844x390-daylight-cover');

      await t.page.setViewportSize({ width: 1280, height: 800 });
    },
  },
  {
    name: 'W8-B03 / W8-B04 / W8-B07 / W8-B08: Cover dedup, Scrapbook scroll/Ledger jump, Vein Rung-4, modality whispers, mouse deselect, pull-chain, Pressroom tablist & Pure Hint confirm',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle();
      // 1. W6-S2-02: Cover CTA deduplication on Visit-1 Monday & Friday
      for (const dateKey of [FIXED_MON, FIXED_FRI]) {
        await t.game('act', 'clearAllData');
        await t.game('act', 'setDate', dateKey);
        await t.game('scene', 'cover');
        await t.waitIdle();
        const coverBtns = await t.page.evaluate(() => ({
          p: document.getElementById('cover-primary-cta')?.textContent?.trim() || '',
          b1: document.getElementById('cover-bypass-featured')?.textContent?.trim() || '',
          b2: document.getElementById('cover-bypass-vein')?.textContent?.trim() || '',
        }));
        t.expect(coverBtns.p !== coverBtns.b1 && coverBtns.p !== coverBtns.b2 && coverBtns.b1 !== coverBtns.b2,
          `W6-S2-02 (${dateKey}): 3 distinct Cover buttons (${JSON.stringify(coverBtns)})`);
        if (dateKey === FIXED_MON) {
          t.expect(/Medium/i.test(coverBtns.b1), `W6-S2-02 Monday: bypass1 offers Medium Classic ("${coverBtns.b1}")`);
        } else {
          t.expect(/Today's Featured/i.test(coverBtns.b1), `W6-S2-02 Friday: bypass1 qualifies Today's Featured ("${coverBtns.b1}")`);
        }
      }

      // 2. W6-S2-04: Direct first-time Thermal Vein entry via Edition Switcher triggers Rung-4 whisper
      await t.game('act', 'clearAllData');
      await t.game('act', 'setDate', FIXED_FRI);
      await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: FIXED_FRI });
      await t.waitIdle();
      await t.page.click('#btn-edition');
      await t.waitForStable(1500);
      await t.page.click('#ed-mode-vein');
      await t.page.click('#ed-daily-tiers button:nth-child(1)');
      await t.waitForStable(1500);
      const afterVeinEd = await t.state();
      t.equal(afterVeinEd.mode, 'vein', 'W6-S2-04: Edition Switcher opened Vein Easy Daily');
      t.equal(afterVeinEd.onboardingWhisper?.kind, 'rung4', 'W6-S2-04: First-time Edition-Switcher Vein entry triggers Rung-4 whisper');

      // 3. W6-S5-02 (CD-WF6-34): Stationary mouse re-click on selected cell deselects cleanly for Myst Digit-First parity
      const emptyCell = await t.page.evaluate(() => window.__game.getState().givens.findIndex((v) => v === 0));
      const box = await t.page.locator(`.grid-cell[data-cell="${emptyCell}"]`).boundingBox();
      await t.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      t.equal((await t.state()).selectedCell, emptyCell, 'W6-S5-02: First mouse click selects empty cell');
      await t.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      t.equal((await t.state()).selectedCell, -1, 'W6-S5-02 (CD-WF6-34): Stationary mouse re-click deselects cell cleanly');
      await t.page.click('[data-ctrl="digit"][data-digit="5"]');
      t.equal((await t.state()).digitFirstLocked, 5, 'W6-S5-02: Single-clicking digit after mouse deselect enters Digit-First lock');
      await t.page.click('[data-ctrl="digit"][data-digit="5"]');

      // 4. W6-S3-03: Pure Newsprint Move-0 Hint requests inline confirmation before waiving seals
      await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: FIXED_FRI });
      await t.game('act', 'setPrefs', { pureNewsprint: true });
      await t.waitIdle();
      const h0 = await t.game('act', 'hint');
      t.equal(h0.needsConfirmation, true, 'W6-S3-03: Pure Newsprint Move-0 Hint asks confirmation first');
      t.equal((await t.state()).pendingConfirmation?.kind, 'hint_pure_newsprint', 'W6-S3-03: pendingConfirmation is hint_pure_newsprint');
      t.equal((await t.state()).pureNewsprintEligible, true, 'W6-S3-03: Seals stay intact before confirming');
      await t.page.click('#consult-actions button:first-child'); // Show Hint
      await t.waitIdle();
      const afterConfirmHint = await t.state();
      t.equal(afterConfirmHint.consultDock?.kind, 'HINT_A', 'W6-S3-03: Confirming opens Stage-1 Smart Hint');
      t.equal(afterConfirmHint.pureNewsprintEligible, false, 'W6-S3-03: Confirming waives Pure Newsprint seal');
      await t.game('act', 'dismissConsult');

      // 5. W6-S2-01: Stage-0 stale_notes mounts Focus Stale Cell secondary button
      await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: FIXED_FRI });
      await t.game('act', 'setPrefs', { pureNewsprint: true });
      const staleCell = await t.page.evaluate(() => {
        const st = window.__game.getState();
        // Find a cell that will be targeted by the first naked/hidden single and add a peer-conflicting manual note
        for (let i = 0; i < 81; i++) {
          if ((st.givens[i] | 0) !== 0) continue;
          const r = Math.floor(i / 9), c = i % 9;
          for (let k = 0; k < 9; k++) {
            const rv = st.givens[r * 9 + k] | 0;
            if (rv > 0) return { cell: i, staleDigit: rv };
          }
        }
        return null;
      });
      if (staleCell) {
        // Place stale notes on every empty cell in the first step's scope by asking hint on a clean board first, then restarting & seeding stale note on target cell
        const probeH = await t.game('act', 'hint', { confirmed: true });
        const targetC = probeH?.hint?.stage2?.targetCells?.[0] ?? probeH?.hint?.stage2?.proofCells?.[0] ?? -1;
        if (targetC >= 0) {
          await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: FIXED_FRI });
          await t.game('act', 'setPrefs', { pureNewsprint: true });
          const badD = await t.page.evaluate((ci) => {
            const st = window.__game.getState(), r = Math.floor(ci / 9);
            for (let k = 0; k < 9; k++) if (st.givens[r * 9 + k] > 0) return st.givens[r * 9 + k];
            return 1;
          }, targetC);
          await t.game('act', 'toggleNote', { cell: targetC, digit: badD });
          await t.game('act', 'hint');
          await t.waitIdle();
          const s0Btns = await t.page.evaluate(() => Array.from(document.querySelectorAll('#consult-actions button')).map((b) => b.textContent.trim()));
          t.expect(s0Btns.some((x) => /Focus Stale Cell/i.test(x)), `W6-S2-01: Stage-0 stale_notes offers Focus Stale Cell (${JSON.stringify(s0Btns)})`);
          await t.game('act', 'dismissConsult');
        }
      }
      await t.game('act', 'setPrefs', { pureNewsprint: false });

      // 6. W6-S5-06 & W6-S2-03: Pressroom tablist Arrow/Home/End roving tabindex + Scrapbook Jump to Ledgers & card scroll
      await t.page.click('#btn-menu');
      await t.waitForStable(1500);
      const tabKeys = await t.page.evaluate(() => {
        const tabs = Array.from(document.querySelectorAll('#pressroom-tabs [role="tab"]'));
        return tabs.map((el) => ({ id: el.id, ti: el.tabIndex, sel: el.getAttribute('aria-selected') }));
      });
      t.equal(tabKeys.filter((x) => x.ti === 0).length, 1, 'W6-S5-06: Exactly 1 Pressroom tab holds tabindex="0"');
      await t.page.focus('#pressroom-tabs [role="tab"][tabindex="0"]');
      await t.page.keyboard.press('ArrowRight');
      const afterArrowRight = await t.page.evaluate(() => ({
        activeId: document.activeElement?.id,
        clipSel: document.getElementById('tab-scrapbook')?.getAttribute('aria-selected'),
        clipTi: document.getElementById('tab-scrapbook')?.tabIndex,
      }));
      t.equal(afterArrowRight.clipSel, 'true', 'W6-S5-06: ArrowRight activates Press Clippings tab');
      t.equal(afterArrowRight.clipTi, 0, 'W6-S5-06: Active Press Clippings tab acquires tabindex="0"');

      // Click Jump to Edition Ledgers & verify #scrapbook-ledgers-section exists
      const hasJump = await t.page.evaluate(() => Boolean(document.getElementById('btn-jump-ledgers') && document.getElementById('scrapbook-ledgers-section')));
      t.equal(hasJump, true, 'W6-S2-03: #btn-jump-ledgers and #scrapbook-ledgers-section mounted');
      await t.page.click('#btn-jump-ledgers');

      // End -> How to Play (#tab-colophon), Home -> Desk Settings (#tab-settings)
      await t.page.focus('#tab-scrapbook');
      await t.page.keyboard.press('End');
      t.equal(await t.page.getAttribute('#tab-colophon', 'aria-selected'), 'true', 'W6-S5-06: End activates How to Play tab');
      await t.page.keyboard.press('Home');
      t.equal(await t.page.getAttribute('#tab-settings', 'aria-selected'), 'true', 'W6-S5-06: Home activates Desk Settings tab');
      await t.page.click('#btn-close-pressroom');

      // 7. W6-S1-04: singleKeyShortcuts: false omits (N) / (Esc) from whispers
      await t.game('act', 'setPrefs', { singleKeyShortcuts: false });
      await t.game('newGame', { mode: 'classic', tier: 'medium', dateKey: FIXED_FRI });
      await t.waitIdle();
      const whisperNoKey = await t.page.evaluate(() => ({
        text: document.getElementById('whisper-strip')?.textContent || '',
        w: window.__game.getState().onboardingWhisper,
      }));
      t.equal(/\(N\)|\(Esc|· Tap$/i.test(whisperNoKey.text), false, `W6-S1-04: singleKeyShortcuts=false omits (N)/(Esc)/dangling Tap ("${whisperNoKey.text}")`);
      await t.game('act', 'setPrefs', { singleKeyShortcuts: true });
    },
  },
];
