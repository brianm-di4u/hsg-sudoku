// Wave-10 Final Release-Hardening Regression Suite (CD-WF6-41..CD-WF6-45)
// End-to-end browser verification & visual capture for all 25 Round-8 remediations.

const FIXED_FRI = '2026-12-04';
const FIXED_SAT = '2026-12-05';

export const tests = [
  {
    name: 'W10-B01 (W6-S3-01 / W6-S3-02 / W6-P-N02 / W6-S3-03): Pure Stage-0B confirm gate, 3-slot rule isolation, Pressroom bidirectional disclosure & honest Auto-Check Share Card',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle();
      await t.game('act', 'setDate', FIXED_FRI);

      // 1. W6-S3-01: Pure Newsprint Stage-0B stale_notes gates coordinates behind confirmation slip
      await t.game('act', 'setPrefs', { pureNewsprint: true, autoCheck: false, relaxedDefault: false });
      await t.game('newGame', { mode: 'classic', tier: 'hard', dateKey: FIXED_FRI });
      await t.waitIdle();

      // Add a peer-blocked manual pencil mark in every empty cell so the hidden next deduction definitely has stale notes
      await t.page.evaluate(() => {
        const st = window.__game.getState();
        for (let i = 0; i < 81; i++) {
          if ((st.grid[i] | 0) !== 0) continue;
          const r = Math.floor(i / 9);
          for (let c = 0; c < 9; c++) {
            const gv = st.grid[r * 9 + c] | 0;
            if (gv > 0) {
              window.__game.act('toggleNote', { cell: i, digit: gv });
              break;
            }
          }
        }
      });
      await t.waitIdle();

      const hUnconf = await t.game('act', 'hint');
      await t.waitIdle();
      const gateSnap = await t.page.evaluate(() => {
        const st = window.__game.getState();
        const dockText = document.getElementById('consult-dock')?.textContent || '';
        return {
          pendingKind: st.pendingConfirmation?.kind || null,
          pureElig: st.pureNewsprintEligible,
          cleanElig: st.cleanInkEligible,
          nudgesUsed: st.nudgesUsed,
          dockKind: st.consultDock?.kind || 'IDLE',
          hasCoordLeak: /\bR\dC\d\b|Row\s+\d.*Column\s+\d/i.test(dockText),
          hasFocusBtn: /Focus Stale Cell/i.test(dockText),
        };
      });
      t.equal(Boolean(hUnconf?.needsConfirmation), true, 'W6-S3-01: Pure Newsprint Stage-0B stale_notes requires confirmation');
      t.equal(gateSnap.pendingKind, 'hint_pure_newsprint', 'W6-S3-01: stages hint_pure_newsprint confirmation slip');
      t.equal(gateSnap.pureElig && gateSnap.cleanElig, true, 'W6-S3-01: pre-confirmation preserves both seals');
      t.equal(gateSnap.nudgesUsed, 0, 'W6-S3-01: pre-confirmation nudgesUsed stays 0');
      t.equal(gateSnap.hasCoordLeak, false, 'W6-S3-01: pre-confirmation leaks zero square coordinates');
      t.equal(gateSnap.hasFocusBtn, false, 'W6-S3-01: pre-confirmation exposes zero Focus Stale Cell button');

      // Cancel preserves both seals cleanly
      await t.game('act', 'dismissConsult');
      t.equal((await t.state()).pureNewsprintEligible, true, 'W6-S3-01: canceling preserves Pure Newsprint seal');

      // Confirm waives seals, increments nudgesUsed, exposes cells & shows truthful waived copy
      const hConf = await t.game('act', 'hint', { confirmed: true });
      await t.waitIdle();
      const confSnap = await t.page.evaluate(() => {
        const st = window.__game.getState();
        return {
          pureElig: st.pureNewsprintEligible,
          cleanElig: st.cleanInkEligible,
          nudgesUsed: st.nudgesUsed,
          dockText: document.getElementById('consult-dock')?.textContent || '',
        };
      });
      t.equal(Boolean(hConf?.ok), true, 'W6-S3-01: confirmed Pure Stage-0B hint succeeds');
      t.equal(confSnap.pureElig, false, 'W6-S3-01: confirmed Pure Stage-0B waives Pure Newsprint');
      t.equal(confSnap.cleanElig, false, 'W6-S3-01: confirmed Pure Stage-0B waives Clean Ink');
      t.expect(confSnap.nudgesUsed >= 1, 'W6-S3-01: confirmed Pure Stage-0B increments nudgesUsed');
      t.equal(/keep both seals intact/i.test(confSnap.dockText), false, 'W6-S3-01: confirmed dock does not falsely promise intact seals');

      // 2. W6-S3-02 & W6-P-N02: Per-slot rule isolation across Slot 0 (Pure), Slot 1 (Relaxed), Slot 2 (Auto-Check)
      await t.game('act', 'setPrefs', { pureNewsprint: true, autoCheck: false, relaxedDefault: false });
      await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: FIXED_FRI }); // Slot 0 Pure
      await t.game('newGame', { mode: 'vein', tier: 'easy', dateKey: FIXED_FRI }); // Slot 1
      await t.game('act', 'setPrefs', { pureNewsprint: false, autoCheck: false, relaxedDefault: true }); // Mutate ONLY Slot 1 + global prefs
      await t.game('newGame', { free: true, mode: 'classic', tier: 'easy', issueId: 941 }); // Slot 2
      await t.game('act', 'setPrefs', { pureNewsprint: false, autoCheck: true, relaxedDefault: false }); // Mutate ONLY Slot 2 + global prefs

      // Switch back to Slot 0 (Pure) via Edition Switcher: Slot 0 must remain Pure + Clean Ink intact + autoCheck=false
      await t.game('scene', 'editions');
      await t.waitIdle();
      await t.page.locator('#editions-slots .slot-btn').nth(0).click();
      await t.waitIdle();
      const slot0 = await t.state();
      t.equal(slot0.activeRules?.pureNewsprint, true, 'W6-S3-02: Slot 0 retains activeRules.pureNewsprint=true');
      t.equal(slot0.activeRules?.autoCheck, false, 'W6-S3-02: Slot 0 retains activeRules.autoCheck=false');
      t.equal(slot0.cleanInkEligible, true, 'W6-S3-02: viewing Slot 0 after Auto-Check on Slot 2 preserves Clean Ink');
      t.equal(slot0.pureNewsprintEligible, true, 'W6-S3-02: Slot 0 retains pureNewsprintEligible=true');

      // Pressroom displays bidirectional mismatch notes because global prefs (autoCheck:true, pure:false) differ from Slot 0 (pure:true, autoCheck:false)
      await t.game('scene', 'settings');
      await t.waitIdle();
      const prNotes = await t.page.evaluate(() => ({
        pureNoteHidden: Boolean(document.getElementById('set-pure-active-note')?.hidden),
        pureNoteText: document.getElementById('set-pure-active-note')?.textContent?.trim() || '',
        autoNoteHidden: Boolean(document.getElementById('set-autocheck-active-note')?.hidden),
        autoNoteText: document.getElementById('set-autocheck-active-note')?.textContent?.trim() || '',
      }));
      t.equal(prNotes.pureNoteHidden, false, 'W6-S3-02: Pressroom discloses active-slot Pure Newsprint divergence');
      t.equal(prNotes.autoNoteHidden, false, 'W6-S3-02: Pressroom discloses active-slot Auto-Check divergence');
      await t.page.click('#btn-close-pressroom');

      // 3. W6-S3-03: Auto-Check toggle mismatch catch produces honest Assisted Share Card with ◪ + Auto-Check tag
      await t.game('act', 'setPrefs', { pureNewsprint: false, autoCheck: false, relaxedDefault: false });
      await t.game('newGame', { free: true, mode: 'classic', tier: 'easy', issueId: 942 });
      const wrongPlaced = await t.page.evaluate(() => {
        const st = window.__game.getState();
        for (let i = 0; i < 81; i++) {
          if ((st.givens[i] | 0) !== 0) continue;
          // Try digit 1, then 2 if 1 happens to be clean under proofread/autoCheck
          for (let d = 1; d <= 9; d++) {
            window.__game.act('placeDigit', { cell: i, digit: d });
            window.__game.act('setActiveSlotRule', { ruleKey: 'autoCheck', value: true });
            const after = window.__game.getState();
            if ((after.proofreadErrors || []).length > 0) return { cell: i, digit: d };
            window.__game.act('setActiveSlotRule', { ruleKey: 'autoCheck', value: false });
            window.__game.act('undo');
          }
        }
        return null;
      });
      t.expect(wrongPlaced !== null, 'W6-S3-03: triggered Auto-Check mismatch catch on active slot');
      await t.game('act', 'triggerVictory');
      const clk = (await t.state()).animClockMs;
      await t.game('act', 'animAt', clk + 1600);
      await t.game('act', 'animAt', null);
      await t.page.click('#keepsake-share-btn');
      const shareCard = await t.page.evaluate(() => document.getElementById('keepsake-share-text')?.value || '');
      t.expect(shareCard.includes('Auto-Check'), `W6-S3-03: Share Card tags Auto-Check assist (${shareCard})`);
      t.expect(shareCard.includes('◪'), `W6-S3-03: 3x3 Proof Grid marks assisted box ◪ (${shareCard})`);
      await t.page.click('#keepsake-share-close');
      await t.game('act', 'setPrefs', { autoCheck: false, pureNewsprint: false, relaxedDefault: false });
    },
  },
  {
    name: 'W10-B02 (W6-P-N01 / W6-S5-02): Solved-slot re-entry hydration, zero Pause Curtain, visible Keepsake after mid-ceremony switch, openDirectToDesk rollover & Music-ON breath',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle();
      await t.game('act', 'setDate', FIXED_FRI);

      // 1. W6-S5-02: Music-ON victory enters VICTORY_ANTICIPATE with zero S4 victory tag during 0..220ms breath
      await t.game('act', 'setPrefs', { musicEnabled: true, sfxEnabled: true });
      await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: FIXED_FRI });
      await t.waitIdle();
      await t.game('act', 'triggerVictory');
      const clk0 = (await t.state()).animClockMs;
      await t.game('act', 'animAt', clk0 + 180);
      const midBreath = await t.page.evaluate(() => {
        const st = window.__game.getState();
        return {
          phase: st.deskPhase,
          musicState: st.audioState?.musicState,
          vAnt: st.audioState?.victoryAnticipating,
        };
      });
      t.equal(midBreath.phase, 'VICTORY_ANTICIPATE', 'W6-S5-02: t=180ms is inside VICTORY_ANTICIPATE breath');
      t.equal(midBreath.vAnt, true, 'W6-S5-02: audio engine holds victoryAnticipating=true during 175-220ms breath');
      t.expect(midBreath.musicState !== 'S4_EDITION_RESOLVED', `W6-S5-02: S4_EDITION_RESOLVED deferred past breath (got ${midBreath.musicState})`);

      // 2. W6-P-N01: Switch away mid-victory ceremony (t=350ms, while Keepsake DOM still has inline opacity:0 / clipPath!)
      await t.game('act', 'animAt', clk0 + 350);
      await t.game('act', 'animAt', null);
      await t.game('newGame', { mode: 'vein', tier: 'easy', dateKey: FIXED_FRI }); // Switch to Slot 1 mid-ceremony
      await t.waitIdle();

      // Switch back to solved Slot 0 via Edition Switcher -> MUST hydrate SOLVED_SUMMARY, S4_EDITION_RESOLVED, visible Keepsake DOM, zero Pause Curtain
      await t.game('scene', 'editions');
      await t.waitIdle();
      await t.page.locator('#editions-slots .slot-btn').nth(0).click();
      await t.waitIdle();
      const reEntry = await t.page.evaluate(() => {
        const st = window.__game.getState();
        const ribbon = document.getElementById('solved-ribbon-stamp');
        const tray = document.getElementById('keepsake-tray');
        const clipBtn = document.getElementById('keepsake-clipping-btn');
        return {
          solved: st.solved,
          deskPhase: st.deskPhase,
          musicState: st.audioState?.musicState,
          ribbonOpacity: ribbon ? getComputedStyle(ribbon).opacity : '0',
          trayHidden: Boolean(tray?.hidden),
          trayOpacity: tray ? getComputedStyle(tray).opacity : '0',
          clipPath: clipBtn ? (clipBtn.style.clipPath || getComputedStyle(clipBtn).clipPath) : '',
        };
      });
      t.equal(reEntry.solved, true, 'W6-P-N01: Slot 0 is solved');
      t.equal(reEntry.deskPhase, 'SOLVED_SUMMARY', 'W6-P-N01: re-entering solved slot hydrates SOLVED_SUMMARY');
      t.equal(reEntry.musicState, 'S4_EDITION_RESOLVED', 'W6-P-N01: re-entering solved slot plays S4_EDITION_RESOLVED (not S3 tension)');
      t.equal(reEntry.ribbonOpacity, '1', 'W6-P-N01: #solved-ribbon-stamp inline opacity cleared -> visible');
      t.equal(reEntry.trayHidden, false, 'W6-P-N01: #keepsake-tray mounted');
      t.equal(reEntry.trayOpacity, '1', 'W6-P-N01: #keepsake-tray inline opacity cleared -> visible');
      t.equal(reEntry.clipPath.includes('100%'), false, `W6-P-N01: #keepsake-clipping-btn clipPath cleared (${reEntry.clipPath})`);

      // Clicking Keepsake Clipping (Scrapbook), Menu, and Pause MUST NEVER drop PAUSED_CURTAIN on solved board
      await t.page.click('#keepsake-clipping-btn');
      await t.waitIdle();
      t.equal((await t.state()).deskPhase, 'SOLVED_SUMMARY', 'W6-P-N01: opening Scrapbook from solved slot stays SOLVED_SUMMARY');
      t.equal(await t.page.evaluate(() => Boolean(document.getElementById('pause-curtain')?.hidden)), true, 'W6-P-N01: Pause Curtain stays hidden under Scrapbook');
      await t.page.click('#btn-close-pressroom');
      await t.waitIdle();
      await t.game('act', 'pause');
      t.equal((await t.state()).deskPhase, 'SOLVED_SUMMARY', 'W6-P-N01: Pause action on settled solved slot never drops PAUSED_CURTAIN');
      t.equal(await t.page.evaluate(() => Boolean(document.getElementById('pause-curtain')?.hidden)), true, 'W6-P-N01: Pause Curtain remains hidden');

      // 3. Use real local Saturday on reload, including the clock consulted before the first render.
      await t.game('act', 'setPrefs', { openDirectToDesk: true, musicEnabled: false });
      await t.page.clock.setFixedTime(new Date(FIXED_SAT + 'T12:00:00'));
      await t.page.reload({ waitUntil: 'load' });
      await t.waitIdle();
      const nextDay = await t.state();
      t.equal(nextDay.todayDateKey, FIXED_SAT, 'Rollover runs on Saturday');
      t.equal(nextDay.dateKey, FIXED_SAT, 'Loaded issue belongs to Saturday');
      t.equal(nextDay.screen, 'desk', 'W6-P-N01: openDirectToDesk boots directly onto desk');
      t.equal(nextDay.solved, false, 'W6-P-N01: stale yesterday solved Daily rolls over to a fresh unsolved issue');
      t.equal(nextDay.tier, 'medium', `W6-P-N01 / CD-WF6-29: Easy-only player steps gently to medium on Saturday (never Hard/Expert; got ${nextDay.tier})`);
      await t.game('act', 'setPrefs', { openDirectToDesk: false });
    },
  },
  {
    name: 'W10-B03 (W6-S4-03 / W6-S4-06 / W6-P-N04): Satin Night dark keys, Daylight --dgo #7E160B, unified Pause inert dimming & 320px Scrapbook >=44px chip-filters',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle();
      await t.page.setViewportSize({ width: 1280, height: 800 });

      // 1. W6-S4-03: Night Lamp Desk & Hint Stage-1 satin ebony/navy keys + Proofread --akw: 8px
      await t.game('act', 'setTheme', 'night_lamp');
      await t.game('newGame', { mode: 'vein', tier: 'medium', dateKey: FIXED_FRI });
      await t.waitIdle();
      const nightTokens = await t.page.evaluate(() => {
        const rs = getComputedStyle(document.documentElement);
        const prBtn = document.querySelector('.keycap-action[data-ctrl="proofread"]');
        return {
          akpk: rs.getPropertyValue('--akpk').trim().toUpperCase(),
          akw: prBtn ? getComputedStyle(prBtn).getPropertyValue('--akw').trim() : '',
          biSlice: prBtn ? getComputedStyle(prBtn).borderImageSlice : '',
        };
      });
      t.equal(nightTokens.akpk, '#F5E5B8', 'W6-S4-03: Night --akpk brightened to #F5E5B8');
      t.equal(nightTokens.akw, '8px', 'W6-S4-03: Desktop Proofread relaxes --akw to 8px');
      t.expect(nightTokens.biSlice.includes('30') && nightTokens.biSlice.includes('34'), `W6-S4-03: 9-slice tightened to 30 34 fill (${nightTokens.biSlice})`);
      await t.shot('w10-night-desk-satin-keys');
      await t.game('act', 'hint');
      await t.waitIdle();
      await t.shot('w10-night-hint-s1-satin-navy');
      await t.game('act', 'dismissConsult');

      // 2. W6-S4-03 Daylight --dgo #7E160B & W6-S4-06 unified Pause inert dimming on BOTH #desk-top-bar and #desk-rail
      await t.game('act', 'setTheme', 'daylight');
      await t.waitIdle();
      const dayDgo = await t.page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--dgo').trim().toUpperCase());
      t.equal(dayDgo, '#7E160B', 'W6-S4-03: Daylight --dgo darkened to #7E160B');

      await t.game('act', 'pause', { instant: true });
      await t.waitIdle();
      const pauseDim = await t.page.evaluate(() => {
        const top = document.getElementById('desk-top-bar');
        const rail = document.getElementById('desk-rail');
        return {
          topInert: Boolean(top?.hasAttribute('inert')),
          railInert: Boolean(rail?.hasAttribute('inert')),
          topOpacity: top ? parseFloat(getComputedStyle(top).opacity) : 1,
          railOpacity: rail ? parseFloat(getComputedStyle(rail).opacity) : 1,
        };
      });
      t.equal(pauseDim.topInert && pauseDim.railInert, true, 'W6-S4-06: both #desk-top-bar and #desk-rail carry inert');
      t.expect(pauseDim.topOpacity <= 0.52 && pauseDim.railOpacity <= 0.52, `W6-S4-06: unified Pause dimming dims both regions (top=${pauseDim.topOpacity}, rail=${pauseDim.railOpacity})`);
      await t.shot('w10-desk-pause-unified-dim');
      await t.game('act', 'resume');

      // 3. W6-P-N04: 320x568 narrow phone Scrapbook .chip-filter >=44x44px, flex-wrap:wrap & scales with Large Print 1.25x
      await t.page.setViewportSize({ width: 320, height: 568 });
      await t.game('scene', 'scrapbook');
      await t.waitIdle();
      const chipsStd = await t.page.evaluate(() => {
        const row = document.querySelector('#scrapbook-filters');
        const chips = Array.from(document.querySelectorAll('#scrapbook-filters .chip-filter'));
        return {
          wrap: row ? getComputedStyle(row).flexWrap : '',
          minW: Math.min(...chips.map((c) => c.getBoundingClientRect().width)),
          minH: Math.min(...chips.map((c) => c.getBoundingClientRect().height)),
          fontPx: parseFloat(getComputedStyle(chips[0]).fontSize),
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      t.equal(chipsStd.wrap, 'wrap', 'W6-P-N04: .chip-filter-row wraps cleanly on narrow phones');
      t.expect(chipsStd.minW >= 43.5 && chipsStd.minH >= 43.5, `W6-P-N04: all 5 Scrapbook beat tabs >=44x44px at 320px (${chipsStd.minW.toFixed(1)}x${chipsStd.minH.toFixed(1)})`);
      t.expect(chipsStd.overflowX <= 0, `W6-P-N04: zero horizontal overflow at 320px (ox=${chipsStd.overflowX})`);
      await t.shot('w10-mobile-320-scrapbook-chips');

      await t.game('act', 'setPrefs', { largePrint: true });
      await t.waitIdle();
      const chipLpFont = await t.page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('#scrapbook-filters .chip-filter')).fontSize));
      t.expect(chipLpFont > chipsStd.fontPx + 1.5, `W6-P-N04: Large Print scales .chip-filter font (${chipsStd.fontPx}px -> ${chipLpFont}px)`);
      await t.game('act', 'setPrefs', { largePrint: false });
      await t.page.click('#btn-close-pressroom');
      await t.page.setViewportSize({ width: t.vp.width, height: t.vp.height });
    },
  },
  {
    name: 'W10-B04 (W6-S2-01..05 / W6-S1-01 / W6-S1-04 / W6-S6-01): Day-2+ Cover CTA, 390x844 Almanac, 640x360 Plain Ribbon, Scrapbook scrollTop=0, Plain BCAP & Desk Tab-Conflict Alert',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle();
      await t.game('act', 'setDate', FIXED_FRI);

      // 1. W6-S2-05: 390x844 mobile Cover single-line almanac & compact 'Clippings 0/28'
      await t.page.setViewportSize({ width: 390, height: 844 });
      await t.waitIdle();
      const mobCover = await t.page.evaluate(() => {
        const vol = document.getElementById('cover-vol-line');
        const spr = document.getElementById('cover-spring-ear');
        const sb = document.getElementById('cover-link-scrapbook');
        const lineCount = (el) => {
          if (!el) return 0;
          const rng = document.createRange();
          rng.selectNodeContents(el);
          return Array.from(rng.getClientRects()).filter((r) => r.width > 1 && r.height > 1).length;
        };
        return {
          volLines: lineCount(vol),
          sprLines: lineCount(spr),
          volText: vol?.textContent?.trim() || '',
          sprText: spr?.textContent?.trim() || '',
          sbText: sb?.textContent?.replace(/\s+/g, ' ').trim() || '',
          sbAria: sb?.getAttribute('aria-label') || '',
        };
      });
      t.equal(mobCover.volLines, 1, `W6-S2-05: 390x844 #cover-vol-line stays 1 line (${mobCover.volText})`);
      t.equal(mobCover.sprLines, 1, `W6-S2-05: 390x844 #cover-spring-ear stays 1 line (${mobCover.sprText})`);
      t.expect(mobCover.sbText.includes('Clippings 0/28'), `W6-S2-05: <430px footer reads compact Clippings 0/28 (got "${mobCover.sbText}")`);
      t.expect(mobCover.sbAria.includes('Press Clippings 0 of 28'), `W6-S2-05: full aria-label preserved (${mobCover.sbAria})`);
      await t.shot('w10-mobile-390x844-cover');

      // 2. W6-S2-01 & W6-S2-02: Day-2+ returning Classic player (veinSolves===0) leads with Today's Classic & zero duplicate 'All Editions'
      await t.page.setViewportSize({ width: 1280, height: 800 });
      await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: FIXED_FRI });
      await t.game('act', 'triggerVictory');
      await t.game('act', 'animAt', (await t.state()).animClockMs + 1600);
      await t.game('act', 'animAt', null);
      // Advance to Saturday (next morning) and return to Cover
      await t.game('act', 'setDate', FIXED_SAT);
      await t.game('scene', 'cover');
      await t.waitIdle();
      const day2Cover = await t.page.evaluate(() => ({
        primary: document.getElementById('cover-primary-cta')?.textContent?.trim() || '',
        bypasses: Array.from(document.querySelectorAll('#cover-bypass-row button:not([hidden])')).map((b) => b.textContent.trim()),
      }));
      t.expect(/Today['’]s\s+(?:Easy|Medium)\s+Classic/i.test(day2Cover.primary), `W6-S2-02: Fresh Day-2+ morning Primary CTA leads with Today's stepped Classic (never Alpha Primer; got "${day2Cover.primary}")`);
      t.equal(day2Cover.bypasses.some((x) => /All Editions/i.test(x)), false, `W6-S2-01: Zero duplicate All Editions bypass (${JSON.stringify(day2Cover.bypasses)})`);
      t.equal(day2Cover.bypasses.some((x) => /Alpha Fault Primer/i.test(x)), true, `W6-S2-02: Alpha Fault Primer offered in bypass (${JSON.stringify(day2Cover.bypasses)})`);
      await t.shot('w10-cover-day2-returning');

      // 3. W6-S2-04: Initial Scrapbook open from Keepsake keeps scrollTop=0 with Back row & Beat filters visible
      await t.game('newGame', { free: true, mode: 'classic', tier: 'easy', issueId: 945 });
      await t.game('act', 'triggerVictory');
      await t.game('act', 'animAt', (await t.state()).animClockMs + 1600);
      await t.game('act', 'animAt', null);
      await t.page.click('#keepsake-clipping-btn');
      await t.waitIdle();
      const sbOpen = await t.page.evaluate(() => {
        const bd = document.querySelector('#drawer-pressroom .drawer-body');
        const back = document.getElementById('scrapbook-back-row')?.getBoundingClientRect();
        const flt = document.getElementById('scrapbook-filters')?.getBoundingClientRect();
        const rdr = document.getElementById('scrapbook-reader')?.getBoundingClientRect();
        const bdR = bd?.getBoundingClientRect();
        return {
          scrollTop: bd ? Math.round(bd.scrollTop) : -1,
          backVisible: Boolean(back && bdR && back.top >= bdR.top - 1),
          fltVisible: Boolean(flt && bdR && flt.top >= bdR.top - 1),
          rdrVisible: Boolean(rdr && bdR && rdr.top < bdR.bottom),
        };
      });
      t.equal(sbOpen.scrollTop, 0, 'W6-S2-04: initial Scrapbook open keeps scrollTop === 0');
      t.equal(sbOpen.backVisible && sbOpen.fltVisible && sbOpen.rdrVisible, true, 'W6-S2-04: Back row, Beat filters & Clipping reader all visible together');
      await t.shot('w10-scrapbook-open-top');

      // 4. W6-S1-04: All 4 Colophon BCAP bridge captions use plain spoken coordinates (zero R#C# tokens)
      await t.page.click('#tab-colophon');
      await t.waitIdle();
      const bcapCaps = [];
      for (const bKey of ['r1', 'r7', 'c1', 'c7']) {
        await t.page.click(`.bridge-btn[data-bridge="${bKey}"]`);
        bcapCaps.push((await t.page.textContent('#field-note-caption')).trim());
      }
      t.equal(bcapCaps.length, 4, `W6-S1-04: verified all 4 Alpha Fault Field Note captions`);
      t.equal(bcapCaps.some((c) => /\bR\dC\d\b/.test(c)), false, `W6-S1-04: zero algebraic R#C# in BCAP captions (${JSON.stringify(bcapCaps)})`);
      await t.page.click('#btn-close-pressroom');

      // 5. W6-S2-03: 640x360 landscape Hint State-B swap ribbon renders plain-English location-first copy (zero 'Look for a', zero R#C#)
      await t.page.setViewportSize({ width: 640, height: 360 });
      await t.game('newGame', { mode: 'vein', tier: 'medium', dateKey: FIXED_FRI });
      await t.waitIdle();
      await t.game('act', 'hint');
      await t.waitIdle();
      await t.page.locator('#consult-actions button', { hasText: /Let Me Try/i }).click();
      await t.waitIdle();
      const ribText = await t.page.evaluate(() => document.getElementById('land-swap-text')?.textContent?.trim() || '');
      t.equal(/Look for a/i.test(ribText), false, `W6-S2-03: swap ribbon omits verbose 'Look for a' boilerplate ("${ribText}")`);
      t.equal(/\bR\dC\d\b/.test(ribText), false, `W6-S2-03: swap ribbon omits algebraic R#C# ("${ribText}")`);
      t.expect(ribText.includes('·'), `W6-S2-03: swap ribbon formats location-first 'House · Technique' ("${ribText}")`);
      await t.shot('w10-landscape-640x360-ribbon');

      // 6. W6-S6-01: Mid-session cross-tab conflict surfaces active-desk toast, #sr-assertive & #btn-menu alert badge
      await t.page.setViewportSize({ width: 1280, height: 800 });
      await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: FIXED_FRI });
      await t.waitIdle();
      await t.page.evaluate(() => {
        const raw = localStorage.getItem('hsg-sudoku:save:v1');
        if (!raw) return;
        const doc = JSON.parse(raw);
        doc.tabId = 'other-tab-remote';
        doc.revision = (doc.revision || 1) + 5;
        doc.updatedAt = Date.now() + 5000;
        const s0 = doc.slots?.[doc.activeSlotIndex ?? 0];
        if (s0 && Array.isArray(s0.grid)) {
          const emptyIdx = s0.grid.findIndex((v) => v === 0);
          if (emptyIdx >= 0) { s0.grid[emptyIdx] = 5; s0.moveCount = (s0.moveCount || 0) + 1; }
        }
        const nextStr = JSON.stringify(doc);
        localStorage.setItem('hsg-sudoku:save:v1', nextStr);
        window.dispatchEvent(new StorageEvent('storage', { key: 'hsg-sudoku:save:v1', newValue: nextStr, oldValue: raw }));
      });
      await t.waitIdle();
      const conflictUi = await t.page.evaluate(() => ({
        tabConflict: Boolean(window.__game.getState().saveStatus?.tabConflict),
        menuAlert: document.getElementById('btn-menu')?.dataset.alert || '',
        menuAria: document.getElementById('btn-menu')?.getAttribute('aria-label') || '',
        srAssertive: document.getElementById('sr-assertive')?.textContent?.trim() || '',
        toast: document.getElementById('ui-toast')?.textContent?.trim() || '',
      }));
      t.equal(conflictUi.tabConflict, true, 'W6-S6-01: cross-tab storage edit flags saveStatus.tabConflict');
      t.equal(conflictUi.menuAlert, 'true', 'W6-S6-01: #btn-menu surfaces data-alert="true" badge on Active Desk');
      t.expect(/alert|tab|conflict|pressroom/i.test(conflictUi.menuAria), `W6-S6-01: #btn-menu aria-label announces alert ("${conflictUi.menuAria}")`);
      t.expect(conflictUi.srAssertive.length > 5 && conflictUi.toast.length > 5, `W6-S6-01: emits assertive SR ("${conflictUi.srAssertive}") & toast ("${conflictUi.toast}")`);

      await t.page.setViewportSize({ width: t.vp.width, height: t.vp.height });
    },
  },
  {
    name: 'R9 Majors (W6-P-N01 & W6-S3-01 / CD-WF6-46..47): Cover->Desk & edge-arrow Foley stay unmuted, Cover chips preserve parked drafts & mid-solve Relaxed confirms via preview-relaxed-slip',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle();
      await t.game('act', 'setDate', FIXED_SAT);

      // 1. W6-P-N01: Real Cover button click -> Desk digit & action keycaps MUST emit non-suppressed sfx_ui_keycap
      await t.page.click('#cover-primary-cta');
      await t.waitIdle();
      const seqBeforeDeskKeys = await t.page.evaluate(() => window.__game.audioTrace().at(-1)?.seq || 0);
      await t.page.click('#desk-controls [data-ctrl="digit"][data-digit="5"]');
      await t.page.waitForTimeout(80);
      await t.page.click('#desk-controls [data-ctrl="pencil"]');
      await t.page.waitForTimeout(80);
      const deskKeyEvents = await t.page.evaluate(
        (since) => window.__game.audioTrace().filter((e) => e.seq > since && e.cueId === 'sfx_ui_keycap'),
        seqBeforeDeskKeys,
      );
      t.expect(deskKeyEvents.length >= 2, `W6-P-N01: expected >=2 Desk sfx_ui_keycap events after Cover click (got ${deskKeyEvents.length})`);
      t.equal(deskKeyEvents.every((e) => e.suppressed === false), true, `W6-P-N01: Desk keypad Foley must not be rate-limit locked (${JSON.stringify(deskKeyEvents)})`);

      // Edge-arrow detent -> subsequent cell selection MUST emit non-suppressed sfx_cell_select
      await t.page.click('#grid-overlay [data-cell="0"]');
      await t.page.waitForTimeout(80);
      await t.page.keyboard.press('ArrowLeft');
      await t.page.waitForTimeout(80);
      const seqAfterEdge = await t.page.evaluate(() => window.__game.audioTrace().at(-1)?.seq || 0);
      await t.page.click('#grid-overlay [data-cell="2"]');
      await t.page.waitForTimeout(80);
      await t.page.click('#grid-overlay [data-cell="3"]');
      await t.page.waitForTimeout(80);
      const postEdgeSelects = await t.page.evaluate(
        (since) => window.__game.audioTrace().filter((e) => e.seq > since && e.cueId === 'sfx_cell_select'),
        seqAfterEdge,
      );
      t.expect(postEdgeSelects.length >= 2, `W6-P-N01: expected >=2 cell-select cues after edge detent (got ${postEdgeSelects.length})`);
      t.equal(postEdgeSelects.every((e) => e.suppressed === false), true, `W6-P-N01: Cell-select Foley must not be rate-limit locked after edge arrow (${JSON.stringify(postEdgeSelects)})`);

      // Turn Notes back OFF and place Move 1 on Timed Slot 0 so firstMoveArmed=true
      await t.game('act', 'togglePencil', false);
      const emptyCell = await t.page.evaluate(() => {
        const st = window.__game.getState();
        return st.grid.findIndex((v) => v === 0);
      });
      await t.game('act', 'placeDigit', { cell: emptyCell, digit: 1 });
      await t.waitIdle();
      t.equal((await t.state()).firstMoveArmed, true, 'Slot 0 armed after Move 1');
      t.equal((await t.state()).activeRules?.relaxed, false, 'Slot 0 starts Timed');

      // 2. W6-S3-01: Return to Cover, toggle #chip-relaxed ON, launch Vein into Slot 1, return to Slot 0 -> Slot 0 stays Timed!
      await t.game('scene', 'cover');
      await t.waitIdle();
      await t.page.click('#chip-relaxed');
      await t.waitIdle();
      await t.page.click('#cover-bypass-vein');
      await t.waitIdle();
      const slot1Vein = await t.state();
      t.equal(slot1Vein.activeRules?.relaxed, true, 'W6-S3-01: Newly launched Slot 1/2 inherits Relaxed chip ON');

      await t.game('scene', 'editions');
      await t.waitIdle();
      await t.page.locator('#editions-slots .slot-btn').nth(0).click();
      await t.waitIdle();
      const slot0Back = await t.state();
      t.equal(slot0Back.activeRules?.relaxed, false, 'W6-S3-01: Parked Timed Slot 0 stays Timed after Cover #chip-relaxed');
      t.equal(slot0Back.relaxedTouched, false, 'W6-S3-01: Parked Timed Slot 0 preserves Best Time eligibility');

      // 3. W6-S3-01: Pressroom shows active-slot Relaxed divergence note & requires preview-relaxed-slip before mid-solve Relaxed ON
      await t.game('scene', 'settings');
      await t.waitIdle();
      const relNoteVis = await t.page.evaluate(() => ({
        noteHidden: Boolean(document.getElementById('set-relaxed-active-note')?.hidden),
        btnHidden: Boolean(document.getElementById('set-relaxed-apply-btn')?.hidden),
        slipHidden: Boolean(document.getElementById('preview-relaxed-slip')?.hidden),
      }));
      t.equal(relNoteVis.noteHidden, false, 'W6-S3-01: Pressroom discloses Timed-vs-Relaxed divergence');
      t.equal(relNoteVis.btnHidden, false, 'W6-S3-01: Apply to This Issue button visible for Timed -> Relaxed');
      t.equal(relNoteVis.slipHidden, true, 'W6-S3-01: preview-relaxed-slip hidden initially');

      await t.page.click('#set-relaxed-apply-btn');
      await t.waitIdle();
      const slipOpen = await t.page.evaluate(() => !document.getElementById('preview-relaxed-slip')?.hidden);
      t.equal(slipOpen, true, 'W6-S3-01: Clicking Apply to This Issue on armed Timed slot opens preview-relaxed-slip');
      await t.shot('r9-preview-relaxed-slip-desktop');

      // Escape cancels preview-relaxed-slip and leaves Slot 0 Timed with focus returned to #set-relaxed-apply-btn
      await t.page.keyboard.press('Escape');
      await t.waitIdle();
      const afterEsc = await t.page.evaluate(() => ({
        slipHidden: Boolean(document.getElementById('preview-relaxed-slip')?.hidden),
        activeId: document.activeElement?.id || '',
        relaxed: Boolean(window.__game.getState().activeRules?.relaxed),
      }));
      t.equal(afterEsc.slipHidden, true, 'W6-S3-01: Escape dismisses preview-relaxed-slip');
      t.equal(afterEsc.activeId, 'set-relaxed-apply-btn', 'W5-S2-13: Escape returns to the exact issue requester');
      t.equal(afterEsc.relaxed, false, 'W6-S3-01: Canceling preview-relaxed-slip keeps Slot 0 Timed');

      // Confirm applies Relaxed cleanly to Slot 0
      await t.page.click('#set-relaxed-apply-btn');
      await t.page.click('[data-act="confirmRelaxed"]');
      await t.waitIdle();
      const afterConfirmRel = await t.state();
      t.equal(afterConfirmRel.activeRules?.relaxed, true, 'W6-S3-01: Confirming preview-relaxed-slip switches Slot 0 to Relaxed');
      t.equal(afterConfirmRel.relaxedTouched, true, 'W6-S3-01: Confirming preview-relaxed-slip latches relaxedTouched=true');
      await t.page.click('#btn-close-pressroom');
    },
  },
];
