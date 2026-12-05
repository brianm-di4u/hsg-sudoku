// Wave-6 empirical regression gate covering CD-WF6-19..CD-WF6-24:
// W6-S2-01 (Daily 4/4 Sweep & non-looping Cover CTA), W6-S2-02 & W6-P-N03 (Stage-1 zero-spoiler focus & ARIA),
// W6-P-N01 (two_state mobile Jump-to-Clash keypad unlock), W6-P-N02 & W6-P-N05 (Relaxed craft seals & reload Practice Replay),
// W6-S1-03/07/08 & W6-S4-03 (active-desk quarantine, >=24px Grenze Gotisch, open-rule .inert-ledger, drawer toast clear).

const FIXED_DATE = '2026-12-07';

export const tests = [
  {
    name: 'W6-S2-01 / W6-P-N02 / W6-P-N05: Daily Sweep 1/4 tracking, non-looping Cover CTA, Relaxed craft seals & Practice Replay reload',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle();
      await t.game('act', 'setDate', FIXED_DATE);

      // Solve Today's Featured Classic Easy Daily in Relaxed mode with Clean Ink intact
      await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: FIXED_DATE });
      await t.game('act', 'setPrefs', { relaxedDefault: true });
      await t.game('act', 'triggerVictory');
      const clk = (await t.state()).animClockMs;
      await t.game('act', 'animAt', clk + 1600);
      await t.game('act', 'animAt', null);
      await t.waitIdle();

      const solved = await t.page.evaluate(() => {
        const st = window.__game.getState();
        document.getElementById('keepsake-share-btn')?.click();
        const shareText = document.getElementById('keepsake-share-text')?.value || '';
        document.getElementById('keepsake-share-close')?.click();
        return {
          cleanInk: st.cleanInkEligible,
          relaxed: st.relaxedTouched,
          ribbonText: document.getElementById('solved-ribbon-seal')?.textContent?.trim() || '',
          shareText,
        };
      });
      t.equal(solved.cleanInk, true, 'W6-P-N02: Relaxed zero-assist solve retains cleanInkEligible');
      t.equal(solved.relaxed, true, 'W6-P-N02: Relaxed pacing recorded');
      t.expect(/Clean Ink/i.test(solved.ribbonText), `W6-P-N02: Solved ribbon displays Clean Ink alongside Relaxed ("${solved.ribbonText}")`);
      t.expect(/Clean Ink/i.test(solved.shareText), `W6-P-N02: Share Card includes Clean Ink ("${solved.shareText}")`);
      t.equal(/Relaxed\s*·\s*Relaxed/i.test(solved.shareText), false, `W6-P-N02: Share Card never duplicates Relaxed ("${solved.shareText}")`);

      // Edition Switcher & Ledgers MUST show 1/4 Sweep (not stuck at 0/4)
      await t.page.click('#keepsake-new-btn');
      await t.waitIdle();
      const edCheck = await t.page.evaluate(() => ({
        sweepText: document.getElementById('drawer-editions')?.textContent || '',
        checkedCount: document.querySelectorAll('#ed-daily-tiers .tier-check, #ed-daily-tiers [data-solved="true"], #ed-daily-tiers .is-solved').length,
      }));
      t.expect(/1\s*\/\s*4/.test(edCheck.sweepText), `W6-S2-01: Edition Switcher reports 1/4 Daily Sweep (not 0/4)`);
      await t.page.keyboard.press('Escape');

      // Return to Cover -> Primary CTA MUST NOT loop back onto the solved 81/81 Easy Classic board
      await t.game('scene', 'cover');
      await t.waitIdle();
      await t.page.click('#cover-primary-cta');
      await t.waitIdle();
      const afterCoverCta = await t.state();
      t.equal(afterCoverCta.screen, 'desk', 'Cover Primary CTA enters Desk');
      t.equal(afterCoverCta.solved, false, 'W6-S2-01: Cover Primary CTA advances to an UNSOLVED edition instead of looping onto solved 81/81 board');

      // Replay already-solved Daily Easy -> solve again -> reload -> Practice Replay badge MUST survive reload (W6-P-N05)
      await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: FIXED_DATE });
      await t.game('act', 'triggerVictory');
      const clk2 = (await t.state()).animClockMs;
      await t.game('act', 'animAt', clk2 + 1600);
      await t.game('act', 'animAt', null);
      await t.waitIdle();
      const beforeReload = await t.state();
      t.equal(beforeReload.practiceReplay, true, 'W6-P-N05: Re-solving completed Daily marks practiceReplay=true');

      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await t.waitIdle();
      await t.game('scene', 'desk');
      await t.waitIdle();
      const afterReload = await t.page.evaluate(() => {
        const st = window.__game.getState();
        document.getElementById('keepsake-share-btn')?.click();
        const shareText = document.getElementById('keepsake-share-text')?.value || '';
        return {
          practiceReplay: st.practiceReplay,
          ribbonText: document.getElementById('solved-ribbon-seal')?.textContent?.trim() || '',
          shareText,
        };
      });
      t.equal(afterReload.practiceReplay, true, 'W6-P-N05: practiceReplay persists across reload');
      t.expect(/Practice Replay/i.test(afterReload.ribbonText) || /Practice Replay/i.test(afterReload.shareText),
        `W6-P-N05: Post-reload Keepsake/Share Card preserves Practice Replay ("${afterReload.ribbonText}")`);
    },
  },
  {
    name: 'W6-S2-02 / W6-P-N03 / W6-S1-03 / W6-S1-07 / W6-S4-03 / W6-S1-08: Stage-1 zero-spoiler, chrome hygiene & toast clear',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle();
      await t.game('newGame', { mode: 'classic', tier: 'medium', dateKey: FIXED_DATE });
      await t.waitIdle();

      // Chrome & typography invariants on active desk
      const chromeAudit = await t.page.evaluate(() => {
        const ledger = document.getElementById('hdr-ledger');
        const ledgerCs = ledger ? getComputedStyle(ledger) : null;
        const ledgerBg = ledgerCs ? ledgerCs.backgroundColor : '';
        const ledgerShadow = ledgerCs ? ledgerCs.boxShadow : 'none';
        const ledgerBorderLeft = ledgerCs ? parseFloat(ledgerCs.borderLeftWidth) : 0;
        const ledgerBorderRight = ledgerCs ? parseFloat(ledgerCs.borderRightWidth) : 0;
        const deskText = document.getElementById('broadsheet-desk')?.textContent || '';
        // Check zero visible Grenze Gotisch elements computed below 24px
        const sub24Grenze = [];
        for (const el of document.querySelectorAll('*')) {
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden') continue;
          const r = el.getBoundingClientRect();
          if (r.width < 1 || r.height < 1) continue;
          if (/Grenze Gotisch/i.test(cs.fontFamily)) {
            const fs = parseFloat(cs.fontSize);
            if (fs < 23.9) sub24Grenze.push({ id: el.id || el.className, fs });
          }
        }
        return {
          ledgerBg,
          ledgerShadow,
          ledgerBorderLeft,
          ledgerBorderRight,
          hasPressMorgue: /Press Morgue/i.test(deskText),
          sub24Grenze,
        };
      });
      t.equal(chromeAudit.hasPressMorgue, false, 'W6-S1-03: Active desk contains zero "Press Morgue" text');
      t.equal(chromeAudit.ledgerShadow, 'none', `W6-S4-03: .inert-ledger has zero drop/inset box-shadow (got ${chromeAudit.ledgerShadow})`);
      t.equal(chromeAudit.ledgerBorderLeft === 0 && chromeAudit.ledgerBorderRight === 0, true,
        `W6-S4-03: .inert-ledger uses open rules with zero 4-sided raised box borders (L=${chromeAudit.ledgerBorderLeft}px R=${chromeAudit.ledgerBorderRight}px)`);
      t.equal(chromeAudit.sub24Grenze.length, 0, `W6-S1-07: Zero Grenze Gotisch elements below 24px (${JSON.stringify(chromeAudit.sub24Grenze)})`);

      // Select a cell away from Stage-2 hint target, request Stage-1 Hint, verify ZERO ARIA/focus spoiler
      const h1 = await t.game('act', 'hint');
      t.equal(h1.ok, true, 'Stage-1 hint opens');
      const stage1Check = await t.page.evaluate(() => {
        const st = window.__game.getState();
        const s2Targets = st.consultDock?.hint?.stage2?.targetCells || [];
        const target = s2Targets[0];
        const decoy = target === 0 ? 80 : 0;
        const targetAria = target != null ? (document.querySelector(`[data-cell="${target}"]`)?.getAttribute('aria-label') || '') : '';
        return { stage: st.consultDock?.stage, target, decoy, targetAria };
      });
      t.equal(stage1Check.stage, 1, 'Hint starts at Stage 1');
      t.equal(/Hint spotlight/i.test(stage1Check.targetAria), false,
        `W6-P-N03: Stage-1 DOM aria-label MUST NOT leak "Hint spotlight" on target cell (${stage1Check.targetAria})`);

      // Pick a decoy cell first, then re-open Hint Stage 1 and click [Let Me Try] -> selectedCell MUST NOT snap to target
      await t.game('act', 'dismissConsult');
      await t.game('act', 'selectCell', { cell: stage1Check.decoy, source: 'user', toggleDeselect: false });
      await t.game('act', 'hint');
      await t.waitIdle();
      await t.page.click('#consult-actions button:last-child'); // Let Me Try
      await t.waitIdle();
      const afterLetMeTry = await t.state();
      t.equal(afterLetMeTry.selectedCell, stage1Check.decoy,
        `W6-S2-02: Stage-1 "Let Me Try" MUST keep player focus on cell ${stage1Check.decoy} instead of snapping to target ${stage1Check.target}`);

      // W6-S1-08: Active toast clears immediately when opening Pressroom drawer
      await t.page.evaluate(() => {
        const toast = document.getElementById('ui-toast');
        if (toast) { toast.textContent = 'Test toast'; toast.hidden = false; }
      });
      await t.page.click('#btn-menu');
      await t.waitIdle();
      const toastHidden = await t.page.evaluate(() => Boolean(document.getElementById('ui-toast')?.hidden));
      t.equal(toastHidden, true, 'W6-S1-08: Opening Pressroom drawer dismisses active #ui-toast');
      await t.page.keyboard.press('Escape');
    },
  },
  {
    name: 'W6-P-N01: Compact two_state mobile Jump to Clash immediately restores #desk-controls',
    viewports: ['mobile'],
    async run(t) {
      // Resize to compact 375x553 two_state viewport
      await t.page.setViewportSize({ width: 375, height: 553 });
      await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: FIXED_DATE });
      await t.waitIdle();

      // Place a deliberate duplicate conflict on an empty cell, then request Stage-0 Contradiction Hint
      const placed = await t.page.evaluate(() => {
        const st = window.__game.getState();
        for (let i = 0; i < 81; i++) {
          if (st.givens[i] !== 0) continue;
          const r = Math.floor(i / 9);
          for (let c = 0; c < 9; c++) {
            const v = st.givens[r * 9 + c];
            if (v > 0) return { cell: i, digit: v };
          }
        }
        return null;
      });
      t.expect(placed !== null, 'Found clash cell & peer given');
      await t.game('act', 'selectCell', { cell: placed.cell, source: 'user', toggleDeselect: false });
      await t.game('act', 'placeDigit', placed);
      await t.game('act', 'hint');
      await t.waitIdle();

      const beforeJump = await t.page.evaluate(() => ({
        dockMode: window.__game.layoutMetrics().hintDockMode,
        controlsHidden: Boolean(document.getElementById('desk-controls')?.hidden),
        btnLabel: document.querySelector('#consult-actions button:first-child')?.textContent?.trim() || '',
      }));
      t.equal(beforeJump.dockMode, 'two_state', '375x553 uses two_state hint dock mode');
      t.equal(beforeJump.controlsHidden, true, 'Stage-0 Contradiction dock replaces #desk-controls initially');
      t.expect(/Jump to Clash/i.test(beforeJump.btnLabel), `First button is Jump to Clash ("${beforeJump.btnLabel}")`);

      // Click Jump to Clash -> #desk-controls MUST reappear in 1 tap!
      await t.page.click('#consult-actions button:first-child');
      await t.waitIdle();
      const afterJump = await t.page.evaluate(() => ({
        controlsHidden: Boolean(document.getElementById('desk-controls')?.hidden),
        selectedCell: window.__game.getState().selectedCell,
      }));
      t.equal(afterJump.controlsHidden, false, 'W6-P-N01: Jump to Clash immediately restores #desk-controls on two_state mobile');
      t.equal(afterJump.selectedCell, placed.cell, 'W6-P-N01: Jump to Clash selects the clashing cell');

      // Restore viewport
      await t.page.setViewportSize({ width: t.vp.width, height: t.vp.height });
    },
  },
];
