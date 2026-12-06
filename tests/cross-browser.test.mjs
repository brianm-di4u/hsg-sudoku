// Cross-Browser Portability Smoke Suite across Chromium, Firefox, and WebKit (W4-B02 / W6-S6-04).
// Verifies core layout (100vh/100dvh, zero overflow, >=44px external controls), save/reload persistence,
// file:// offline parity, offline WebAudio synthesis, and feature-detected clipboard/performance.memory fallbacks.
// Gracefully reports and skips any browser engine binary not installed locally while always executing
// Chromium plus every locally installed engine.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXED_DATE = '2026-12-04';

function pickMutableEmptyCell(st) {
  for (let i = 0; i < 81; i++) {
    if ((st.givens[i] | 0) !== 0 || (st.grid[i] | 0) !== 0) continue;
    const r = Math.floor(i / 9), c = i % 9;
    const br = Math.floor(r / 3) * 3, bc = Math.floor(c / 3) * 3;
    const used = new Set();
    for (let k = 0; k < 9; k++) {
      used.add(st.grid[r * 9 + k] | 0);
      used.add(st.grid[k * 9 + c] | 0);
      used.add(st.grid[(br + Math.floor(k / 3)) * 9 + (bc + (k % 3))] | 0);
    }
    for (let d = 1; d <= 9; d++) {
      if (!used.has(d)) return { cell: i, digit: d };
    }
  }
  return null;
}

