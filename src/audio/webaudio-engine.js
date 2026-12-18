// Layer 4: Procedural WebAudio DSP Engine.

import { GAME_LIMITS, DEFAULT_PREFS } from '../core/config.js';
import { mulberry32 as m32 } from '../core/prng.js';
import { rigContext as defRig } from '../core/rig-context.js';
import { DIGIT_DURATIONS_MS as DD, NOTE_DURATIONS_MS as ND, getAudioStrokeLut as gLut } from '../render/glyph-rigs.js';

const O = Object, F = O.freeze, M = Math, mx = M.max, mn = M.min, ab = M.abs, G = globalThis, DL = 'daylight', NL = 'night_lamp';
const cl01 = (v) => mn(1, mx(0, Number.isFinite(+v) ? +v : 0)), dbG = (d) => M.pow(10, d / 20), nTh = (t) => (t === NL ? NL : DL);
const ct = (c) => c?.currentTime || 0, sv = (p, v, t) => p?.setValueAtTime?.(v, t), lr = (p, v, t) => p?.linearRampToValueAtTime?.(v, t), er = (p, v, t) => p?.exponentialRampToValueAtTime?.(v, t);
const FT = { l: 'lowpass', h: 'highpass', b: 'bandpass', p: 'peaking' }, tryC = (f) => { try { f(); } catch {} };
const { sfxEnabled: dSE, sfxVolume: dSV, musicEnabled: dME, musicVolume: dMV } = DEFAULT_PREFS;

export const LIMITER_KNEE = GAME_LIMITS.audioLimiterLinearKnee;
export const LIMITER_CEILING = GAME_LIMITS.audioLimiterCeiling;
export const LIMITER_HEADROOM = +(LIMITER_CEILING - LIMITER_KNEE).toFixed(6);
export const LIMITER_K = 4;
export const LIMITER_PRESCALE = .25;
export const LIMITER_CURVE_POINTS = 4096;
export const LIMITER_OVERSAMPLE = '2x';
export const LIMITER_WORST_GIBBS_FACTOR = 1.0895;
const BT = F({ sfx: .62, ui: .45, music: .3, ambience: .3, roomReturn: .2 });
export { BT as BUS_TRIMS };
export const AUDIO_DEFAULTS = F({ sfxEnabled: dSE, sfxVolume: dSV, musicEnabled: dME, musicVolume: dMV });
const mkRm = (t, lpfHz, wet) => F({ tapsMs: F(t), hpfHz: 240, lpfHz, wet });
export const ROOM_PROFILES = F({ [DL]: mkRm([6.8, 14, 23, 34], 3600, .14), [NL]: mkRm([5.2, 11, 19, 29], 2400, .2) });
const MAJ = F([0, 2, 4, 5, 7, 9, 11]), AEOL = F([0, 2, 3, 5, 7, 8, 10]);
const mkKey = (id, name, rootMidi, bassRootMidi, bpmBase, musicLpHz) => F({ id, name, rootMidi, bassRootMidi, major: MAJ, aeolian: AEOL, bpmBase, musicLpHz });
const AK = F({ [DL]: mkKey(DL, 'D Major / B Aeolian', 62, 38, 68, 4200), [NL]: mkKey(NL, 'G Major / E Aeolian', 67, 43, 66, 2600) });
export { AK as ACTIVE_KEY_REGISTRY };
const [S0, S1, S2, S3, S4, S5a, S5b, S5c] = 'S0_COVER_STILLNESS S1_OPENING_BREEZE S2_DEEP_FOCUS S3_DOMINO_FLOW S4_EDITION_RESOLVED S5a_PAUSED_MUFFLE S5b_AUDIO_AUDITION S5c_SCRAPBOOK_REPRISE'.split(' ');
export const AUDIO_MUSIC_STATES = F(O.fromEntries([S0, S1, S2, S3, S4, S5a, S5b, S5c].map((k) => [k, k])));
const mkS5 = (db, lpfHz, rampMs) => F({ db, gain: +dbG(db).toFixed(6), lpfHz, rampMs });
const S5 = F({ [S5a]: mkS5(-10, 900, 250), [S5b]: mkS5(0, 20000, 150), [S5c]: mkS5(-6, 3200, 220) });
export { S5 as S5_PROFILES };
export const VOICE_CEILINGS = F({ music: 4, sfxTotal: 6, graphite: 2, note: 2, eraser: 1, ui: 2, protected: 2, engineTotal: 10 });
export const SLIDER_AUDITION_THROTTLE_MS = 180;
export const VEIN_HUM_COOLDOWN_MS = 180;
export const SELECT_MIN_INTERVAL_MS = 35;
export const KEYCAP_MIN_INTERVAL_MS = 35;
export const PENDING_CUE_MAX = 2;
export const PENDING_CUE_TTL_MS = 120;
export const TRACE_RING_SIZE = 64;
export const SUSPEND_RAMP_MS = 30;
export const RESUME_RAMP_MS = 40;
export const THEME_CROSSFADE_MS = 250;
const MT = F(['veranda_day', 'study_night', 'crux_focus', 'victory_suite']), AM = F(['veranda_breeze', 'lamp_hum', 'sfx_foley_reel']);
export { MT as MUSIC_TRACK_IDS };
export { AM as AMBIENCE_IDS };
const SX = F('inscribe_digit pencil_note_add pencil_note_remove eraser_rub eraser_bulk_rub given_refusal conflict_duplicate conflict_vein_arc proofread_clean proofread_error undo_redo cell_select vein_focus_hum digit_retire house_complete vein_complete hint_nudge hint_explain paper_fold ui_keycap pencil_toggle lamp_pullchain stamp_victory clipping_shear'.split(' ').map((s) => `sfx_${s}`));
export { SX as CANONICAL_SFX_IDS };
const MX = F(['mix:victory_cascade', 'mix:rapid_notes_music']);
export { MX as STRESS_MIX_IDS };
const LANE_OF = {
  inscribe_digit: 'graphite', pencil_note_add: 'note', pencil_note_remove: 'note',
  eraser_rub: 'eraser', eraser_bulk_rub: 'eraser',
  cell_select: 'ui', ui_keycap: 'ui', pencil_toggle: 'ui', undo_redo: 'ui', paper_fold: 'ui', lamp_pullchain: 'ui',
};
const EVICT_ORDER = ['ui', 'note', 'graphite', 'eraser'];

const hz = (m) => 440 * M.pow(2, (m - 69) / 12);
export const midiToHz = hz;
const rsm = (th, d, o = 0, md = 'major') => { const k = AK[nTh(th)], ae = md === 'aeolian'; return (ae ? k.rootMidi - 3 : k.rootMidi) + (ae ? k.aeolian : k.major)[((d % 7) + 7) % 7] + (M.floor(d / 7) + o) * 12; };
export const resolveScaleMidi = rsm;
const cPan = (c) => +(((mn(8, mx(0, Number.isFinite(+c) ? +c : 4)) - 4) / 4) * .28).toFixed(4);
export const computeColumnPan = cPan;
export const evalLimiterTransfer = (x) => { const a = ab(x); return a <= LIMITER_KNEE ? x : M.sign(x) * (LIMITER_KNEE + LIMITER_HEADROOM * M.tanh((a - LIMITER_KNEE) / LIMITER_HEADROOM)); };
export const buildLimiterCurve = (pts = 4096) => { const n = mx(4, pts | 0), o = new Float32Array(n), d = n - 1; for (let i = 0; i < n; i++) o[i] = evalLimiterTransfer(4 * ((2 * i) / d - 1)); return o; };
export const createRagGrainBuffer = (ctx, seed = 0x5A3D1924) => {
  const sr = mx(8000, M.round(ctx.sampleRate || 44100)), b = ctx.createBuffer(1, sr, sr), ch = b.getChannelData(0), r = m32(seed >>> 0);
  for (let i = 0, lp = 0; i < sr; i++) { lp = .22 * lp + .78 * (r() * 2 - 1); ch[i] = mx(-1, mn(1, lp * 1.15)); }
  return b;
};
const rp = (p, v, dur, t0) => {
  if (!p) return;
  const t = mx(0, +t0 || 0), d = mx(0, +dur || 0);
  p.cancelScheduledValues?.(t); sv(p, Number.isFinite(p.value) ? p.value : v, t);
  d <= 0 || !p.linearRampToValueAtTime ? (p.setValueAtTime ? sv(p, v, t) : (p.value = v)) : lr(p, v, t + d);
};
export { rp as rampParam };

