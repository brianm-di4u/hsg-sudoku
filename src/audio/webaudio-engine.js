// Layer 4: 0 B Procedural WebAudio DSP Engine for Central Avenue Sudoku (hsg-sudoku).
// Imports strictly L0 (config, prng, rig-context) & pure kinematics LUTs from L3 glyph-rigs.js.

import { BUDGETS, DEFAULT_PREFS } from '../core/config.js';
import { mulberry32 } from '../core/prng.js';
import { rigContext as defaultRigContext } from '../core/rig-context.js';
import { DIGIT_DURATIONS_MS, NOTE_DURATIONS_MS, getAudioStrokeLut } from '../render/glyph-rigs.js';

const F = Object.freeze;
const cl01 = (v) => Math.min(1, Math.max(0, Number.isFinite(Number(v)) ? Number(v) : 0));
const dbG = (db) => Math.pow(10, db / 20);
const nTh = (t) => (t === 'night_lamp' ? 'night_lamp' : 'daylight');

export const LIMITER_KNEE = BUDGETS.audioLimiterLinearKnee; // 0.70
export const LIMITER_CEILING = BUDGETS.audioLimiterCeiling; // 0.851 (-1.40 dBFS, CD-WF6-09)
export const LIMITER_HEADROOM = +(LIMITER_CEILING - LIMITER_KNEE).toFixed(6); // 0.151
export const LIMITER_K = 4.0;
export const LIMITER_PRESCALE = 1 / LIMITER_K; // 0.25
export const LIMITER_CURVE_POINTS = 4096;
export const LIMITER_OVERSAMPLE = '2x';
export const LIMITER_WORST_GIBBS_FACTOR = 1.0895;

export const BUS_TRIMS = F({ sfx: 0.62, ui: 0.45, music: 0.30, ambience: 0.30, roomReturn: 0.20 });
export const AUDIO_DEFAULTS = F({
  sfxEnabled: DEFAULT_PREFS.sfxEnabled, sfxVolume: DEFAULT_PREFS.sfxVolume,
  musicEnabled: DEFAULT_PREFS.musicEnabled, musicVolume: DEFAULT_PREFS.musicVolume,
});
export const ROOM_PROFILES = F({
  daylight: F({ tapsMs: F([6.8, 14, 23, 34]), hpfHz: 240, lpfHz: 3600, wet: 0.14 }),
  night_lamp: F({ tapsMs: F([5.2, 11, 19, 29]), hpfHz: 240, lpfHz: 2400, wet: 0.20 }),
});
const MAJ = F([0, 2, 4, 5, 7, 9, 11]), DOR = F([0, 2, 3, 5, 7, 9, 10]);
export const ACTIVE_KEY_REGISTRY = F({
  daylight: F({ id: 'daylight', name: 'D Major / B Dorian', rootMidi: 62, bassRootMidi: 38, major: MAJ, dorian: DOR, bpmBase: 68, musicLpHz: 4200 }),
  night_lamp: F({ id: 'night_lamp', name: 'G Major / E Dorian', rootMidi: 67, bassRootMidi: 43, major: MAJ, dorian: DOR, bpmBase: 66, musicLpHz: 2600 }),
});
export const AUDIO_MUSIC_STATES = F(Object.fromEntries(
  'S0_COVER_STILLNESS S1_OPENING_BREEZE S2_DEEP_FOCUS S3_DOMINO_FLOW S4_EDITION_RESOLVED S5a_PAUSED_MUFFLE S5b_AUDIO_AUDITION S5c_SCRAPBOOK_REPRISE'
    .split(' ').map((k) => [k, k]),
));
export const S5_PROFILES = F({
  S5a_PAUSED_MUFFLE: F({ db: -10, gain: +dbG(-10).toFixed(6), lpfHz: 900, rampMs: 250 }),
  S5b_AUDIO_AUDITION: F({ db: 0, gain: 1.0, lpfHz: 20000, rampMs: 150 }),
  S5c_SCRAPBOOK_REPRISE: F({ db: -6, gain: +dbG(-6).toFixed(6), lpfHz: 3200, rampMs: 220 }),
});
export const VOICE_CEILINGS = F({ music: 4, sfxTotal: 6, graphite: 2, note: 2, eraser: 1, protected: 2, engineTotal: 10 });
export const SLIDER_AUDITION_THROTTLE_MS = 180;
export const TRACE_RING_SIZE = 64;
export const SUSPEND_RAMP_MS = 30;
export const RESUME_RAMP_MS = 40;
export const THEME_CROSSFADE_MS = 250;