export const tests = [
  {
    name: 'W6-S6-04: cross-browser core layout, save/reload, WebAudio & portability smoke',
    browsers: ['chromium', 'firefox', 'webkit'],
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle();
      await t.checkLayout();

      const cover = await t.state();
      t.equal(cover.ready, true, `${t.browser}: boots ready`);
      t.equal(cover.screen, 'cover', `${t.browser}: boots to Front-Page Cover`);
      t.equal(cover.perfStats.rAFActive, false, `${t.browser}: 0 Hz idle rAF on Cover`);

      // Launch Desk via real Cover CTA, verify layout, >=44px external controls & portable feature detection
      await t.game('act', 'setDate', FIXED_DATE);
      await t.page.click('#cover-primary-cta');
      await t.waitIdle();
      await t.checkLayout();

      const deskSt = await t.state();
      t.equal(deskSt.screen, 'desk', `${t.browser}: enters Active Solving Desk`);
      t.equal(deskSt.perfStats.fullBoardBuffers, 2, `${t.browser}: strict 2 full-board buffers`);
      t.equal(deskSt.perfStats.rAFActive, false, `${t.browser}: 0 Hz idle rAF at desk rest`);

      const move = pickMutableEmptyCell(deskSt);
      t.expect(move !== null, `${t.browser}: found deterministic legal move`);
      await t.game('act', 'placeDigit', move);
      await t.game('act', 'setTheme', 'night_lamp');
      await t.waitIdle();

      const afterMove = await t.state();
      t.equal(afterMove.grid[move.cell], move.digit, `${t.browser}: digit inscribed on board`);
      t.equal(afterMove.theme, 'night_lamp', `${t.browser}: Night Lamp applied cleanly`);

      // Verify full localStorage save & reload persistence on http:// origin
      await t.reload();
      await t.waitIdle();
      const reloaded = await t.state();
      t.equal(reloaded.theme, 'night_lamp', `${t.browser}: Night Lamp survives reload`);
      t.equal(reloaded.grid[move.cell], move.digit, `${t.browser}: board draft survives reload`);

      // Verify offline WebAudio synthesis & non-clipping limiter (or graceful audioAvailable=false fallback on builds without OfflineAudioContext, e.g. WinCairo WebKit)
      const list = await t.game('audioList');
      t.equal(list.music.length, 4, `${t.browser}: audioList exposes 4 music pieces`);
      t.equal(list.ambience.includes('sfx_foley_reel'), true, `${t.browser}: audioList exposes sfx_foley_reel`);
      const audioCaps = await t.page.evaluate(() => ({
        hasOffline: Boolean(window.OfflineAudioContext || window.webkitOfflineAudioContext),
        hasLive: Boolean(window.AudioContext || window.webkitAudioContext),
      }));
      if (t.browser === 'chromium') {
        t.equal(audioCaps.hasOffline, true, 'chromium must support OfflineAudioContext');
      }
      let audioNote = '';
      if (audioCaps.hasOffline) {
        const cue = await t.game('audioRender', 'sfx_inscribe_digit', 1.0, false);
        t.expect(cue.peak > 0.01 && cue.peak < 0.95, `${t.browser}: audioRender peak ${cue.peak} in (0.01, 0.95)`);
        t.equal(cue.clippedSamples, 0, `${t.browser}: 0 clipped audio samples`);
        audioNote = `audioPeak=${cue.peak}`;
      } else {
        const cueRes = await t.game('act', 'playCue', { id: 'sfx_inscribe_digit', col: 4 });
        t.equal(cueRes.played, true, `${t.browser}: graceful no-WebAudio playCue fallback succeeds without throwing`);
        const trace = await t.game('audioTrace');
        t.expect(trace.some((e) => e.cueId === 'sfx_inscribe_digit'), `${t.browser}: audioTrace records fallback cue cleanly`);
        audioNote = 'offlineAudio=unavailable(graceful-fallback=OK)';
      }

      // Verify Share Card <textarea readonly> fallback works cleanly even when clipboard is unavailable
      await t.game('scene', 'solved');
      await t.page.click('#keepsake-share-btn');
      const shareOk = await t.page.evaluate(() => {
        const ta = document.getElementById('keepsake-share-text');
        return Boolean(ta && ta.readOnly && ta.value.includes('The Central Avenue Press'));
      });
      t.equal(shareOk, true, `${t.browser}: offline Share Card <textarea readonly> populated`);
      t.log(`${t.browser} [${t.viewport}]: layout=OK save=OK ${audioNote} rAFActive=false`);
    },
  },
  {
    name: 'W6-S6-04: cross-browser file:// offline parity smoke (0 CORS/taint/console errors)',
    browsers: ['chromium', 'firefox', 'webkit'],
    viewports: ['desktop'],
    fileUrl: true,
    async run(t) {
      await t.waitIdle();
      const check = await t.page.evaluate(() => {
        const st = window.__game.getState();
        const coverImg = document.getElementById('cover-engraving-img');
        return {
          protocol: location.protocol,
          ready: st.ready,
          screen: st.screen,
          coverW: coverImg?.naturalWidth || 0,
        };
      });
      t.equal(check.protocol, 'file:', `${t.browser}: loaded from file://`);
      t.equal(check.ready, true, `${t.browser}: file:// boots ready`);
      t.equal(check.screen, 'cover', `${t.browser}: file:// lands on Cover`);
      t.equal(check.coverW, 1120, `${t.browser}: file:// decodes masthead-engraving.webp (1120px)`);

      await t.game('newGame', { mode: 'vein', tier: 'easy', dateKey: FIXED_DATE });
      await t.waitIdle();
      const untainted = await t.page.evaluate(() => {
        const el = document.getElementById('broadsheet-canvas');
        const ctx = el.getContext('2d');
        const urlOk = el.toDataURL('image/png').startsWith('data:image/png;base64,');
        const px = ctx.getImageData(Math.floor(el.width * 0.5), Math.floor(el.height * 0.5), 2, 2).data;
        return urlOk && px[3] > 0;
      });
      t.equal(untainted, true, `${t.browser}: file:// Canvas untainted`);
      const hasOffline = await t.page.evaluate(() => Boolean(window.OfflineAudioContext || window.webkitOfflineAudioContext));
      let audioNote = '';
      if (hasOffline) {
        const audio = await t.game('audioRender', 'sfx_stamp_victory', 1.2, false);
        t.expect(audio.peak > 0.01 && audio.peak < 0.95, `${t.browser}: file:// audioRender peak ${audio.peak} < 0.95`);
        t.equal(audio.clippedSamples, 0, `${t.browser}: file:// 0 clipped audio samples`);
        audioNote = `audioPeak=${audio.peak}`;
      } else {
        const cueRes = await t.game('act', 'playCue', { id: 'sfx_stamp_victory', col: 4 });
        t.equal(cueRes.played, true, `${t.browser}: file:// graceful no-WebAudio fallback succeeds`);
        audioNote = 'offlineAudio=unavailable(graceful-fallback=OK)';
      }
      t.log(`${t.browser} [file://]: coverW=${check.coverW} untainted=${untainted} ${audioNote}`);
    },
  },
  {
    name: 'W6-S6-04: cross-browser engine matrix (Chromium + locally installed Firefox/WebKit; graceful skip if missing)',
    node: true,
    async run(t) {
      if (process.env.HSG_XBROWSER_CHILD === '1') {
        t.log('child cross-browser run active; skipping nested dispatch');
        return;
      }
      const pwUrl = pathToFileURL(path.join(REPO_ROOT, 'shared', 'test-harness', 'node_modules', 'playwright', 'index.mjs')).href;
      const pw = await import(pwUrl);
      const requireAllInCi = Boolean(process.env.CI);
      const engines = [
        { name: 'chromium', api: pw.chromium, required: true },
        { name: 'firefox', api: pw.firefox, required: requireAllInCi },
        { name: 'webkit', api: pw.webkit, required: requireAllInCi },
      ];
      const status = [];
      for (const eng of engines) {
        const exe = eng.api.executablePath();
        const installed = Boolean(exe && fs.existsSync(exe));
        if (!installed) {
          if (eng.required) {
            t.fail(`required browser engine ${eng.name} missing at ${exe}`);
          } else {
            status.push(`${eng.name}=SKIPPED(binary not installed locally)`);
          }
          continue;
        }
        if (eng.name === 'chromium') {
          status.push('chromium=EXECUTED(harness primary)');
          continue;
        }
        // Execute the exact same cross-browser suite natively under each installed non-Chromium engine
        const runner = path.join(REPO_ROOT, 'shared', 'test-harness', 'run.mjs');
        try {
          const out = execFileSync(
            process.execPath,
            [runner, REPO_ROOT, '--file', 'cross-browser', '--browser', eng.name, '--milestone', 'cross-browser', '--no-gallery'],
            {
              cwd: REPO_ROOT,
              env: { ...process.env, HSG_XBROWSER_CHILD: '1' },
              encoding: 'utf8',
              timeout: 180000,
            },
          );
          const summaryLine = out.split(/\r?\n/).find((l) => /\d+\/\d+ passed/.test(l)) || 'passed';
          status.push(`${eng.name}=PASS(${summaryLine.trim()})`);
        } catch (err) {
          const stderr = (err.stdout || '') + '\n' + (err.stderr || '');
          t.fail(`${eng.name} cross-browser run failed: ${stderr.trim().slice(0, 600)}`);
          status.push(`${eng.name}=FAIL`);
        }
      }
      t.log(status.join(' | '));
    },
  },
];
