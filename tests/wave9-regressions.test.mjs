// Wave-9 final certification regression suite covering all Wave-9 Closed Doors (CD-WF6-36..CD-WF6-40)
// and Round-7 remediation contracts across logic, optics, HCM, focus, responsive layout, and visual captures.

const FIXED_FRI = '2026-12-04';

function parseRgb(str) {
  const m = String(str || '').match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function relLuma([r, g, b]) {
  const f = (c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrastRgb(a, b) {
  const la = relLuma(a), lb = relLuma(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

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
  return { pr, cell: move.cell };
}

export const tests = [
  {
    name: 'W9-B01 (W6-P-N01 / W6-S3-01 / W6-P-N03 / W6-S3-02): Cold Cover restart guard, atomic pendingConfirmation cleanup, 375x553 Proofread board tap & Primer Move-0 Hint',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle();

      // 1. W6-P-N01: Cold Cover -> Pressroom hides/disables #set-btn-restart & ACTS.restart() stays on Cover
      await t.page.click('#cover-link-menu');
      await t.waitIdle();
      const coldRestart = await t.page.evaluate(() => {
        const btn = document.getElementById('set-btn-restart');
        const res = window.__game.act('restart');
        const st = window.__game.getState();
        return {
          btnHidden: Boolean(btn?.hidden),
          btnDisabled: Boolean(btn?.disabled),
          resOk: Boolean(res?.ok),
          screen: st.screen,
          puzzleInstanceId: st.puzzleInstanceId,
        };
      });
      t.equal(coldRestart.btnHidden, true, 'W6-P-N01: #set-btn-restart hidden on Cold Cover Pressroom');
      t.equal(coldRestart.btnDisabled, true, 'W6-P-N01: #set-btn-restart disabled on Cold Cover Pressroom');
      t.equal(coldRestart.resOk, false, 'W6-P-N01: ACTS.restart() returns ok:false when no active puzzle exists');
      t.equal(coldRestart.screen, 'cover', 'W6-P-N01: failed restart never transitions into blank 0/81 desk');
      t.equal(coldRestart.puzzleInstanceId, null, 'W6-P-N01: puzzleInstanceId stays null');
      await t.page.click('#btn-close-pressroom');
      await t.waitIdle();

      // 2. W6-S3-02: Alpha Fault Primer #513 Move-0 Hint surfaces center (4,4) full_house_vein
      await t.game('newGame', { intro: true });
      await t.waitIdle();
      const primerHint = await t.game('act', 'hint');
      t.equal(primerHint.ok, true, 'W6-S3-02: Primer Move-0 hint succeeds');
      t.equal(primerHint.hint?.technique, 'full_house_vein', 'W6-S3-02: Primer Move-0 hint uses full_house_vein');
      t.equal(primerHint.hint?.placements?.[0]?.cell, 40, 'W6-S3-02: Primer Move-0 hint targets center (4,4) cell 40');
      t.equal(primerHint.hint?.houses?.[0], 27, 'W6-S3-02: Primer Move-0 hint spotlights Thermal Vein house 27');

      // 3. W6-S3-01: Stale rewind_clean pendingConfirmation is atomically cleared when placing a digit & requesting Hint
      await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: FIXED_FRI });
      await t.waitIdle();
      await triggerProofreadError(t);
      const rw1 = await t.game('act', 'rewindToLastClean', { confirmed: false });
      t.equal(rw1.needsConfirmation, true, 'W6-S3-01: first Rewind stages pending rewind_clean');
      t.equal((await t.state()).pendingConfirmation?.kind, 'rewind_clean', 'pendingConfirmation is rewind_clean');

      // Find another empty cell and place a digit, then ask for Hint -> stale rewind_clean must vanish!
      const nextEmpty = await t.page.evaluate(() => {
        const st = window.__game.getState();
        for (let i = 0; i < 81; i++) if ((st.grid[i] | 0) === 0) return i;
        return -1;
      });
      t.expect(nextEmpty >= 0, 'found empty cell');
      await t.game('act', 'selectCell', { cell: nextEmpty, source: 'user', toggleDeselect: false });
      await t.game('act', 'placeDigit', { cell: nextEmpty, digit: 1 });
      await t.game('act', 'hint');
      const afterHint = await t.state();
      t.equal(afterHint.pendingConfirmation, null, 'W6-S3-01: requesting Hint clears stale rewind_clean confirmation');

      // 4. W6-P-N03: 375x553 two_state PROOFREAD_ERRORS + direct canvas board tap restores #desk-controls while preserving ochre carets
      await t.page.setViewportSize({ width: 375, height: 553 });
      try {
        await t.game('newGame', { mode: 'classic', tier: 'medium', dateKey: FIXED_FRI });
        await t.waitIdle();
        await triggerProofreadError(t);
        const beforeTap = await t.page.evaluate(() => ({
          mode: window.__game.layoutMetrics().hintDockMode,
          dockKind: window.__game.getState().consultDock?.kind,
          controlsHidden: Boolean(document.getElementById('desk-controls')?.hidden),
          errorCount: (window.__game.getState().proofreadErrors || []).length,
        }));
        t.equal(beforeTap.mode, 'two_state', 'W6-P-N03: 375x553 uses two_state consult dock');
        t.equal(beforeTap.dockKind, 'PROOFREAD_ERRORS', 'PROOFREAD_ERRORS mounted');
        t.equal(beforeTap.controlsHidden, true, '#desk-controls hidden behind two_state PROOFREAD_ERRORS');
        t.expect(beforeTap.errorCount > 0, 'proofreadErrors populated');

        const box = await t.page.locator('#broadsheet-canvas').boundingBox();
        await t.page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.25);
        await t.waitIdle();

        const afterTap = await t.page.evaluate(() => ({
          dockKind: window.__game.getState().consultDock?.kind,
          controlsHidden: Boolean(document.getElementById('desk-controls')?.hidden),
          errorCount: (window.__game.getState().proofreadErrors || []).length,
        }));
        t.equal(afterTap.dockKind, 'IDLE', 'W6-P-N03: direct two_state board tap dismisses PROOFREAD_ERRORS');
        t.equal(afterTap.controlsHidden, false, 'W6-P-N03: #desk-controls immediately restored for editing');
        t.expect(afterTap.errorCount > 0, 'W6-P-N03: ochre proofread carets persist on board after dock dismissal');
      } finally {
        await t.page.setViewportSize({ width: t.vp.width, height: t.vp.height });
      }
    },
  },
  {
    name: 'W9-B02 (W6-S4-01 / W6-S4-03 / W6-S4-05 / W6-S1-02 / W6-S1-06): 1280x800 Cover VOL. CIII & Night twilight hero, unclipped Cycles props, Desktop Pause seal & Colophon',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle();
      await t.game('act', 'setDate', FIXED_FRI);
      await t.page.setViewportSize({ width: 1280, height: 800 });
      await t.waitIdle();

      // Daylight Cover: VOL. CIII + untouched cover-hero + new HABS masthead engraving
      const dayCover = await t.page.evaluate(() => ({
        almanac: document.getElementById('cover-vol-line')?.textContent || '',
        heroSrc: document.getElementById('cover-hero-layer')?.getAttribute('src') || '',
        heroNight: document.documentElement.dataset.heroNight,
      }));
      t.expect(dayCover.almanac.includes('VOL. CIII'), `W6-S1-06: 2026 Almanac reports VOL. CIII (got ${dayCover.almanac})`);
      t.expect(dayCover.heroSrc.includes('cover-hero.webp'), 'Daylight Cover uses cover-hero.webp');
      t.equal(dayCover.heroNight, 'false', 'Daylight Cover sets data-hero-night="false"');
      await t.shot('w9-cover-day-1280x800');

      // Night Cover: twilight cover-hero-night + uncrushed CSS + evening dispatch copy
      await t.game('act', 'setTheme', 'night_lamp');
      await t.waitIdle();
      await t.page.waitForFunction(() => {
        const h = document.getElementById('cover-hero-layer');
        return Boolean(h && (h.getAttribute('src') || '').includes('cover-hero-night.webp') && h.naturalWidth === 1440);
      }, null, { timeout: 3000 });
      const nightCover = await t.page.evaluate(() => ({
        heroNight: document.documentElement.dataset.heroNight,
        heroSrc: document.getElementById('cover-hero-layer')?.getAttribute('src') || '',
        heroFilter: getComputedStyle(document.getElementById('cover-hero-layer')).filter,
        dispatch: document.getElementById('cover-hook')?.textContent || '',
      }));
      t.equal(nightCover.heroNight, 'true', 'W6-S1-02: Night Cover sets data-hero-night="true"');
      t.expect(nightCover.heroSrc.includes('cover-hero-night.webp'), 'W6-S1-02: Night Cover mounts cover-hero-night.webp');
      t.equal(nightCover.heroFilter.includes('brightness(0.36)'), false, `W6-S1-02: Night Cover hero not crushed (${nightCover.heroFilter})`);
      t.expect(/evening|lamplit/i.test(nightCover.dispatch), `W6-S1-06: Night Cover displays evening dispatch (got ${nightCover.dispatch})`);
      await t.shot('w9-cover-night-1280x800');

      // Daylight Desk 1280x800: unclipped Cycles cedar pencil & brass loupe + --sheet-max-w sync
      await t.game('act', 'setTheme', 'daylight');
      await t.game('newGame', { mode: 'vein', tier: 'medium', dateKey: FIXED_FRI });
      await t.waitIdle();
      await t.page.waitForFunction(() => {
        const p = document.getElementById('prop-cedar-pencil-img');
        const l = document.getElementById('prop-brass-loupe-img');
        return Boolean(p && !p.hidden && p.naturalWidth > 0 && l && !l.hidden && l.naturalWidth > 0);
      }, null, { timeout: 3000 });

      const propsAudit = await t.page.evaluate(() => {
        const stage = document.querySelector('.desk-props-stage');
        const pencil = document.getElementById('prop-cedar-pencil-img')?.getBoundingClientRect();
        const loupe = document.getElementById('prop-brass-loupe-img')?.getBoundingClientRect();
        const lm = window.__game.layoutMetrics();
        const sheetMaxW = getComputedStyle(document.documentElement).getPropertyValue('--sheet-max-w').trim();
        return {
          stageOverflow: stage ? getComputedStyle(stage).overflow : '',
          pencilBottom: pencil ? +pencil.bottom.toFixed(1) : -1,
          pencilTop: pencil ? +pencil.top.toFixed(1) : -1,
          loupeBottom: loupe ? +loupe.bottom.toFixed(1) : -1,
          loupeTop: loupe ? +loupe.top.toFixed(1) : -1,
          innerH: window.innerHeight,
          lmSheetMaxW: lm.sheetMaxWidthPx,
          cssSheetMaxW: sheetMaxW,
        };
      });
      t.equal(propsAudit.stageOverflow !== 'hidden', true, `W6-S4-01: .desk-props-stage overflow is not hidden (${propsAudit.stageOverflow})`);
      t.expect(propsAudit.pencilTop >= 0 && propsAudit.pencilBottom <= propsAudit.innerH + 1, `W6-S4-01: cedar pencil unclipped (${propsAudit.pencilTop}..${propsAudit.pencilBottom} <= ${propsAudit.innerH})`);
      t.expect(propsAudit.loupeTop >= 0 && propsAudit.loupeBottom <= propsAudit.innerH + 1, `W6-S4-01: brass loupe unclipped (${propsAudit.loupeTop}..${propsAudit.loupeBottom} <= ${propsAudit.innerH})`);
      t.equal(propsAudit.cssSheetMaxW, `${propsAudit.lmSheetMaxW}px`, 'W6-S4-05: --sheet-max-w synced from layout-metrics.js');
      await t.shot('w9-desk-day-props-1280x800');

      // W6-S4-03: Desktop Pause mounts #pause-seal-img, clears active-match digit highlight & subordinates #desk-rail[inert]
      await t.page.evaluate(() => {
        const st = window.__game.getState();
        const gIdx = st.givens.findIndex((v) => v > 0);
        if (gIdx >= 0) window.__game.act('selectCell', { cell: gIdx, source: 'user', toggleDeselect: false });
      });
      await t.game('act', 'pause', { instant: true });
      await t.waitIdle();
      await t.page.waitForFunction(() => {
        const s = document.getElementById('pause-seal-img');
        return Boolean(s && !s.hidden && s.naturalWidth > 0);
      }, null, { timeout: 3000 });
      const pauseAudit = await t.page.evaluate(() => ({
        sealHidden: Boolean(document.getElementById('pause-seal-img')?.hidden),
        sealW: document.getElementById('pause-seal-img')?.naturalWidth || 0,
        railInert: Boolean(document.getElementById('desk-rail')?.hasAttribute('inert')),
        activeMatches: document.querySelectorAll('.keycap[data-active-match="true"]').length,
      }));
      t.equal(pauseAudit.sealHidden, false, 'W6-S4-03: Desktop Pause displays #pause-seal-img');
      t.expect(pauseAudit.sealW > 0, 'W6-S4-03: #pause-seal-img decoded');
      t.equal(pauseAudit.railInert, true, 'W6-S4-03: #desk-rail marked inert during Pause');
      t.equal(pauseAudit.activeMatches, 0, 'W6-S4-03: zero keypad digits retain active-match highlight while Paused');
      await t.shot('w9-desk-pause-1280x800');

      // W6-S1-06: Pressroom Colophon broadened AI credit line
      await t.game('act', 'resume');
      await t.game('scene', 'settings');
      const colophonText = await t.page.evaluate(() => document.querySelector('.colophon-box')?.textContent || '');
      t.expect(
        colophonText.includes('Original woodcut, gouache, and desk illustrations were created with AI image tools.'),
        'W6-S1-06: Colophon credits woodcut, gouache, and desk illustrations',
      );
      await t.page.click('#btn-close-pressroom');
    },
  },
  {
    name: 'W9-B03 (W6-S2-05 / W6-S5-02 / W6-S4-02): Night Stage-1 spotlight & perimeter, Stage-2 focus ring on click, and Light+Dark HCM Vein contrast >=4.5:1',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle();
      await t.page.setViewportSize({ width: 1280, height: 800 });

      // 1. Night Lamp Stage-1 spotlight & Stage-2 focus ring
      await t.game('act', 'setTheme', 'night_lamp');
      await t.game('newGame', { mode: 'vein', tier: 'medium', dateKey: FIXED_FRI });
      await t.waitIdle();
      await t.game('act', 'hint');
      await t.waitIdle();
      await t.shot('w9-night-hint-s1-1280x800');

      await t.page.click('#consult-actions button');
      await t.waitIdle();
      const box = await t.page.locator('#broadsheet-canvas').boundingBox();
      await t.page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
      await t.waitIdle();
      const s2State = await t.page.evaluate(() => {
        const st = window.__game.getState();
        return { stage: st.activeHint?.stage || st.consultDock?.stage, selectedCell: st.selectedCell };
      });
      t.equal(s2State.stage, 2, 'W6-S5-02: Stage-2 hint remains open after cell click');
      t.expect(s2State.selectedCell >= 0, 'W6-S5-02: clicking canvas during Stage 2 focuses cell');
      await t.shot('w9-night-hint-s2-focus-1280x800');

      // 2. W6-S4-02: Cross-polarity forced-colors (Light & Dark HCM) Vein icon contrast >= 4.5:1 & seals hidden
      for (const scheme of ['light', 'dark']) {
        await t.page.emulateMedia({ forcedColors: 'active', colorScheme: scheme });
        await t.page.evaluate(() => window.dispatchEvent(new Event('resize')));
        await t.waitFrames(3);

        const hcmAudit = await t.page.evaluate(() => {
          const icon = document.getElementById('hdr-mode-icon');
          const pip = document.querySelector('.icon-vein-pip');
          const header = document.getElementById('desk-top-bar');
          const pauseSeal = document.getElementById('pause-seal-img');
          const keepSeal = document.getElementById('keepsake-seal-img');
          return {
            forcedColors: window.__game.getState().forcedColors,
            iconColor: icon ? getComputedStyle(icon).color : '',
            pipColor: pip ? getComputedStyle(pip).color : '',
            bg: header ? getComputedStyle(header).backgroundColor : getComputedStyle(document.body).backgroundColor,
            bodyBg: getComputedStyle(document.body).backgroundColor,
            pauseSealDisplay: pauseSeal ? getComputedStyle(pauseSeal).display : 'none',
            keepSealDisplay: keepSeal ? getComputedStyle(keepSeal).display : 'none',
          };
        });
        t.equal(hcmAudit.forcedColors, true, `W6-S4-02 (${scheme}): forcedColors=true`);
        const fgRgb = parseRgb(hcmAudit.iconColor);
        const bgRgb = parseRgb(hcmAudit.bodyBg);
        t.expect(Boolean(fgRgb && bgRgb), `W6-S4-02 (${scheme}): parsed computed RGB (${hcmAudit.iconColor} on ${hcmAudit.bodyBg})`);
        const cr = contrastRgb(fgRgb, bgRgb);
        t.expect(cr >= 4.5, `W6-S4-02 (${scheme}): #hdr-mode-icon.icon-vein CR=${cr.toFixed(2)}:1 >= 4.5:1`);
        t.equal(hcmAudit.pauseSealDisplay, 'none', `W6-S4-02 (${scheme}): .pause-seal-img hidden in HCM`);
        t.equal(hcmAudit.keepSealDisplay, 'none', `W6-S4-02 (${scheme}): .keepsake-seal-img hidden in HCM`);
        await t.shot(`w9-hcm-${scheme}-vein`);
      }
      await t.page.emulateMedia({ forcedColors: 'none', colorScheme: 'light' });
      await t.game('act', 'setTheme', 'daylight');
    },
  },
  {
    name: 'W9-B04 (W6-P-N04 / W6-S2-01..08 / W6-S5-04 / W6-S1-04 / W6-S4-04): Focus slips, Consult SR, WASD hints, Visit-1 whisper, Scrapbook scroll, 390x844 keys & 640x360 ribbon',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle();
      await t.game('act', 'setDate', FIXED_FRI);

      // 1. W6-S2-08: Visit-1 Cover (puzzleInstanceId === null) -> Edition Switcher has 0 pressed Daily tier pills
      await t.page.click('#cover-link-editions');
      await t.waitIdle();
      const visit1Pressed = await t.page.evaluate(() =>
        Array.from(document.querySelectorAll('#ed-daily-tiers button[aria-pressed="true"]')).length,
      );
      t.equal(visit1Pressed, 0, 'W6-S2-08: Visit-1 Edition Switcher shows 0 pressed Daily pills when no active issue exists');
      await t.page.keyboard.press('Escape');
      await t.waitIdle();

      // 2. W6-S2-02: Visit-1 Desk whisper stays visible across exploratory clicks until first move
      await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: FIXED_FRI });
      await t.waitIdle();
      await t.game('act', 'advanceIdleMs', 22000);
      await t.waitIdle();
      const box = await t.page.locator('#broadsheet-canvas').boundingBox();
      await t.page.mouse.click(box.x + box.width * 0.15, box.y + box.height * 0.15);
      await t.page.mouse.click(box.x + box.width * 0.85, box.y + box.height * 0.85);
      await t.waitIdle();
      const v1StillUp = await t.page.evaluate(() => {
        const dock = document.getElementById('consult-dock');
        const st = window.__game.getState();
        return Boolean(dock && !dock.hidden && dock.dataset.dockState === 'ONBOARDING_WHISPER' && st.onboardingWhisper?.kind === 'visit1');
      });
      t.equal(v1StillUp, true, 'W6-S2-02: Visit-1 FIRST MOVE whisper stays mounted across exploratory clicks');
      await t.page.click('#consult-close-btn');
      await t.waitIdle();

      // 3. W6-S2-01 & W6-S5-04: Dynamic .kbd-hint & colophon for WASD / singleKeyShortcuts:false & zero desktop 'Tap'
      await t.game('act', 'setPrefs', { keyboardPreset: 'wasd', singleKeyShortcuts: true });
      await t.waitIdle();
      const wasdCheck = await t.page.evaluate(() => ({
        notesHint: document.querySelector('[data-ctrl="pencil"] .kbd-hint')?.textContent?.trim() || '',
        colophon: document.getElementById('desk-colophon-note')?.textContent || '',
      }));
      t.equal(wasdCheck.notesHint, 'Q', 'W6-S2-01: WASD preset shows Q badge on Notes button');
      t.expect(wasdCheck.colophon.includes('WASD') && wasdCheck.colophon.includes('Press Q'), `W6-S2-01: colophon reflects WASD Notes key Q (${wasdCheck.colophon})`);
      t.equal(/\bTap\b/.test(wasdCheck.colophon), false, 'W6-S5-04: desktop colophon contains zero touch-only Tap wording');

      await t.game('act', 'setPrefs', { singleKeyShortcuts: false });
      await t.waitIdle();
      const noSkHint = await t.page.evaluate(() => document.querySelector('[data-ctrl="pencil"] .kbd-hint')?.textContent?.trim() || '');
      t.equal(noSkHint, '', 'W6-S2-01: singleKeyShortcuts:false hides single-letter keycap hints');
      await t.game('act', 'setPrefs', { keyboardPreset: 'standard', singleKeyShortcuts: true });

      // 4. W6-S2-03: Consult Dock Explain Why retains focus inside #consult-actions & announces Stage 2 via #sr-polite
      await t.game('act', 'hint');
      await t.waitIdle();
      await t.page.focus('#consult-actions button');
      await t.page.keyboard.press('Enter');
      await t.waitIdle();
      const consultFocus = await t.page.evaluate(() => ({
        inActions: Boolean(document.activeElement?.closest('#consult-actions')),
        srPolite: document.getElementById('sr-polite')?.textContent || '',
      }));
      t.equal(consultFocus.inActions, true, 'W6-S2-03: advancing Hint Stage 1 -> Stage 2 retains focus inside #consult-actions');
      t.expect(consultFocus.srPolite.length > 10, `W6-S2-03: #sr-polite announces Stage-2 explanation (${consultFocus.srPolite})`);
      await t.game('act', 'dismissConsult');

      // 5. W6-P-N04: Pressroom Clear All Data inline slip focuses Cancel & Escape returns focus to #set-btn-clear-all
      await t.page.click('#btn-menu');
      await t.waitIdle();
      await t.page.click('#set-btn-clear-all');
      await t.waitIdle();
      const slipOpen = await t.page.evaluate(() => ({
        slipVisible: !document.getElementById('set-clear-step1')?.hidden,
        inSlip: Boolean(document.activeElement?.closest('#set-clear-step1')),
        activeText: document.activeElement?.textContent?.trim() || '',
      }));
      t.equal(slipOpen.slipVisible, true, 'W6-P-N04: #set-clear-step1 opens');
      t.equal(slipOpen.inSlip && slipOpen.activeText === 'Cancel', true, `W6-P-N04: focus lands on safe Cancel button (got ${slipOpen.activeText})`);
      await t.page.keyboard.press('Escape');
      await t.waitIdle();
      const slipClosed = await t.page.evaluate(() => ({
        slipHidden: Boolean(document.getElementById('set-clear-step1')?.hidden),
        activeId: document.activeElement?.id || '',
      }));
      t.equal(slipClosed.slipHidden, true, 'W6-P-N04: Escape closes #set-clear-step1 without closing Pressroom');
      t.equal(slipClosed.activeId, 'set-btn-clear-all', 'W6-P-N04: focus restores to #set-btn-clear-all (not document.body)');
      await t.page.click('#btn-close-pressroom');
      await t.waitIdle();

      // 6. W6-S2-04: Scrapbook lower card scrolls reader cleanly below sticky drawer header
      for (let k = 0; k < 4; k++) {
        await t.game('newGame', { free: true, mode: k === 1 ? 'vein' : 'classic', tier: 'easy', issueId: 920 + k });
        await t.game('act', 'triggerVictory');
        const clk = (await t.state()).animClockMs;
        await t.game('act', 'animAt', clk + 1600);
        await t.game('act', 'animAt', null);
      }
      await t.game('scene', 'scrapbook');
      await t.waitIdle();
      await t.page.click('[data-clip-id="15"]');
      await t.page.waitForFunction(() => {
        const bd = document.querySelector('#drawer-pressroom .drawer-body')?.getBoundingClientRect();
        const rdr = document.getElementById('scrapbook-reader')?.getBoundingClientRect();
        return Boolean(bd && rdr && rdr.top >= bd.top - 2 && rdr.top <= bd.top + 36);
      }, null, { timeout: 2500 });
      const scrapScroll = await t.page.evaluate(() => {
        const hdr = document.querySelector('#drawer-pressroom .drawer-header')?.getBoundingClientRect();
        const bd = document.querySelector('#drawer-pressroom .drawer-body')?.getBoundingClientRect();
        const rdr = document.getElementById('scrapbook-reader')?.getBoundingClientRect();
        return { hdrBottom: hdr ? +hdr.bottom.toFixed(1) : 0, bdTop: bd ? +bd.top.toFixed(1) : 0, rdrTop: rdr ? +rdr.top.toFixed(1) : 0 };
      });
      t.expect(scrapScroll.rdrTop >= scrapScroll.bdTop - 2 && scrapScroll.rdrTop >= scrapScroll.hdrBottom, `W6-S2-04: Scrapbook reader top (${scrapScroll.rdrTop}) clears drawer-body top (${scrapScroll.bdTop}) & sticky header (${scrapScroll.hdrBottom})`);
      await t.shot('w9-scrapbook-reader-scroll');
      await t.page.click('#btn-close-pressroom');

      // 7. W6-S1-04: 390x844 ergonomic 52px keycaps & zero '143°F' active-mobile text
      await t.page.setViewportSize({ width: 390, height: 844 });
      await t.game('newGame', { mode: 'vein', tier: 'medium', dateKey: FIXED_FRI });
      await t.waitIdle();
      const tallMobile = await t.page.evaluate(() => {
        const key = document.querySelector('.keycap-digit')?.getBoundingClientRect();
        const bar = document.getElementById('active-header-bar')?.textContent || '';
        const controls = document.getElementById('desk-controls')?.textContent || '';
        return {
          keyH: key ? +key.height.toFixed(1) : 0,
          scrollY: document.documentElement.scrollHeight - window.innerHeight,
          has143: (bar + controls).includes('143°F'),
        };
      });
      t.expect(tallMobile.keyH >= 50, `W6-S1-04: 390x844 tall portrait digit keycaps >=50px (${tallMobile.keyH}px)`);
      t.equal(tallMobile.scrollY <= 0, true, `W6-S1-04: 390x844 maintains 0px scroll (scrollY=${tallMobile.scrollY})`);
      t.equal(tallMobile.has143, false, 'W6-S1-04: zero 143°F string in active mobile desk');
      await t.shot('w9-mobile-390x844-ergonomic');

      // 8. W6-S4-04: 640x360 mobile_landscape unclipped 'Read ▸' CTA on swap ribbon (HINT_INSPECT_B)
      await t.page.setViewportSize({ width: 640, height: 360 });
      await t.game('newGame', { mode: 'vein', tier: 'medium', dateKey: FIXED_FRI });
      await t.waitIdle();
      await t.game('act', 'hint');
      await t.waitIdle();
      await t.page.locator('#consult-actions button', { hasText: /Let Me Try/i }).click();
      await t.waitIdle();
      const ribbonAudit = await t.page.evaluate(() => {
        const rib = document.getElementById('landscape-swap-ribbon');
        const cta = document.getElementById('land-swap-cta');
        const rr = rib?.getBoundingClientRect();
        const cr = cta?.getBoundingClientRect();
        return {
          hidden: Boolean(rib?.hidden),
          ctaText: cta?.textContent?.trim() || '',
          ctaW: cr ? +cr.width.toFixed(1) : 0,
          ctaRight: cr ? +cr.right.toFixed(1) : 0,
          ribRight: rr ? +rr.right.toFixed(1) : 0,
        };
      });
      t.equal(ribbonAudit.hidden, false, 'W6-S4-04: swap ribbon mounted on 640x360 landscape');
      t.expect(ribbonAudit.ctaW >= 44 && ribbonAudit.ctaRight <= ribbonAudit.ribRight + 1, `W6-S4-04: Read CTA unclipped (${ribbonAudit.ctaText} w=${ribbonAudit.ctaW}, right=${ribbonAudit.ctaRight} <= ${ribbonAudit.ribRight})`);
      await t.shot('w9-landscape-640x360-ribbon');

      await t.page.setViewportSize({ width: t.vp.width, height: t.vp.height });
    },
  },
];
