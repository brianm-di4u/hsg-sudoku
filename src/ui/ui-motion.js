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

const TM = UI_MOTION_TIMING, EA = UI_EASINGS, clamp01 = (v) => (v <= 0 ? 0 : (v >= 1 ? 1 : v));

export function evalCubicBezier(bezier, x) {
  const u = clamp01(+x || 0);
  if (u === 0 || u === 1) return u;
  const [x1, y1, x2, y2] = bezier;
  const ax = 3 * x1 - 3 * x2 + 1, bx = 3 * x2 - 6 * x1, cx = 3 * x1;
  const ay = 3 * y1 - 3 * y2 + 1, by = 3 * y2 - 6 * y1, cy = 3 * y1;
  let t = u;
  for (let i = 0; i < 6; i++) {
    const err = ((ax * t + bx) * t + cx) * t - u, dx = (3 * ax * t + 2 * bx) * t + cx;
    if (Math.abs(err) < 1e-6 || Math.abs(dx) < 1e-6) break;
    t = clamp01(t - err / dx);
  }
  return clamp01(((ay * t + by) * t + cy) * t);
}

const mkPose = (o, b1, fl, rs, fp, ka, b2, b3, dn) => ({ activeStampOwner: o, beat1Active: b1, flipActive: fl, ribbonSettled: rs, flipProgress: fp, keepsakeAlpha: ka, beat2ClipProgress: b2, beat3Alpha: b3, done: dn });

// Stateless 1555 ms Victory UI pose synced 1:1 with broadsheet-canvas.js & motion-fsm.js.
export function evalVictoryUiPose(elapsedMs, reducedMotion = false, hasNewClipping = true) {
  const t = Math.max(0, +elapsedMs || 0);
  if (reducedMotion || t >= TM.victoryTotalMs) return mkPose('dom_ribbon', false, false, true, 1, 1, 1, 1, true);
  if (t < TM.victoryFlipStartMs) return mkPose(t >= TM.victoryDropStartMs ? 'canvas' : 'none', true, false, false, 0, 0, 0, 0, false);
  if (t < TM.victoryFlipEndMs) {
    const p = evalCubicBezier(EA.ribbonGlide, (t - TM.victoryFlipStartMs) / TM.victoryFlipDurationMs);
    return mkPose('dom_flip', false, true, false, p, p, 0, 0, false);
  }
  if (t < TM.victoryShearEndMs) {
    const sh = hasNewClipping ? evalCubicBezier(EA.scissorBite, (t - TM.victoryShearStartMs) / TM.victoryShearDurationMs) : 1;
    return mkPose('dom_ribbon', false, false, true, 1, 1, sh, 0, false);
  }
  return mkPose('dom_ribbon', false, false, true, 1, 1, 1, evalCubicBezier(EA.pressOut, (t - TM.victoryShearEndMs) / (TM.victoryTotalMs - TM.victoryShearEndMs)), false);
}

// GPU translate3d + scale + rotate FLIP (handles vertical Portrait/Desktop & diagonal Mobile Landscape).
export function computeVictoryFlipTransform(sr, tr, progress, sDeg = -7, tDeg = -2.5) {
  const p = clamp01(+progress || 0);
  const sCx = sr.left + sr.width * .5, sCy = sr.top + sr.height * .5, dCx = tr.left + tr.width * .5, dCy = tr.top + tr.height * .5;
  const cx = sCx + (dCx - sCx) * p, cy = sCy + (dCy - sCy) * p;
  const w = sr.width + (tr.width - sr.width) * p, h = sr.height + (tr.height - sr.height) * p;
  const sx = w / Math.max(1, sr.width), sy = h / Math.max(1, sr.height), dx = cx - sCx, dy = cy - sCy, ang = sDeg + (tDeg - sDeg) * p;
  return {
    dx, dy, scaleX: sx, scaleY: sy, angleDeg: ang, centerX: cx, centerY: cy, width: w, height: h,
    left: cx - w * .5, top: cy - h * .5, isDiagonal: Math.abs(dCx - sCx) > 24 && Math.abs(dCy - sCy) > 12,
    cssTransform: `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)}) rotate(${ang.toFixed(2)}deg)`,
  };
}

export function evalCoverFoldPose(elapsedMs, rm = false) {
  const t = Math.max(0, +elapsedMs || 0);
  if (rm || t >= TM.coverFoldMs) return { active: false, progress: 1, translateY: -18, opacity: 0, done: true };
  const p = evalCubicBezier(EA.paperFold, t / TM.coverFoldMs);
  return { active: true, progress: p, translateY: -18 * p, opacity: 1 - p, done: false };
}

