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
export const MUSIC_TRACK_IDS = F(['veranda_day', 'study_night', 'crux_focus', 'victory_suite']);
export const AMBIENCE_IDS = F(['veranda_breeze', 'lamp_hum', 'sfx_foley_reel']);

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
const mkO = (c, ty, f, dst, t0, end, det = 0) => {
  const o = c.createOscillator(); o.type = ty; o.frequency.value = f;
  if (det && o.detune) o.detune.value = det;
  o.connect(dst); o.start(t0); o.stop(end); return o;
};
const mkN = (g, dst, t0, end, off = 0) => {
  const n = g.ctx.createBufferSource(); n.buffer = g.ragBuffer; n.loop = true;
  n.connect(dst); n.start(t0, ((off % 0.94) + 0.94) % 0.94); n.stop(end); return n;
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

// 4 Zero-Percussion Diegetic Chamber Voices (WF-4 Section 4A: Piano, Guitar, Upright Bass, Mineral Bell)
function voicePiano(g, t0, midi, dur, vel, pan, th) {
  const c = g.ctx, f = midiToHz(midi), lp = mkF(c, 'lowpass', th === 'night_lamp' ? 1650 : 2400, 0.7, 0, mkP(c, pan, g.musicBus));
  lp.frequency.setValueAtTime(th === 'night_lamp' ? 1650 : 2400, t0);
  lp.frequency.exponentialRampToValueAtTime(th === 'night_lamp' ? 380 : 520, t0 + Math.max(0.18, dur));
  const env = mkG(c, 0.0001, lp), end = t0 + dur + 0.28; envAD(env.gain, t0, vel, 0.008, dur + 0.22);
  mkO(c, 'triangle', f, mkG(c, 0.55, env), t0, end, -3.5);
  mkO(c, 'triangle', f, mkG(c, 0.55, env), t0, end, 3.5);
  mkO(c, 'sine', f * 2, mkG(c, 0.316, env), t0, end);
  const nE = mkG(c, 0.0001, mkF(c, 'bandpass', 1400, 1.2, 0, lp));
  envAD(nE.gain, t0, vel * 0.24, 0.002, 0.014); mkN(g, nE, t0, t0 + 0.025, (midi % 13) * 0.06);
}
function voiceGuitar(g, t0, midi, dur, vel, pan) {
  const c = g.ctx, f = midiToHz(midi), body = mkF(c, 'peaking', 195, 2, 3.5, mkP(c, pan, g.musicBus));
  const env = mkG(c, 0.0001, body), end = t0 + dur + 0.22; envAD(env.gain, t0, vel, 0.004, dur + 0.16);
  mkO(c, 'triangle', f, env, t0, end); mkO(c, 'sine', f * 3, mkG(c, 0.20, env), t0, end);
  const nE = mkG(c, 0.0001, mkF(c, 'bandpass', 2200, 1.4, 0, body));
  envAD(nE.gain, t0, vel * 0.20, 0.002, 0.022); mkN(g, nE, t0, t0 + 0.032, (midi % 11) * 0.07);
}
function voiceBass(g, t0, midi, dur, vel) {
  const c = g.ctx, f = midiToHz(midi), lp = mkF(c, 'lowpass', 320, 0.8, 0, g.musicBus);
  const env = mkG(c, 0.0001, lp), end = t0 + dur + 0.18; envAD(env.gain, t0, vel, 0.01, dur + 0.12);
  mkO(c, 'sine', f, mkG(c, 0.74, env), t0, end); mkO(c, 'triangle', f, mkG(c, 0.34, env), t0, end);
  const tE = mkG(c, 0.0001, lp); envAD(tE.gain, t0, vel * 0.26, 0.003, 0.032);
  const th = mkO(c, 'sine', 140, tE, t0, t0 + 0.04); th.frequency.setValueAtTime(140, t0); th.frequency.exponentialRampToValueAtTime(75, t0 + 0.03);
}
function voiceBell(g, t0, midi, dur, vel, pan, dst) {
  const c = g.ctx, f = midiToHz(midi), env = mkG(c, 0.0001, mkP(c, pan, dst || g.musicBus)), end = t0 + dur + 0.06;
  envAD(env.gain, t0, vel, 0.018, dur);
  mkO(c, 'sine', f, env, t0, end); mkO(c, 'sine', f * 3, mkG(c, 0.126, env), t0, end);
}

// 16 Markov parlor cells across A1-A4, B1-B6, C1-C4, D1-D2 ([chordDeg, bassSteps, melodyPairs, nextPool]).
const MARKOV_CELLS = F([
  [0, [0, 4], [[0, 4], [3, 2], [5, 0]], [1, 2, 4, 5]],
  [5, [0, 4], [[0, 5], [2, 4], [6, 2]], [2, 3, 5, 6]],
  [3, [0, 4], [[0, 3], [3, 5], [6, 4]], [0, 3, 4, 7]],
  [4, [0, 4], [[1, 6], [4, 4], [6, 2]], [0, 1, 5, 8]],
  [0, [0, 4], [[0, 2], [4, 4], [6, 5]], [5, 6, 7, 9]],
  [1, [0, 4], [[0, 3], [2, 1], [5, 4]], [4, 6, 8, 9]],
  [4, [0, 4], [[1, 4], [3, 2], [6, 1]], [4, 7, 8, 5]],
  [5, [0, 4], [[0, 5], [3, 4], [5, 2]], [4, 5, 9, 10]],
  [2, [0, 4], [[0, 4], [2, 6], [5, 4]], [5, 6, 9, 11]],
  [3, [0, 4], [[0, 5], [4, 3], [6, 2]], [4, 6, 7, 14]],
  [0, [0, 2, 4, 6], [[0, 4], [2, 5], [4, 7], [6, 6]], [11, 12, 13, 4]],
  [3, [0, 2, 4, 6], [[0, 5], [3, 4], [5, 3], [7, 2]], [10, 12, 13, 5]],
  [4, [0, 2, 4, 6], [[0, 6], [2, 4], [4, 2], [6, 4]], [10, 11, 13, 6]],
  [5, [0, 2, 4, 6], [[0, 7], [2, 5], [5, 4], [7, 2]], [10, 11, 12, 7]],
  [0, [0, 4], [[0, 2], [2, 4], [4, 6], [6, 4]], [15, 0, 4, 9]],
  [3, [0, 4], [[0, 5], [3, 3], [5, 2], [7, 0]], [14, 1, 5, 7]],
]);

const TRACK_CFG = F({
  veranda_day:   F({ theme: 'daylight',   bpm: 68, pool: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],     mode: 'major',  piano: 0.56, guitar: 0.54, bass: 0.68, bell: 0,    tag: false }),
  study_night:   F({ theme: 'night_lamp', bpm: 64, pool: [4, 5, 6, 7, 8, 9, 14, 15],          mode: 'dorian', piano: 0.62, guitar: 0.40, bass: 0.64, bell: 0,    tag: false }),
  crux_focus:    F({ theme: 'daylight',   bpm: 72, pool: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13],  mode: 'major',  piano: 0.56, guitar: 0.52, bass: 0.70, bell: 0.36, tag: false }),
  victory_suite: F({ theme: 'daylight',   bpm: 64, pool: [14, 15, 0, 1, 2, 4, 5, 7, 9],       mode: 'major',  piano: 0.64, guitar: 0.36, bass: 0.62, bell: 0.40, tag: true  }),
});