const mkG = (c, v, d) => { const g = c.createGain(); g.gain.value = v; d && g.connect(d); return g; };
const mkF = (c, ty, f, q, gd, d) => { const n = c.createBiquadFilter(); n.type = FT[ty] || ty; n.frequency.value = f; q != null && n.Q && (n.Q.value = q); gd != null && n.gain && (n.gain.value = gd); d && n.connect(d); return n; };
const mkP = (c, pn, d) => { if (!c.createStereoPanner || ab(pn) < 1e-4) return d; const p = c.createStereoPanner(); p.pan.value = mx(-1, mn(1, pn)); p.connect(d); return p; };
const chF = (c, d, sp) => sp.reduce((x, s) => mkF(c, s[0], s[1], s[2], s[3], x), d);
const env = (p, t, pk, a, d) => { sv(p, 1e-4, t); lr(p, mx(2e-4, pk), t + a); er(p, 1e-4, t + mx(a + .005, d)); };
const vEnv = (c, dst, t, pk, a, d) => { const e = mkG(c, 1e-4, dst); env(e.gain, t, pk, a, d); return e; };
const swp = (p, a, b, t, d) => { if (b && b !== a) { sv(p, a, t); er(p, b, t + d); } };
const mkO = (c, ty, f, d, t, e, dt = 0) => { const o = c.createOscillator(); o.type = ty === 'r' ? 'triangle' : 'sine'; o.frequency.value = f; dt && o.detune && (o.detune.value = dt); o.connect(d); o.start(t); if (e != null) o.stop(e); return o; };
const oG = (c, ty, f, gv, d, t, e, dt = 0) => mkO(c, ty, f, mkG(c, gv, d), t, e, dt);
const mkN = (g, d, t, e, o = 0) => { const n = g.ctx.createBufferSource(); n.buffer = g.ragBuffer; n.loop = true; n.connect(d); n.start(t, ((o % .94) + .94) % .94); if (e != null) n.stop(e); return n; };
const tone = (c, dst, t, ty, f0, f1, pk, a, d, st) => { const e = vEnv(c, dst, t, pk, a, d), o = mkO(c, ty, f0, e, t, t + d + .025); swp(o.frequency, f0, f1, t, d); st?.push(o); return e; };
const nB = (g, dst, t, f0, f1, q, pk, a, d, o, st) => { const fl = mkF(g.ctx, 'b', f0, q, 0, dst); swp(fl.frequency, f0, f1, t, d); const e = vEnv(g.ctx, fl, t, pk, a, d), n = mkN(g, e, t, t + d + .02, o); st?.push(n); return e; };
const mkRoom = (c, pf, inp, out, on) => {
  const lpf = mkF(c, 'l', pf.lpfHz, .7, 0), hpf = mkF(c, 'h', pf.hpfHz, .7, 0, lpf), wetGain = mkG(c, on ? pf.wet : 0, out);
  inp.connect(hpf);
  return { hpf, lpf, wetGain, baseWet: pf.wet, delays: pf.tapsMs.map((ms, i) => { const d = c.createDelay(.1); d.delayTime.value = ms / 1000; lpf.connect(d); d.connect(mkG(c, [.34,.28,.22,.16][i], mkP(c, [-.35,.35,-.25,.25][i], wetGain))); return d; }) };
};

export function buildAudioGraph(ctx, lv = {}, opts = {}) {
  let th = nTh(opts.theme || lv.theme);
  const g0 = (v, d) => mkG(ctx, v, d), gL = (o, k, df) => (o[k + 'Enabled'] === false ? 0 : cl01(o[k] ?? df)), td = (m) => [ct(ctx), mx(0, m / 1000)];
  const [sL, mL, aL] = [['sfx', dSV], ['music', dMV], ['ambience', lv.music ?? dMV]].map(([k, df]) => gL(lv, k, df));
  const mg = g0(1, ctx.destination), lm = ctx.createWaveShaper(); lm.curve = buildLimiterCurve(4096); lm.oversample = LIMITER_OVERSAMPLE; lm.connect(mg);
  const ps = g0(.25, lm), cp = ctx.createDynamicsCompressor();
  for (const [k, v] of [['threshold',-6],['knee',6],['ratio',8],['attack',.003],['release',.09]]) cp[k].value = v;
  cp.connect(ps);
  const mS = g0(1, cp), rT = g0(BT.roomReturn, mS), rS = g0(1), rD = mkRoom(ctx, ROOM_PROFILES[DL], rS, rT, th === DL), rN = mkRoom(ctx, ROOM_PROFILES[NL], rS, rT, th === NL);
  const sxT = g0(BT.sfx, mS); sxT.connect(rS);
  const sb = g0(sL, chF(ctx, sxT, [['l',9500,.7,0],['p',3100,2.2,-2.5],['h',160,.7,0]])), st = g0(sL, sxT), uiT = g0(BT.ui, mS), ub = g0(sL, uiT);
  const mT = g0(BT.music, mS); mT.connect(rS);
  const md = g0(1, mT), ms = g0(1, md), mf = mkF(ctx, 'l', 20000, .7, 0, ms), mp = mkF(ctx, 'l', AK[th].musicLpHz, .7, 0, mf);
  const musicEq = chF(ctx, mp, [['p',2400,1.4,-3],['p',1150,1.1,-2],['p',260,1,-3]]), aT = g0(BT.ambience, mS), ab0 = g0(aL, aT);
  let mb = g0(mL, musicEq);
  return {
    ctx, sampleRate: ctx.sampleRate, hasConvolver: false, ragBuffer: createRagGrainBuffer(ctx, opts.seed ?? 0x5A3D1924),
    sfxBus: sb, stampBus: st, uiBus: ub, get musicBus() { return mb; }, ambienceBus: ab0, sfxTrim: sxT, uiTrim: uiT, musicTrim: mT, ambienceTrim: aT,
    // Scheduled notes stay on the old, fading bus even if music is immediately enabled again.
    retirePhrase(level, fade) { rp(mb.gain, 0, fade, ct(ctx)); mb = g0(level, musicEq); },
    roomReturnTrim: rT, roomDay: rD, roomNight: rN, musicPolarityLpf: mp, musicStateFilter: mf, musicStateGain: ms, musicDuckGain: md,
    compressor: cp, preScaleGain: ps, limiter: lm, masterGate: mg, getTheme: () => th,
    setLevels(nx = {}, rs = .02) {
      const t = ct(ctx);
      [['sfx',sb,st,ub],['music',mb],['ambience',ab0]].forEach(([k,...bs]) => {
        if (k in nx || (k + 'Enabled') in nx) { const v = gL(nx, k, bs[0].gain.value); bs.forEach((b) => rp(b.gain, v, rs, t)); }
      });
    },
    setTheme(nx, m = 250) { th = nTh(nx); const [t, d] = td(m), n = th === NL; rp(rD.wetGain.gain, n ? 0 : rD.baseWet, d, t); rp(rN.wetGain.gain, n ? rN.baseWet : 0, d, t); rp(mp.frequency, AK[th].musicLpHz, d, t); },
    setStateFilter(gv, f, m = 150) { const [t, d] = td(m); rp(ms.gain, gv, d, t); rp(mf.frequency, f, d, t); },
    duckMusic(db, att = 20, rel = 450, at = null) { const t = at ?? ct(ctx), a = mx(.005, att / 1000), p = md.gain; p.cancelScheduledValues?.(t); sv(p, mx(1e-4, p.value || 1), t); lr(p, dbG(-ab(db)), t + a); lr(p, 1, t + a + mx(.05, rel / 1000)); },
  };
}

const GRAPHITE_CURVE_POOL = [new Float32Array(32), new Float32Array(32), new Float32Array(32), new Float32Array(32)];

function synthGraphite(g, t0, o = {}) {
  const c = g.ctx, d = o.digit >= 1 && o.digit <= 9 ? o.digit : 4, rm = !!(o.reducedMotion || o.shortAdsr);
  const lut = o.lut || gLut(d, (o.variant | 0) % 3), dur = rm ? .06 : mx(.06, (o.durationMs || lut.durationMs || DD[d] || 190) / 1000);
  const j = o.jitter || { bp: 1, gain: 1, offset: 0 }, dst = mkP(c, cPan(o.col ?? 4), g.sfxBus), endSec = t0 + dur + .025;
  const fs = [[2850, 1.5], [300, 2.2], [6200, 1.8]].map(([f, q]) => mkF(c, 'b', f * j.bp, q, 0));
  const es = fs.map((fl) => { const e = mkG(c, 1e-4, dst); fl.connect(e); return e; });
  const src = mkN(g, fs[0], t0, endSec, j.offset); src.connect(fs[1]); src.connect(fs[2]);
  const gs = (o.gainScale ?? 1) * j.gain;
  if (rm || !lut?.speedCurve || !es[0].gain.setValueCurveAtTime) {
    [[.42,.008,dur],[.18,.008,dur],[.12,.006,dur*.85]].forEach(([pk,a,dd],i)=>env(es[i].gain,t0,pk*gs,a,dd));
  } else {
    const sc = lut.speedCurve, n = sc.length, cs = n === 32 ? GRAPHITE_CURVE_POOL : [0,1,2,3].map(() => new Float32Array(n));
    for (let i = 0; i < n; i++) {
      const s = sc[i], u = i / (n - 1), tp = u < .08 ? u / .08 : u > .88 ? (1 - u) / .12 : 1, e = s <= 1e-4 ? 1e-4 : mx(1e-4, (.28 + .72 * s) * tp * gs);
      [.44,.22,.18].forEach((w,k)=>{ cs[k][i]=mx(1e-4,w*e); }); cs[3][i] = mx(1200, mn(4400, (2100 + 1650 * s) * j.bp));
    }
    es.forEach((e, i) => e.gain.setValueCurveAtTime(cs[i], t0, dur)); fs[0].frequency.setValueCurveAtTime?.(cs[3], t0, dur);
  }
  return { endSec, gainNode: es[0], gainNodes: es, stopNodes: [src], durSec: dur };
}

