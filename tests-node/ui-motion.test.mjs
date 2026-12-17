import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createRigContext } from '../src/core/rig-context.js';
import { BREAKPOINTS } from '../src/render/layout-metrics.js';
import { evalVictoryStampPose } from '../src/render/broadsheet-canvas.js';
import {
  UI_MOTION_TIMING,
  UI_EASINGS,
  GPU_PROPERTY_WHITELIST,
  evalCubicBezier,
  evalVictoryUiPose,
  computeVictoryFlipTransform,
  evalCoverFoldPose,
  evalPauseCurtainPose,
  evalPullChainTugPose,
  createUiMotion,
} from '../src/ui/ui-motion.js';
import {
  CONTROLS_ORDER,
  ALPHA_BRIDGES,
  getControlsOrderForBreakpoint,
  formatTimerClock,
  getSealSummaryLabel,
  buildOfflineShareCard,
} from '../src/ui/broadsheet-ui.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeFakeEl() {
  return { hidden: false, style: {}, dataset: {}, classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, has(c) { return this._s.has(c); } } };
}

test('W6-S4-09: GPU-only whitelist, critically damped easings (zero overshoot) & 1-stamp exclusivity at t=1009/1010/1011/1250', () => {
  assert.deepEqual(GPU_PROPERTY_WHITELIST, ['transform', 'opacity', 'clip-path', 'stroke-dashoffset']);
  for (const [name, bez] of Object.entries(UI_EASINGS)) {
    assert.equal(evalCubicBezier(bez, 0), 0, `${name}(0)=0`);
    assert.equal(evalCubicBezier(bez, 1), 1, `${name}(1)=1`);
    for (let x = 0.05; x <= 0.95; x += 0.05) {
      const y = evalCubicBezier(bez, x);
      assert.ok(y >= 0 && y <= 1.0001, `${name}(${x.toFixed(2)})=${y} must not overshoot`);
    }
  }

  // Exact 1-stamp exclusivity pairing broadsheet-canvas.js and ui-motion.js across all critical boundaries
  const boundaries = [
    { t: 0, cvVisible: false, uiOwner: 'none', flip: false, settled: false },
    { t: 220, cvVisible: true, uiOwner: 'canvas', flip: false, settled: false },
    { t: 1009, cvVisible: true, uiOwner: 'canvas', flip: false, settled: false },
    { t: 1010, cvVisible: false, uiOwner: 'dom_flip', flip: true, settled: false },
    { t: 1011, cvVisible: false, uiOwner: 'dom_flip', flip: true, settled: false },
    { t: 1249, cvVisible: false, uiOwner: 'dom_flip', flip: true, settled: false },
    { t: 1250, cvVisible: false, uiOwner: 'dom_ribbon', flip: false, settled: true },
    { t: 1555, cvVisible: false, uiOwner: 'dom_ribbon', flip: false, settled: true },
  ];
  for (const b of boundaries) {
    const cvPose = evalVictoryStampPose(b.t, false);
    const uiPose = evalVictoryUiPose(b.t, false, true);
    assert.equal(cvPose.visible, b.cvVisible, `canvas stamp visibility at t=${b.t}`);
    assert.equal(uiPose.activeStampOwner, b.uiOwner, `ui stamp owner at t=${b.t}`);
    assert.equal(uiPose.flipActive, b.flip, `ui flipActive at t=${b.t}`);
    assert.equal(uiPose.ribbonSettled, b.settled, `ui ribbonSettled at t=${b.t}`);
    const totalVisible = (cvPose.visible ? 1 : 0) + (uiPose.flipActive ? 1 : 0) + (uiPose.ribbonSettled ? 1 : 0);
    assert.equal(totalVisible, b.t >= 220 ? 1 : 0, `EXACTLY 1 stamp visible at t=${b.t}`);
  }

  // Reduced motion hands directly to settled DOM ribbon with 0 canvas stamp
  assert.equal(evalVictoryStampPose(400, true).visible, false);
  const rmPose = evalVictoryUiPose(0, true, true);
  assert.equal(rmPose.activeStampOwner, 'dom_ribbon');
  assert.equal(rmPose.ribbonSettled, true);
  assert.equal(rmPose.done, true);
});