const MS = AUDIO_MUSIC_STATES;

export const midiToHz = (m) => 440 * Math.pow(2, (m - 69) / 12);
export function resolveScaleMidi(th, deg, oct = 0, mode = 'major') {
  const k = ACTIVE_KEY_REGISTRY[nTh(th)], sc = mode === 'dorian' ? k.dorian : k.major;
  return (mode === 'dorian' ? k.rootMidi - 3 : k.rootMidi) + sc[((deg % 7) + 7) % 7] + (Math.floor(deg / 7) + oct) * 12;
}
export function computeColumnPan(col) {
  const c = Number.isFinite(Number(col)) ? Math.min(8, Math.max(0, Number(col))) : 4;
  return +(((c - 4) / 4) * 0.28).toFixed(4);
}
export function evalLimiterTransfer(x) {
  const ax = Math.abs(x);
  return ax <= LIMITER_KNEE ? x : Math.sign(x) * (LIMITER_KNEE + LIMITER_HEADROOM * Math.tanh((ax - LIMITER_KNEE) / LIMITER_HEADROOM));
}
export function buildLimiterCurve(pts = LIMITER_CURVE_POINTS) {
  const n = Math.max(4, pts | 0), out = new Float32Array(n), d = n - 1;
  for (let i = 0; i < n; i++) out[i] = evalLimiterTransfer(LIMITER_K * ((2 * i) / d - 1));
  return out;
}
export function createRagGrainBuffer(ctx, seed = 0x5A3D1924) {
  const sr = Math.max(8000, Math.round(ctx.sampleRate || 44100));
  const buf = ctx.createBuffer(1, sr, sr), ch = buf.getChannelData(0), rng = mulberry32(seed >>> 0);
  for (let i = 0, lp = 0; i < sr; i++) { lp = 0.22 * lp + 0.78 * (rng() * 2 - 1); ch[i] = Math.max(-1, Math.min(1, lp * 1.15)); }
  return buf;
}
export function rampParam(p, val, dur, t0) {
  if (!p) return;
  const t = Math.max(0, Number(t0) || 0), d = Math.max(0, Number(dur) || 0), cur = Number.isFinite(p.value) ? p.value : val;
  p.cancelScheduledValues?.(t);
  p.setValueAtTime?.(cur, t);
  if (d <= 0 || !p.linearRampToValueAtTime) { if (p.setValueAtTime) p.setValueAtTime(val, t); else p.value = val; }
  else p.linearRampToValueAtTime(val, t + d);
}

const mkG = (c, v, dst) => { const g = c.createGain(); g.gain.value = v; if (dst) g.connect(dst); return g; };
const mkF = (c, ty, f, q, gd, dst) => {
  const n = c.createBiquadFilter(); n.type = ty; n.frequency.value = f;
  if (q !== undefined && n.Q) n.Q.value = q;
  if (gd !== undefined && n.gain) n.gain.value = gd;
  if (dst) n.connect(dst);
  return n;
};
const mkP = (c, pan, dst) => {
  if (!c.createStereoPanner || Math.abs(pan) < 1e-4) return dst;
  const p = c.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); p.connect(dst); return p;
};
const chainF = (c, dst, specs) => specs.reduce((d, [ty, f, q, gd]) => mkF(c, ty, f, q, gd, d), dst);
const envAD = (p, t0, pk, att, dur) => {
  p.setValueAtTime(0.0001, t0);
  p.linearRampToValueAtTime(Math.max(0.0002, pk), t0 + att);
  p.exponentialRampToValueAtTime(0.0001, t0 + Math.max(att + 0.005, dur));
};