const vPiano = (g, t, m, d, v, p, th, dst, st, gns) => {
  const c = g.ctx, f = hz(m), hi = th === NL ? 1650 : 2400, lp = mkF(c, 'l', hi, .7, 0, mkP(c, p, dst || g.musicBus));
  swp(lp.frequency, hi, th === NL ? 380 : 520, t, mx(.18, d));
  const e = vEnv(c, lp, t, v, .008, d + .22), end = t + d + .28;
  gns?.push(e);
  const o1 = oG(c, 'r', f, .55, e, t, end, -3.5), o2 = oG(c, 'r', f, .55, e, t, end, 3.5), o3 = oG(c, 's', f * 2, .316, e, t, end);
  st?.push(o1, o2, o3);
  const ne = nB(g, lp, t, 1400, 0, 1.2, v * .24, .002, .014, (m % 13) * .06, st);
  gns?.push(ne);
};
const vGuitar = (g, t, m, d, v, p) => {
  const c = g.ctx, f = hz(m), bd = mkF(c, 'p', 195, 2, 3.5, mkP(c, p, g.musicBus)), e = vEnv(c, bd, t, v, .004, d + .16), end = t + d + .22;
  mkO(c, 'r', f, e, t, end); oG(c, 's', f * 3, .2, e, t, end); nB(g, bd, t, 2200, 0, 1.4, v * .2, .002, .022, (m % 11) * .07);
};
const vBass = (g, t, m, d, v) => {
  const c = g.ctx, f = hz(m), lp = mkF(c, 'l', 320, .8, 0, g.musicBus), e = vEnv(c, lp, t, v, .01, d + .12), end = t + d + .18;
  oG(c, 's', f, .74, e, t, end); oG(c, 'r', f, .34, e, t, end); tone(c, lp, t, 's', 140, 75, v * .26, .003, .032);
};
const vBell = (g, t, m, d, v, p, dst, st) => {
  const c = g.ctx, f = hz(m), e = vEnv(c, mkP(c, p, dst || g.musicBus), t, v, .018, d), end = t + d + .06;
  const o1 = mkO(c, 's', f, e, t, end), o2 = oG(c, 's', f * 3, .126, e, t, end);
  st?.push(o1, o2); return e;
};

const rD = (N, a, b) => (N.rm ? a : b);
const CUES = {
  pencil_note_add:    (N,T) => { const d = rD(N, .045, (ND[N.o.digit] || 95) / 1000); N(5600,6800,1.8,.28,d); T(1900,1650,.08,d*.7); return d + .02; },
  pencil_note_remove: (N) => { const d = rD(N, .045, .065); N(3400,1800,1.4,.25,d); return d + .02; },
  eraser_rub:         (N,T) => N.rm ? (N(950,1300,1.1,.36,.07), T(180,130,.18,.055), .09) : ([[0,780,1480,.36,0],[.055,1020,1340,.31,.13],[.11,1260,1200,.26,.26]].forEach(([t,a,b,pk,o])=>{ N(a,b,1,pk,.052,t,0,o); N(6400,5800,2.2,.06,.016,t+.018,0,o+.4); }), T(185,135,.2,.12), .185),
  eraser_bulk_rub:    (N,T) => { const d = rD(N, .07, .22); N(680,1420,.85,.4,d); T(168,120,.22,d*.75); return d + .03; },
  given_refusal:      (N,T) => (T(340,290,.36,.072,0,0,'r'), T(790,710,.22,.055), N(1100,850,2,.16,.022), .09),
  conflict_duplicate: (N,T,K) => (N(540,960,1.3,.34,.21), K(0,.22,.15,.012,-1), K(0,.2,.14,.022,-1,1), .23),
  conflict_vein_arc:  (N,T,K,B,D) => (D(), CUES.conflict_duplicate(N,T,K), T(195,148,.32,.23), .26),
  proofread_clean:    (N,T,K) => (N(3200,4200,2.2,.2,.045), K(0,.24,.15,.01), K(4,.26,.18,.07), .27),
  proofread_error:    (N,T) => (N(2500,4400,2,.28,.055), N(4200,2600,2,.24,.058,.058,0,.2), T(440,434,.22,.11,.01,0,'r'), T(370,365,.24,.13,.072,0,'r'), .23),
  undo_redo:          (N) => (N(N.o.isRedo?1600:2800, N.o.isRedo?3000:1300, 1.3, .26, .075, 0, 1), .095),
  cell_select:        (N,T) => (N(1950,1400,1.2,.34,.032,0,1), T(340,220,.14,.018,0,1), .045),
  vein_focus_hum:     (N,T,K,B) => (B(0,.18,.16), B(4,.16,.1,.02), .24),
  digit_retire:       (N,T,K) => (N(3000,5200,2,.24,.08,0,1), K(4,.2,.12,.015,0,0,1), .15),
  house_complete:     (N,T,K,B,D) => (D(), N(950,2600,1.1,.26,.24), [0,2,4].forEach((d,i)=>K(d,.22,.28,i*.032)), .36),
  vein_complete:      (N,T,K,B,D) => (D(), B(0,.42,.28,0,0,-.15), B(4,.42,.28,.055), B(0,.42,.28,.11,1,.15), .56),
  hint_nudge:         (N,T,K) => (N(1450,1900,1.5,.18,.06), K(0,.18,.11,.01,0,0,0,'s'), K(2,.18,.12,.055,0,0,0,'s'), .19),
  hint_explain:       (N,T,K) => (N(1600,2400,1.4,.2,.08), [0,2,4].forEach((d,i)=>K(d,.2,.14,i*.045)), .25),
  paper_fold:         (N,T) => { const d = rD(N, .055, .145); N(1300,3400,.9,.32,d,0,1); T(320,190,.14,d*.65,0,1); return d + .03; },
  ui_keycap:          (N,T) => (T(420,260,.26,.042,0,1,'r'), N(2200,1800,1.8,.2,.02,0,1), .06),
  pencil_toggle:      (N,T) => (T(680,540,.26,.036,0,1,'r'), T(1450,1280,.2,.034,.018,1), .07),
  lamp_pullchain:     (N,T) => ([[3400,2800,.26,.018,0],[5800,5200,.18,.014,0],[2900,2300,.28,.026,.022],[4900,4200,.18,.022,.022],[1600,1450,.14,.032,.022,'r']].forEach(([a,b,pk,d,t,ty='s'])=>T(a,b,pk,d,t,1,ty)), .07),
  stamp_victory:      (N,T,K,B,D) => (!N.o.musicOwnsHarmony && D(8,30,1100), [[68,42,.56,.22,'s'],[136,84,.44,.17,'r'],[220,145,.28,.12,'r']].forEach(([a,b,pk,d,ty])=>T(a,b,pk,d,0,2,ty)), N(1800,1200,1.4,.3,.055), .95),
  clipping_shear:     (N,T) => { const d = rD(N, .06, .145), s = d * .86; N(2800,6800,2.6,.34,d*.88,0,1); T(4600,3900,.24,.02,s,1); T(7400,6400,.16,.016,s,1); return d + .03; },
};