test('W6-S4-09: computeVictoryFlipTransform handles vertical Portrait/Desktop and diagonal Mobile Landscape FLIP (<=0.01px continuity)', () => {
  // Portrait vertical FLIP (same horizontal center, upward travel)
  const portSrc = { left: 68, top: 200, width: 238, height: 81 };
  const portDst = { left: 131, top: 8, width: 112, height: 28 };
  const p0 = computeVictoryFlipTransform(portSrc, portDst, 0);
  const p1 = computeVictoryFlipTransform(portSrc, portDst, 1);
  assert.equal(p0.isDiagonal, false, 'Portrait vertical FLIP should not be flagged diagonal');
  assert.ok(Math.abs(p0.left - portSrc.left) <= 0.01 && Math.abs(p0.top - portSrc.top) <= 0.01);
  assert.ok(Math.abs(p1.left - portDst.left) <= 0.01 && Math.abs(p1.top - portDst.top) <= 0.01);
  assert.match(p0.cssTransform, /^translate3d\(/);

  // Mobile Landscape diagonal FLIP (left-half board center -> top-right 44px Right-Pane strip)
  const landSrc = { left: 90, top: 130, width: 210, height: 71 };
  const landDst = { left: 460, top: 10, width: 102, height: 26 };
  const l0 = computeVictoryFlipTransform(landSrc, landDst, 0);
  const lHalf = computeVictoryFlipTransform(landSrc, landDst, 0.5);
  const l1 = computeVictoryFlipTransform(landSrc, landDst, 1);
  assert.equal(l0.isDiagonal, true, 'Landscape FLIP must travel diagonally to Right-Pane strip');
  assert.ok(Math.abs(l0.left - landSrc.left) <= 0.01 && Math.abs(l0.top - landSrc.top) <= 0.01);
  assert.ok(lHalf.dx > 100 && lHalf.dy < -40, 'Mid-FLIP translates both +X and -Y');
  assert.ok(Math.abs(l1.left - landDst.left) <= 0.01 && Math.abs(l1.top - landDst.top) <= 0.01);
});

test('W6-S4-09: createUiMotion scrubs Cover/Pause/PullChain/Victory, enforces <=250ms micro failsafe & excludes passive toast from isIdle', () => {
  const rig = createRigContext({ reducedMotion: false, animClockMs: 0 });
  const fakeDoc = { documentElement: makeFakeEl() };
  const flipStamp = makeFakeEl(), ribbonStamp = makeFakeEl(), solvedRibbon = makeFakeEl();
  const keepsakeTray = makeFakeEl(), beat2Card = makeFakeEl(), beat3Row = makeFakeEl(), pauseCurtain = makeFakeEl();
  const scheduled = [];
  const uim = createUiMotion({
    rigContext: rig,
    document: fakeDoc,
    setTimeout: (fn, ms) => { const id = scheduled.length + 1; scheduled.push({ id, fn, ms, cleared: false }); return id; },
    clearTimeout: (id) => { const s = scheduled.find((x) => x.id === id); if (s) s.cleared = true; },
  });
  uim.bindElements({ flipStamp, ribbonStamp, solvedRibbon, keepsakeTray, beat2Card, beat3Row, pauseCurtain });

  // Passive toast MUST NOT block isIdle()
  assert.equal(uim.isIdle(), true);
  uim.trackMicroTransition('toast_copy', 2200, { passiveToast: true });
  assert.equal(uim.isIdle(), true);

  // Non-scrubbed micro-transition caps failsafe at <= 250 ms and releases on fire
  uim.trackMicroTransition('drawer_open', 999);
  assert.equal(uim.isIdle(), false);
  assert.ok(scheduled[0].ms <= UI_MOTION_TIMING.microFailsafeMs);
  scheduled[0].fn();
  assert.equal(uim.isIdle(), true);

  // Victory FLIP scrubbing across 1009 / 1010 / 1250 / 1555
  const src = { left: 80, top: 150, width: 200, height: 68 };
  const dst = { left: 450, top: 10, width: 100, height: 24 };
  uim.startVictoryCeremony({ startMs: 1000, hasNewClipping: true, sourceRect: src, targetRect: dst });
  assert.equal(uim.isIdle(), false);

  uim.scrubAt(2009); // elapsed 1009 -> canvas owns stamp
  assert.equal(flipStamp.hidden, true);
  assert.equal(ribbonStamp.dataset.stampVisible, 'false');

  uim.scrubAt(2010); // elapsed 1010 -> DOM FLIP owns stamp at exact sourceRect
  assert.equal(flipStamp.hidden, false);
  assert.equal(flipStamp.dataset.diagonal, 'true');
  assert.equal(ribbonStamp.dataset.stampVisible, 'false');

  uim.scrubAt(2250); // elapsed 1250 -> settled DOM ribbon owns stamp
  assert.equal(flipStamp.hidden, true);
  assert.equal(ribbonStamp.dataset.stampVisible, 'true');

  uim.scrubAt(2555); // elapsed 1555 -> ceremony done, idle
  assert.equal(uim.isIdle(), true);
  assert.equal(beat3Row.style.opacity, '1');

  // Cover, Pause & Pull-Chain pure pose sanity
  assert.equal(evalCoverFoldPose(0, false).active, true);
  assert.equal(evalCoverFoldPose(200, false).done, true);
  assert.equal(evalPauseCurtainPose(70, false).bottomInsetPct > 0, true);
  assert.equal(evalPauseCurtainPose(140, false).bottomInsetPct, 0);
  assert.ok(evalPullChainTugPose(22, false).translateY > 2.5);
  assert.equal(evalPullChainTugPose(45, false).translateY, 0);

  // L0 flush adds l0-flush & clears active states
  uim.startPauseCurtain(3000);
  assert.equal(uim.isIdle(), false);
  uim.flushUiMotion('resize');
  assert.equal(uim.isIdle(), true);
});

test('W6-S4-09: Single-mount M-09 controls order, timer formatting & spoiler-free offline Share Card', () => {
  const desktop = getControlsOrderForBreakpoint(BREAKPOINTS.DESKTOP_WIDE);
  const mobile = getControlsOrderForBreakpoint(BREAKPOINTS.MOBILE_PORTRAIT);
  const tablet = getControlsOrderForBreakpoint(BREAKPOINTS.TABLET_PORTRAIT);
  for (const list of [desktop, mobile, tablet]) {
    assert.equal(list.length, 15);
    assert.equal(new Set(list).size, 15, 'All 15 controls must be unique');
  }
  assert.equal(desktop[0], 'digit:1');
  assert.equal(desktop[9], 'undo');
  assert.equal(mobile[0], 'undo');
  assert.equal(mobile[5], 'digit:1');
  assert.equal(mobile[14], 'erase');
  assert.equal(tablet[9], 'erase');
  assert.equal(tablet[10], 'undo');
  assert.equal(Object.keys(ALPHA_BRIDGES).length, 4);
  assert.equal(Object.keys(CONTROLS_ORDER).length, 3);

  assert.equal(formatTimerClock(0), '0:00');
  assert.equal(formatTimerClock(65000), '1:05');
  assert.equal(formatTimerClock(3661000), '1:01:01');
  assert.equal(getSealSummaryLabel({ relaxedTouched: true, cleanInkEligible: true, pureNewsprintEligible: false, restarted: false }), 'Clean Ink · Relaxed');
  assert.equal(getSealSummaryLabel({ relaxedTouched: true, cleanInkEligible: true, pureNewsprintEligible: true, restarted: false }), 'Pure Newsprint · Relaxed');
  assert.equal(getSealSummaryLabel({ relaxedTouched: true, cleanInkEligible: false, pureNewsprintEligible: false, restarted: false }), 'Relaxed · Assisted');
  assert.equal(getSealSummaryLabel({ relaxedTouched: false, pureNewsprintEligible: true, restarted: false }), 'Pure Newsprint');
  assert.equal(getSealSummaryLabel({ relaxedTouched: false, pureNewsprintEligible: false, cleanInkEligible: true, restarted: false }), 'Clean Ink');

  const card = buildOfflineShareCard({
    mode: 'vein', tier: 'medium', dateKey: '2026-12-04', elapsedMs: 185000,
    relaxedTouched: false, cleanInkEligible: true, pureNewsprintEligible: false, restarted: false,
    boxEvents: [0, 0, 0, 0, 0, 0, 0, 0, 0],
  });
  assert.match(card, /The Central Avenue Press · Dec 4/);
  assert.match(card, /Thermal Vein \(Medium\) · 3:05 · Clean Ink/);
  assert.match(card, /◆ ◆ ◆\n◆ ◈ ◆\n◆ ◆ ◆/);
  assert.match(card, /Key: ◆ Vein Clean · ◈ Hub · ◩ Rubbed · ◪ Assisted/);
  assert.equal(/[1-9]{9}/.test(card), false, 'Share card must never leak board digits');
});

test('W6-S4-09: Static CSS & HTML Closed-Door guardrails (CD-WF2-01, CD-WF5-02/08/11, 100vh/dvh, 22 SVG symbols)', () => {
  const css = fs.readFileSync(path.join(ROOT, 'src/styles/broadsheet.css'), 'utf8');
  const html = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8');

  // CD-WF2-01: zero pure #000/#000000/#fff/#ffffff in CSS tokens
  assert.equal(/#000000\b|#ffffff\b|#000\b|#fff\b/i.test(css), false, 'Zero pure black/white hex in CSS');
  // CD-WF5-08: zero backdrop-filter, zero color/background-color/border-color transitions, zero raw prefers-reduced-motion
  assert.equal(/backdrop-filter/i.test(css), false, 'Zero backdrop-filter blur in CSS');
  assert.equal(/prefers-reduced-motion/i.test(css), false, 'Zero raw @media (prefers-reduced-motion) wildcard');
  assert.equal(/transition\s*:[^;{}]*\b(color|background|border|width|height|top|left|margin|padding)\b/i.test(css), false, 'Zero color or layout CSS transitions');
  // 100vh before 100dvh, 92vh before 92dvh
  assert.match(css, /min-height:100vh;min-height:100dvh/);
  assert.match(css, /max-height:92vh;max-height:92dvh/);
  // CD-WF5-11: pinch-zoom on grid, manipulation on keycaps
  assert.match(css, /\.grid-overlay\{[^}]*touch-action:pinch-zoom/);
  assert.match(css, /\.keycap,\.btn-primary\{[^}]*touch-action:manipulation/);

  // HTML sprite, Night Lamp woodcut filter, skip link, aria-live regions, zero vendor/http links
  const symbols = html.match(/<symbol id="ic-[^"]+"/g) || [];
  assert.equal(symbols.length, 22, 'Exact 22 shared SVG icon symbols');
  assert.match(html, /<filter id="hsg-night-woodcut" color-interpolation-filters="sRGB">/);
  assert.match(html, /id="sr-polite"[^>]*aria-live="polite"/);
  assert.match(html, /id="sr-assertive"[^>]*aria-live="assertive"/);
  assert.match(html, /class="skip-link" href="#grid-overlay"/);
  assert.equal(/https?:\/\//i.test(html), false, 'Zero external URLs in src/index.html');
  assert.equal(/href="vendor\//i.test(html), false, 'Zero static vendor stylesheet links in src/index.html');

  // CD-WF5-03: Zero <11px player-facing CSS micro-labels & 1 Hz timer delegates to formatTimerClock()
  const mainJs = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8');
  assert.match(mainJs, /formatTimerClock\(st\.elapsedMs\)/, '1 Hz timer must use formatTimerClock() for >=60m parity');
  assert.equal(/Math\.floor\(st\.elapsedMs\s*\/\s*60000\)/.test(mainJs), false, 'No inline MM:SS truncation in 1 Hz timer');
  assert.match(css, /@media\s*\(hover:\s*none\)\s*and\s*\(pointer:\s*coarse\)\s*\{\s*\.kbd-hint\s*\{\s*display:\s*none\s*!important\s*\}\s*\}/);
  const sub11Lines = css.split('\n').filter((line) => /font-size:\s*(?:[0-9]|10(?:\.\d+)?)px\b/.test(line) && !/\.ghost-head\b|\.kbd-hint\b|\.fn-cell\b/.test(line));
  assert.deepEqual(sub11Lines, [], `CD-WF5-03: unexpected <11px CSS micro-label rules: ${sub11Lines.join(' | ')}`);

  // OD-W3-04: Custom dry-matte .pica-slider track/thumb rules (WebKit + Mozilla + forced-colors, >=44px touch target)
  assert.match(css, /\.pica-slider\{[^}]*-webkit-appearance:none;appearance:none[^}]*min-height:44px/);
  assert.match(css, /\.pica-slider::-webkit-slider-runnable-track\{/);
  assert.match(css, /\.pica-slider::-webkit-slider-thumb\{/);
  assert.match(css, /\.pica-slider::-moz-range-track\{/);
  assert.match(css, /\.pica-slider::-moz-range-thumb\{/);
  assert.match(css, /@media \(forced-colors:active\)\{[\s\S]*\.pica-slider::-webkit-slider-thumb/);
});

test('W8-B01/B05/B06/B08: Single-driver pull-chain tug, applyTheme barrier ordering & Wave-8 CSS guardrails', () => {
  const rig = createRigContext({ reducedMotion: false, animClockMs: 500 });
  const fakeDoc = { documentElement: makeFakeEl() };
  let waapiCalled = 0;
  const lampIcon = { ...makeFakeEl(), animate() { waapiCalled += 1; return {}; } };
  const scheduled = [];
  const uim = createUiMotion({
    rigContext: rig,
    document: fakeDoc,
    setTimeout: (fn, ms) => { const id = scheduled.length + 1; scheduled.push({ id, fn, ms, cleared: false }); return id; },
    clearTimeout: (id) => { const s = scheduled.find((x) => x.id === id); if (s) s.cleared = true; },
  });
  uim.bindElements({ lampIcons: [lampIcon] });

  // Single transform driver: pull-chain tug drives style.transform via scrubAt() without dual WAAPI
  const tug = uim.triggerPullChainTug(500);
  assert.equal(tug.tugged, true);
  assert.equal(waapiCalled, 0, 'W6-S5-04: pull-chain tug uses single scrubAt() driver (0 dual WAAPI calls)');
  assert.equal(uim.isIdle(), false, 'Pull-chain active at t=0ms');
  assert.equal(uim.getState().pullChainActive, true);

  uim.scrubAt(522);
  assert.match(lampIcon.style.transform, /^translate3d\(0,2\.9\dpx,0\)|^translate3d\(0,3\.00px,0\)/);
  assert.equal(uim.isIdle(), false);

  uim.scrubAt(545);
  assert.equal(lampIcon.style.transform, '', 'Transform clears cleanly at t=45ms');
  assert.equal(uim.getState().pullChainActive, false);
  assert.equal(uim.isIdle(), true, 'Returns to idle immediately on scrubAt(t+45ms)');
  assert.equal(scheduled[0].cleared, true, 'Failsafe timer cleared upon scrub completion');

  // Failsafe clears pullChainActive even if scrubAt is never polled
  uim.triggerPullChainTug(600);
  assert.equal(uim.isIdle(), false);
  assert.ok(scheduled[1].ms <= UI_MOTION_TIMING.microFailsafeMs);
  scheduled[1].fn();
  assert.equal(uim.isIdle(), true);
  assert.equal(lampIcon.style.transform, '');

  // W6-S5-04: main.js applyTheme() runs runSystemBarrier('applyTheme') strictly BEFORE ui.applyThemeAttrs()
  const mainJs = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8');
  const applyThemeFn = mainJs.slice(mainJs.indexOf('function applyTheme('), mainJs.indexOf('function pickVisit1SingleCell('));
  const barrierPos = applyThemeFn.indexOf("runSystemBarrier('applyTheme'");
  const attrsPos = applyThemeFn.indexOf('ui.applyThemeAttrs(');
  assert.ok(barrierPos > 0 && attrsPos > 0 && barrierPos < attrsPos, 'W6-S5-04: applyTheme barrier precedes tugLamp trigger');

  // Wave-8 CSS guardrails (W6-P-N02, W6-S5-01, W6-P-N04, W6-S4-02, W6-S1-02, W6-S5-03, W6-S6-04, W6-S1-03, W6-S4-06)
  const css = fs.readFileSync(path.join(ROOT, 'src/styles/broadsheet.css'), 'utf8');
  assert.equal(/#261810/i.test(css), false, 'W6-S4-02: banned #261810 surround removed');
  assert.equal(/max-height:98px/i.test(css), false, 'W6-S5-01: broken 98px hard dock clamp removed');
  assert.equal(/\.consult-actions\{[^}]*flex-wrap:nowrap/i.test(css), false, 'W6-S5-01: zero flex-wrap:nowrap on .consult-actions');
  assert.match(css, /\[data-theme="night_lamp"\][\s\S]*--akpi:url\(assets\/action-key-navy\.webp\)/, 'W6-S1-02: Night Lamp active Hint uses navy keycap');
  assert.match(css, /--akdb:#C5B99E;--akdd:#7C6F5A;--akdc:#2E271E/, 'W6-S5-03: Daylight disabled tray keys recessed matte');
  assert.match(css, /\[data-wide="true"\]:not\(\[data-zoom-tier="text_only"\]\) \.kbd-hint\{display:inline/, 'W6-S6-04: 200% zoom hides .kbd-hint');
  assert.match(css, /\.keepsake-certificate\.is-compact \.keepsake-ledger-dl dd\{text-align:left\}[\s\S]*border-right:1px solid var\(--rh\)/, 'W6-S1-03: compact Keepsake Gestalt alignment & hairline divider');
  assert.match(css, /#keepsake-tray\{order:2;margin-block:auto\}/, 'W6-S1-03: tall-mobile Keepsake vertically centered');
  assert.match(css, /\[data-theme="night_lamp"\] \.desk-prop-img\{filter:brightness\(\.64\)/, 'W6-S4-06: Night Lamp outer desk prop falloff');
  const mobilePortIdx = css.indexOf('@media (max-width:767px) and (min-height:740px)');
  const mobileLandIdx = css.indexOf('[data-bp="mobile_landscape"]', mobilePortIdx);
  const mobilePortSlice = css.slice(mobilePortIdx, mobileLandIdx);
  assert.ok(mobilePortSlice.length > 100, 'Located mobile_portrait >=740px media block');
  assert.equal(/desktop-masthead-band/.test(mobilePortSlice), false, 'W6-P-N02 / CD-WF5-04: zero .desktop-masthead-band on mobile_portrait');
  assert.match(mobilePortSlice, /#consult-dock \.consult-body\{font-size:calc\(12\.5px\*var\(--fs\)\)/, 'W6-P-N04: mobile #consult-dock scales with var(--fs)');
});

test('W6-S6-06: createUiMotion.dispose() removes l0-flush synchronously with zero post-dispose rAF', () => {
  const rig = createRigContext({ reducedMotion: false, animClockMs: 100 });
  const fakeDoc = { documentElement: makeFakeEl() };
  let rafCalls = 0, cancelCalls = 0;
  const fakeWin = {
    requestAnimationFrame: () => ++rafCalls,
    cancelAnimationFrame: () => { cancelCalls += 1; },
  };
  const uim = createUiMotion({ rigContext: rig, document: fakeDoc, window: fakeWin });

  uim.flushUiMotion('resize');
  assert.equal(fakeDoc.documentElement.classList.has('l0-flush'), true, 'Normal barrier adds l0-flush');
  assert.equal(rafCalls, 1, 'Normal barrier schedules 1 rAF to clear l0-flush');

  uim.dispose();
  assert.equal(cancelCalls, 1, 'dispose() cancels pending flush rAF');
  assert.equal(rafCalls, 1, 'W6-S6-06: dispose() schedules 0 post-dispose rAF calls');
  assert.equal(fakeDoc.documentElement.classList.has('l0-flush'), false, 'W6-S6-06: dispose() removes l0-flush synchronously');
  assert.equal(uim.isIdle(), true);

  uim.dispose();
  assert.equal(rafCalls, 1, 'Repeated dispose() schedules 0 rAF calls');
});

test('W9-TrackC: Wave-9 CSS, HTML & main.js guardrails (CD-WF6-37/38/40, props, HCM Vein, Pause, Stage-2, conflict filter)', () => {
  const css = fs.readFileSync(path.join(ROOT, 'src/styles/broadsheet.css'), 'utf8');
  const html = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8');
  const mainJs = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8');
  const uiJs = fs.readFileSync(path.join(ROOT, 'src/ui/broadsheet-ui.js'), 'utf8');

  // W6-S4-02 (CD-WF6-38): Windows HCM hides raster wax seals & overrides Vein SVGs with OS system colors
  const hcmSlice = css.slice(css.indexOf('@media (forced-colors:active)'));
  assert.match(hcmSlice, /\.pause-seal-img,\.keepsake-seal-img\{display:none!important\}/, 'W6-S4-02: HCM hides pause & keepsake raster seals');
  assert.match(hcmSlice, /\.icon-vein,\.icon-vein-pip,\.vein-pip-wrap,\.edition-keycap\[data-mode="vein"\] \.edition-line1\{color:CanvasText\}/);
  assert.match(hcmSlice, /button \.icon-vein,button\.edition-keycap\[data-mode="vein"\] \.edition-line1\{color:ButtonText\}/);
  assert.match(hcmSlice, /\.btn-primary\{forced-color-adjust:none;background:Highlight;color:HighlightText;border:3px solid Highlight\}/);
  assert.match(hcmSlice, /button:is\(\[aria-pressed="true"\],\[aria-selected="true"\],\[aria-checked="true"\],\.btn-primary\) \.icon-vein\{color:HighlightText\}/);

  // W6-S4-01 (CD-WF6-38): .desk-props-stage unclipped & cedar pencil / brass loupe mirrored unclipped
  const stageRule = /\.desk-props-stage\{[^}]+\}/.exec(css)?.[0] || '';
  assert.ok(stageRule.length > 10, 'Located .desk-props-stage rule');
  assert.equal(/overflow\s*:\s*hidden/i.test(stageRule), false, 'W6-S4-01: .desk-props-stage must not have overflow:hidden');
  assert.match(css, /\.prop-cedar-pencil-img\{left:-156px;bottom:186px;width:396px;transform:rotate\(86deg\)/);
  assert.match(css, /\.prop-brass-loupe-img\{left:112px;bottom:2px;width:144px;transform:rotate\(-7deg\)\}/);
  assert.match(css, /\.prop-cedar-pencil-img\{left:auto;right:-156px;bottom:186px;transform:rotate\(94deg\)\}/);
  assert.match(css, /\.prop-brass-loupe-img\{left:auto;right:112px;bottom:2px;transform:rotate\(7deg\)\}/);

  // W6-S4-03 / W6-S4-06: Pause Curtain wax seal on boardPx >= 420, activeMatch gated on !paused & activeRules, unified inert dimming
  assert.match(css, /html:not\(\[data-forced-colors="true"\]\) :is\(#desk-rail,#desk-top-bar\)\[inert\]\{opacity:\.48;filter:saturate\(\.45\);cursor:default\}/);
  assert.match(hcmSlice, /:is\(#desk-rail,#desk-top-bar\)\[inert\]\{opacity:1;filter:none\}/);
  assert.match(uiJs, /\(cm\?\.boardPx \|\| 0\) >= 420\)\) ids\.push\('pause-seal-img'\)/);
  assert.match(uiJs, /b\.dataset\.activeMatch = `\$\{!lk && !iS && !iP && !ar\.pureNewsprint && sD === d\}`/);

  // W6-S4-05: Single-source --sheet-max-w width sync
  assert.match(uiJs, /\['--sheet-max-w', `\$\{m\.sheetMaxWidthPx\}px`\]/);
  assert.match(css, /\.desk-folio\{width:min\(var\(--sheet-max-w,1100px\),calc\(100vw - 32px\)\);padding:0 22px 10px\}/);

  // W6-S1-02: Night Lamp twilight cover hero removes brightness(.36) crush when data-hero-night="true"
  assert.match(css, /\[data-theme="night_lamp"\]:not\(\[data-hero-night="true"\]\) \.cover-hero-img\{filter:brightness\(\.36\) saturate\(\.74\) contrast\(1\.12\)\}/);
  assert.match(css, /\[data-theme="night_lamp"\]\[data-hero-night="true"\] \.cover-hero-img\{filter:none\}/);

  // W6-S1-04 / W6-S5-01 (CD-WF6-06/40/43): Tall portrait >=800px ergonomic 52px/48px keycaps guarded against text_only & -270px dock clamp
  const tall800Idx = css.indexOf('@media (max-width:767px) and (min-height:800px)');
  const tall800 = css.slice(tall800Idx, css.indexOf('[data-bp="mobile_landscape"]', tall800Idx));
  assert.match(tall800, /html:not\(\[data-zoom-tier="text_only"\]\)\[data-bp="mobile_portrait"\] #desk-controls \.keycap-digit\{width:52px;height:52px\}/);
  assert.match(tall800, /html:not\(\[data-zoom-tier="text_only"\]\)\[data-bp="mobile_portrait"\] #desk-controls \.keycap-action\{height:48px\}/);
  assert.match(tall800, /#consult-dock\{max-height:calc\(100vh - var\(--board-px\) - var\(--safe-top\) - var\(--safe-bottom\) - 270px\);max-height:calc\(100dvh - var\(--board-px\) - var\(--safe-top\) - var\(--safe-bottom\) - 270px\)\}/);

  // W6-S4-04: Flex swap ribbon preserves non-shrinking CTA span
  assert.match(css, /\.swap-ribbon-copy\{min-width:0;flex:1 1 auto\}/);
  assert.match(css, /\.swap-ribbon-cta\{flex:0 0 auto;font-weight:800;white-space:nowrap\}/);
  assert.match(html, /id="header-swap-text" class="swap-ribbon-copy ellipsis"><\/span><span id="header-swap-cta" class="swap-ribbon-cta">/);
  assert.match(html, /id="land-swap-text" class="swap-ribbon-copy ellipsis"><\/span><span id="land-swap-cta" class="swap-ribbon-cta">/);

  // W6-S2-04 & W6-S6-06: Scrapbook scroll-margin-top:2px, dead [data-left-handed="true"] deleted, single-pass aPP
  assert.match(css, /\.scrapbook-reader\{scroll-margin-top:2px;/);
  assert.equal(/data-left-handed/i.test(css), false, 'W6-S6-06: dead [data-left-handed="true"] selector removed');
  const appFn = mainJs.slice(mainJs.indexOf('function aPP('), mainJs.indexOf('function syncSolvedSlotState('));
  assert.match(appFn, /if \('theme' in patch && pf\.theme !== pTh\) \{[^\n]*applyTheme\(pf\.theme, false\); \}\s*else \{/);

  // W6-P-N01, W6-S3-01, W6-P-N03, W6-S5-02, W6-S5-03 in src/main.js
  assert.match(mainJs, /restart\(\) \{\s*const r = gs\.restartIssue\(CONF\); if \(!r\?\.ok\) return r;[\s\S]*syncOb\(\); rf\(\);/, 'W6-P-N01: restart guards !r?.ok and resets onboarding');
  assert.match(mainJs, /if \(pk === 'overwrite_slot' \|\| pk === 'restart_issue'\) gs\.cancelPendingAction\(\['overwrite_slot', 'restart_issue'\]\);/, 'W6-S3-01: closeDrawerFlow clears drawer-scoped pending confirmations');
  assert.match(mainJs, /cm\?\.hintDockMode === 'two_state' && res\?\.boardPointerId !== undefined && \(dk === 'PROOFREAD_ERRORS' \|\| dk === 'PROOFREAD_CLEAN'\)/, 'W6-P-N03: compact two_state board tap dismisses Proofread dock');
  assert.match(mainJs, /st\.conflictPairs\.filter\(\(p\) => ts\.has\(p\.a\) \|\| ts\.has\(p\.b\)\)/, 'W6-S5-03: conflict diagnostic filtered to newly mutated cells');
  assert.match(mainJs, /showStage2Focus: !!\(sn\.deskPhase === DP\.HINT_INSPECT_B \|\| s2f\)/, 'W6-S5-02: Stage-2 focus ring exposed on HINT_INSPECT_B or explicit user click');
});

test('W10-TrackC (W6-P-N01): flushUiMotion clears inline opacity/transform/clipPath on Victory ceremony DOM elements', () => {
  const rig = createRigContext({ reducedMotion: false, animClockMs: 0 });
  const fakeDoc = { documentElement: makeFakeEl() };
  const flipStamp = makeFakeEl(), ribbonStamp = makeFakeEl(), solvedRibbon = makeFakeEl();
  const keepsakeTray = makeFakeEl(), beat2Card = makeFakeEl(), beat3Row = makeFakeEl(), deskControls = makeFakeEl();
  const uim = createUiMotion({ rigContext: rig, document: fakeDoc });
  uim.bindElements({ flipStamp, ribbonStamp, solvedRibbon, keepsakeTray, beat2Card, beat3Row, deskControls });

  const src = { left: 80, top: 150, width: 200, height: 68 };
  const dst = { left: 450, top: 10, width: 100, height: 24 };
  uim.startVictoryCeremony({ startMs: 1000, hasNewClipping: true, sourceRect: src, targetRect: dst });

  // Scrub mid-ceremony at t=500ms (Beat 1 active: ribbonStamp opacity=0, keepsakeTray opacity=0 + translate3d, beat2Card clipPath=100%, beat3Row opacity=0)
  uim.scrubAt(1500);
  assert.equal(ribbonStamp.style.opacity, '0');
  assert.equal(keepsakeTray.style.opacity, '0');
  assert.match(keepsakeTray.style.transform, /translate3d/);
  assert.match(beat2Card.style.clipPath, /inset\(0% 100\.0% 0% 0%\)/);
  assert.equal(beat3Row.style.opacity, '0');

  // Switching editions mid-ceremony MUST clear every inline ceremony style so re-entering solved slots never orphans invisible Keepsake DOM
  uim.flushUiMotion('editionSwitch');
  assert.equal(uim.isIdle(), true);
  assert.equal(flipStamp.hidden, true);
  assert.equal(ribbonStamp.style.opacity, '');
  assert.equal(keepsakeTray.style.opacity, '');
  assert.equal(keepsakeTray.style.transform, '');
  assert.equal(beat2Card.style.clipPath, '');
  assert.equal(beat3Row.style.opacity, '');
  assert.equal(deskControls.style.pointerEvents, '');
  assert.equal(deskControls.style.opacity, '');
});

test('W10-TrackC (W6-S6-02, W6-S4-01/03/06, W6-S5-01, W6-P-N04, W6-S3-03): Flat CSS (0 nesting / paired -webkit-mask-image), HCM/WCAG/Zoom guardrails & Auto-Check Share Card', () => {
  const css = fs.readFileSync(path.join(ROOT, 'src/styles/broadsheet.css'), 'utf8');
  const mainJs = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8');

  // 1. W6-S6-02 (CD-WF6-44): Zero '&' nesting tokens & zero nested CSS rule blocks (only top-level @media/@keyframes/@supports wrap flat rules)
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/'[^']*'|"[^"]*"/g, '""');
  assert.equal(stripped.includes('&'), false, 'W6-S6-02: zero raw "&" nesting selectors in broadsheet.css');
  let depth = 0, inAtBlock = false, atDepth = 0, token = '', nestedViolations = [];
  for (let i = 0; i < stripped.length; i++) {
    const ch = stripped[i];
    if (ch === '{') {
      const hdr = token.trim();
      if (depth === 0 && /^@(?:media|keyframes|supports)\b/i.test(hdr)) { inAtBlock = true; atDepth = 1; }
      else if ((inAtBlock && depth >= 2) || (!inAtBlock && depth >= 1)) nestedViolations.push(hdr);
      depth++; token = '';
    } else if (ch === '}') {
      depth--;
      if (inAtBlock && depth < atDepth) { inAtBlock = false; atDepth = 0; }
      token = '';
    } else if (ch === ';') {
      token = '';
    } else {
      token += ch;
    }
  }
  assert.equal(depth, 0, 'W6-S6-02: balanced braces in broadsheet.css');
  assert.deepEqual(nestedViolations, [], `W6-S6-02: zero nested CSS blocks allowed (found: ${nestedViolations.join(' | ')})`);

  // Paired -webkit-mask-image on EVERY mask-image declaration
  const maskBlocks = [...css.matchAll(/\{[^{}]*\bmask-image\s*:[^{}]*\}/g)];
  assert.equal(maskBlocks.length, 3, 'W6-S6-02: two fades and one full hardware mask');
  assert.equal(maskBlocks.filter(([rule]) => rule.includes('mask-image:var(--m)')).length, 2, 'both original scroll fades');
  assert.match(css, /\.consult-prose-scroll\[data-overflow="true"\]\{[^}]*;mask-image:var\(--m\)/);
  assert.match(css, /\.drawer-body\{[^}]*;mask-image:var\(--m\)/);
  assert.match(css, /\.desk-prop-img\{[^}]*;-webkit-mask-image:linear-gradient\(black,black\);mask-image:linear-gradient\(black,black\)/);
  for (const m of maskBlocks) {
    assert.match(m[0], /-webkit-mask-image\s*:/, `W6-S6-02: missing -webkit-mask-image pair in ${m[0].slice(0, 60)}`);
  }

  // 2. W6-S4-03 (CD-WF6-43): 30 34 fill 9-slice, Daylight --dgo #7E160B, Night --akpk #F5E5B8, desktop Proofread --akw:8px
  assert.equal(/28 32 fill/.test(css), false, 'W6-S4-03: old 28 32 fill slice replaced everywhere');
  assert.equal((css.match(/30 34 fill/g) || []).length, 3, 'W6-S4-03: all 3 action keycap rules use 30 34 fill');
  assert.match(css, /--dgo:#7E160B/, 'W6-S4-03: Daylight over-count badge darkened to #7E160B');
  assert.match(css, /--akpk:#F5E5B8/, 'W6-S4-03: Night active hint kbd badge brightened to #F5E5B8');
  assert.match(css, /html\[data-wide="true"\] \.keycap-action\[data-ctrl="proofread"\]\{--akw:8px\}/, 'W6-S4-03: desktop Proofread relaxes --akw:8px');

  // 3. W6-S4-01: Windows HCM (0,3,0) Notes/Hint active polarity, .btn-primary-sm & (0,4,0) .kbd-hint HighlightText
  const hcmSlice = css.slice(css.indexOf('@media (forced-colors:active)'));
  assert.match(hcmSlice, /\.keycap-action\[data-ctrl="pencil"\]\[aria-pressed="true"\]/);
  assert.match(hcmSlice, /\.keycap-action\[aria-pressed="true"\]:not\(\[data-ctrl="pencil"\]\)/);
  assert.match(hcmSlice, /\.btn-primary-sm/);
  assert.match(hcmSlice, /\.keycap-action\[aria-pressed="true"\] \.kbd-hint\{color:HighlightText\}/);

  // 4. W6-S5-01 & W6-P-N04: 200%-zoom vertical containment & Scrapbook chip-filter >=44x44 + Large Print
  assert.match(css, /\[data-zoom-tier="text_only"\]\[data-bp="mobile_portrait"\] #desk-controls \.keycap-digit\{grid-column:span 12;width:44px;height:44px\}/);
  assert.match(css, /\[data-zoom-tier="text_only"\]\[data-bp="mobile_landscape"\] \.desk-controls\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\);gap:3px;padding:2px 3px;max-width:100%\}/);
  assert.match(css, /\.chip-filter-row\{display:flex;flex-wrap:wrap;gap:6px\}/);
  assert.match(css, /\.chip-filter\{flex:1 1 auto;min-width:44px;min-height:44px;padding:6px 10px;font-size:calc\(11px\*var\(--fs\)\)/);
  assert.match(css, /\.icon-keycap\[data-alert="true"\]::after\{/);

  // 5. W6-P-N01, W6-S3-02, W6-S5-01 wiring in src/main.js
  assert.match(mainJs, /function syncSolvedSlotState\(/);
  assert.match(mainJs, /fsm\.hydrateSolvedState\?\.\(true\)/);
  assert.match(mainJs, /bSt\.solved && bSt\.dateKey && bSt\.dateKey !== bSt\.todayDateKey[\s\S]*pickDailyTierForPlayer\(bSt, 'classic'\)\.tier/);
  assert.match(mainJs, /computeBoardLayoutMetrics\(\{ width: vw, height: vh, dpr: win\?\.devicePixelRatio \|\| 1, zoomTier: zt,/);
  assert.match(mainJs, /setActiveSlotRule\(/);

  // 6. W6-S3-03: Auto-Check-only Assisted Share Card surfaces 'Auto-Check' reason
  const acCard = buildOfflineShareCard({
    mode: 'classic', tier: 'easy', dateKey: '2026-12-05', elapsedMs: 42000,
    relaxedTouched: false, cleanInkEligible: false, pureNewsprintEligible: false, restarted: false,
    nudgesUsed: 0, hintsUsed: 0, proofreadCount: 0, autoCheckUsed: true,
    boxEvents: [2, 0, 0, 0, 0, 0, 0, 0, 0],
  });
  assert.match(acCard, /Classic \(Easy\) · 0:42 · Assisted · Auto-Check/);
});