function mkRoom(c, prof, inp, out) {
  const lpf = mkF(c, 'lowpass', prof.lpfHz, 0.7, 0), hpf = mkF(c, 'highpass', prof.hpfHz, 0.7, 0, lpf);
  const wetGain = mkG(c, prof.wet, out), delays = [];
  inp.connect(hpf);
  const pans = [-0.35, 0.35, -0.25, 0.25], gs = [0.34, 0.28, 0.22, 0.16];
  for (let i = 0; i < prof.tapsMs.length; i++) {
    const d = c.createDelay(0.1); d.delayTime.value = prof.tapsMs[i] / 1000;
    lpf.connect(d); d.connect(mkG(c, gs[i], mkP(c, pans[i], wetGain))); delays.push(d);
  }
  return { hpf, lpf, wetGain, delays, baseWet: prof.wet };
}

export function buildAudioGraph(ctx, lv = {}, opts = {}) {
  let th = nTh(opts.theme || lv.theme);
  const sL = lv.sfxEnabled === false ? 0 : cl01(lv.sfx ?? AUDIO_DEFAULTS.sfxVolume);
  const mL = lv.musicEnabled === false ? 0 : cl01(lv.music ?? AUDIO_DEFAULTS.musicVolume);
  const aL = lv.ambienceEnabled === false ? 0 : cl01(lv.ambience ?? lv.music ?? AUDIO_DEFAULTS.musicVolume);

  const masterGate = mkG(ctx, 1, ctx.destination);
  const limiter = ctx.createWaveShaper();
  limiter.curve = buildLimiterCurve(LIMITER_CURVE_POINTS); limiter.oversample = LIMITER_OVERSAMPLE; limiter.connect(masterGate);
  const preScaleGain = mkG(ctx, LIMITER_PRESCALE, limiter);
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -6; compressor.knee.value = 6; compressor.ratio.value = 8;
  compressor.attack.value = 0.003; compressor.release.value = 0.09; compressor.connect(preScaleGain);
  const masterSum = mkG(ctx, 1, compressor);

  const roomReturnTrim = mkG(ctx, BUS_TRIMS.roomReturn, masterSum), roomSend = mkG(ctx, 1);
  const roomDay = mkRoom(ctx, ROOM_PROFILES.daylight, roomSend, roomReturnTrim);
  const roomNight = mkRoom(ctx, ROOM_PROFILES.night_lamp, roomSend, roomReturnTrim);
  roomDay.wetGain.gain.value = th === 'daylight' ? roomDay.baseWet : 0;
  roomNight.wetGain.gain.value = th === 'night_lamp' ? roomNight.baseWet : 0;

  const sfxTrim = mkG(ctx, BUS_TRIMS.sfx, masterSum); sfxTrim.connect(roomSend);
  const sfxBus = mkG(ctx, sL, chainF(ctx, sfxTrim, [['lowpass', 9500, 0.7, 0], ['peaking', 3100, 2.2, -2.5], ['highpass', 160, 0.7, 0]]));
  const stampBus = mkG(ctx, sL, sfxTrim);
  const uiTrim = mkG(ctx, BUS_TRIMS.ui, masterSum), uiBus = mkG(ctx, sL, uiTrim);

  const musicTrim = mkG(ctx, BUS_TRIMS.music, masterSum); musicTrim.connect(roomSend);
  const musicDuckGain = mkG(ctx, 1, musicTrim), musicStateGain = mkG(ctx, 1, musicDuckGain);
  const musicStateFilter = mkF(ctx, 'lowpass', 20000, 0.7, 0, musicStateGain);
  const musicPolarityLpf = mkF(ctx, 'lowpass', ACTIVE_KEY_REGISTRY[th].musicLpHz, 0.7, 0, musicStateFilter);
  const musicBus = mkG(ctx, mL, chainF(ctx, musicPolarityLpf, [['peaking', 2400, 1.4, -3], ['peaking', 1150, 1.1, -2], ['peaking', 260, 1.0, -3]]));
  const ambienceTrim = mkG(ctx, BUS_TRIMS.ambience, masterSum), ambienceBus = mkG(ctx, aL, ambienceTrim);
  const ragBuffer = createRagGrainBuffer(ctx, opts.seed ?? 0x5A3D1924);

  const setLevels = (nx = {}, rs = 0.02) => {
    const t = ctx.currentTime || 0;
    if ('sfx' in nx || 'sfxEnabled' in nx) {
      const g = nx.sfxEnabled === false ? 0 : cl01(nx.sfx ?? sfxBus.gain.value);
      rampParam(sfxBus.gain, g, rs, t); rampParam(stampBus.gain, g, rs, t); rampParam(uiBus.gain, g, rs, t);
    }
    if ('music' in nx || 'musicEnabled' in nx) rampParam(musicBus.gain, nx.musicEnabled === false ? 0 : cl01(nx.music ?? musicBus.gain.value), rs, t);
    if ('ambience' in nx || 'ambienceEnabled' in nx) rampParam(ambienceBus.gain, nx.ambienceEnabled === false ? 0 : cl01(nx.ambience ?? ambienceBus.gain.value), rs, t);
  };
  const setTheme = (nx, ms = THEME_CROSSFADE_MS) => {
    th = nTh(nx);
    const t = ctx.currentTime || 0, d = Math.max(0, ms / 1000), n = th === 'night_lamp';
    rampParam(roomDay.wetGain.gain, n ? 0 : roomDay.baseWet, d, t);
    rampParam(roomNight.wetGain.gain, n ? roomNight.baseWet : 0, d, t);
    rampParam(musicPolarityLpf.frequency, ACTIVE_KEY_REGISTRY[th].musicLpHz, d, t);
  };
  const setStateFilter = (g, f, ms = 150) => {
    const t = ctx.currentTime || 0, d = Math.max(0, ms / 1000);
    rampParam(musicStateGain.gain, g, d, t); rampParam(musicStateFilter.frequency, f, d, t);
  };
  const duckMusic = (db, att = 20, rel = 450, at = null) => {
    const t = at ?? (ctx.currentTime || 0), a = Math.max(0.005, att / 1000), p = musicDuckGain.gain;
    p.cancelScheduledValues?.(t); p.setValueAtTime?.(Math.max(0.0001, p.value || 1), t);
    p.linearRampToValueAtTime?.(dbG(-Math.abs(db)), t + a);
    p.linearRampToValueAtTime?.(1, t + a + Math.max(0.05, rel / 1000));
  };

  return {
    ctx, sampleRate: ctx.sampleRate, hasConvolver: false, ragBuffer,
    sfxBus, stampBus, uiBus, musicBus, ambienceBus, sfxTrim, uiTrim, musicTrim, ambienceTrim, roomReturnTrim,
    roomDay, roomNight, musicPolarityLpf, musicStateFilter, musicStateGain, musicDuckGain,
    compressor, preScaleGain, limiter, masterGate, getTheme: () => th, setLevels, setTheme, setStateFilter, duckMusic,
  };
}

