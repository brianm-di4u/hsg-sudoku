// Wave-2 Batch W2-B04 (W4-S4-04): Live Chromium Canvas, Motion FSM & 0 B WebAudio Integration Suite.
// Verifies live 2-buffer Canvas broadsheet pixels (Daylight + Night Lamp + Thermal Vein M_alpha),
// 0 Hz idle rAF sleep, deterministic act('animAt', ms) stroke & victory platen scrubbing,
// live Chromium OfflineAudioContext audioList()/audioRender()/audioTrace() at nominal & 1.0/1.0 full volume,
// and S5a -> S5b unmuffled audio auditioning + S5c Scrapbook reprise with zero console/network errors.

function findFirstLegalMove(state) {
  const { grid, givens, mode } = state;
  const veinCells = new Set([10, 14, 25, 33, 40, 47, 55, 66, 70]);
  const isVein = mode === 'vein';
  for (let idx = 0; idx < 81; idx++) {
    if ((givens[idx] | 0) !== 0 || (grid[idx] | 0) !== 0) continue;
    const r = (idx / 9) | 0;
    const c = idx % 9;
    const br = ((r / 3) | 0) * 3;
    const bc = ((c / 3) | 0) * 3;
    const used = new Set();
    for (let i = 0; i < 9; i++) {
      used.add(grid[r * 9 + i] | 0);
      used.add(grid[i * 9 + c] | 0);
      used.add(grid[(br + ((i / 3) | 0)) * 9 + (bc + (i % 3))] | 0);
    }
    if (isVein && veinCells.has(idx)) {
      for (const vc of veinCells) used.add(grid[vc] | 0);
    }
    for (let d = 1; d <= 9; d++) {
      if (!used.has(d)) return { cell: idx, digit: d };
    }
  }
  return null;
}