export function evalPauseCurtainPose(elapsedMs, rm = false, instant = false) {
  const t = Math.max(0, +elapsedMs || 0);
  if (rm || instant || t >= TM.pauseFoldMs) return { active: false, progress: 1, bottomInsetPct: 0, opacity: 1, done: true };
  const p = evalCubicBezier(EA.paperFold, t / TM.pauseFoldMs);
  return { active: true, progress: p, bottomInsetPct: (1 - p) * 100, opacity: 1, done: false };
}

export function evalPullChainTugPose(elapsedMs, rm = false) {
  const t = Math.max(0, +elapsedMs || 0);
  if (rm || t >= TM.pullChainMs) return { active: false, translateY: 0, done: true };
  return { active: true, translateY: 3 * Math.sin(Math.PI * (t / TM.pullChainMs)), done: false };
}

export function createUiMotion(o = {}) {
  const rig = o.rigContext || defaultRigContext;
  const doc = o.document || (typeof document !== 'undefined' ? document : null);
  const win = o.window || (typeof window !== 'undefined' ? window : null);
  const sT = o.setTimeout || setTimeout, cT = o.clearTimeout || clearTimeout;

  const el = { cover: null, pauseCurtain: null, flipStamp: null, ribbonStamp: null, solvedRibbon: null, activeHeader: null, deskControls: null, keepsakeTray: null, beat2Card: null, beat3Row: null, lampIcons: [] };
  const cs = { a: false, t0: -1 }, ps = { a: false, t0: -1, i: false }, pc = { a: false, t0: -1, tm: null };
  const vs = { a: false, s: false, t0: -1, nc: false, sr: null, tr: null, lp: null, lf: null, wa: null };
  const pm = new Map();
  let mSeq = 0, fRaf = null, lFR = null, fCnt = 0;

  function bindElements(next = {}) {
    for (const k of Object.keys(el)) if (k in next) el[k] = k === 'lampIcons' ? (Array.isArray(next[k]) ? next[k] : []) : (next[k] || null);
  }

  function applyRootMotionAttrs({ motionPref, reducedMotion } = {}) {
    const de = doc?.documentElement; if (!de) return;
    de.dataset.motion = (reducedMotion !== undefined ? !!reducedMotion : !!rig.reducedMotion) ? 'reduced' : 'full';
    if (motionPref) de.dataset.motionPref = motionPref;
  }

  const clrPm = () => { for (const x of pm.values()) cT(x.tm); pm.clear(); };

  function trackMicroTransition(tag, dur = TM.foldMs, { passiveToast = false } = {}) {
    if (passiveToast || rig.reducedMotion) return { tracked: false, id: 0, complete() {} };
    const id = ++mSeq, cap = Math.min(TM.microFailsafeMs, Math.max(20, +dur || 120));
    const tm = sT(() => pm.delete(id), cap); tm?.unref?.();
    pm.set(id, { id, tag, tm });
    return { tracked: true, id, complete() { const x = pm.get(id); if (x) { cT(x.tm); pm.delete(id); } } };
  }

  function startCoverFold(t0 = rig.animClockMs) {
    if (rig.reducedMotion) { cs.a = false; return { immediate: true }; }
    cs.a = true; cs.t0 = t0; scrubAt(t0);
    return { immediate: false, startMs: t0, endMs: t0 + TM.coverFoldMs };
  }

  function startPauseCurtain(t0 = rig.animClockMs, { instant = false } = {}) {
    if (rig.reducedMotion || instant) {
      ps.a = false; ps.i = true;
      if (el.pauseCurtain) { el.pauseCurtain.style.clipPath = 'inset(0% 0% 0% 0%)'; el.pauseCurtain.style.opacity = '1'; }
      return { immediate: true };
    }
    ps.a = true; ps.t0 = t0; ps.i = false; scrubAt(t0);
    return { immediate: false, startMs: t0, endMs: t0 + TM.pauseFoldMs };
  }

  function clrPc() {
    if (pc.tm !== null) { cT(pc.tm); pc.tm = null; }
    pc.a = false;
    for (const ic of el.lampIcons) if (ic?.style) ic.style.transform = '';
  }

  function triggerPullChainTug(t0 = rig.animClockMs) {
    clrPc();
    if (rig.reducedMotion) return { tugged: false, reducedMotion: true };
    pc.a = true; pc.t0 = t0;
    pc.tm = sT(clrPc, Math.min(TM.microFailsafeMs, TM.pullChainMs + 35)); pc.tm?.unref?.();
    scrubAt(t0);
    return { tugged: true, durationMs: TM.pullChainMs };
  }

  const clrWa = () => { if (vs.wa) { try { vs.wa.cancel(); } catch {} vs.wa = null; } };

  function startVictoryCeremony({ startMs = rig.animClockMs, hasNewClipping = false, sourceRect = null, targetRect = null } = {}) {
    clrWa();
    Object.assign(vs, { a: !rig.reducedMotion, s: !!rig.reducedMotion, t0: startMs, nc: !!hasNewClipping, sr: sourceRect, tr: targetRect });
    if (!rig.reducedMotion && el.flipStamp && sourceRect && targetRect && typeof el.flipStamp.animate === 'function') {
      const sTf = computeVictoryFlipTransform(sourceRect, targetRect, 0), eTf = computeVictoryFlipTransform(sourceRect, targetRect, 1);
      try {
        const anim = el.flipStamp.animate([{ transform: sTf.cssTransform, opacity: 1 }, { transform: eTf.cssTransform, opacity: 1 }], { duration: TM.victoryFlipDurationMs, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', fill: 'both' });
        anim.pause(); anim.currentTime = 0; vs.wa = anim;
      } catch { vs.wa = null; }
    }
    scrubAt(startMs);
    return { active: vs.a, startMs, flipStartMs: startMs + TM.victoryFlipStartMs, flipEndMs: startMs + TM.victoryFlipEndMs, totalMs: TM.victoryTotalMs };
  }

  function applyVDom(p, fl) {
    const b1 = !!p.beat1Active, fs = el.flipStamp, dc = el.deskControls, sr = el.solvedRibbon, rs = el.ribbonStamp, kt = el.keepsakeTray;
    if (el.activeHeader) el.activeHeader.hidden = !b1;
    if (dc) { dc.hidden = !b1; dc.style.pointerEvents = b1 ? 'none' : ''; dc.style.opacity = b1 ? '0.72' : ''; }
    if (fs) {
      if (p.flipActive && vs.sr && fl) {
        const r = vs.sr; fs.hidden = false;
        Object.assign(fs.style, { display: 'flex', left: `${r.left.toFixed(2)}px`, top: `${r.top.toFixed(2)}px`, width: `${r.width.toFixed(2)}px`, height: `${r.height.toFixed(2)}px`, opacity: '1', transform: fl.cssTransform });
        fs.dataset.diagonal = fl.isDiagonal ? 'true' : 'false';
      } else { fs.hidden = true; fs.style.display = 'none'; fs.style.transform = ''; }
    }
    if (sr) { sr.hidden = b1; sr.dataset.ribbonSettled = p.ribbonSettled ? 'true' : 'false'; }
    if (rs) { rs.style.opacity = p.ribbonSettled ? '1' : '0'; rs.dataset.stampVisible = p.ribbonSettled ? 'true' : 'false'; }
    if (kt) { kt.hidden = b1; kt.style.opacity = `${p.keepsakeAlpha}`; kt.style.transform = p.keepsakeAlpha < 1 ? `translate3d(0,${((1 - p.keepsakeAlpha) * 10).toFixed(2)}px,0)` : ''; }
    if (el.beat2Card) { const pct = Math.max(0, Math.min(100, (1 - p.beat2ClipProgress) * 100)); el.beat2Card.style.clipPath = pct > .1 ? `inset(0% ${pct.toFixed(1)}% 0% 0%)` : ''; }
    if (el.beat3Row) el.beat3Row.style.opacity = `${p.beat3Alpha}`;
  }

  function scrubAt(clockMs = rig.animClockMs) {
    const t = Math.max(0, +clockMs || 0);
    if (cs.a) {
      const cp = evalCoverFoldPose(t - cs.t0, rig.reducedMotion);
      if (el.cover) { el.cover.style.transform = cp.done ? '' : `translate3d(0,${cp.translateY.toFixed(2)}px,0)`; el.cover.style.opacity = cp.done ? '' : `${cp.opacity}`; }
      if (cp.done) cs.a = false;
    }
    if (ps.a) {
      const pp = evalPauseCurtainPose(t - ps.t0, rig.reducedMotion, ps.i);
      if (el.pauseCurtain) { el.pauseCurtain.style.clipPath = `inset(0% 0% ${pp.bottomInsetPct.toFixed(2)}% 0%)`; el.pauseCurtain.style.opacity = '1'; }
      if (pp.done) ps.a = false;
    }
    if (pc.a) {
      const tp = evalPullChainTugPose(t - pc.t0, rig.reducedMotion);
      if (tp.done) clrPc();
      else for (const ic of el.lampIcons) if (ic?.style) ic.style.transform = `translate3d(0,${tp.translateY.toFixed(2)}px,0)`;
    }
    if (vs.a || vs.t0 >= 0) {
      const elMs = Math.round(Math.max(0, t - vs.t0) * 1000) / 1000;
      const p = evalVictoryUiPose(vs.s ? TM.victoryTotalMs : elMs, rig.reducedMotion || vs.s, vs.nc);
      const fl = (!vs.s && vs.sr && vs.tr) ? computeVictoryFlipTransform(vs.sr, vs.tr, p.flipProgress) : null;
      if (vs.wa && p.flipActive) try { vs.wa.currentTime = Math.max(0, Math.min(TM.victoryFlipDurationMs, elMs - TM.victoryFlipStartMs)); } catch {}
      vs.lp = p; vs.lf = fl; applyVDom(p, fl);
      if (p.done) { vs.a = false; vs.s = true; clrWa(); }
    }
    return getState();
  }

  function flushUiMotion(reason = 'barrier') {
    fCnt += 1; lFR = reason; clrPm(); cs.a = ps.a = false; clrPc();
    if (el.cover) { el.cover.style.transform = ''; el.cover.style.opacity = ''; }
    if (el.pauseCurtain) { el.pauseCurtain.style.clipPath = 'inset(0% 0% 0% 0%)'; el.pauseCurtain.style.opacity = '1'; }
    if (reason === 'newGame' || reason === 'editionSwitch' || reason === 'setState' || reason === 'dispose') {
      clrWa(); Object.assign(vs, { a: false, s: false, t0: -1, lp: null, lf: null });
      if (el.flipStamp) { el.flipStamp.hidden = true; el.flipStamp.style.display = 'none'; el.flipStamp.style.transform = ''; }
      if (el.deskControls) { el.deskControls.style.pointerEvents = ''; el.deskControls.style.opacity = ''; }
      if (el.ribbonStamp) el.ribbonStamp.style.opacity = '';
      if (el.keepsakeTray) { el.keepsakeTray.style.opacity = ''; el.keepsakeTray.style.transform = ''; }
      if (el.beat2Card) el.beat2Card.style.clipPath = '';
      if (el.beat3Row) el.beat3Row.style.opacity = '';
    } else if (vs.a || vs.t0 >= 0) {
      clrWa(); vs.a = false; vs.s = true; vs.lp = evalVictoryUiPose(TM.victoryTotalMs, true, vs.nc); applyVDom(vs.lp, null);
    }
    const de = doc?.documentElement;
    if (de) {
      if (fRaf !== null && typeof win?.cancelAnimationFrame === 'function') { win.cancelAnimationFrame(fRaf); fRaf = null; }
      if (reason === 'dispose') de.classList.remove('l0-flush');
      else {
        de.classList.add('l0-flush');
        if (typeof win?.requestAnimationFrame === 'function') fRaf = win.requestAnimationFrame(() => { fRaf = null; de.classList.remove('l0-flush'); });
        else de.classList.remove('l0-flush');
      }
    }
    return { flushed: true, reason, flushCount: fCnt };
  }

  const isIdle = () => !(cs.a || ps.a || pc.a || vs.a || pm.size > 0);

  function getVictoryFlipState(clockMs = rig.animClockMs) {
    if (vs.t0 < 0) return { active: false, activeStampOwner: 'none', flipActive: false, ribbonSettled: false, flip: null };
    const elMs = Math.round(Math.max(0, clockMs - vs.t0) * 1000) / 1000, p = evalVictoryUiPose(elMs, rig.reducedMotion, vs.nc);
    const fl = (vs.sr && vs.tr) ? computeVictoryFlipTransform(vs.sr, vs.tr, p.flipProgress) : vs.lf;
    return { active: vs.a, elapsedMs: elMs, ...p, sourceRect: vs.sr, targetRect: vs.tr, flip: fl };
  }

  const getState = () => ({ idle: isIdle(), coverActive: cs.a, pauseActive: ps.a, pullChainActive: pc.a, victoryActive: vs.a, pendingMicroCount: pm.size, flushCount: fCnt, lastFlushReason: lFR, victoryPose: vs.lp, victoryFlip: vs.lf });

  return {
    bindElements, applyRootMotionAttrs, trackMicroTransition, startCoverFold, startPauseCurtain,
    triggerPullChainTug, startVictoryCeremony,
    setVictoryRects(sr, tr) { if (sr) vs.sr = sr; if (tr) vs.tr = tr; },
    scrubAt, flushUiMotion, isIdle, getVictoryFlipState, getState,
    dispose() { flushUiMotion('dispose'); },
  };
}