function synthGraphite(g, t0, o = {}) {
  const c = g.ctx, d = o.digit >= 1 && o.digit <= 9 ? o.digit : 4, rm = Boolean(o.reducedMotion || o.shortAdsr);
  const lut = o.lut || getAudioStrokeLut(d, (o.variant | 0) % 3);
  const dur = rm ? 0.06 : Math.max(0.06, (o.durationMs || lut.durationMs || DIGIT_DURATIONS_MS[d] || 190) / 1000);
  const j = o.jitter || { bp: 1, dec: 1, gain: 1, offset: 0 }, dst = mkP(c, computeColumnPan(o.col ?? 4), g.sfxBus);
  const src = c.createBufferSource(); src.buffer = g.ragBuffer; src.loop = true;
  const bF = mkF(c, 'bandpass', 2850 * j.bp, 1.5, 0), wF = mkF(c, 'bandpass', 300 * j.bp, 2.2, 0), tF = mkF(c, 'bandpass', 6200 * j.bp, 1.8, 0);
  const bE = mkG(c, 0.0001, dst), wE = mkG(c, 0.0001, dst), tE = mkG(c, 0.0001, dst);
  src.connect(bF); bF.connect(bE); src.connect(wF); wF.connect(wE); src.connect(tF); tF.connect(tE);
  const gs = (o.gainScale ?? 1) * j.gain;
  if (rm || !lut?.speedCurve || !bE.gain.setValueCurveAtTime) {
    envAD(bE.gain, t0, 0.42 * gs, 0.008, dur); envAD(wE.gain, t0, 0.18 * gs, 0.008, dur); envAD(tE.gain, t0, 0.12 * gs, 0.006, dur * 0.85);
  } else {
    const sc = lut.speedCurve, n = sc.length, bC = new Float32Array(n), wC = new Float32Array(n), tC = new Float32Array(n), fC = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const s = sc[i], u = i / (n - 1), tap = u < 0.08 ? u / 0.08 : (u > 0.88 ? (1 - u) / 0.12 : 1);
      const e = s <= 1e-4 ? 0.0001 : Math.max(0.0001, (0.28 + 0.72 * s) * tap * gs);
      bC[i] = Math.max(0.0001, 0.44 * e); wC[i] = Math.max(0.0001, 0.22 * e); tC[i] = Math.max(0.0001, 0.18 * e);
      fC[i] = Math.max(1200, Math.min(4400, (2100 + 1650 * s) * j.bp));
    }
    bE.gain.setValueCurveAtTime(bC, t0, dur); wE.gain.setValueCurveAtTime(wC, t0, dur); tE.gain.setValueCurveAtTime(tC, t0, dur);
    bF.frequency.setValueCurveAtTime?.(fC, t0, dur);
  }
  const endSec = t0 + dur + 0.025; src.start(t0, j.offset % 0.95); src.stop(endSec);
  return { endSec, gainNode: bE, stopNodes: [src], durSec: dur };
}

