// Empirical Performance, 4x-CPU Smart Hint Latency, 0 Hz Idle rAF, VRAM Ceilings,
// Unified window.__game Section 5.4 Contract & --file-url 1:1 Offline Parity Suite (W4-B02 / W6-S6-04).

import { BUDGETS } from '../src/core/config.js';
import { installMeter, measurePress } from './press-meter.mjs';

const FIXED_DATE = '2026-12-04';

const REQUIRED_GET_STATE_KEYS = [
  'screen', 'mode', 'tier', 'dateKey', 'puzzleInstanceId', 'seedIdx', 'isIntroSeed',
  'grid', 'manualNotes', 'hintEliminatedMask', 'conflicts', 'selectedCell', 'selectionSource',
  'inputStyle', 'digitFirstLocked', 'pencilMode', 'drawerOpen', 'drawerAutoPaused', 'paused',
  'solved', 'elapsedMs', 'firstMoveArmed', 'cleanInkEligible', 'pureNewsprintEligible',
  'relaxedTouched', 'hintsUsed', 'nudgesUsed', 'proofreadCount', 'dailyFirstFinishLocked',
  'theme', 'highContrast', 'largePrint', 'motionPref', 'sfxEnabled', 'musicEnabled',
  'saveReadOnly', 'activeClipCount', 'unlockedClippings', 'veinProgress',
  'layoutMetrics', 'perfStats',
];

function fileUrlAuditInitScript() {
  window.__FETCH_CALLS__ = [];
  if (typeof window.fetch === 'function') {
    const origFetch = window.fetch.bind(window);
    window.fetch = function (...args) {
      try {
        const u = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || String(args[0]);
        window.__FETCH_CALLS__.push(u);
      } catch {}
      return origFetch(...args);
    };
  }
}