export function synthCue(g, id, t0, o = {}) {
  const k = id?.startsWith('sfx_') ? id.slice(4) : id, fn = CUES[k];
  if (!fn || k === 'inscribe_digit') return synthGraphite(g, t0, o);
  const c = g.ctx, th = nTh(o.theme || g.getTheme?.()), j = o.jitter || { bp: 1, gain: 1, offset: .1 }, pan = cPan(o.col ?? 4);
  const bs = [mkP(c, pan, g.sfxBus), mkP(c, pan, g.uiBus), g.stampBus], st = [], gns = [];
  const kp = (e) => (e && gns.push(e), e);
  const N = (f0, f1, q, pk, d, dt = 0, b = 0, of = 0) => kp(nB(g, bs[b], t0 + dt, f0 * j.bp, f1 * j.bp, q, pk * j.gain, d > .15 ? .01 : .004, d, j.offset + of, st));
  N.o = o; N.rm = !!(o.reducedMotion || o.shortAdsr);
  const dur = fn(N,
    (f0, f1, pk, d, dt = 0, b = 0, ty = 's') => { const s = b === 2 ? 1 : j.bp, gs = b === 2 ? 1 : j.gain; kp(tone(c, bs[b], t0 + dt, ty, f0 * s, f1 * s, pk * gs, d > .15 ? .008 : .002, d, st)); },
    (dg, pk, d, dt = 0, oc = 0, sm = 0, b = 0, ty = 'r') => { const f = hz(rsm(th, dg, oc) + sm); kp(tone(c, bs[b], t0 + dt, ty, f, f, pk * j.gain, .005, d, st)); },
    (dg, d, pk, dt = 0, oc = 0, pn = 0) => kp(vBell(g, t0 + dt, rsm(th, dg, oc), d, pk * j.gain, pn || pan, g.sfxBus, st)),
    (db = 3.5, a = 20, r = 450) => g.duckMusic?.(db, a, r, t0),
  );
  if (k === 'stamp_victory' && !o.musicOwnsHarmony) [0,2,4,6,8].forEach((dg, i) => vPiano(g, t0 + .09 + i * .045, rsm(th, dg), .65, .24, -.18 + i * .09, th, g.sfxBus, st, gns));
  return { endSec: t0 + dur, gainNode: gns[0] || null, gainNodes: gns, stopNodes: st, durSec: dur };
}

const B2 = [0, 4], B4 = [0, 2, 4, 6], hex = (s) => [...s].map((h) => parseInt(h, 16));
const CELLS = '0,0,043250,1245;5,0,052462,2356;3,0,033564,0347;4,0,164462,0158;0,0,024465,5679;1,0,032154,4689;4,0,143261,4785;5,0,053452,459a;2,0,042654,569b;3,0,054362,467e;0,1,04254766,bcd4;3,1,05345372,acd5;4,1,06244264,abd6;5,1,07255472,abc7;0,0,02244664,f049;3,0,05335270,e157'
  .split(';').map((s) => { const [c, b, m, nx] = s.split(','); return [+c, +b ? B4 : B2, [...m].map(Number), hex(nx)]; });
const TCFG = [
  [DL, 68, hex('0123456789'), 'major', .56, .54, .68, 0, 0], [NL, 64, hex('456789ef'), 'aeolian', .62, .4, .64, 0, 0],
  [DL, 72, hex('456789abcd'), 'major', .56, .52, .7, .36, 0], [DL, 64, hex('ef0124579'), 'major', .64, .36, .62, .4, 1],
];
const pickCell = (cf, p1, p2, r) => { const pl = cf[2], c = (p1 >= 0 ? CELLS[p1][3].filter((i) => pl.includes(i)) : pl).filter((i) => i !== p1 && i !== p2), s = c.length ? c : pl.filter((i) => i !== p1); return s[(r() * s.length) | 0]; };
function schedBar(g, cf, th, ci, t, cap, b, r, pt, sg, vi = 0, bellMod = 8) {
  const [, bm, , md, pv, gv, bv, bl, , idleThin = 0] = cf, bt = 60 / bm, sp = bt / 2, [cD, bS, ml] = CELLS[ci];
  const sh = vi ? (vi & 1 ? 1 : -1) * (1 + ((vi >> 1) & 1)) : 0, oS = vi >= 2 && b % 3 === 1 ? 1 : 0;
  const rb = rsm(th, cD, -2, md), r5 = rsm(th, cD + 4, -2, md), s0 = [ci]; let ns = 0;
  const add = (m) => { pt?.add(m); ns++; }, pl = (iG, nt, m, bd, vv, pn) => (iG ? vGuitar(g, nt, m, bd, vv, pn) : vPiano(g, nt, m, bd, vv, pn, th), add(m));
  if (bv > 0) bS.forEach((s, i) => { const x = t + s * sp; if (x < cap) { const m = i & 1 ? r5 : rb; vBass(g, x, m, bt * .95, bv * (i ? .84 : 1)); add(m); } });
  for (const cs of B2) {
    if (cs === 4 && gv <= 0) continue;
    const c0 = t + cs * sp; if (c0 >= cap) break;
    [0, 2, 4].forEach((o, k) => pl(gv > 0 && cs === 4, mx(.01, c0 + r() * .024 - .012 + k * .014), rsm(th, cD + o, 0, md), bt * (cs ? 1.15 : 1.45), cs ? gv * .56 : pv * .58, -.2 + k * .2));
  }
  for (let i = 0; i < ml.length; i += 2) {
    const j = i >> 1;
    if (idleThin && ((b + j) & 1) === 0) continue;
    const st = vi > 0 && j === 1 ? mn(7, ml[i] + (vi & 1 ? 1 : -1)) : ml[i], nt = mx(.01, t + st * sp + r() * .032 - .016);
    if (nt >= cap) continue;
    const ed = ml[i + 1] + (i === ml.length - 2 ? sh : vi >= 2 && !j ? 1 : 0), v = .86 + r() * .14, iG = gv > 0 && ((b + j) & 1) === 0;
    pl(iG, nt, rsm(th, ed, oS, md), bt * (iG ? 1 : 1.2), (iG ? gv : pv) * v, -.16 + (j % 3) * .16); s0.push(`${st}:${ed}:${oS}`);
  }
  if (vi > 0 && t + 7 * sp < cap) { pl(0, t + 7 * sp, rsm(th, cD + (vi % 5), oS, md), bt * .75, pv * .62, .12); s0.push(`p${vi}`); }
  if (bl > 0 && b > 0 && b % bellMod === (bellMod >> 1) && t + bt < cap - .4) { const m = rsm(th, cD + 4, 1, md); vBell(g, t + bt, m, 1.9, bl, .22); add(m); s0.push('B'); }
  sg?.add(s0.join(',')); return { barDur: bt * 4, notes: ns };
}
function schedVictoryTag(g, cf, th, t, add, sg) {
  [[0,0],[2,.06],[4,.12],[6,.2],[8,.28]].forEach(([d, f]) => { const m = rsm(th, d); vPiano(g, t + f, m, 3.2, cf[4] * .85, -.18 + f, th); add?.(m); });
  if (cf[7] > 0) { const bm = rsm(th, 4, 1); vBell(g, t + .15, bm, 2.8, cf[7], .15); add?.(bm); }
  const br = AK[th].bassRootMidi; vBass(g, t, br, 3.4, cf[6]);
  add?.(br); sg?.add('TAG'); return 3.6;
}
const scoreTrack = (state, theme) => state === S4 ? 3 : state === S3 ? 2 : theme === NL ? 1 : 0;
export function scheduleMusicPiece(g, name, sec, seed = 0x1924A1, tStart = .05, theme) {
  const cf = TCFG[mx(0, MT.indexOf(name))], th = theme ?? cf[0], r = m32(seed >>> 0), sg = new Set(), pt = new Set(), sn = new Uint8Array(16);
  let t = tStart, b = 0, p1 = -1, p2 = -1, ns = 0; const add = (m) => { pt.add(m); ns++; };
  if (cf[8]) { t += schedVictoryTag(g, cf, th, t, add, sg); b++; }
  // Stress renders need the entire live bar. Skipping a late chord changes
  // seeded timing for earlier melody notes scheduled after that chord.
  while (t < (theme ? sec : sec - .1)) {
    const ci = pickCell(cf, p1, p2, r);
    p2 = p1; p1 = ci;
    const q = schedBar(g, cf, th, ci, t, theme ? t + 10 : sec - .08, b++, r, pt, sg, sn[ci]++, theme && cf[8] ? 4 : 8);
    ns += q.notes; t += q.barDur;
  }
  return { formBars: b, distinctBars: sg.size, pitches: pt.size, notes: ns, track: name, theme: th };
}
const schedAmb = (g, nm, sec, opts = {}) => {
  const c = g.ctx, t0 = opts.t0 ?? 0, e = opts.live ? null : t0 + mx(.5, sec);
  const out = opts.live ? mkG(c, 1e-4, g.ambienceBus) : g.ambienceBus;
  if (opts.live) { sv(out.gain, 1e-4, t0); lr(out.gain, 1, t0 + .12); }
  const st = [];
  if (nm === AM[1]) {
    st.push(mkN(g, chF(c, mkG(c, .16, mkP(c, -.32, out)), [['l', 620, .7, 0], ['h', 180, .7, 0]]), t0, e, .07));
    st.push(mkN(g, chF(c, mkG(c, .16, mkP(c, .32, out)), [['l', 740, .7, 0], ['h', 180, .7, 0]]), t0, e, .53));
  } else {
    const gnL = mkG(c, .13, mkP(c, -.35, out)), gnR = mkG(c, .13, mkP(c, .35, out));
    st.push(mkN(g, mkF(c, 'b', 480, .65, 0, gnL), t0, e, .11));
    st.push(mkN(g, mkF(c, 'b', 570, .65, 0, gnR), t0, e, .61));
    st.push(oG(c, 's', .14, .04, gnL.gain, t0, e));
    st.push(oG(c, 's', .11, .04, gnR.gain, t0, e));
  }
  return { bed: nm, targetDbfs: -38, gainNode: out, stopNodes: st };
};
const schedReel = (g, sec, rm) => {
  const sq = [[1,1],[4,3],[5,5],[8,7]].map(([d,c])=>[SX[0],d,c]).concat(SX.slice(1).map((id,i)=>[id,(i%9)+1,i%9])), sp = mn(1.08, (sec - .4) / sq.length);
  let k = 0; for (let i = 0; i < sq.length; i++) { const t = .15 + i * sp; if (t >= sec - .25) break; synthCue(g, sq[i][0], t, { digit: sq[i][1], col: sq[i][2], reducedMotion: rm }); k++; }
  return { reel: true, cuesScheduled: k, spacingSec: +sp.toFixed(3) };
};
const schedMix = (g, nm, sec, sd) => {
  // Keep the full Vein tag for peak stress and the unmuffled room audition under rapid notes.
  const v = nm === MX[0], theme = g.getTheme();
  const m = scheduleMusicPiece(g, MT[scoreTrack(v ? S4 : S5b, theme)], sec, sd, v ? .305 : .05, theme);
  if (v) { const mOwns = (g.musicBus?.gain?.value || 0) > 0; [[0,.05,8,3],[0,.14,4,6],[14,.16,4,4],[15,.2,4,4],[22,.275,4,4],[23,mn(sec-.25,1.25),4,5]].forEach(([ix,t,d,c])=>synthCue(g,SX[ix],t,{digit:d,col:c,musicOwnsHarmony:ix===22&&mOwns})); return { mix: nm, music: m, sfxCount: 6 }; }
  let k = 0; for (let t = .06; t < sec - .25; t += .28, k++) { synthCue(g, SX[k % 3 ? 1 : 0], t, { digit: [4,5,8,2,7][k % 5], col: k % 9 }); k % 4 === 2 && synthCue(g, SX[7], t + .04, { col: (k + 2) % 9 }); k % 5 === 3 && synthCue(g, SX[19], t + .02, { col: k % 9 }); }
  return { mix: nm, music: m, sfxCount: k };
};