function pickMarkovCell(cfg, p1, p2, rng) {
  const lc = p1 >= 0 ? MARKOV_CELLS[p1] : null;
  const c = (lc ? lc[3].filter((i) => cfg.pool.includes(i)) : cfg.pool).filter((i) => i !== p1 && i !== p2);
  const pl = c.length ? c : cfg.pool.filter((i) => i !== p1);
  return pl[(rng() * pl.length) | 0];
}

function scheduleBar(g, cfg, th, ci, t, capSec, bar, rng, pitches, sigs, visit = 0) {
  const key = ACTIVE_KEY_REGISTRY[th], beat = 60 / cfg.bpm, step = beat / 2;
  const [chDeg, bSt, mel] = MARKOV_CELLS[ci];
  const shift = visit === 0 ? 0 : (visit % 2 === 1 ? 1 : -1) * (1 + ((visit >> 1) % 2));
  const octS = (visit >= 2 && (bar % 3 === 1)) ? 1 : 0;
  const rb = key.bassRootMidi + key.major[((chDeg % 7) + 7) % 7], sig = [ci];
  let notes = 0;
  for (let i = 0; i < bSt.length; i++) {
    const bt = t + bSt[i] * step; if (bt >= capSec) break;
    const bm = i % 2 ? rb + 7 : rb;
    voiceBass(g, bt, bm, beat * 0.95, cfg.bass * (i === 0 ? 1 : 0.84));
    pitches?.add(bm); notes++;
  }
  const chM = [0, 2, 4].map((o) => resolveScaleMidi(th, chDeg + o, 0, cfg.mode));
  for (const cs of [0, 4]) {
    const ct = t + cs * step; if (ct >= capSec) break;
    for (let k = 0; k < 3; k++) {
      const nt = Math.max(0.01, ct + (rng() * 0.024 - 0.012) + k * 0.014);
      if (cfg.guitar > 0 && cs === 4) voiceGuitar(g, nt, chM[k], beat * 1.15, cfg.guitar * 0.56, -0.22 + k * 0.22);
      else voicePiano(g, nt, chM[k], beat * 1.45, cfg.piano * 0.58, -0.2 + k * 0.2, th);
      pitches?.add(chM[k]); notes++;
    }
  }
  for (let i = 0; i < mel.length; i++) {
    const [rawSt, dg] = mel[i];
    const st = (visit > 0 && i === 1) ? Math.min(7, rawSt + (visit % 2 === 1 ? 1 : -1)) : rawSt;
    const nt = Math.max(0.01, t + st * step + (rng() * 0.032 - 0.016));
    if (nt >= capSec) break;
    const ed = dg + (i === mel.length - 1 ? shift : (visit >= 2 && i === 0 ? 1 : 0));
    const m = resolveScaleMidi(th, ed, octS, cfg.mode);
    if (cfg.guitar > 0 && (bar + i) % 2 === 0) voiceGuitar(g, nt, m, beat, cfg.guitar * (0.86 + rng() * 0.14), -0.18 + (i % 3) * 0.18);
    else voicePiano(g, nt, m, beat * 1.2, cfg.piano * (0.86 + rng() * 0.14), -0.15 + (i % 3) * 0.15, th);
    pitches?.add(m); notes++; sig.push(`${st}:${ed}:${octS}`);
  }
  if (visit > 0 && t + 7 * step < capSec) {
    const pm = resolveScaleMidi(th, chDeg + (visit % 5), octS, cfg.mode);
    voicePiano(g, t + 7 * step, pm, beat * 0.75, cfg.piano * 0.62, 0.12, th);
    pitches?.add(pm); notes++; sig.push(`p${visit}:${chDeg + (visit % 5)}`);
  }
  if (cfg.bell > 0 && bar > 0 && bar % 8 === 4 && t + beat < capSec - 0.4) {
    const bm = resolveScaleMidi(th, chDeg + 4, 1, cfg.mode);
    voiceBell(g, t + beat, bm, 1.9, cfg.bell, 0.22); pitches?.add(bm); notes++; sig.push('B');
  }
  sigs?.add(sig.join(','));
  return { barDur: beat * 4, notes };
}

