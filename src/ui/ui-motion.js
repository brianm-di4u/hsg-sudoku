// Layer 5: GPU-only Broadsheet UI Mograph & Deterministic WAAPI Ceremony Controller.
// Drives Cover Fold, Pause Curtain, Pull-Chain Tug, and 1555 ms Victory FLIP + Beat-2 Shear
// from RigContext.animClockMs, with <= 250 ms micro-transition failsafe. Imports L0 only.

import { rigContext as defaultRigContext } from '../core/rig-context.js';

export const UI_MOTION_TIMING = Object.freeze({
  instantMs: 0, microMs: 40, pullChainMs: 45, rmFadeMs: 60, tickMs: 90,
  snappyMs: 120, pauseFoldMs: 140, foldMs: 150, drawerOpenMs: 160, scrapbookOpenMs: 180,
  coverFoldMs: 200, microFailsafeMs: 250, skipArmGuardMs: 250,
  victoryDropStartMs: 220, victoryFlipStartMs: 1010, victoryFlipEndMs: 1250,
  victoryFlipDurationMs: 240, victoryShearStartMs: 1250, victoryShearEndMs: 1395,
  victoryShearDurationMs: 145, victoryTotalMs: 1555,
});

export const UI_EASINGS = Object.freeze({
  pressOut: Object.freeze([0.22, 1, 0.36, 1]),
  paperFold: Object.freeze([0.25, 0.9, 0.3, 1]),
  platenIn: Object.freeze([0.55, 0.055, 0.675, 0.19]),
  ribbonGlide: Object.freeze([0.65, 0, 0.35, 1]),
  scissorBite: Object.freeze([0.2, 0.85, 0.35, 1]),
});

export const GPU_PROPERTY_WHITELIST = Object.freeze(['transform', 'opacity', 'clip-path', 'stroke-dashoffset']);

const clamp01 = (v) => (v <= 0 ? 0 : (v >= 1 ? 1 : v));

export function evalCubicBezier(bezier, x) {
  const u = clamp01(Number(x) || 0);
  if (u === 0 || u === 1) return u;
  const [x1, y1, x2, y2] = bezier;
  const ax = 3 * x1 - 3 * x2 + 1, bx = 3 * x2 - 6 * x1, cx = 3 * x1;
  const ay = 3 * y1 - 3 * y2 + 1, by = 3 * y2 - 6 * y1, cy = 3 * y1;
  let t = u;
  for (let i = 0; i < 6; i++) {
    const err = ((ax * t + bx) * t + cx) * t - u;
    const dx = (3 * ax * t + 2 * bx) * t + cx;
    if (Math.abs(err) < 1e-6 || Math.abs(dx) < 1e-6) break;
    t = clamp01(t - err / dx);
  }
  return clamp01(((ay * t + by) * t + cy) * t);
}