export const tests = [
  {
    name: 'Live note and clash receipts, active render cost and sleeping Canvas',
    viewports: ['desktop','mobile'],
    initScript: installMeter,
    async run(t) {
      const touch = t.viewport==='mobile';
      const rows = await measurePress(t.page, {touch, theme:touch?'night_lamp':'daylight',
        motion:'full', cap:touch?BUDGETS.vramMobile414Bytes:BUDGETS.vramDesktop1440Bytes});
      for (const row of rows) t.log(JSON.stringify(row));
      // Gate on observed work. Judge cadence only on serialized, matched runs
      // of tools/measure-press.mjs. An idle display clock alone is not work.
      for (const row of rows.slice(0,2)) t.expect(row.canvasCallbacks>0,row.name+' animated Canvas frames');
    },
  },
  {
    name: 'W6-S6-04: window.__game Section 5.4 API contract, 0 Hz idle rAF & steady taskMs (<=3.5ms desktop / <=6.0ms 4x-mobile)',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle();

      // 1. Verify verbatim Section 5.4 window.__game surface and all 41 getState() fields
      const apiAudit = await t.page.evaluate((requiredKeys) => {
        const g = window.__game;
        const methods = ['seed', 'getState', 'setState', 'isIdle', 'scene', 'newGame', 'act', 'audioList', 'audioRender', 'audioTrace', 'layoutMetrics', 'perfStats'];
        const missingMethods = methods.filter((m) => typeof g?.[m] !== 'function');
        const st = g.getState();
        const missingKeys = requiredKeys.filter((k) => !(k in st));
        return { missingMethods, missingKeys, screen: st.screen, rAFActive: st.perfStats.rAFActive };
      }, REQUIRED_GET_STATE_KEYS);

      t.equal(apiAudit.missingMethods, [], 'all required window.__game methods present');
      t.equal(apiAudit.missingKeys, [], 'all 41 Section 5.4 getState() fields present');
      t.equal(apiAudit.screen, 'cover', 'cold boot lands on Cover');
      t.equal(apiAudit.rAFActive, false, 'Cover sleeps at 0 Hz idle rAF');

      // 2. Verify all 6 scene() targets including settings/scrapbook from BOTH cover and desk + clean drawer close on return to desk
      const coverSettings = await t.game('scene', 'settings');
      t.equal(coverSettings.screen, 'settings', 'scene("settings") reachable from cover');
      t.equal(coverSettings.drawerOpen, 'pressroom', 'scene("settings") opens Pressroom drawer');

      const backCover = await t.game('scene', 'cover');
      t.equal(backCover.screen, 'cover', 'scene("cover") returns cleanly to cover');
      t.equal(backCover.drawerOpen, null, 'scene("cover") closes open drawer');
      t.equal(backCover.drawerAutoPaused, false, 'scene("cover") clears drawerAutoPaused');

      const coverScrap = await t.game('scene', 'scrapbook');
      t.equal(coverScrap.screen, 'scrapbook', 'scene("scrapbook") reachable from cover');
      t.equal(coverScrap.drawerOpen, 'scrapbook', 'scene("scrapbook") opens Scrapbook drawer');

      const toDesk = await t.game('scene', 'desk');
      t.equal(toDesk.screen, 'desk', 'scene("desk") transitions cleanly from scrapbook');
      t.equal(toDesk.drawerOpen, null, 'scene("desk") closes previously open drawer');
      t.equal(toDesk.drawerAutoPaused, false, 'scene("desk") clears drawerAutoPaused');
      const drawerHiddenOnDesk = await t.page.evaluate(() => document.getElementById('drawer-pressroom').hidden);
      t.equal(drawerHiddenOnDesk, true, 'Pressroom DOM drawer hidden after scene("desk")');

      const deskSettings = await t.game('scene', 'settings');
      t.equal(deskSettings.screen, 'settings', 'scene("settings") reachable from desk');
      await t.game('act', 'closeDrawer');
      const afterCloseDrawer = await t.state();
      t.equal(afterCloseDrawer.screen, 'desk', 'closing drawer restores screen="desk" (never stranded on "settings")');
      t.equal(afterCloseDrawer.drawerOpen, null, 'drawerOpen cleared after closeDrawer');

      // Direct transition from open drawer -> paused & solved must close drawer cleanly
      await t.game('scene', 'scrapbook');
      const pausedSt = await t.game('scene', 'paused');
      t.equal(pausedSt.screen, 'paused', 'scene("paused") enters paused curtain');
      t.equal(pausedSt.paused, true, 'scene("paused") sets paused=true');
      t.equal(pausedSt.drawerOpen, null, 'scene("paused") closes any previously open drawer');
      t.equal(await t.page.evaluate(() => document.getElementById('drawer-pressroom').hidden), true, 'Pressroom drawer hidden after scene("paused")');
      t.equal(pausedSt.perfStats.rAFActive, false, 'Paused curtain sleeps at 0 Hz idle rAF');

      await t.game('scene', 'settings');
      const solvedSt = await t.game('scene', 'solved');
      t.equal(solvedSt.screen, 'solved', 'scene("solved") enters solved summary');
      t.equal(solvedSt.solved, true, 'scene("solved") marks puzzle solved');
      t.equal(solvedSt.drawerOpen, null, 'scene("solved") closes any previously open drawer');
      t.equal(await t.page.evaluate(() => document.getElementById('drawer-pressroom').hidden), true, 'Pressroom drawer hidden after scene("solved")');
      t.equal(solvedSt.perfStats.rAFActive, false, 'Solved screen sleeps at 0 Hz idle rAF');

      // 3. Steady active-desk frameCost budget + 0 Hz idle rAF sleep
      await t.game('newGame', { mode: 'vein', tier: 'hard', dateKey: FIXED_DATE });
      await t.waitIdle();

      const beforeIdle = await t.game('perfStats');
      t.equal(beforeIdle.rAFActive, false, 'Active desk sleeps at 0 Hz rAF at rest');
      t.equal(beforeIdle.shadowBlurCalls, 0, 'Zero ctx.shadowBlur calls');
      t.equal(beforeIdle.fullBoardBuffers, 2, 'Strict 2 full-board Canvas buffers');

      const budgetMs = t.viewport === 'desktop' ? 3.5 : 6.0;
      if (t.viewport === 'mobile') await t.cpuThrottle(4);
      let steadyCost = null;
      try {
        steadyCost = await t.frameCost(1000);
      } finally {
        if (t.viewport === 'mobile') await t.cpuThrottle(1);
      }

      const afterIdle = await t.game('perfStats');
      t.equal(afterIdle.rAFActive, false, 'rAF remains asleep across steady idle measurement');
      t.equal(afterIdle.settledCacheRebuilds, beforeIdle.settledCacheRebuilds, 'Zero spurious settledCacheRebuilds while idle');

      // Verify drawer open & Night Lamp pull-chain pump cleanly to isIdle() === true (< 1500ms) and return to 0 Hz rAF sleep
      await t.page.click('#btn-menu');
      const drawerSettled = await t.waitForStable(1500);
      t.equal(drawerSettled, true, 'Pressroom drawer settles cleanly to isIdle() === true via pumpUiLoop()');
      await t.page.click('#qs-lamp-toggle');
      const lampSettled = await t.waitForStable(1500);
      t.equal(lampSettled, true, 'Night Lamp pull-chain tug settles cleanly to isIdle() === true');
      await t.page.click('#btn-close-pressroom');
      await t.waitForStable(1500);
      t.equal((await t.game('perfStats')).rAFActive, false, '0 Hz rAF sleep restored after drawer & pull-chain settle');
      t.expect(
        steadyCost.taskMs <= budgetMs,
        `${t.viewport} steady taskMs ${steadyCost.taskMs} ms <= ${budgetMs} ms (${t.viewport === 'mobile' ? '4x CPU' : '1x CPU'})`,
      );
      t.expect(
        steadyCost.taskMs < BUDGETS.frameBudgetMs,
        `${t.viewport} steady taskMs ${steadyCost.taskMs} ms < ${BUDGETS.frameBudgetMs} ms 60fps budget`,
      );
      t.log(`${t.viewport}: steady taskMs=${steadyCost.taskMs}ms (budget <=${budgetMs}ms, fps=${steadyCost.fps}, script=${steadyCost.scriptMs}ms, rAFActive=${afterIdle.rAFActive})`);
    },
  },
  {
    name: 'W6-S6-04: 4x-CPU-throttled Smart Hint latency <= 8.0ms p95 / <= 16.0ms max across Classic & Thermal Vein Expert',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle();
      await t.game('act', 'setDate', FIXED_DATE);

      // Warm up JIT cleanly on 2 unthrottled Expert steps before applying 4x phone CPU throttle
      await t.game('newGame', { mode: 'vein', tier: 'expert', dateKey: FIXED_DATE });
      await t.waitIdle();
      for (let w = 0; w < 2; w++) {
        await t.game('act', 'hint');
        await t.game('act', 'applyHint');
      }

      const solverLatencies = [];
      await t.cpuThrottle(4);
      try {
        for (const mode of ['classic', 'vein']) {
          await t.game('newGame', { mode, tier: 'expert', dateKey: FIXED_DATE });
          await t.waitIdle();
          for (let step = 0; step < 10; step++) {
            const h1 = await t.game('act', 'hint');
            t.equal(h1.ok, true, `4x-CPU ${mode}/expert step ${step} hint succeeded`);
            t.expect(typeof h1.hintMs === 'number', `4x-CPU ${mode}/expert step ${step} reports hintMs`);
            solverLatencies.push(h1.hintMs);
            const applied = await t.game('act', 'applyHint');
            t.equal(applied.ok, true, `4x-CPU ${mode}/expert step ${step} applyHint succeeded`);
          }
        }
      } finally {
        await t.cpuThrottle(1);
      }

      solverLatencies.sort((a, b) => a - b);
      const p50 = solverLatencies[Math.floor(solverLatencies.length * 0.5)];
      const p95 = solverLatencies[Math.min(solverLatencies.length - 1, Math.floor(solverLatencies.length * 0.95))];
      const maxMs = solverLatencies[solverLatencies.length - 1];

      t.expect(p95 <= BUDGETS.hintLatencyP95Ms, `4x-CPU Smart Hint p95 ${p95.toFixed(3)} ms <= ${BUDGETS.hintLatencyP95Ms} ms`);
      t.expect(maxMs <= BUDGETS.hintLatencyMaxMs, `4x-CPU Smart Hint max ${maxMs.toFixed(3)} ms <= ${BUDGETS.hintLatencyMaxMs} ms`);
      t.log(`4x-CPU Smart Hint (n=${solverLatencies.length}, Classic+Vein Expert): p50=${p50.toFixed(3)}ms p95=${p95.toFixed(3)}ms max=${maxMs.toFixed(3)}ms`);
    },
  },
  {
    name: 'W6-S6-04: VRAM ceilings (<=10.5 MiB @360px / <=13.5 MiB @414px / <=16.5 MiB @1440px) & DPR cap enforcement',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle();
      await t.game('newGame', { mode: 'vein', tier: 'medium', dateKey: FIXED_DATE });
      await t.waitIdle();

      const cases = [
        { label: 'mobile-360x580@3x', w: 360, h: 580, dpr: 3, maxDpr: 3, maxBytes: BUDGETS.vramMobile360Bytes },
        { label: 'mobile-414x736@3x', w: 414, h: 736, dpr: 3, maxDpr: 3, maxBytes: BUDGETS.vramMobile414Bytes },
        { label: 'desktop-1440x900@3x', w: 1440, h: 900, dpr: 3, maxDpr: 2.5, maxBytes: BUDGETS.vramDesktop1440Bytes },
      ];
      const summary = [];

      try {
        for (const c of cases) {
          await t.page.setViewportSize({ width: c.w, height: c.h });
          await t.page.evaluate((dpr) => {
            Object.defineProperty(window, 'devicePixelRatio', { value: dpr, configurable: true });
            window.dispatchEvent(new Event('resize'));
          }, c.dpr);
          await t.waitFrames(2);
          const lm = await t.game('layoutMetrics');
          const ps = await t.game('perfStats');
          const mib = +(ps.totalVramBytes / (1024 * 1024)).toFixed(2);
          const capMiB = +(c.maxBytes / (1024 * 1024)).toFixed(2);
          t.expect(lm.effectiveDpr <= c.maxDpr, `${c.label}: effectiveDpr ${lm.effectiveDpr} <= ${c.maxDpr}`);
          t.equal(ps.fullBoardBuffers, 2, `${c.label}: strict 2 full-board buffers`);
          t.equal(ps.shadowBlurCalls, 0, `${c.label}: 0 shadowBlur calls`);
          t.expect(ps.peakFrameDrawCalls <= BUDGETS.targetPeakDrawCalls, `${c.label}: peakFrameDrawCalls ${ps.peakFrameDrawCalls} <= ${BUDGETS.targetPeakDrawCalls}`);
          t.expect(ps.totalVramBytes > 0 && ps.totalVramBytes <= c.maxBytes, `${c.label}: VRAM ${mib} MiB <= ${capMiB} MiB`);
          summary.push(`${c.label}=${mib}/${capMiB}MiB@dpr${lm.effectiveDpr}`);
        }
      } finally {
        await t.page.setViewportSize({ width: t.vp.width, height: t.vp.height });
        await t.page.evaluate(() => {
          Object.defineProperty(window, 'devicePixelRatio', { value: 1, configurable: true });
          window.dispatchEvent(new Event('resize'));
        });
        await t.waitFrames(2);
      }
      t.log(`VRAM: ${summary.join(' | ')}`);
    },
  },
  {
    name: 'W6-S6-04: --file-url 1:1 parity (0 fetch/CORS/taint, all 25 WebPs, Grenze Gotisch 700 & offline audio)',
    viewports: ['desktop', 'mobile'],
    fileUrl: true,
    initScript: fileUrlAuditInitScript,
    async run(t) {
      await t.waitIdle();
      await t.page.waitForFunction(() => window.__game.getState().artStatus.fontLoaded === true, null, { timeout: 5000 });

      const boot = await t.page.evaluate(async () => {
        if (document.fonts?.ready) await document.fonts.ready;
        const st = window.__game.getState();
        const coverImg = document.getElementById('cover-engraving-img');
        const veranda = document.getElementById('veranda-table-layer');
        const fontLoadedInFaces = [...document.fonts].some(
          (f) => f.family.replace(/^["']|["']$/g, '') === 'Grenze Gotisch' && f.status === 'loaded',
        );
        return {
          protocol: location.protocol,
          screen: st.screen,
          artStatus: st.artStatus,
          mastheadFont: document.documentElement.dataset.mastheadFont,
          fontLoadedInFaces,
          coverW: coverImg?.naturalWidth || 0,
          coverH: coverImg?.naturalHeight || 0,
          verandaW: veranda?.naturalWidth || 0,
          verandaHidden: veranda ? Boolean(veranda.hidden) : true,
          fetchCalls: [...(window.__FETCH_CALLS__ || [])],
        };
      });

      t.equal(boot.protocol, 'file:', 'Running under true file:// protocol');
      t.equal(boot.screen, 'cover', 'file:// boots cleanly to Cover');
      t.equal(boot.fetchCalls.length, 0, `file:// issues zero fetch() calls (got ${boot.fetchCalls.join(', ')})`);
      t.equal(boot.mastheadFont, 'hybrid', 'file:// sets data-masthead-font="hybrid"');
      t.equal(boot.artStatus.fontLoaded, true, 'file:// dynamically injects vendor/masthead-font.css');
      t.equal(boot.fontLoadedInFaces, true, 'file:// loads Grenze Gotisch 700 in document.fonts');
      t.equal(boot.artStatus.coverLoaded, true, 'file:// decodes masthead-engraving.webp');
      t.equal(boot.coverW, 1120, 'file:// masthead-engraving naturalWidth === 1120');
      t.equal(boot.coverH, 306, 'file:// masthead-engraving naturalHeight === 306');

      if (t.viewport === 'desktop') {
        const heroW = await t.page.evaluate(() => document.getElementById('cover-hero-layer')?.naturalWidth || 0);
        t.equal(heroW, 1440, 'file:// desktop Cover decodes cover-hero.webp (1440px)');
      } else {
        t.equal(boot.artStatus.verandaRequested, false, 'file:// mobile keeps 0 B veranda firewall');
      }

      // Open Thermal Vein board under file:// -> verify canvas is 100% untainted (toDataURL + getImageData)
      await t.game('newGame', { mode: 'vein', tier: 'easy', dateKey: FIXED_DATE });
      await t.waitIdle();
      if (t.viewport === 'desktop') {
        await t.page.waitForFunction(() => {
          const v = document.getElementById('veranda-table-layer');
          return Boolean(v && !v.hidden && v.complete && v.naturalWidth === 1440);
        }, null, { timeout: 4000 });
        const deskArt = await t.page.evaluate(() => ({
          verandaLoaded: window.__game.getState().artStatus.verandaLoaded,
          verandaW: document.getElementById('veranda-table-layer')?.naturalWidth || 0,
          verandaHidden: Boolean(document.getElementById('veranda-table-layer')?.hidden),
        }));
        t.equal(deskArt.verandaLoaded, true, 'file:// desktop Desk decodes veranda-table.webp');
        t.equal(deskArt.verandaW, 1440, 'file:// veranda-table naturalWidth === 1440');
        t.equal(deskArt.verandaHidden, false, 'file:// veranda-table visible on Daylight desktop Desk');
      }
      const canvasAudit = await t.page.evaluate(() => {
        const el = document.getElementById('broadsheet-canvas');
        const ctx = el.getContext('2d');
        const dataUrlOk = el.toDataURL('image/png').startsWith('data:image/png;base64,');
        const px = ctx.getImageData(Math.floor(el.width * 0.5), Math.floor(el.height * 0.5), 4, 4).data;
        const alphaSum = px[3] + px[7] + px[11] + px[15];
        return { dataUrlOk, alphaSum, rAFActive: window.__game.perfStats().rAFActive };
      });
      t.equal(canvasAudit.dataUrlOk, true, 'file:// Canvas toDataURL() untainted (0 SecurityError)');
      t.expect(canvasAudit.alphaSum > 0, 'file:// Canvas getImageData() untainted and opaque');
      t.equal(canvasAudit.rAFActive, false, 'file:// Desk rests at 0 Hz idle rAF');
      await t.shot(`perf-fileurl-desk-${t.viewport}`);

      // Desktop: unlock 1 clipping in each of the 4 Beats (#1, #8, #15, #22) via real in-memory solves
      // (works even on opaque file:// origins where localStorage is restricted) to verify ALL 6 WebPs under file://!
      if (t.viewport === 'desktop') {
        const specs = [
          { free: true, mode: 'classic', tier: 'easy', issueId: 901 },
          { free: true, mode: 'vein', tier: 'easy', issueId: 902 },
          { free: true, mode: 'classic', tier: 'easy', issueId: 903 },
          { free: true, mode: 'classic', tier: 'easy', issueId: 904 },
          { free: true, mode: 'classic', tier: 'easy', issueId: 905 },
        ];
        for (const sp of specs) {
          await t.game('newGame', sp);
          await t.game('act', 'triggerVictory');
          const clk = (await t.state()).animClockMs;
          await t.game('act', 'animAt', clk + 1600);
          await t.game('act', 'animAt', null);
        }
        await t.game('scene', 'scrapbook');
        for (const clipId of [1, 8, 15, 22]) {
          await t.page.click(`[data-clip-id="${clipId}"]`);
          await t.page.waitForFunction(() => {
            const img = document.querySelector('#scrapbook-reader .clip-woodcut-img');
            return Boolean(img && img.complete && img.naturalWidth === 768);
          }, null, { timeout: 4000 });
        }
        const loadedIds = (await t.state()).artStatus.loadedIds;
        for (const expectedId of ['masthead-engraving', 'veranda-table', 'clip-geology', 'clip-landmarks', 'clip-civic', 'clip-legends']) {
          t.expect(loadedIds.includes(expectedId), `file:// decoded WebP "${expectedId}" (loaded: ${loadedIds.join(',')})`);
        }
        // W6-S6-06 / W6-S1-02: Verify ALL 25 active Wave-9 WebPs (including CSS-loaded hardware, newsprint tiles & Night plates) decode cleanly under file:// with 0 fetch() calls
        const allWebpAudit = await t.page.evaluate(async () => {
          const names = [
            'cover-hero', 'cover-hero-night', 'veranda-table', 'table-walnut-night',
            'paper-newsprint', 'paper-newsprint-night',
            'masthead-engraving', 'masthead-engraving-night',
            'clip-geology', 'clip-landmarks', 'clip-civic', 'clip-legends',
            'typewriter-key-ivory', 'typewriter-key-ebony', 'typewriter-key-active',
            'action-key-ivory', 'action-key-ebony', 'action-key-gold', 'action-key-navy',
            'tray-frame-brass', 'broadsheet-clasp',
            'prop-cedar-pencil', 'prop-bevel-eraser', 'prop-brass-loupe', 'seal-wax-brass',
          ];
          const results = await Promise.all(names.map((n) => new Promise((resolve) => {
            const im = new Image();
            im.onload = () => resolve({ name: n, ok: im.naturalWidth > 0 && im.naturalHeight > 0, w: im.naturalWidth, h: im.naturalHeight });
            im.onerror = () => resolve({ name: n, ok: false, w: 0, h: 0 });
            im.src = `assets/${n}.webp`;
          })));
          return { total: results.length, failed: results.filter((r) => !r.ok) };
        });
        t.equal(allWebpAudit.total, 25, 'file:// audits all 25 shipped Wave-9 WebPs');
        t.equal(allWebpAudit.failed.length, 0, `file:// decoded 25/25 active WebPs cleanly (failed: ${allWebpAudit.failed.map((f) => f.name).join(',')})`);
      }

      // Offline WebAudio render under file:// (<0.95 peak, 0 clips)
      const reel = await t.game('audioRender', 'sfx_foley_reel', 3, false);
      t.expect(reel.peak > 0.02 && reel.peak < 0.95, `file:// audioRender sfx_foley_reel peak=${reel.peak} < 0.95`);
      t.equal(reel.clippedSamples, 0, 'file:// audioRender has 0 clipped samples');

      const fetchesAfter = await t.page.evaluate(() => [...(window.__FETCH_CALLS__ || [])]);
      t.equal(fetchesAfter.length, 0, 'file:// full session issued 0 fetch() calls');
    },
  },
];