export function createWebAudioEngine(opts = {}) {
  const rig = opts.rigContext || defaultRigContext;
  const Ctor = opts.AudioContext !== undefined ? opts.AudioContext : (typeof globalThis !== 'undefined' ? (globalThis.AudioContext || globalThis.webkitAudioContext) : null);
  const nowMsFn = typeof opts.nowMs === 'function' ? opts.nowMs : () => Date.now();
  const setTm = opts.setTimeout || setTimeout, clrTm = opts.clearTimeout || clearTimeout;

  let ctx = null, graph = null, avail = false, unlocked = false, needsRes = false, epoch = 0, sTm = null, unsub = null;
  let th = nTh(opts.theme ?? rig.theme), rm = Boolean(opts.reducedMotion ?? rig.reducedMotion), pn = Boolean(opts.pureNewsprint ?? rig.pureNewsprint);
  let sfxEn = opts.sfxEnabled ?? AUDIO_DEFAULTS.sfxEnabled, sfxVol = cl01(opts.sfxVolume ?? AUDIO_DEFAULTS.sfxVolume);
  let musEn = opts.musicEnabled ?? AUDIO_DEFAULTS.musicEnabled, musVol = cl01(opts.musicVolume ?? AUDIO_DEFAULTS.musicVolume);
  let mSt = MS.S0_COVER_STILLNESS, preSt = MS.S1_OPENING_BREEZE, lastAud = -Infinity;

  const ring = new Array(TRACE_RING_SIZE), lanes = { graphite: [], note: [], eraser: [], protected: [] };
  let rHead = 0, rCnt = 0, rSeq = 0, lJit = -1;
  const rng = mulberry32((opts.seed ?? 0xC4121924) >>> 0);
  const jSl = [[0.92, 0.95, 0.89, 0.05], [1.07, 1.04, 1.08, 0.31], [0.96, 1.05, 0.95, 0.59], [1.09, 0.94, 1.04, 0.81]];

  const nextJit = () => { let i = (rng() * 4) | 0; if (i === lJit) i = (i + 1) & 3; lJit = i; const [bp, dec, gain, o] = jSl[i]; return { bp, dec, gain, offset: (o + ((rng() * 16) | 0) * 0.058) % 0.94 }; };
  const rec = (e) => {
    const r = { seq: ++rSeq, timeMs: e.timeMs ?? nowMsFn(), theme: th, musicState: mSt, reducedMotion: rm, limiterCeiling: LIMITER_CEILING, ...e };
    ring[rHead] = r; rHead = (rHead + 1) % TRACE_RING_SIZE; if (rCnt < TRACE_RING_SIZE) rCnt++; return r;
  };
  const audioTrace = () => { const out = [], st = rCnt < TRACE_RING_SIZE ? 0 : rHead; for (let i = 0; i < rCnt; i++) out.push(ring[(st + i) % TRACE_RING_SIZE]); return out; };
  const syncLv = (r = 0.02) => graph?.setLevels({ sfxEnabled: sfxEn, sfx: sfxEn ? sfxVol : 0, musicEnabled: musEn, music: musEn ? musVol : 0, ambienceEnabled: musEn, ambience: musEn ? musVol : 0 }, r);
  const applyStF = (s, ms = null) => { if (!graph) return; const p = S5_PROFILES[s]; graph.setStateFilter(p ? p.gain : 1, p ? p.lpfHz : 20000, ms ?? p?.rampMs ?? 150); };
  const isS5 = (s) => s in S5_PROFILES;
  const safeRes = () => { if (ctx && (ctx.state === 'suspended' || ctx.state === 'interrupted')) try { ctx.resume?.()?.catch?.(() => {}); } catch {} };
  const maybeAud = (aud) => { if (aud && (mSt === MS.S5a_PAUSED_MUFFLE || mSt === MS.S5c_SCRAPBOOK_REPRISE)) setMusicState(MS.S5b_AUDIO_AUDITION); };

  function ensureCtx() {
    if (ctx) return true;
    if (!Ctor) { avail = false; return false; }
    try {
      ctx = new Ctor();
      graph = buildAudioGraph(ctx, { sfxEnabled: sfxEn, sfx: sfxVol, musicEnabled: musEn, music: musVol, ambienceEnabled: musEn, ambience: musVol, theme: th }, { theme: th, seed: opts.seed });
      avail = true;
      ctx.addEventListener?.('statechange', () => {
        if (!ctx) return;
        if (ctx.state === 'interrupted' || ctx.state === 'suspended') needsRes = true;
        else if (ctx.state === 'running') { needsRes = false; unlocked = true; }
      });
      applyStF(mSt, 0); return true;
    } catch { ctx = graph = null; avail = false; return false; }
  }

  function unlock() {
    if (!ensureCtx()) return false;
    if (sTm) { clrTm(sTm); sTm = null; }
    epoch++; safeRes();
    rampParam(graph.masterGate.gain, 1, RESUME_RAMP_MS / 1000, ctx.currentTime || 0);
    unlocked = true; needsRes = ctx.state !== 'running'; return true;
  }
  function handleTabHide(imm = false) {
    const ep = ++epoch; if (sTm) { clrTm(sTm); sTm = null; }
    if (!ctx || !graph) return { epoch: ep, immediate: imm };
    const t = ctx.currentTime || 0;
    if (imm) { rampParam(graph.masterGate.gain, 0.0001, 0, t); try { ctx.suspend?.(); } catch {} needsRes = true; return { epoch: ep, immediate: true }; }
    rampParam(graph.masterGate.gain, 0.0001, SUSPEND_RAMP_MS / 1000, t);
    sTm = setTm(() => { sTm = null; if (ep === epoch && ctx?.state === 'running') { try { ctx.suspend?.(); } catch {} needsRes = true; } }, SUSPEND_RAMP_MS + 5);
    return { epoch: ep, immediate: false };
  }
  function handleTabReturn() {
    const ep = ++epoch; if (sTm) { clrTm(sTm); sTm = null; }
    if (!ctx || !graph) return { epoch: ep };
    safeRes(); rampParam(graph.masterGate.gain, 1, RESUME_RAMP_MS / 1000, ctx.currentTime || 0);
    needsRes = false; return { epoch: ep };
  }
  function attachLifecycleListeners(env = {}) {
    detachLifecycleListeners();
    const w = env.window || (typeof window !== 'undefined' ? window : null), d = env.document || (typeof document !== 'undefined' ? document : null);
    const cl = [], on = (el, ev, fn, cap) => { if (el?.addEventListener) { el.addEventListener(ev, fn, cap); cl.push(() => el.removeEventListener?.(ev, fn, cap)); } };
    on(w, 'pointerdown', unlock, { capture: true }); on(w, 'keydown', unlock, { capture: true });
    on(d, 'visibilitychange', () => (d.visibilityState === 'hidden' || d.hidden ? handleTabHide(false) : handleTabReturn()));
    on(w, 'blur', () => handleTabHide(false)); on(w, 'focus', handleTabReturn); on(w, 'pagehide', () => handleTabHide(true));
    unsub = () => { for (const f of cl) f(); unsub = null; };
    return { attached: cl.length > 0 };
  }
  const detachLifecycleListeners = () => { if (unsub) unsub(); };

  const stopV = (v, sec = 0.011) => {
    if (!v || !ctx) return;
    const t = ctx.currentTime || 0;
    if (v.gainNode?.gain) rampParam(v.gainNode.gain, 0.0001, sec, t);
    for (const n of v.stopNodes || []) try { n.stop?.(t + sec + 0.005); } catch {}
  };
  const regV = (ln, v) => {
    const t = ctx?.currentTime || 0, a = lanes[ln], cap = VOICE_CEILINGS[ln] || 2;
    for (let i = a.length - 1; i >= 0; i--) if (a[i].endSec <= t) a.splice(i, 1);
    while (a.length >= cap) stopV(a.shift(), 0.011);
    a.push(v);
  };
  const chokeVoice = (cell, kind = 'stroke', ms = 11) => {
    const a = lanes[kind === 'note' ? 'note' : (kind === 'eraser' ? 'eraser' : 'graphite')]; let n = 0;
    for (let i = a.length - 1; i >= 0; i--) if (cell == null || a[i].cell === cell) { stopV(a[i], Math.max(0.005, ms / 1000)); a.splice(i, 1); n++; }
    rec({ cueId: 'audio_choke', cell, kind, chokeMs: ms, choked: n }); return n;
  };

  function setMusicState(nx, { rampMs } = {}) {
    if (!(nx in MS)) return mSt;
    if (isS5(nx) && !isS5(mSt)) preSt = mSt;
    mSt = nx; applyStF(nx, rampMs ?? null); rec({ cueId: 'music_state', nextState: nx }); return mSt;
  }
  const enterPauseMuffle = () => setMusicState(MS.S5a_PAUSED_MUFFLE);
  const enterAudioAudition = () => setMusicState(MS.S5b_AUDIO_AUDITION);
  const enterScrapbookReprise = () => setMusicState(MS.S5c_SCRAPBOOK_REPRISE);
  const exitPauseOrDrawer = () => setMusicState(preSt || MS.S1_OPENING_BREEZE);

  const setMusicEnabled = (en, { audition = true } = {}) => { musEn = Boolean(en); maybeAud(audition); syncLv(0.04); rec({ cueId: 'pref_music_enabled', musicEnabled: musEn, musicState: mSt }); return { musicEnabled: musEn, musicState: mSt }; };
  const setMusicVolume = (v, { audition = true } = {}) => { musVol = cl01(v); maybeAud(audition); syncLv(0.03); rec({ cueId: 'pref_music_volume', musicVolume: musVol, musicState: mSt }); return { musicVolume: musVol, musicState: mSt }; };
  const setSfxEnabled = (en) => { sfxEn = Boolean(en); syncLv(0.02); rec({ cueId: 'pref_sfx_enabled', sfxEnabled: sfxEn }); return { sfxEnabled: sfxEn }; };
  const setSfxVolume = (v, { audition = true, nowMs } = {}) => {
    sfxVol = cl01(v); maybeAud(audition); syncLv(0.02);
    let auditionFired = false; const tMs = nowMs ?? nowMsFn();
    if (audition && sfxEn && sfxVol > 0 && (tMs - lastAud) >= SLIDER_AUDITION_THROTTLE_MS) {
      lastAud = tMs; playCue('sfx_inscribe_digit', { digit: 7, col: 4, shortAdsr: true, auditionTap: true, timeMs: tMs }); auditionFired = true;
    }
    return { sfxVolume: sfxVol, musicState: mSt, auditionFired };
  };
  const applyTheme = (nx, ms = THEME_CROSSFADE_MS) => { th = nTh(nx); graph?.setTheme(th, ms); rec({ cueId: 'apply_theme', theme: th, activeKey: ACTIVE_KEY_REGISTRY[th].name }); return ACTIVE_KEY_REGISTRY[th]; };
  const setReducedMotion = (v) => { rm = Boolean(v); rec({ cueId: 'set_reduced_motion', reducedMotion: rm }); return rm; };
  const setPureNewsprint = (v) => { pn = Boolean(v); return pn; };

  function updateGameContext({ phase, progress = 0, emptyCells = 81, conflicts = 0, relaxedMode = false, pureNewsprint: pIn, hintActive = false } = {}) {
    if (pIn !== undefined) pn = Boolean(pIn);
    if (phase === 'COVER_IDLE') return setMusicState(MS.S0_COVER_STILLNESS);
    if (phase?.startsWith('VICTORY_') || phase === 'SOLVED_SUMMARY') return setMusicState(MS.S4_EDITION_RESOLVED);
    if (phase === 'PAUSED_CURTAIN') return mSt === MS.S5b_AUDIO_AUDITION ? mSt : enterPauseMuffle();
    const dom = !relaxedMode && !pn && conflicts === 0 && (progress >= 0.78 || emptyCells <= 16);
    setMusicState(dom ? MS.S3_DOMINO_FLOW : (progress <= 0.25 ? MS.S1_OPENING_BREEZE : MS.S2_DEEP_FOCUS));
    if (hintActive && graph) graph.setStateFilter(dbG(-3), 1600, 140);
    return mSt;
  }

  function playCue(cueId, p = {}) {
    const col = p.col ?? 4, pan = computeColumnPan(col), isRm = Boolean(p.reducedMotion ?? p.shortAdsr ?? rm);
    if (!sfxEn || sfxVol <= 0) { rec({ cueId, col, pan, gain: 0, suppressed: true, reason: 'sfx_muted', reducedMotion: isRm }); return { played: false, suppressed: true, reason: 'sfx_muted' }; }
    let scheduled = false;
    if (graph && ctx?.state === 'running' && cueId === 'sfx_inscribe_digit') {
      regV('graphite', { cell: p.cell ?? -1, ...synthGraphite(graph, ctx.currentTime || 0, { ...p, reducedMotion: isRm, jitter: nextJit() }) });
      scheduled = true;
    }
    rec({ cueId, col, pan, gain: sfxVol, suppressed: false, scheduled, reducedMotion: isRm, auditionTap: Boolean(p.auditionTap) });
    return { played: true, scheduled, pan, reducedMotion: isRm };
  }

  const logTrace = (e = {}) => rec({ suppressedLive: true, ...e });
  const onSystemBarrier = (r, o = {}) => {
    if (r === 'visibilitychange' || r === 'blur') handleTabHide(false);
    else if (r === 'pagehide') handleTabHide(true);
    else if (r === 'pause' && mSt !== MS.S5b_AUDIO_AUDITION) enterPauseMuffle();
    else if (r === 'reducedMotionChange' && 'reducedMotion' in o) setReducedMotion(o.reducedMotion);
    else if (r === 'applyTheme' && o.theme) applyTheme(o.theme);
    rec({ cueId: 'system_barrier', reason: r });
  };
  const getState = () => ({
    audioAvailable: avail, unlocked, needsResume: needsRes, contextState: ctx ? ctx.state : 'uninitialized',
    sampleRate: ctx ? ctx.sampleRate : null, suspendEpoch: epoch, theme: th, activeKey: ACTIVE_KEY_REGISTRY[th],
    musicState: mSt, prePauseState: preSt, sfxEnabled: sfxEn, sfxVolume: sfxVol, musicEnabled: musEn, musicVolume: musVol,
    reducedMotion: rm, pureNewsprint: pn, limiterCeiling: LIMITER_CEILING, limiterKnee: LIMITER_KNEE,
    activeVoices: { graphite: lanes.graphite.length, note: lanes.note.length, eraser: lanes.eraser.length, protected: lanes.protected.length },
  });
  const dispose = () => {
    detachLifecycleListeners(); if (sTm) { clrTm(sTm); sTm = null; }
    for (const k of Object.keys(lanes)) while (lanes[k].length) stopV(lanes[k].pop(), 0.005);
    try { ctx?.close?.(); } catch {}
    ctx = graph = null; avail = false;
  };

  return {
    unlock, attachLifecycleListeners, detachLifecycleListeners, handleTabHide, handleTabReturn,
    applyTheme, setReducedMotion, setPureNewsprint, setSfxEnabled, setSfxVolume, setMusicEnabled, setMusicVolume,
    setMusicState, enterPauseMuffle, enterAudioAudition, enterScrapbookReprise, exitPauseOrDrawer,
    updateGameContext, playCue, chokeVoice, logTrace, audioTrace, onSystemBarrier, getState, getGraph: () => graph, dispose,
  };
}