export function scheduleMusicPiece(g, trackName, seconds, seed = 0x1924A1) {
  const cfg = TRACK_CFG[trackName] || TRACK_CFG.veranda_day, th = cfg.theme, key = ACTIVE_KEY_REGISTRY[th];
  const rng = mulberry32(seed >>> 0), sigs = new Set(), pitches = new Set(), seen = new Uint8Array(16);
  let t = 0.05, bar = 0, p1 = -1, p2 = -1, notes = 0;
  if (cfg.tag) {
    for (const [d, o, off] of [[0, 0, 0], [2, 0, 0.06], [4, 0, 0.12], [6, 0, 0.2], [1, 1, 0.28]]) {
      const m = resolveScaleMidi(th, d, o, 'major');
      voicePiano(g, t + off, m, 3.2, cfg.piano * 0.85, -0.18 + off, th); pitches.add(m); notes++;
    }
    const bm = resolveScaleMidi(th, 4, 1, 'major');
    voiceBell(g, t + 0.15, bm, 2.8, cfg.bell, 0.15); voiceBass(g, t, key.bassRootMidi, 3.4, cfg.bass);
    pitches.add(bm); pitches.add(key.bassRootMidi); notes += 2; sigs.add('S4_MAJ9_TAG'); t += 3.6; bar++;
  }
  while (t < seconds - 0.1) {
    const ci = pickMarkovCell(cfg, p1, p2, rng); p2 = p1; p1 = ci;
    const v = seen[ci]++;
    const r = scheduleBar(g, cfg, th, ci, t, seconds - 0.08, bar++, rng, pitches, sigs, v);
    notes += r.notes; t += r.barDur;
  }
  return { formBars: bar, distinctBars: sigs.size, pitches: pitches.size, notes, track: trackName, theme: th };
}