export const tests = [
  {
    name: 'W4-S4-04: live 2-buffer Canvas rendering, Thermal Vein pixels, theme swap & 0 Hz idle rAF sleep',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.seed(1924);
      const cover = await t.state();
      t.equal(cover.ready, true, 'boots ready');
      t.equal(cover.screen, 'cover', 'boots to cover');
      t.equal(cover.perfStats.rAFActive, false, '0 Hz idle rAF sleep on cover');
      t.expect(cover.perfStats.fullBoardBuffers <= 2, `strict <=2 full-board buffers on boot (${cover.perfStats.fullBoardBuffers})`);

      const desk = await t.game('newGame', { mode: 'vein', tier: 'easy', dateKey: '2026-12-04' });
      t.equal(desk.screen, 'desk', 'enters desk screen');
      t.equal(desk.mode, 'vein', 'active puzzle is Thermal Vein');
      await t.waitIdle();
      await t.checkLayout();

      const lm = await t.game('layoutMetrics');
      const ps = await t.game('perfStats');
      t.equal(lm.colX.length, 10, 'layoutMetrics exposes integer colX[0..9]');
      t.equal(lm.rowY.length, 10, 'layoutMetrics exposes integer rowY[0..9]');
      t.expect(Number.isInteger(lm.cellCss) && lm.cellCss >= 33 && lm.cellCss <= 62, `cellCss in [33..62] (${lm.cellCss})`);
      t.expect(Number.isFinite(lm.topBleedPx) && Number.isFinite(lm.rightBleedPx), 'bleed metrics exposed');
      t.equal(ps.fullBoardBuffers, 2, 'strict 2 full-board buffers (boardCanvas + settledBoardCache)');
      t.equal(ps.shadowBlurCalls, 0, '0 shadowBlur calls');
      t.expect(ps.lastFrameDrawCalls > 0 && ps.peakFrameDrawCalls <= 35, `draw calls within <=35 budget (${ps.lastFrameDrawCalls}/${ps.peakFrameDrawCalls})`);
      t.equal(ps.rAFActive, false, '0 Hz idle rAF sleep at desk rest');

      // Confirm zero idle work across 2 browser frames while resting
      const rebuildsBefore = ps.settledCacheRebuilds;
      await t.waitFrames(2);
      const psAfterIdle = await t.game('perfStats');
      t.equal(psAfterIdle.rAFActive, false, 'rAF remains asleep across idle frames');
      t.equal(psAfterIdle.settledCacheRebuilds, rebuildsBefore, 'no spurious cache rebuilds while idle');

      // Find predicate-filtered empty Classic cell, empty/any M_alpha cell, and Given cell
      const emptyClassic = desk.givens.findIndex((g, idx) => g === 0 && ![10, 14, 25, 33, 40, 47, 55, 66, 70].includes(idx));
      const givenCell = desk.givens.findIndex((g) => g > 0);
      t.expect(emptyClassic >= 0 && givenCell >= 0, 'found empty Classic and Given cells');

      // Select emptyClassic so Focus Ring paints live on Daylight board
      await t.game('act', 'selectCell', emptyClassic);
      await t.waitIdle();

      const dayAudit = await t.page.evaluate(({ lm, emptyClassic, givenCell }) => {
        const el = document.getElementById('broadsheet-canvas');
        if (!el) return { found: false };
        const rect = el.getBoundingClientRect();
        const ctx = el.getContext('2d');
        const dpr = lm.effectiveDpr || 1;
        const sampleBox = (cellIdx, insetFrac = 0.2, sizeFrac = 0.6) => {
          const r = (cellIdx / 9) | 0;
          const c = cellIdx % 9;
          const x0 = Math.round((lm.boardOriginX + lm.colX[c] + lm.cellCss * insetFrac) * dpr);
          const y0 = Math.round((lm.boardOriginY + lm.rowY[r] + lm.cellCss * insetFrac) * dpr);
          const w = Math.max(2, Math.round(lm.cellCss * sizeFrac * dpr));
          const h = Math.max(2, Math.round(lm.cellCss * sizeFrac * dpr));
          const data = ctx.getImageData(x0, y0, w, h).data;
          let sumR = 0, sumG = 0, sumB = 0, minL = 255, maxL = 0, count = 0;
          for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3] < 200) continue;
            const cr = data[i], cg = data[i + 1], cb = data[i + 2];
            const lum = 0.2126 * cr + 0.7152 * cg + 0.0722 * cb;
            sumR += cr; sumG += cg; sumB += cb;
            if (lum < minL) minL = lum;
            if (lum > maxL) maxL = lum;
            count++;
          }
          return {
            meanR: Math.round(sumR / Math.max(1, count)),
            meanG: Math.round(sumG / Math.max(1, count)),
            meanB: Math.round(sumB / Math.max(1, count)),
            minL: Math.round(minL),
            maxL: Math.round(maxL),
          };
        };
        // Check Focus Ring blue pixels just outside top edge of emptyClassic
        const fr = (emptyClassic / 9) | 0;
        const fc = emptyClassic % 9;
        const fx = Math.round((lm.boardOriginX + lm.colX[fc] + lm.cellCss * 0.25) * dpr);
        const fy = Math.max(0, Math.round((lm.boardOriginY + lm.rowY[fr] - 2.5) * dpr));
        const fw = Math.max(4, Math.round(lm.cellCss * 0.5 * dpr));
        const fh = Math.max(3, Math.round(3.5 * dpr));
        const fData = ctx.getImageData(fx, fy, fw, fh).data;
        let bluePx = 0;
        for (let i = 0; i < fData.length; i += 4) {
          if (fData[i + 2] > fData[i] + 35 && fData[i + 2] > 110) bluePx++;
        }
        // Check M_alpha Mineral-Sage rim pixels on center hub cell 40 (4,4)
        const vx = Math.round((lm.boardOriginX + lm.colX[4]) * dpr);
        const vy = Math.round((lm.boardOriginY + lm.rowY[4]) * dpr);
        const vw = Math.round(lm.cellCss * dpr);
        const vData = ctx.getImageData(vx, vy, vw, vw).data;
        let sagePx = 0;
        for (let i = 0; i < vData.length; i += 4) {
          if (vData[i + 1] > vData[i] + 20 && vData[i + 1] > vData[i + 2] + 8) sagePx++;
        }
        return {
          found: true,
          rectW: Math.round(rect.width),
          rectH: Math.round(rect.height),
          backingW: el.width,
          backingH: el.height,
          emptyClassic: sampleBox(emptyClassic),
          givenCell: sampleBox(givenCell),
          focusBluePx: bluePx,
          veinSagePx: sagePx,
        };
      }, { lm, emptyClassic, givenCell });

      t.equal(dayAudit.found, true, 'live #broadsheet-canvas mounted in DOM');
      t.expect(Math.abs(dayAudit.rectW - lm.canvasCssWidth) <= 1, `canvas CSS width matches layoutMetrics (${dayAudit.rectW} vs ${lm.canvasCssWidth})`);
      t.equal(dayAudit.backingW, lm.canvasPixelWidth, 'canvas backing width matches effectiveDpr');
      t.expect(dayAudit.emptyClassic.meanR > 220 && dayAudit.emptyClassic.meanG > 210, `Daylight paper warm cream (R=${dayAudit.emptyClassic.meanR}, G=${dayAudit.emptyClassic.meanG})`);
      t.expect(dayAudit.givenCell.minL < 90, `Given cell renders dark hot-metal ink (minL=${dayAudit.givenCell.minL})`);
      t.expect(dayAudit.focusBluePx > 0, `Focus Ring paints Daylight blue channel (${dayAudit.focusBluePx} px)`);
      t.expect(dayAudit.veinSagePx > 0, `Thermal Vein M_alpha paints Mineral-Sage rim (${dayAudit.veinSagePx} px)`);
      await t.shot('01-desk-vein-daylight');

      // Atomic Night Lamp polarity switch
      await t.game('act', 'setTheme', 'night_lamp');
      await t.waitIdle();
      const nightAudit = await t.page.evaluate(({ lm, emptyClassic }) => {
        const el = document.getElementById('broadsheet-canvas');
        const ctx = el.getContext('2d');
        const dpr = lm.effectiveDpr || 1;
        const r = (emptyClassic / 9) | 0;
        const c = emptyClassic % 9;
        const x0 = Math.round((lm.boardOriginX + lm.colX[c] + lm.cellCss * 0.25) * dpr);
        const y0 = Math.round((lm.boardOriginY + lm.rowY[r] + lm.cellCss * 0.25) * dpr);
        const w = Math.max(2, Math.round(lm.cellCss * 0.5 * dpr));
        const d = ctx.getImageData(x0, y0, w, w).data;
        let sumL = 0, n = 0;
        for (let i = 0; i < d.length; i += 4) { sumL += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; n++; }
        return { meanL: Math.round(sumL / Math.max(1, n)), domTheme: document.documentElement.dataset.theme };
      }, { lm, emptyClassic });

      t.equal(nightAudit.domTheme, 'night_lamp', 'DOM theme switched atomically to night_lamp');
      t.expect(nightAudit.meanL < 60, `Night Lamp paper renders dark espresso (meanL=${nightAudit.meanL})`);
      t.equal((await t.game('perfStats')).rAFActive, false, '0 Hz idle rAF sleep preserved after Night Lamp switch');
      await t.shot('02-desk-vein-night');
    },
  },
  {
    name: 'W4-S4-04: deterministic animAt scrubbing for #2 graphite stroke & t=275ms Victory platen contact',
    viewports: ['desktop'],
    async run(t) {
      await t.seed(1924);
      await t.game('act', 'setTheme', 'daylight');
      const desk = await t.game('newGame', { mode: 'vein', tier: 'easy', dateKey: '2026-12-04' });
      const move = findFirstLegalMove(desk);
      t.expect(move !== null, 'found deterministic legal move');

      const lm = await t.game('layoutMetrics');
      const sampleCellInkCount = async (cellIdx) => t.page.evaluate(({ lm, cellIdx }) => {
        const el = document.getElementById('broadsheet-canvas');
        const ctx = el.getContext('2d');
        const dpr = lm.effectiveDpr || 1;
        const r = (cellIdx / 9) | 0;
        const c = cellIdx % 9;
        const x0 = Math.round((lm.boardOriginX + lm.colX[c] + lm.cellCss * 0.16) * dpr);
        const y0 = Math.round((lm.boardOriginY + lm.rowY[r] + lm.cellCss * 0.16) * dpr);
        const w = Math.max(4, Math.round(lm.cellCss * 0.68 * dpr));
        const d = ctx.getImageData(x0, y0, w, w).data;
        let darkPx = 0;
        for (let i = 0; i < d.length; i += 4) {
          const lum = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
          if (lum < 155) darkPx++;
        }
        return darkPx;
      }, { lm, cellIdx });

      await t.game('act', 'animAt', 0);
      const beforeInk = await sampleCellInkCount(move.cell);
      t.equal(beforeInk, 0, 'empty cell starts with 0 graphite ink pixels');

      await t.game('act', 'selectCell', move.cell);
      const placed = await t.game('act', 'placeDigit', move);
      t.equal(placed.ok, true, 'legal digit placed via MotionFSM');

      const midPose = await t.game('act', 'animAt', 65);
      t.equal(midPose.idle, false, 'mid-stroke pose at t=65ms is active');
      t.equal(midPose.activeStrokes, 1, '1 active graphite stroke in M-08 pool at t=65ms');
      const midInk = await sampleCellInkCount(move.cell);
      t.expect(midInk > 0, `mid-stroke renders partial #2 graphite pixels (${midInk} px)`);

      const endPose = await t.game('act', 'animAt', 420);
      t.equal(endPose.idle, true, 'animAt(420) settles stroke + 45ms flick-lift to idle');
      t.equal(endPose.activeStrokes, 0, 'stroke slot released after baking');
      t.equal((await t.game('perfStats')).rAFActive, false, 'rAF returns to 0 Hz sleep after scrub settle');
      const settledInk = await sampleCellInkCount(move.cell);
      t.expect(settledInk >= midInk && settledInk > 0, `settled graphite digit persists in settledBoardCache (${settledInk} px)`);

      // Deterministic Victory platen contact scrub at exact t=275ms + Beat-2 scissor shear
      await t.game('act', 'animAt', 0);
      await t.game('act', 'triggerVictory', { newlyUnlockedClipping: 1 });
      const at275 = await t.game('act', 'animAt', 275);
      t.equal(at275.phase, 'VICTORY_STAMP_IMPACT', 't=275ms enters VICTORY_STAMP_IMPACT');
      t.equal(at275.victoryPose.stampVisible, true, 'stamp visible at t=275ms');
      t.equal(at275.victoryPose.stampContact, true, 'exact platen contact at t=275ms');
      t.equal(at275.victoryPose.boardShiftPx, 0, '0.0px board shift on victory impact');
      await t.shot('03-victory-stamp-275ms', { wait: false });

      const atEnd = await t.game('act', 'animAt', 1600);
      t.equal(atEnd.phase, 'SOLVED_SUMMARY', 't=1600ms settles to SOLVED_SUMMARY');
      t.equal(atEnd.idle, true, 'solved ceremony reaches idle cleanly');
      t.equal((await t.game('perfStats')).rAFActive, false, '0 Hz sleep after victory ceremony');

      const trace = await t.game('audioTrace');
      t.expect(trace.some((e) => e.cueId === 'sfx_inscribe_digit'), 'audioTrace recorded sfx_inscribe_digit');
      t.expect(trace.some((e) => e.cueId === 'sfx_stamp_victory' && e.offsetMs === 275), 'audioTrace recorded t=275ms sfx_stamp_victory');
      t.expect(trace.some((e) => e.cueId === 'sfx_clipping_shear'), 'audioTrace recorded gated sfx_clipping_shear');
    },
  },
  {
    name: 'W4-S4-04: Chromium OfflineAudioContext nominal & 1.0/1.0 renders (<0.95, 0 clips) and S5b unmuffled auditioning',
    viewports: ['desktop'],
    async run(t) {
      const boot = await t.state();
      t.equal(boot.audioState.musicEnabled, false, 'OQ-WF4-01 default musicEnabled === false');
      t.equal(boot.audioState.sfxEnabled, true, 'default sfxEnabled === true');
      t.equal(boot.audioState.sfxVolume, 0.75, 'default sfxVolume === 0.75');
      t.equal(boot.audioState.musicVolume, 0.4, 'default musicVolume === 0.40');

      const list = await t.game('audioList');
      t.equal(JSON.stringify(list.music), JSON.stringify(['veranda_day', 'study_night', 'crux_focus', 'victory_suite']), 'exact 4 music tracks');
      t.equal(JSON.stringify(list.ambience), JSON.stringify(['veranda_breeze', 'lamp_hum', 'sfx_foley_reel']), 'exact 3 ambience tracks incl. sfx_foley_reel');
      t.equal(list.sfx.length, 26, '24 canonical sfx IDs + 2 stress mixes');
      t.expect(list.sfx.includes('sfx_lamp_pullchain') && list.sfx.includes('sfx_pencil_toggle') && list.sfx.includes('sfx_eraser_bulk_rub'), 'includes all 3 W6-S5-04 extra canonical sfx IDs');
      t.expect(list.sfx.includes('mix:victory_cascade') && list.sfx.includes('mix:rapid_notes_music'), 'includes both stress mixes');

      // 1. Nominal audition renders (ignoring saved musicEnabled: false when opts & window.__FV omitted)
      const nomMusic = await t.game('audioRender', 'veranda_day', 4, false);
      t.expect(nomMusic.peak > 0.01 && nomMusic.peak < 0.95, `nominal veranda_day non-silent & <0.95 (${nomMusic.peak})`);
      t.equal(nomMusic.clippedSamples, 0, 'nominal veranda_day has 0 clipped samples');
      t.equal(nomMusic.wav, null, 'wantWav=false skips base64 WAV encoding');

      const nomSuite = await t.game('audioRender', 'victory_suite', 4, false);
      t.expect(nomSuite.peak > 0.01 && nomSuite.peak < 0.95, `nominal victory_suite non-silent & <0.95 (${nomSuite.peak})`);
      t.equal(nomSuite.clippedSamples, 0, 'nominal victory_suite has 0 clipped samples');

      const nomReel = await t.game('audioRender', 'sfx_foley_reel', 6, true);
      t.expect(nomReel.peak > 0.02 && nomReel.peak < 0.95, `nominal sfx_foley_reel non-silent & <0.95 (${nomReel.peak})`);
      t.equal(nomReel.clippedSamples, 0, 'nominal sfx_foley_reel has 0 clipped samples');
      t.expect(typeof nomReel.wav === 'string' && nomReel.wav.startsWith('UklGR'), 'wantWav=true returns valid RIFF WAV base64');

      // 2. Full-volume 1.0/1.0 stress renders in live Chromium 44.1 kHz OfflineAudioContext
      for (const [id, secs] of [['sfx_stamp_victory', 1.2], ['mix:victory_cascade', 4], ['mix:rapid_notes_music', 4]]) {
        const fv = await t.game('audioRender', id, secs, false, { sfx: 1.0, music: 1.0, seed: 777 });
        t.expect(fv.peak > 0.05 && fv.peak < 0.95, `full-vol 1.0/1.0 ${id} peak in (0.05, 0.95) (${fv.peak})`);
        t.equal(fv.clippedSamples, 0, `full-vol 1.0/1.0 ${id} has 0 clipped samples`);
        t.expect(fv.rmsDb > -40, `full-vol 1.0/1.0 ${id} rmsDb > -40 dBFS (${fv.rmsDb})`);
      }

      // 3. S5a Pause muffle -> S5b unmuffled audio audition -> S5c Scrapbook reprise -> active resume
      await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: '2026-12-04' });
      await t.game('act', 'pause', { instant: true });
      const pausedState = await t.state();
      t.equal(pausedState.audioState.musicState, 'S5a_PAUSED_MUFFLE', 'pause enters S5a_PAUSED_MUFFLE');

      // Toggling Music ON while paused transitions cleanly into unmuffled S5b_AUDIO_AUDITION
      await t.game('act', 'setPrefs', { musicEnabled: true, musicVolume: 0.55 });
      const auditionState = await t.state();
      t.equal(auditionState.audioState.musicState, 'S5b_AUDIO_AUDITION', 'toggling music while paused enters S5b_AUDIO_AUDITION');
      t.equal(auditionState.audioState.musicEnabled, true, 'musicEnabled persisted as true');

      // Dragging SFX slider fires live throttled #2 graphite audition tap in audioTrace
      await t.game('act', 'setPrefs', { sfxVolume: 0.85 });
      const traceAfterSlider = await t.game('audioTrace');
      t.expect(
        traceAfterSlider.some((e) => e.cueId === 'sfx_inscribe_digit' && e.auditionTap === true),
        'SFX slider audition logs live #2 graphite audition tap in audioTrace()',
      );

      // Opening Scrapbook enters S5c_SCRAPBOOK_REPRISE
      const scrapState = await t.game('scene', 'scrapbook');
      t.equal(scrapState.audioState.musicState, 'S5c_SCRAPBOOK_REPRISE', 'Scrapbook enters S5c_SCRAPBOOK_REPRISE');

      // Returning to desk restores active music state
      const deskAgain = await t.game('scene', 'desk');
      t.expect(
        ['S1_OPENING_BREEZE', 'S2_DEEP_FOCUS', 'S3_DOMINO_FLOW'].includes(deskAgain.audioState.musicState),
        `returning to desk restores active music state (${deskAgain.audioState.musicState})`,
      );
    },
  },
];