// Stateless 1555 ms Victory UI pose synced 1:1 with broadsheet-canvas.js & motion-fsm.js.
// Guarantees exact 1-stamp exclusivity: t=220..1009 canvas, t=1010..1249 dom_flip, t>=1250 dom_ribbon.
export function evalVictoryUiPose(elapsedMs, reducedMotion = false, hasNewClipping = true) {
  const t = Math.max(0, Number(elapsedMs) || 0);
  const T = UI_MOTION_TIMING;
  if (reducedMotion || t >= T.victoryTotalMs) {
    return { activeStampOwner: 'dom_ribbon', beat1Active: false, flipActive: false, ribbonSettled: true, flipProgress: 1, keepsakeAlpha: 1, beat2ClipProgress: 1, beat3Alpha: 1, done: true };
  }
  if (t < T.victoryFlipStartMs) {
    return { activeStampOwner: t >= T.victoryDropStartMs ? 'canvas' : 'none', beat1Active: true, flipActive: false, ribbonSettled: false, flipProgress: 0, keepsakeAlpha: 0, beat2ClipProgress: 0, beat3Alpha: 0, done: false };
  }
  if (t < T.victoryFlipEndMs) {
    const p = evalCubicBezier(UI_EASINGS.ribbonGlide, (t - T.victoryFlipStartMs) / T.victoryFlipDurationMs);
    return { activeStampOwner: 'dom_flip', beat1Active: false, flipActive: true, ribbonSettled: false, flipProgress: p, keepsakeAlpha: p, beat2ClipProgress: 0, beat3Alpha: 0, done: false };
  }
  if (t < T.victoryShearEndMs) {
    const shear = hasNewClipping ? evalCubicBezier(UI_EASINGS.scissorBite, (t - T.victoryShearStartMs) / T.victoryShearDurationMs) : 1;
    return { activeStampOwner: 'dom_ribbon', beat1Active: false, flipActive: false, ribbonSettled: true, flipProgress: 1, keepsakeAlpha: 1, beat2ClipProgress: shear, beat3Alpha: 0, done: false };
  }
  const b3 = evalCubicBezier(UI_EASINGS.pressOut, (t - T.victoryShearEndMs) / (T.victoryTotalMs - T.victoryShearEndMs));
  return { activeStampOwner: 'dom_ribbon', beat1Active: false, flipActive: false, ribbonSettled: true, flipProgress: 1, keepsakeAlpha: 1, beat2ClipProgress: 1, beat3Alpha: b3, done: false };
}

// GPU translate3d + scale + rotate FLIP (handles vertical Portrait/Desktop & diagonal Mobile Landscape).
export function computeVictoryFlipTransform(sourceRect, targetRect, progress, sourceAngleDeg = -7, targetAngleDeg = -2.5) {
  const p = clamp01(Number(progress) || 0);
  const srcCx = sourceRect.left + sourceRect.width * 0.5, srcCy = sourceRect.top + sourceRect.height * 0.5;
  const dstCx = targetRect.left + targetRect.width * 0.5, dstCy = targetRect.top + targetRect.height * 0.5;
  const cx = srcCx + (dstCx - srcCx) * p, cy = srcCy + (dstCy - srcCy) * p;
  const width = sourceRect.width + (targetRect.width - sourceRect.width) * p;
  const height = sourceRect.height + (targetRect.height - sourceRect.height) * p;
  const scaleX = width / Math.max(1, sourceRect.width), scaleY = height / Math.max(1, sourceRect.height);
  const dx = cx - srcCx, dy = cy - srcCy;
  const angleDeg = sourceAngleDeg + (targetAngleDeg - sourceAngleDeg) * p;
  return {
    dx, dy, scaleX, scaleY, angleDeg, centerX: cx, centerY: cy, width, height,
    left: cx - width * 0.5, top: cy - height * 0.5,
    isDiagonal: Math.abs(dstCx - srcCx) > 24 && Math.abs(dstCy - srcCy) > 12,
    cssTransform: `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0) scale(${scaleX.toFixed(4)}, ${scaleY.toFixed(4)}) rotate(${angleDeg.toFixed(2)}deg)`,
  };
}

export function evalCoverFoldPose(elapsedMs, reducedMotion = false) {
  const t = Math.max(0, Number(elapsedMs) || 0);
  if (reducedMotion || t >= UI_MOTION_TIMING.coverFoldMs) return { active: false, progress: 1, translateY: -18, opacity: 0, done: true };
  const p = evalCubicBezier(UI_EASINGS.paperFold, t / UI_MOTION_TIMING.coverFoldMs);
  return { active: true, progress: p, translateY: -18 * p, opacity: 1 - p, done: false };
}

export function evalPauseCurtainPose(elapsedMs, reducedMotion = false, instant = false) {
  const t = Math.max(0, Number(elapsedMs) || 0);
  if (reducedMotion || instant || t >= UI_MOTION_TIMING.pauseFoldMs) return { active: false, progress: 1, bottomInsetPct: 0, opacity: 1, done: true };
  const p = evalCubicBezier(UI_EASINGS.paperFold, t / UI_MOTION_TIMING.pauseFoldMs);
  return { active: true, progress: p, bottomInsetPct: (1 - p) * 100, opacity: 1, done: false };
}