function scheduleAmbienceBed(g, name, seconds) {
  const c = g.ctx, end = Math.max(0.5, seconds);
  if (name === 'lamp_hum') {
    mkN(g, mkF(c, 'lowpass', 480, 0.7, 0, mkG(c, 0.14, g.ambienceBus)), 0, end, 0);
    mkO(c, 'sine', 120, mkG(c, 0.065, g.ambienceBus), 0, end);
    return { bed: name, targetDbfs: -38 };
  }
  const gn = mkG(c, 0.16, g.ambienceBus);
  mkN(g, mkF(c, 'bandpass', 520, 0.65, 0, gn), 0, end, 0);
  mkO(c, 'sine', 0.14, mkG(c, 0.05, gn.gain), 0, end);
  return { bed: name, targetDbfs: -38 };
}

function bytesToBase64(bytes) {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function encodeWavBase64(L, R, sampleRate) {
  const n = L.length, bytes = new Uint8Array(44 + n * 4), v = new DataView(bytes.buffer);
  const wStr = (at, s) => { for (let i = 0; i < s.length; i++) bytes[at + i] = s.charCodeAt(i); };
  wStr(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); wStr(8, 'WAVEfmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 4, true);
  v.setUint16(32, 4, true); v.setUint16(34, 16, true); wStr(36, 'data'); v.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) {
    v.setInt16(44 + i * 4, Math.round(Math.max(-1, Math.min(1, L[i])) * 32767), true);
    v.setInt16(46 + i * 4, Math.round(Math.max(-1, Math.min(1, R[i])) * 32767), true);
  }
  return bytesToBase64(bytes);
}

export function analyzeAudioBuffer(L, R, sampleRate, seconds, { wantWav = false, built = null, name = '', levels = null } = {}) {
  const n = L.length;
  let peak = 0, mid = 0, side = 0, run = 0, longest = 0, clipped = 0;
  const secs = [];
  for (let s = 0; s * sampleRate < n; s++) {
    const end = Math.min(n, (s + 1) * sampleRate); let e = 0;
    for (let i = s * sampleRate; i < end; i++) {
      const li = L[i], ri = R[i], a = 0.5 * (li + ri), d = 0.5 * (li - ri), p = Math.max(Math.abs(li), Math.abs(ri));
      if (p > peak) peak = p;
      if (p >= 1.0) clipped++;
      e += a * a; side += d * d;
    }
    mid += e; const r = Math.sqrt(e / Math.max(1, end - s * sampleRate)); secs.push(+r.toFixed(5));
    if (r < 0.001) { run++; if (run > longest) longest = run; } else run = 0;
  }
  const rms = Math.sqrt(mid / Math.max(1, n)), db = (x) => +(20 * Math.log10(Math.max(x, 1e-9))).toFixed(1);
  return {
    name, seconds, sampleRate, levels,
    peak: +peak.toFixed(4), rms: +rms.toFixed(4), peakDb: db(peak), rmsDb: db(rms),
    clippedSamples: clipped, longestSilence: longest,
    stereo: +(Math.sqrt(side / Math.max(1, n)) / (rms || 1)).toFixed(3),
    secs, built, wav: wantWav ? encodeWavBase64(L, R, sampleRate) : null,
  };
}

export function resolveRenderLevels(opts, fvOverride) {
  const fv = fvOverride !== undefined ? fvOverride : ((typeof globalThis !== 'undefined' && (globalThis.window?.__FV || globalThis.__FV)) || null);
  const oLv = opts?.levels || opts || {};
  const hasO = Boolean(opts && ('levels' in opts || 'sfx' in opts || 'music' in opts || 'ambience' in opts || 'sfxEnabled' in opts || 'musicEnabled' in opts));
  if (!fv && !hasO) {
    // W6-P-N01: Ignore saved user mute / musicEnabled:false when opts & window.__FV are omitted.
    return {
      sfx: AUDIO_DEFAULTS.sfxVolume, music: AUDIO_DEFAULTS.musicVolume, ambience: AUDIO_DEFAULTS.musicVolume,
      sfxEnabled: true, musicEnabled: true, ambienceEnabled: true, nominal: true,
    };
  }
  const m = { ...(fv || {}), ...oLv };
  const sfx = cl01(m.sfx ?? AUDIO_DEFAULTS.sfxVolume), music = cl01(m.music ?? AUDIO_DEFAULTS.musicVolume);
  return {
    sfx, music, ambience: cl01(m.ambience ?? music),
    sfxEnabled: m.sfxEnabled !== false, musicEnabled: m.musicEnabled !== false, ambienceEnabled: m.ambienceEnabled !== false,
    nominal: false,
  };
}

export function createWebAudioEngine(opts = {}) {
  const rig = opts.rigContext || defaultRigContext;
  const Ctor = opts.AudioContext !== undefined ? opts.AudioContext : (typeof globalThis !== 'undefined' ? (globalThis.AudioContext || globalThis.webkitAudioContext) : null);
  const nowMsFn = typeof opts.nowMs === 'function' ? opts.nowMs : () => Date.now();
  const setTm = opts.setTimeout || setTimeout, clrTm = opts.clearTimeout || clearTimeout;

  let ctx = null, graph = null, avail = false, unlocked = false, needsRes = false, epoch = 0, sTm = null, mTm = null, unsub = null;
  let th = nTh(opts.theme ?? rig.theme), rm = Boolean(opts.reducedMotion ?? rig.reducedMotion), pn = Boolean(opts.pureNewsprint ?? rig.pureNewsprint);
  let sfxEn = opts.sfxEnabled ?? AUDIO_DEFAULTS.sfxEnabled, sfxVol = cl01(opts.sfxVolume ?? AUDIO_DEFAULTS.sfxVolume);
  let musEn = opts.musicEnabled ?? AUDIO_DEFAULTS.musicEnabled, musVol = cl01(opts.musicVolume ?? AUDIO_DEFAULTS.musicVolume);
  let mSt = MS.S0_COVER_STILLNESS, preSt = MS.S1_OPENING_BREEZE, lastAud = -Infinity, mNextT = 0, mBar = 0, mP1 = -1, mP2 = -1, mPauseAt = 0;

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
  const syncLv = (r = 0.02) => {
    graph?.setLevels({ sfxEnabled: sfxEn, sfx: sfxEn ? sfxVol : 0, musicEnabled: musEn, music: musEn ? musVol : 0, ambienceEnabled: musEn, ambience: musEn ? musVol : 0 }, r);
    if (musEn && ctx?.state === 'running') startMusicTick(); else stopMusicTick();
  };
  const stopMusicTick = () => { if (mTm) { clrTm(mTm); mTm = null; } };
  function tickMusic() {
    mTm = null;
    if (!musEn || !ctx || !graph || ctx.state !== 'running') return;
    if (mSt === MS.S5a_PAUSED_MUFFLE && mPauseAt > 0 && (nowMsFn() - mPauseAt) >= 30000) return;
    const tNow = ctx.currentTime || 0;
    if (mNextT < tNow - 0.05) mNextT = tNow + 0.03;
    const tk = mSt === MS.S3_DOMINO_FLOW ? 'crux_focus' : (mSt === MS.S4_EDITION_RESOLVED || mSt === MS.S5c_SCRAPBOOK_REPRISE ? 'victory_suite' : (th === 'night_lamp' ? 'study_night' : 'veranda_day'));
    const cfg = TRACK_CFG[tk];
    if (mNextT < tNow + 0.12) {
      const ci = pickMarkovCell(cfg, mP1, mP2, rng); mP2 = mP1; mP1 = ci;
      mNextT += scheduleBar(graph, cfg, th, ci, mNextT, mNextT + 10, mBar++, rng).barDur;
    }
    mTm = setTm(tickMusic, 50);
  }
  const startMusicTick = () => { if (!mTm && musEn && ctx?.state === 'running') mTm = setTm(tickMusic, 50); };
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
    unlocked = true; needsRes = ctx.state !== 'running'; startMusicTick(); return true;
  }
  function handleTabHide(imm = false) {
    const ep = ++epoch; stopMusicTick(); if (sTm) { clrTm(sTm); sTm = null; }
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
    needsRes = false; startMusicTick(); return { epoch: ep };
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
    mSt = nx; mPauseAt = nx === MS.S5a_PAUSED_MUFFLE ? nowMsFn() : 0; applyStF(nx, rampMs ?? null);
    if (nx !== MS.S5a_PAUSED_MUFFLE) startMusicTick();
    rec({ cueId: 'music_state', nextState: nx }); return mSt;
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
    detachLifecycleListeners(); stopMusicTick(); if (sTm) { clrTm(sTm); sTm = null; }
    for (const k of Object.keys(lanes)) while (lanes[k].length) stopV(lanes[k].pop(), 0.005);
    try { ctx?.close?.(); } catch {}
    ctx = graph = null; avail = false;
  };

  function audioList() {
    return {
      music: [...MUSIC_TRACK_IDS],
      ambience: [...AMBIENCE_IDS],
      sfx: ['sfx_inscribe_digit'],
    };
  }

  async function audioRender(name, seconds = 2, wantWav = false, renderOpts = undefined) {
    const OC = renderOpts?.OfflineAudioContext || opts.OfflineAudioContext
      || (typeof globalThis !== 'undefined' ? (globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext) : null);
    if (!OC) throw new Error('OfflineAudioContext unavailable');
    const sr = Math.max(8000, Math.round(renderOpts?.rate || 44100));
    const dur = Math.max(0.25, Number(seconds) || (MUSIC_TRACK_IDS.includes(name) ? 64 : (AMBIENCE_IDS.includes(name) ? 30 : 1.5)));
    const lv = resolveRenderLevels(renderOpts);
    const renderTheme = nTh(renderOpts?.theme || (name === 'study_night' || name === 'lamp_hum' ? 'night_lamp' : th));
    const oc = new OC(2, Math.ceil(sr * dur), sr);
    const g = buildAudioGraph(oc, { ...lv, theme: renderTheme }, { theme: renderTheme, seed: renderOpts?.seed ?? 0x1924A1 });

    let built = null;
    if (MUSIC_TRACK_IDS.includes(name)) {
      built = scheduleMusicPiece(g, name, dur, renderOpts?.seed ?? 0x1924A1);
    } else if (name === 'sfx_foley_reel') {
      const digits = [1, 4, 5, 8, 2, 3, 6, 7, 9];
      let k = 0;
      for (let t = 0.15; t < dur - 0.3; t += 1.08, k++) {
        synthGraphite(g, t, { digit: digits[k % digits.length], col: k % 9, reducedMotion: Boolean(renderOpts?.reducedMotion) });
      }
      built = { reel: true, cuesScheduled: k, spacingSec: 1.08 };
    } else if (AMBIENCE_IDS.includes(name)) {
      built = scheduleAmbienceBed(g, name, dur);
    } else {
      synthGraphite(g, 0.05, { digit: renderOpts?.digit ?? 4, col: renderOpts?.col ?? 4, reducedMotion: Boolean(renderOpts?.reducedMotion) });
      built = { cue: name };
    }

    const buf = await oc.startRendering();
    const L = buf.getChannelData(0), R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L;
    return analyzeAudioBuffer(L, R, sr, dur, { wantWav: Boolean(wantWav), built, name, levels: { sfx: lv.sfx, music: lv.music } });
  }

  return {
    unlock, attachLifecycleListeners, detachLifecycleListeners, handleTabHide, handleTabReturn,
    applyTheme, setReducedMotion, setPureNewsprint, setSfxEnabled, setSfxVolume, setMusicEnabled, setMusicVolume,
    setMusicState, enterPauseMuffle, enterAudioAudition, enterScrapbookReprise, exitPauseOrDrawer,
    updateGameContext, playCue, chokeVoice, logTrace, audioTrace, audioList, audioRender,
    onSystemBarrier, getState, getGraph: () => graph, dispose,
  };
}