export function encodeWavBase64(L, R, sr) {
  const n = L.length, b = new Uint8Array(44 + n * 4), v = new DataView(b.buffer), i16 = (x) => M.round(mx(-1, mn(1, x)) * 32767);
  [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']].forEach(([a, s]) => [...s].forEach((c, i) => (b[a + i] = c.charCodeAt(0))));
  [[4,36+n*4],[16,16],[24,sr],[28,sr*4],[40,n*4]].forEach(([a, x]) => v.setUint32(a, x, 1));
  [[20,1],[22,2],[32,4],[34,16]].forEach(([a, x]) => v.setUint16(a, x, 1));
  for (let i = 0; i < n; i++) { v.setInt16(44 + i * 4, i16(L[i]), 1); v.setInt16(46 + i * 4, i16(R[i]), 1); }
  if (typeof Buffer !== 'undefined') return Buffer.from(b).toString('base64');
  let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s);
}
export function analyzeAudioBuffer(L, R, sr, sec, { wantWav: wW = false, built = null, name = '', levels: lv = null } = {}) {
  const n = L.length, secs = [], sq = (x, k = n) => M.sqrt(x / mx(1, k)); let pk = 0, md = 0, sd = 0, rn = 0, lg = 0, cp = 0;
  for (let s = 0; s * sr < n; s++) {
    const end = mn(n, (s + 1) * sr); let e = 0;
    for (let i = s * sr; i < end; i++) { const l = L[i], r = R[i], a = .5 * (l + r), d = .5 * (l - r), p = mx(ab(l), ab(r)); if (p > pk) pk = p; if (p >= 1) cp++; e += a * a; sd += d * d; }
    md += e; const r = sq(e, end - s * sr); secs.push(+r.toFixed(5));
    if (r < .001) { if (++rn > lg) lg = rn; } else rn = 0;
  }
  const rms = sq(md), db = (x) => +(20 * M.log10(mx(x, 1e-9))).toFixed(1);
  return { name, seconds: sec, sampleRate: sr, levels: lv, peak: +pk.toFixed(4), rms: +rms.toFixed(4), peakDb: db(pk), rmsDb: db(rms), clippedSamples: cp, longestSilence: lg, stereo: +(sq(sd) / (rms || 1)).toFixed(3), secs, built, wav: wW ? encodeWavBase64(L, R, sr) : null };
}
export function resolveRenderLevels(opts, fvOvr) {
  const fv = fvOvr !== undefined ? fvOvr : (G.window?.__FV || G.__FV || null), o = opts?.levels || opts || {};
  if (!fv && !(opts && O.keys(opts).some((k) => /^(levels|(sfx|music)(Enabled)?|ambience)$/.test(k)))) return { sfx: dSV, music: dMV, ambience: dMV, sfxEnabled: true, musicEnabled: true, ambienceEnabled: true, nominal: true };
  const m = { ...(fv || {}), ...o }, sfx = cl01(m.sfx ?? dSV), music = cl01(m.music ?? dMV), en = (k) => m[k + 'Enabled'] !== false;
  return { sfx, music, ambience: cl01(m.ambience ?? music), sfxEnabled: en('sfx'), musicEnabled: en('music'), ambienceEnabled: en('ambience'), nominal: false };
}