export function evalPullChainTugPose(elapsedMs, reducedMotion = false) {
  const t = Math.max(0, Number(elapsedMs) || 0);
  if (reducedMotion || t >= UI_MOTION_TIMING.pullChainMs) return { active: false, translateY: 0, done: true };
  return { active: true, translateY: 3 * Math.sin(Math.PI * (t / UI_MOTION_TIMING.pullChainMs)), done: false };
}

export function createUiMotion(options = {}) {
  const rig = options.rigContext || defaultRigContext;
  const doc = options.document || (typeof document !== 'undefined' ? document : null);
  const win = options.window || (typeof window !== 'undefined' ? window : null);
  const setTimer = options.setTimeout || setTimeout;
  const clearTimer = options.clearTimeout || clearTimeout;

  const els = { cover: null, pauseCurtain: null, flipStamp: null, ribbonStamp: null, solvedRibbon: null, activeHeader: null, deskControls: null, keepsakeTray: null, beat2Card: null, beat3Row: null, lampIcons: [] };
  const coverState = { active: false, startMs: -1 };
  const pauseState = { active: false, startMs: -1, instant: false };
  const pullChainState = { active: false, startMs: -1 };
  const victoryState = { active: false, settled: false, startMs: -1, hasNewClipping: false, sourceRect: null, targetRect: null, lastPose: null, lastFlip: null, waapiAnim: null };
  const pendingMicros = new Map();
  let microSeq = 0, flushRafId = null, lastFlushReason = null, flushCount = 0;

  function bindElements(next = {}) {
    for (const k of Object.keys(els)) {
      if (k in next) els[k] = k === 'lampIcons' ? (Array.isArray(next[k]) ? next[k] : []) : (next[k] || null);
    }
  }

  function applyRootMotionAttrs({ motionPref, reducedMotion } = {}) {
    if (!doc?.documentElement) return;
    const effRm = reducedMotion !== undefined ? Boolean(reducedMotion) : Boolean(rig.reducedMotion);
    doc.documentElement.dataset.motion = effRm ? 'reduced' : 'full';
    if (motionPref) doc.documentElement.dataset.motionPref = motionPref;
  }

  function clearPendingMicros() {
    for (const entry of pendingMicros.values()) clearTimer(entry.timerId);
    pendingMicros.clear();
  }

  function trackMicroTransition(tag, durationMs = UI_MOTION_TIMING.foldMs, { passiveToast = false } = {}) {
    if (passiveToast || rig.reducedMotion) return { tracked: false, id: 0, complete() {} };
    const id = ++microSeq;
    const capMs = Math.min(UI_MOTION_TIMING.microFailsafeMs, Math.max(20, Number(durationMs) || 120));
    const timerId = setTimer(() => pendingMicros.delete(id), capMs);
    timerId?.unref?.();
    pendingMicros.set(id, { id, tag, timerId });
    return {
      tracked: true, id,
      complete() { const e = pendingMicros.get(id); if (e) { clearTimer(e.timerId); pendingMicros.delete(id); } },
    };
  }

  function startCoverFold(startMs = rig.animClockMs) {
    if (rig.reducedMotion) { coverState.active = false; return { immediate: true }; }
    coverState.active = true; coverState.startMs = startMs; scrubAt(startMs);
    return { immediate: false, startMs, endMs: startMs + UI_MOTION_TIMING.coverFoldMs };
  }

  function startPauseCurtain(startMs = rig.animClockMs, { instant = false } = {}) {
    if (rig.reducedMotion || instant) {
      pauseState.active = false; pauseState.instant = true;
      if (els.pauseCurtain) { els.pauseCurtain.style.clipPath = 'inset(0% 0% 0% 0%)'; els.pauseCurtain.style.opacity = '1'; }
      return { immediate: true };
    }
    pauseState.active = true; pauseState.startMs = startMs; pauseState.instant = false; scrubAt(startMs);
    return { immediate: false, startMs, endMs: startMs + UI_MOTION_TIMING.pauseFoldMs };
  }

  function triggerPullChainTug(startMs = rig.animClockMs) {
    if (rig.reducedMotion) {
      pullChainState.active = false;
      for (const icon of els.lampIcons) if (icon?.style) icon.style.transform = '';
      return { tugged: false, reducedMotion: true };
    }
    pullChainState.active = true; pullChainState.startMs = startMs;
    const handle = trackMicroTransition('lamp_pullchain', UI_MOTION_TIMING.pullChainMs);
    for (const icon of els.lampIcons) {
      if (typeof icon?.animate === 'function') {
        try {
          const anim = icon.animate(
            [{ transform: 'translate3d(0,0,0)' }, { transform: 'translate3d(0,3px,0)', offset: 0.45 }, { transform: 'translate3d(0,0,0)' }],
            { duration: UI_MOTION_TIMING.pullChainMs, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
          );
          anim.onfinish = () => handle.complete();
        } catch { handle.complete(); }
      }
    }
    return { tugged: true, durationMs: UI_MOTION_TIMING.pullChainMs };
  }

  function cancelVictoryWaapi() {
    if (victoryState.waapiAnim) { try { victoryState.waapiAnim.cancel(); } catch {} victoryState.waapiAnim = null; }
  }

  function startVictoryCeremony({ startMs = rig.animClockMs, hasNewClipping = false, sourceRect = null, targetRect = null } = {}) {
    cancelVictoryWaapi();
    Object.assign(victoryState, { active: !rig.reducedMotion, settled: Boolean(rig.reducedMotion), startMs, hasNewClipping: Boolean(hasNewClipping), sourceRect, targetRect });
    if (!rig.reducedMotion && els.flipStamp && sourceRect && targetRect && typeof els.flipStamp.animate === 'function') {
      const sTf = computeVictoryFlipTransform(sourceRect, targetRect, 0);
      const eTf = computeVictoryFlipTransform(sourceRect, targetRect, 1);
      try {
        const anim = els.flipStamp.animate(
          [{ transform: sTf.cssTransform, opacity: 1 }, { transform: eTf.cssTransform, opacity: 1 }],
          { duration: UI_MOTION_TIMING.victoryFlipDurationMs, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', fill: 'both' },
        );
        anim.pause(); anim.currentTime = 0; victoryState.waapiAnim = anim;
      } catch { victoryState.waapiAnim = null; }
    }
    scrubAt(startMs);
    return { active: victoryState.active, startMs, flipStartMs: startMs + UI_MOTION_TIMING.victoryFlipStartMs, flipEndMs: startMs + UI_MOTION_TIMING.victoryFlipEndMs, totalMs: UI_MOTION_TIMING.victoryTotalMs };
  }

  function applyVictoryDom(pose, flip) {
    const beat1 = Boolean(pose.beat1Active);
    if (els.activeHeader) els.activeHeader.hidden = !beat1;
    if (els.deskControls) {
      els.deskControls.hidden = !beat1;
      els.deskControls.style.pointerEvents = beat1 ? 'none' : '';
      els.deskControls.style.opacity = beat1 ? '0.72' : '';
    }
    if (els.flipStamp) {
      if (pose.flipActive && victoryState.sourceRect && flip) {
        const sr = victoryState.sourceRect;
        els.flipStamp.hidden = false;
        Object.assign(els.flipStamp.style, { display: 'flex', left: `${sr.left.toFixed(2)}px`, top: `${sr.top.toFixed(2)}px`, width: `${sr.width.toFixed(2)}px`, height: `${sr.height.toFixed(2)}px`, opacity: '1', transform: flip.cssTransform });
        els.flipStamp.dataset.diagonal = flip.isDiagonal ? 'true' : 'false';
      } else {
        els.flipStamp.hidden = true; els.flipStamp.style.display = 'none'; els.flipStamp.style.transform = '';
      }
    }
    if (els.solvedRibbon) {
      els.solvedRibbon.hidden = beat1;
      els.solvedRibbon.dataset.ribbonSettled = pose.ribbonSettled ? 'true' : 'false';
    }
    if (els.ribbonStamp) {
      els.ribbonStamp.style.opacity = pose.ribbonSettled ? '1' : '0';
      els.ribbonStamp.dataset.stampVisible = pose.ribbonSettled ? 'true' : 'false';
    }
    if (els.keepsakeTray) {
      els.keepsakeTray.hidden = beat1;
      els.keepsakeTray.style.opacity = String(pose.keepsakeAlpha);
      els.keepsakeTray.style.transform = pose.keepsakeAlpha < 1 ? `translate3d(0,${((1 - pose.keepsakeAlpha) * 10).toFixed(2)}px,0)` : '';
    }
    if (els.beat2Card) {
      const pct = Math.max(0, Math.min(100, (1 - pose.beat2ClipProgress) * 100));
      els.beat2Card.style.clipPath = pct > 0.1 ? `inset(0% ${pct.toFixed(1)}% 0% 0%)` : '';
    }
    if (els.beat3Row) els.beat3Row.style.opacity = String(pose.beat3Alpha);
  }

  function scrubAt(clockMs = rig.animClockMs) {
    const t = Math.max(0, Number(clockMs) || 0);
    if (coverState.active) {
      const cp = evalCoverFoldPose(t - coverState.startMs, rig.reducedMotion);
      if (els.cover) { els.cover.style.transform = cp.done ? '' : `translate3d(0,${cp.translateY.toFixed(2)}px,0)`; els.cover.style.opacity = cp.done ? '' : String(cp.opacity); }
      if (cp.done) coverState.active = false;
    }
    if (pauseState.active) {
      const pp = evalPauseCurtainPose(t - pauseState.startMs, rig.reducedMotion, pauseState.instant);
      if (els.pauseCurtain) { els.pauseCurtain.style.clipPath = `inset(0% 0% ${pp.bottomInsetPct.toFixed(2)}% 0%)`; els.pauseCurtain.style.opacity = '1'; }
      if (pp.done) pauseState.active = false;
    }
    if (pullChainState.active) {
      const tp = evalPullChainTugPose(t - pullChainState.startMs, rig.reducedMotion);
      for (const icon of els.lampIcons) if (icon?.style) icon.style.transform = tp.done ? '' : `translate3d(0,${tp.translateY.toFixed(2)}px,0)`;
      if (tp.done) pullChainState.active = false;
    }
    if (victoryState.active || victoryState.startMs >= 0) {
      const elapsed = Math.max(0, t - victoryState.startMs);
      const pose = evalVictoryUiPose(victoryState.settled ? UI_MOTION_TIMING.victoryTotalMs : elapsed, rig.reducedMotion || victoryState.settled, victoryState.hasNewClipping);
      const flip = (!victoryState.settled && victoryState.sourceRect && victoryState.targetRect)
        ? computeVictoryFlipTransform(victoryState.sourceRect, victoryState.targetRect, pose.flipProgress)
        : null;
      if (victoryState.waapiAnim && pose.flipActive) {
        try { victoryState.waapiAnim.currentTime = Math.max(0, Math.min(UI_MOTION_TIMING.victoryFlipDurationMs, elapsed - UI_MOTION_TIMING.victoryFlipStartMs)); } catch {}
      }
      victoryState.lastPose = pose; victoryState.lastFlip = flip;
      applyVictoryDom(pose, flip);
      if (pose.done) { victoryState.active = false; victoryState.settled = true; cancelVictoryWaapi(); }
    }
    return getState();
  }

  function flushUiMotion(reason = 'barrier') {
    flushCount += 1; lastFlushReason = reason;
    clearPendingMicros();
    coverState.active = pauseState.active = pullChainState.active = false;
    if (els.cover) { els.cover.style.transform = ''; els.cover.style.opacity = ''; }
    if (els.pauseCurtain) { els.pauseCurtain.style.clipPath = 'inset(0% 0% 0% 0%)'; els.pauseCurtain.style.opacity = '1'; }
    for (const icon of els.lampIcons) if (icon?.style) icon.style.transform = '';

    const isReset = reason === 'newGame' || reason === 'editionSwitch' || reason === 'setState' || reason === 'dispose';
    if (isReset) {
      cancelVictoryWaapi();
      Object.assign(victoryState, { active: false, settled: false, startMs: -1, lastPose: null, lastFlip: null });
      if (els.flipStamp) { els.flipStamp.hidden = true; els.flipStamp.style.display = 'none'; els.flipStamp.style.transform = ''; }
      if (els.deskControls) { els.deskControls.style.pointerEvents = ''; els.deskControls.style.opacity = ''; }
    } else if (victoryState.active || victoryState.startMs >= 0) {
      cancelVictoryWaapi(); victoryState.active = false; victoryState.settled = true;
      victoryState.lastPose = evalVictoryUiPose(UI_MOTION_TIMING.victoryTotalMs, true, victoryState.hasNewClipping);
      applyVictoryDom(victoryState.lastPose, null);
    }

    if (doc?.documentElement) {
      doc.documentElement.classList.add('l0-flush');
      if (typeof win?.requestAnimationFrame === 'function') {
        if (flushRafId !== null && typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(flushRafId);
        flushRafId = win.requestAnimationFrame(() => { flushRafId = null; doc.documentElement.classList.remove('l0-flush'); });
      } else {
        doc.documentElement.classList.remove('l0-flush');
      }
    }
    return { flushed: true, reason, flushCount };
  }

  const isIdle = () => !(coverState.active || pauseState.active || pullChainState.active || victoryState.active || pendingMicros.size > 0);

  function getVictoryFlipState(clockMs = rig.animClockMs) {
    if (victoryState.startMs < 0) return { active: false, activeStampOwner: 'none', flipActive: false, ribbonSettled: false, flip: null };
    const elapsed = Math.max(0, clockMs - victoryState.startMs);
    const pose = evalVictoryUiPose(elapsed, rig.reducedMotion, victoryState.hasNewClipping);
    const flip = (victoryState.sourceRect && victoryState.targetRect)
      ? computeVictoryFlipTransform(victoryState.sourceRect, victoryState.targetRect, pose.flipProgress)
      : victoryState.lastFlip;
    return { active: victoryState.active, elapsedMs: elapsed, ...pose, sourceRect: victoryState.sourceRect, targetRect: victoryState.targetRect, flip };
  }

  const getState = () => ({
    idle: isIdle(), coverActive: coverState.active, pauseActive: pauseState.active,
    pullChainActive: pullChainState.active, victoryActive: victoryState.active,
    pendingMicroCount: pendingMicros.size, flushCount, lastFlushReason,
    victoryPose: victoryState.lastPose, victoryFlip: victoryState.lastFlip,
  });

  function dispose() {
    if (flushRafId !== null && typeof win?.cancelAnimationFrame === 'function') { win.cancelAnimationFrame(flushRafId); flushRafId = null; }
    flushUiMotion('dispose');
  }

  return {
    bindElements, applyRootMotionAttrs, trackMicroTransition, startCoverFold, startPauseCurtain,
    triggerPullChainTug, startVictoryCeremony,
    setVictoryRects(src, dst) { if (src) victoryState.sourceRect = src; if (dst) victoryState.targetRect = dst; },
    scrubAt, flushUiMotion, isIdle, getVictoryFlipState, getState, dispose,
  };
}
