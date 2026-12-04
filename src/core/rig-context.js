// Layer 0: Shared RigContext driving StrokeRig, NoteMicroRig, EraserRig, MarkRig,
// StampRig, broadsheet-canvas.js, ui-motion.js, and deterministic act('animAt', ms).
// Exports mutable singleton object (never reassigned export let, inline.mjs safe).

import { DEFAULT_PREFS } from './config.js';

const VALID_THEMES = new Set(['daylight', 'night_lamp']);
const VALID_MOTION_PREFS = new Set(['system', 'reduced', 'full']);
const listeners = new Set();

function normalizeDpr(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

function normalizeClockMs(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export function createRigContext(initial = {}) {
  const theme = VALID_THEMES.has(initial.theme) ? initial.theme : DEFAULT_PREFS.theme;
  const motionPref = VALID_MOTION_PREFS.has(initial.motionPref) ? initial.motionPref : DEFAULT_PREFS.motionPref;
  return {
    reducedMotion: Boolean(initial.reducedMotion),
    pureNewsprint: Boolean(initial.pureNewsprint),
    theme,
    highContrast: Boolean(initial.highContrast),
    largePrint: Boolean(initial.largePrint),
    dpr: normalizeDpr(initial.dpr ?? 1),
    animClockMs: normalizeClockMs(initial.animClockMs ?? 0),
    motionPref,
    forcedColors: Boolean(initial.forcedColors),
    lit: initial.lit === undefined ? true : Boolean(initial.lit),
  };
}

export const rigContext = createRigContext();

function notifyListeners(target) {
  if (target !== rigContext || listeners.size === 0) return;
  for (const fn of listeners) fn(target);
}

export function updateRigContext(patch, target = rigContext) {
  if (!patch || typeof patch !== 'object') return target;
  let changed = false;

  if ('reducedMotion' in patch) {
    const next = Boolean(patch.reducedMotion);
    if (target.reducedMotion !== next) { target.reducedMotion = next; changed = true; }
  }
  if ('pureNewsprint' in patch) {
    const next = Boolean(patch.pureNewsprint);
    if (target.pureNewsprint !== next) { target.pureNewsprint = next; changed = true; }
  }
  if ('theme' in patch && VALID_THEMES.has(patch.theme)) {
    if (target.theme !== patch.theme) { target.theme = patch.theme; changed = true; }
  }
  if ('highContrast' in patch) {
    const next = Boolean(patch.highContrast);
    if (target.highContrast !== next) { target.highContrast = next; changed = true; }
  }
  if ('largePrint' in patch) {
    const next = Boolean(patch.largePrint);
    if (target.largePrint !== next) { target.largePrint = next; changed = true; }
  }
  if ('dpr' in patch) {
    const next = normalizeDpr(patch.dpr);
    if (target.dpr !== next) { target.dpr = next; changed = true; }
  }
  if ('animClockMs' in patch) {
    const next = normalizeClockMs(patch.animClockMs);
    if (target.animClockMs !== next) { target.animClockMs = next; changed = true; }
  }
  if ('motionPref' in patch && VALID_MOTION_PREFS.has(patch.motionPref)) {
    if (target.motionPref !== patch.motionPref) { target.motionPref = patch.motionPref; changed = true; }
  }
  if ('forcedColors' in patch) {
    const next = Boolean(patch.forcedColors);
    if (target.forcedColors !== next) { target.forcedColors = next; changed = true; }
  }
  if ('lit' in patch) {
    const next = Boolean(patch.lit);
    if (target.lit !== next) { target.lit = next; changed = true; }
  }

  if (changed) notifyListeners(target);
  return target;
}

export function advanceAnimClock(dtMs, target = rigContext) {
  const delta = Number(dtMs);
  if (!Number.isFinite(delta) || delta <= 0) return target.animClockMs;
  target.animClockMs += delta;
  return target.animClockMs;
}

export function setAnimClock(ms, target = rigContext) {
  target.animClockMs = normalizeClockMs(ms);
  return target.animClockMs;
}

export function resetRigContext(target = rigContext) {
  const fresh = createRigContext();
  Object.assign(target, fresh);
  notifyListeners(target);
  return target;
}

export function snapshotRigContext(target = rigContext) {
  return {
    reducedMotion: target.reducedMotion,
    pureNewsprint: target.pureNewsprint,
    theme: target.theme,
    highContrast: target.highContrast,
    largePrint: target.largePrint,
    dpr: target.dpr,
    animClockMs: target.animClockMs,
    motionPref: target.motionPref,
    forcedColors: target.forcedColors,
    lit: target.lit,
  };
}

export function subscribeRigContext(fn) {
  if (typeof fn !== 'function') return () => {};
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