export function createWebAudioEngine(o0 = {}) {
  const rig = o0.rigContext || defRig, now = typeof o0.nowMs === 'function' ? o0.nowMs : () => Date.now();
  const monoNow = typeof o0.nowMs === 'function'
    ? o0.nowMs
    : () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
  const attachWinHideDefault = o0.attachWindowHide !== undefined ? Boolean(o0.attachWindowHide) : true;
  const Ctor = o0.AudioContext !== undefined ? o0.AudioContext : (G.AudioContext || G.webkitAudioContext || null);
  const sT = o0.setTimeout || setTimeout, cT = o0.clearTimeout || clearTimeout;

  let ctx = null, g = null, av = false, unl = false, nRes = false, resumePending = false, ep = 0, sTm = null, mTm = null, us = null, amb = null;
  let th = nTh(o0.theme ?? rig.theme), rm = !!(o0.reducedMotion ?? rig.reducedMotion), pn = o0.pureNewsprint !== undefined ? !!o0.pureNewsprint : null;
  let sEn = o0.sfxEnabled ?? dSE, sV = cl01(o0.sfxVolume ?? dSV), mEn = o0.musicEnabled ?? dME, mV = cl01(o0.musicVolume ?? dMV);
  let gMode = o0.mode === 'vein' || o0.mode === 'thermal_vein' ? 'vein' : 'classic', gIdleMs = 0;
  let mSt = S0, pSt = S1, lA = -Infinity, lV = -Infinity, lS = -Infinity, lK = -Infinity, nT = 0, mB = 0, mP1 = -1, mP2 = -1, pA = 0, rH = 0, rC = 0, rS = 0, lJ = -1;
  let rClk = 0, lMono = monoNow(), lExp = 0;
  const rateNow = (ex) => {
    const m = monoNow(), dm = mx(0, m - lMono); lMono = m;
    let de = 0;
    if (Number.isFinite(ex) && ex < 1e11) { if (ex >= lExp) de = ex - lExp; lExp = ex; }
    return (rClk += mx(dm, de));
  };
  let hidden = false, vTagPlayed = false, prevHintActive = false, vAnt = false;
  const liveSn = new Uint8Array(16), pendingCues = [];
  const ring = new Array(64), ln = { graphite: [], note: [], eraser: [], ui: [], protected: [] };
  const rng = m32((o0.seed ?? 0xC4121924) >>> 0), jSl = [[.92,.89,.05],[1.07,1.08,.31],[.96,.95,.59],[1.09,1.04,.81]];
  const arrangements = {
    [S1]: {
      [DL]: [DL, 68, hex('01234567'), 'major', .48, .50, .44, 0, 0],
      [NL]: [NL, 64, hex('456789'), 'aeolian', .52, .42, .42, 0, 0],
    },
    [S2]: {
      [DL]: [DL, 66, hex('3456789a'), 'major', .58, .28, .64, 0, 0],
      [NL]: [NL, 62, hex('56789aef'), 'aeolian', .64, .22, .62, 0, 0],
    },
    [S5c]: {
      [DL]: [DL, 60, hex('ef012457'), 'major', .58, 0, 0, 0, 0],
      [NL]: [NL, 58, hex('456789ef'), 'aeolian', .60, 0, 0, 0, 0],
    },
  };

  const jit = () => { let i = (rng() * 4) | 0; if (i === lJ) i = (i + 1) & 3; lJ = i; const [bp, gain, o] = jSl[i]; return { bp, gain, offset: (o + ((rng() * 16) | 0) * .058) % .94 }; };
  const rec = (e) => { const r = { seq: ++rS, timeMs: e.timeMs ?? now(), theme: th, musicState: mSt, reducedMotion: rm, limiterCeiling: LIMITER_CEILING, ...e }; ring[rH] = r; rH = (rH + 1) & 63; rC < 64 && rC++; return r; };
  const clrS = () => { sTm && (cT(sTm), sTm = null); }, stopMT = () => { mTm && (cT(mTm), mTm = null); };
  const stopAmb = (fadeSec = .08) => {
    if (!amb) return;
    const cur = amb; amb = null;
    if (!ctx) return;
    const t = ct(ctx), f = mx(0, fadeSec);
    if (cur.gainNode?.gain) rp(cur.gainNode.gain, 1e-4, f, t);
    (cur.stopNodes || []).forEach((n) => tryC(() => n.stop?.(t + f + .01)));
  };
  const canScore = () => !hidden && !vAnt && mEn && mV > 0 && ctx?.state === 'running' && mSt !== S0;
  const syncAmb = () => {
    const shouldRun = canScore() && mSt !== S4 && mSt !== S5a;
    if (!shouldRun) { stopAmb(.06); return; }
    const wantBed = th === NL ? AM[1] : AM[0];
    if (amb && amb.bed === wantBed) return;
    stopAmb(.12);
    amb = schedAmb(g, wantBed, 0, { live: true, t0: ct(ctx) });
    rec({ cueId: 'ambience_start', bed: wantBed });
  };
  const startMT = () => {
    syncAmb();
    if (!mTm && canScore()) { mTm = sT(tickM, 50); mTm?.unref?.(); }
  };
  const lvObj = () => ({ sfxEnabled: sEn, sfx: sEn ? sV : 0, musicEnabled: mEn, music: mEn ? mV : 0, ambienceEnabled: mEn, ambience: mEn ? mV : 0, theme: th });
  const retire = (fade = .03, adopted = false) => {
    if (adopted || nT > 0) g?.retirePhrase(mEn ? mV : 0, fade);
    nT = -1;
  };
  const syncLv = (r = .02) => { g?.setLevels(lvObj(), r); mEn && mV > 0 && ctx?.state === 'running' ? startMT() : (stopMT(), stopAmb(.04), retire(r)); };
  const resolveLiveConfig = () => {
    if (mSt === S0) return null;
    const score = (arrangements[mSt]?.[th] ?? TCFG[scoreTrack(mSt, th)]).slice();
    score[7] = mSt !== S5c && gMode === 'vein' ? mx(score[7], .28) : 0;
    if (mSt === S2 && gIdleMs >= 45000) {
      score[4] *= .708;
      score[5] = 0;
      score[6] *= .708;
      score[9] = 1;
    }
    return score;
  };
  const resetMusicPhraseState = ({ keepTag = false, resetIdle = false, adopted } = {}) => {
    retire(mSt === S4 ? 0 : .03, adopted);
    liveSn.fill(0); mP1 = -1; mP2 = -1; mB = 0; vAnt = false;
    if (!keepTag) vTagPlayed = false;
    if (resetIdle) gIdleMs = 0;
  };
  function tickM() {
    mTm = null; if (!canScore() || (mSt === S5a && pA > 0 && monoNow() - pA >= 30000)) return;
    const cf = resolveLiveConfig();
    if (!cf) return;
    const tn = ct(ctx); if (nT < tn - .05) nT = tn + .03;
    if (nT < tn + .12) {
      const ci = pickCell(cf, mP1, mP2, rng); mP2 = mP1; mP1 = ci;
      const vi = liveSn[ci]++;
      nT += schedBar(g, cf, th, ci, nT, nT + 10, mB++, rng, null, null, vi, gMode === 'vein' ? 4 : 8).barDur;
    }
    mTm = sT(tickM, 50); mTm?.unref?.();
  }
  const apStF = (s, ms = null) => { const p = S5[s]; g?.setStateFilter(p ? p.gain : 1, p ? p.lpfHz : 20000, ms ?? p?.rampMs ?? 150); };
  const startCue = (lane, id, p, reducedMotion) => {
    const musicOwnsHarmony = id === SX[22] && Boolean(mEn && mV > 0 && mSt === S4);
    regV(lane, { cell: p.cell, cells: p.cells,
      ...synthCue(g, id, ct(ctx), { ...p, theme: th, reducedMotion, jitter: jit(), musicOwnsHarmony }) });
  };
  const flushPendingCues = () => {
    if (!g || ctx?.state !== 'running' || !pendingCues.length) return;
    const tNow = monoNow(), batch = pendingCues.splice(0, pendingCues.length);
    for (let i = 0; i < batch.length; i++) {
      const it = batch[i];
      if (tNow - it.queuedAt > PENDING_CUE_TTL_MS || !sEn || sV <= 0) continue;
      startCue(it.lane, it.id, it.p, it.r0);
      rec({ cueId: it.id, lane: it.lane, col: it.col, pan: it.pan, gain: sV, suppressed: false, scheduled: true, flushedFromQueue: true, reducedMotion: it.r0, auditionTap: !!it.p.auditionTap });
    }
  };
  const sRes = () => {
    if (ctx?.state === 'suspended' || ctx?.state === 'interrupted') {
      resumePending = true;
      tryC(() => {
        const pr = ctx.resume?.();
        if (pr && typeof pr.then === 'function') {
          pr.then(() => {
            resumePending = false;
            if (ctx?.state === 'running') { nRes = false; unl = true; syncAmb(); startMT(); flushPendingCues(); }
          }, () => { resumePending = false; });
        } else {
          resumePending = false;
        }
      });
    }
  };
  const sms = (nx, { rampMs: rM, forceFilter = false, consume = false } = {}) => {
    if (!(nx in AUDIO_MUSIC_STATES)) return mSt;
    const prev = mSt, changed = nx !== prev, wasAnt = vAnt;
    vAnt = false;
    if (consume) { vTagPlayed = true; pendingCues.length = 0; }
    if (!changed && !rM && !forceFilter && !wasAnt) return mSt;
    if ((nx in S5) && !(prev in S5)) pSt = prev;
    mSt = nx;
    if (changed) {
      pA = nx === S5a ? monoNow() : 0;
      prevHintActive = false;
      const keepTag = consume || (nx in S5) || (nx === S4 && (prev in S5));
      resetMusicPhraseState({ keepTag, resetIdle: nx === S0 });
    }
    apStF(nx, rM ?? null);
    if (nx === S0) { stopMT(); stopAmb(.06); }
    else if (nx === S5a) stopAmb(.06);
    else {
      // Only the transition at physical contact may own a cadence. A later
      // scheduler tick, unmute or return to a receipt cannot claim it.
      if (nx === S4 && !vTagPlayed) {
        vTagPlayed = true;
        if (canScore()) {
          const tagT = ct(ctx) + .03;
          nT = tagT + schedVictoryTag(g, resolveLiveConfig(), th, tagT);
          mB++;
          rec({ cueId: 'music_victory_tag', theme: th });
        }
      }
      startMT();
    }
    rec({ cueId: 'music_state', nextState: nx });
    return mSt;
  };
  const mAud = (a) => { a && (mSt === S5a || mSt === S5c) && sms(S5b); };
  const ePn = (p) => (p && 'pureNewsprint' in p ? !!p.pureNewsprint : pn !== null ? pn : !!rig.pureNewsprint);
  const resG = () => { hidden = false; clrS(); ep++; sRes(); rp(g.masterGate.gain, 1, .04, ct(ctx)); startMT(); };
  // Chromium can synchronously query the output device for tens of ms. Use
  // a task after first paint for that alone. No graph or resume until input.
  let spare = null;
  const prime = () => {
    if (spare || ctx || resumePending || !Ctor || !(sEn && sV || mEn && mV)) return;
    tryC(() => {
      const silent = spare = new Ctor();
      silent.suspend().catch(() => {
        if (spare === silent) { spare = null; silent.close().catch(() => {}); }
      });
    });
  };
  const ensCtx = () => {
    if (ctx) return true; if (!Ctor) return av = false;
    try {
      ctx = spare && spare.state !== 'closed' ? spare : new Ctor(); spare = null;
      g = buildAudioGraph(ctx, lvObj(), { theme: th, seed: o0.seed }); av = true;
      ctx.addEventListener?.('statechange', () => {
        if (!ctx) return;
        if (ctx.state === 'interrupted' || ctx.state === 'suspended') { nRes = true; stopAmb(0); }
        else if (ctx.state === 'running') { nRes = false; unl = true; resumePending = false; syncAmb(); startMT(); flushPendingCues(); }
      });
      vAnt ? g.setStateFilter(1e-4, 900, 0) : (prevHintActive ? g.setStateFilter(dbG(-3), 1600, 0) : apStF(mSt, 0)); return true;
    } catch { ctx = g = null; return av = false; }
  };
  const stopV = (v, s = .011) => {
    if (!v || !ctx) return;
    const t = ct(ctx);
    const gns = Array.isArray(v.gainNodes) && v.gainNodes.length ? v.gainNodes : (v.gainNode ? [v.gainNode] : []);
    for (let i = 0; i < gns.length; i++) gns[i]?.gain && rp(gns[i].gain, 1e-4, s, t);
    (v.stopNodes || []).forEach((n) => tryC(() => n.stop?.(s ? t + s + .005 : t)));
  };
  const regV = (k, v) => {
    const t = ct(ctx), a = ln[k], cap = VOICE_CEILINGS[k] || 2;
    let tot = 0;
    for (const arr of O.values(ln)) {
      for (let i = arr.length - 1; i >= 0; i--) if (arr[i].endSec <= t) arr.splice(i, 1);
      tot += arr.length;
    }
    while (a.length >= cap) { stopV(a.shift(), .011); tot--; }
    while (tot >= VOICE_CEILINGS.sfxTotal) {
      let victim = k !== 'protected' && a.length ? a : null;
      if (!victim) for (const ek of EVICT_ORDER) if (ln[ek].length) { victim = ln[ek]; break; }
      if (!victim) break;
      stopV(victim.shift(), .011); tot--;
    }
    a.push(v);
  };
  const unlock = () => {
    if (!ensCtx()) { resumePending = false; pendingCues.length = 0; return false; }
    resG(); unl = true; nRes = ctx.state !== 'running';
    if (!nRes) { resumePending = false; flushPendingCues(); }
    return true;
  };
  const clearVoices = (fade) => {
    for (const voices of O.values(ln)) while (voices.length) stopV(voices.pop(), fade);
  };
  const hide = (im = false) => {
    hidden = true;
    retire(im ? 0 : .025);
    clearVoices(im ? 0 : .011);
    const e = ++ep, imm = !!im; stopMT(); stopAmb(imm ? 0 : .025); clrS(); pendingCues.length = 0; resumePending = false; if (!g) return { epoch: e, immediate: imm };
    const susp = () => { tryC(() => ctx.suspend?.()?.catch?.(() => {})); nRes = true; };
    rp(g.masterGate.gain, 0, imm ? 0 : .03, ct(ctx));
    if (imm) susp(); else { sTm = sT(() => { sTm = null; if (e === ep && ctx?.state === 'running') susp(); }, 35); sTm?.unref?.(); }
    return { epoch: e, immediate: imm };
  };
  const ret = () => { hidden = false; if (g) { resG(); nRes = ctx.state !== 'running'; } else ep++; return { epoch: ep }; };
  const apTh = (nx, ms = 250) => { if (th !== nTh(nx)) retire(); th = nTh(nx); g?.setTheme(th, ms); syncAmb(); rec({ cueId: 'apply_theme', theme: th }); return AK[th]; };
  const setRm = (v) => { rm = !!v; rec({ cueId: 'set_reduced_motion', reducedMotion: rm }); return rm; };
  const setP = (id, k, v, r, au) => { au && mAud(1); syncLv(r); rec({ cueId: id, [k]: v }); return au !== undefined ? { [k]: v, musicState: mSt } : { [k]: v }; };
  const playCue = (id, p = {}) => {
    const col = p.col ?? 4, pan = cPan(col), r0 = !!(p.reducedMotion ?? p.shortAdsr ?? rm), k = id.slice(4);
    if (k === 'stamp_victory' && (vAnt || p.immediate || p.skipped)) sms(S4, { rampMs: 20 });
    const sup = (reason) => (rec({ cueId: id, col, pan, gain: 0, suppressed: true, reason, reducedMotion: r0 }), { played: false, suppressed: true, reason });
    if (!sEn || sV <= 0) return sup('sfx_muted');
    if ((k === 'digit_retire' || k === 'vein_focus_hum') && ePn(p)) return sup('pure_newsprint');
    if (k === 'vein_focus_hum') { if (p.prevVein && p.nextVein) return sup('vein_same_state'); const tm = rateNow(p.timeMs); if (tm - lV < 180) return sup('vein_hum_cooldown'); lV = tm; }
    if (k === 'clipping_shear' && (('newlyUnlockedClipping' in p && p.newlyUnlockedClipping == null) || p.clippingId === null)) return sup('no_new_clipping');
    if (k === 'cell_select') { const tm = rateNow(p.timeMs); if (tm - lS < SELECT_MIN_INTERVAL_MS) return sup('select_rate_limit'); lS = tm; }
    if (k === 'ui_keycap') { const tm = rateNow(p.timeMs); if (tm - lK < KEYCAP_MIN_INTERVAL_MS) return sup('keycap_rate_limit'); lK = tm; }
    const lane = LANE_OF[k] || 'protected'; let sc = false, queued = false;
    if (g && ctx?.state === 'running') {
      startCue(lane, id, p, r0);
      sc = true;
    } else if (resumePending && ctx?.state !== 'running' && ctx?.state !== 'closed') {
      const qNow = monoNow();
      for (let i = pendingCues.length - 1; i >= 0; i--) {
        if (qNow - pendingCues[i].queuedAt > PENDING_CUE_TTL_MS) pendingCues.splice(i, 1);
      }
      if (pendingCues.length >= PENDING_CUE_MAX) pendingCues.shift();
      pendingCues.push({ id, p: { ...p }, lane, col, pan, r0, queuedAt: qNow });
      queued = true;
    }
    rec({ cueId: id, lane, col, pan, gain: sV, suppressed: false, scheduled: sc, queued, reducedMotion: r0, auditionTap: !!p.auditionTap });
    return { played: true, scheduled: sc, queued, lane, pan, reducedMotion: r0 };
  };

  return {
    unlock, handleTabHide: hide, handleTabReturn: ret, detachLifecycleListeners: () => us?.(),
    resetMusicPhraseState,
    adoptDocument(st) {
      stopMT(); stopAmb(.03); pendingCues.length = 0;
      clearVoices();
      resetMusicPhraseState({ resetIdle: true, adopted: true }); prevHintActive = false;
      const p = st.prefs;
      sEn = p.sfxEnabled; sV = cl01(p.sfxVolume); mEn = p.musicEnabled; mV = cl01(p.musicVolume);
      pn = st.screen === 'cover' ? p.pureNewsprint : st.activeRules.pureNewsprint;
      gMode = st.mode; rm = rig.reducedMotion;
      pSt = st.screen === 'cover' ? S0 : st.solved ? S4 : S1;
      vTagPlayed = pSt === S4;
      mSt = st.paused || st.drawerAutoPaused ? S5a : pSt;
      pA = mSt === S5a ? monoNow() : 0;
      g?.setLevels(lvObj()); apStF(mSt);
    },
    attachLifecycleListeners(env = {}) {
      us?.();
      const w = env.window || G.window, d = env.document || G.document, cl = [];
      const bindHide = env.attachWindowHide !== undefined ? Boolean(env.attachWindowHide) : attachWinHideDefault;
      // Only prime on Chromium. Firefox warns even for an empty suspended
      // context. Keep the default device, rate and gesture path everywhere.
      const chromium = w?.navigator?.userAgentData?.brands?.some(b => b.brand === 'Chromium') || w?.chrome || Ctor?.prototype?.setSinkId;
      if (chromium && w?.requestAnimationFrame) {
        // An idle callback can be starved until the first press during load.
        let task;
        const frame = w.requestAnimationFrame(() => {
          task = sT(() => { if (!d?.hidden) prime(); }, 0);
        });
        cl.push(() => { w.cancelAnimationFrame(frame); if (task != null) cT(task); });
      }
      const gesture = e => {
        if (e?.isTrusted === false) return;
        if (e?.type === 'pointercancel') {
          if (!unl) { resumePending = false; pendingCues.length = 0; }
          return;
        }
        if (e?.type === 'pointerup' && (unl || !resumePending)) return;
        // Touch can receive its first activation on release. Preserve the
        // press cue in the existing resume queue until the browser permits it.
        if (!unl && w?.navigator?.userActivation?.hasBeenActive === false) {
          if (e?.type === 'pointerdown') resumePending = !!Ctor;
          return;
        }
        unlock();
      };
      const pairs = ['pointerdown','pointerup','pointercancel','keydown'].map(ev => [w,ev,gesture,{capture:true}]);
      if (bindHide) {
        pairs.push([d,'visibilitychange',()=>d.visibilityState==='hidden'||d.hidden?hide(0):ret()],[w,'blur',()=>hide(0)],[w,'focus',ret],[w,'pagehide',()=>hide(1)]);
      }
      pairs.forEach(([el,ev,fn,cap]) => {
        el?.addEventListener && (el.addEventListener(ev, fn, cap), cl.push(() => el.removeEventListener?.(ev, fn, cap)));
      });
      us = () => { cl.forEach((f) => f()); tryC(() => spare?.close().catch(() => {})); spare = null; us = null; }; return { attached: cl.length > 0 };
    },
    chokeVoice(cell, kind = 'stroke', ms = 11) {
      const lane = kind === 'note' || kind === 'eraser' ? kind : 'graphite';
      const matches = p => cell == null || p.cell === cell || p.cells?.includes(cell);
      let n = 0;
      for (const list of [ln[lane], pendingCues]) {
        for (let i = list.length - 1; i >= 0; i--) {
          const v = list[i];
          if (list === pendingCues ? v.lane !== lane || !matches(v.p) : !matches(v)) continue;
          if (list !== pendingCues) stopV(v, mx(.005, ms / 1000));
          list.splice(i, 1);
          n++;
        }
      }
      rec({ cueId: 'audio_choke', cell, kind, chokeMs: ms, choked: n }); return n;
    },
    setMusicState: sms, enterPauseMuffle: () => sms(S5a), enterAudioAudition: () => sms(S5b), enterScrapbookReprise: () => sms(S5c), exitPauseOrDrawer: () => sms(pSt || S1),
    setMusicEnabled: (en, { audition: au = true } = {}) => setP('pref_music_enabled', 'musicEnabled', mEn = !!en, .04, au),
    setMusicVolume: (v, { audition: au = true } = {}) => setP('pref_music_volume', 'musicVolume', mV = cl01(v), .03, au),
    setSfxEnabled: (en) => setP('pref_sfx_enabled', 'sfxEnabled', sEn = !!en, .02),
    setSfxVolume(v, { audition: au = true, nowMs: nm } = {}) {
      sV = cl01(v); mAud(au); syncLv(.02); let af = false; const tm = rateNow(nm);
      if (au && sEn && sV > 0 && tm - lA >= SLIDER_AUDITION_THROTTLE_MS) { lA = tm; playCue(SX[0], { digit: 7, col: 4, shortAdsr: true, auditionTap: true, timeMs: nm }); af = true; }
      return { sfxVolume: sV, musicState: mSt, auditionFired: af };
    },
    applyTheme: apTh, setReducedMotion: setRm, setPureNewsprint: (v) => (pn = v == null ? null : !!v, ePn()),
    updateGameContext({ phase: ph, stampContact, progress: pr = 0, dominoFlowActive, emptyCells: ec = 81, conflicts: cf = 0, relaxedMode: rx = false, pureNewsprint: pI, hintActive: ha = false, mode: md, idleMs: im } = {}) {
      if (pI !== undefined) pn = !!pI;
      if (md !== undefined) gMode = (md === 'vein' || md === 'thermal_vein' || md === true) ? 'vein' : 'classic';
      if (im !== undefined) gIdleMs = mx(0, Number(im) || 0);
      if (ph === 'COVER_IDLE') { prevHintActive = false; return sms(S0); }
      if (ph === 'VICTORY_ANTICIPATE' || (ph === 'VICTORY_STAMP_IMPACT' && !stampContact)) {
        prevHintActive = false;
        if (!vAnt) { vAnt = true; stopMT(); stopAmb(.08); g?.setStateFilter(1e-4, 900, 160); rec({ cueId: 'victory_breath_hush' }); }
        return mSt;
      }
      if (ph === 'VICTORY_STAMP_IMPACT' || ph === 'VICTORY_RIBBON_SETTLE' || ph === 'SOLVED_SUMMARY') {
        prevHintActive = false;
        return sms(S4, { rampMs: vAnt ? 20 : null, consume: ph !== 'VICTORY_STAMP_IMPACT' && mSt !== S4 });
      }
      if (ph === 'PAUSED_CURTAIN') { prevHintActive = false; return mSt === S5b ? mSt : sms(S5a); }
      const nx = dominoFlowActive ?? (!rx && !ePn() && cf === 0 && ec > 0 && ec <= 18) ? S3 : pr <= .25 ? S1 : S2;
      const nextHint = Boolean(ha), stateChanged = nx !== mSt, hintChanged = nextHint !== prevHintActive;
      sms(nx, { forceFilter: !stateChanged && hintChanged && !nextHint });
      if (nextHint && (stateChanged || hintChanged)) g?.setStateFilter(dbG(-3), 1600, 140);
      prevHintActive = nextHint;
      return mSt;
    },
    playCue, playVictoryBeat2Shear: (clip, x = {}) => playCue(SX[23], { ...x, newlyUnlockedClipping: clip ?? null }),
    logTrace: (e = {}) => rec({ suppressedLive: true, ...e }),
    audioTrace() { const o = [], s = rC < 64 ? 0 : rH; for (let i = 0; i < rC; i++) o.push(ring[(s + i) & 63]); return o; },
    onSystemBarrier(r, o = {}) {
      if (r === 'visibilitychange' || r === 'blur') hide(0); else if (r === 'pagehide') hide(1);
      else if (r === 'pause' && !o.settledVictory && mSt !== S5b) sms(S5a);
      else if (r === 'newGame' || r === 'editionSwitch' || r === 'setState') resetMusicPhraseState({ resetIdle: true });
      else if (r === 'reducedMotionChange' && 'reducedMotion' in o) setRm(o.reducedMotion); else if (r === 'applyTheme' && o.theme) apTh(o.theme);
      if (o.settledVictory) sms(S4, { consume: true });
      rec({ cueId: 'system_barrier', reason: r });
    },
    getState: () => ({
      audioAvailable: av, unlocked: unl, needsResume: nRes, contextState: ctx?.state || 'uninitialized', sampleRate: ctx?.sampleRate ?? null,
      suspendEpoch: ep, theme: th, mode: gMode, activeKey: AK[th], musicState: mSt, prePauseState: pSt, sfxEnabled: sEn, sfxVolume: sV, musicEnabled: mEn, musicVolume: mV,
      ambienceActive: Boolean(amb), ambienceBed: amb?.bed || null, idleMs: gIdleMs, victoryTagPlayed: vTagPlayed, victoryAnticipating: vAnt, pendingCueCount: pendingCues.length,
      reducedMotion: rm, pureNewsprint: ePn(), limiterCeiling: LIMITER_CEILING, limiterKnee: LIMITER_KNEE,
      activeVoices: O.fromEntries(O.entries(ln).map(([k, a]) => [k, a.length])),
    }),
    getGraph: () => g,
    dispose() { us?.(); stopMT(); stopAmb(0); clrS(); pendingCues.length = 0; resumePending = false; clearVoices(.005); tryC(() => ctx?.close?.()?.catch?.(() => {})); ctx = g = null; av = false; },
    audioList: () => ({ music: [...MT], ambience: [...AM], sfx: [...SX, ...MX] }),
    async audioRender(name, sec = 2, wW = false, ro = undefined) {
      const o = ro || {}, OC = o.OfflineAudioContext || o0.OfflineAudioContext || G.OfflineAudioContext || G.webkitOfflineAudioContext;
      if (!OC) throw new Error('OfflineAudioContext unavailable');
      const sr = mx(8000, M.round(o.rate || 44100)), mi = MT.indexOf(name), ai = AM.indexOf(name), iM = MX.includes(name), sd = o.seed ?? 0x1924A1, r0 = !!o.reducedMotion;
      const dur = mx(.25, Number(sec) || (mi >= 0 ? 64 : ai >= 0 ? 30 : iM ? 4 : 1.5)), lv = resolveRenderLevels(ro), rTh = nTh(o.theme || (mi === 1 || ai === 1 ? NL : th));
      const oc = new OC(2, M.ceil(sr * dur), sr), og = buildAudioGraph(oc, { ...lv, theme: rTh }, { theme: rTh, seed: sd });
      const built = mi >= 0 ? scheduleMusicPiece(og, name, dur, sd) : ai === 2 ? schedReel(og, dur, r0) : ai >= 0 ? schedAmb(og, name, dur) : iM ? schedMix(og, name, dur, sd) : (synthCue(og, name, .05, { digit: o.digit ?? 4, col: o.col ?? 4, theme: rTh, reducedMotion: r0 }), { cue: name });
      const buf = await oc.startRendering(), L = buf.getChannelData(0), R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L;
      return analyzeAudioBuffer(L, R, sr, dur, { wantWav: !!wW, built, name, levels: { sfx: lv.sfx, music: lv.music } });
    },
  };
}
