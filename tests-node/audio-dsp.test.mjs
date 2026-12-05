import test from 'node:test';
import assert from 'node:assert/strict';

import { BUDGETS, DEFAULT_PREFS } from '../src/core/config.js';
import { createRigContext } from '../src/core/rig-context.js';
import { getAudioStrokeLut } from '../src/render/glyph-rigs.js';
import {
  ACTIVE_KEY_REGISTRY,
  AUDIO_DEFAULTS,
  AUDIO_MUSIC_STATES,
  BUS_TRIMS,
  LIMITER_CEILING,
  LIMITER_CURVE_POINTS,
  LIMITER_K,
  LIMITER_KNEE,
  LIMITER_OVERSAMPLE,
  LIMITER_PRESCALE,
  LIMITER_WORST_GIBBS_FACTOR,
  ROOM_PROFILES,
  S5_PROFILES,
  SLIDER_AUDITION_THROTTLE_MS,
  TRACE_RING_SIZE,
  buildAudioGraph,
  buildLimiterCurve,
  computeColumnPan,
  createRagGrainBuffer,
  createWebAudioEngine,
  evalLimiterTransfer,
  midiToHz,
  rampParam,
  resolveScaleMidi,
} from '../src/audio/webaudio-engine.js';

function makeFakeParam(initial = 0) {
  const ops = [];
  let val = initial;
  return {
    get value() { return val; },
    set value(v) { val = v; ops.push({ op: 'set', v }); },
    cancelScheduledValues(t) { ops.push({ op: 'cancel', t }); },
    setValueAtTime(v, t) { val = v; ops.push({ op: 'setAt', v, t }); },
    linearRampToValueAtTime(v, t) { val = v; ops.push({ op: 'linRamp', v, t }); },
    exponentialRampToValueAtTime(v, t) { val = v; ops.push({ op: 'expRamp', v, t }); },
    setValueCurveAtTime(curve, t, dur) { ops.push({ op: 'curve', curve: Float32Array.from(curve), t, dur }); },
    ops,
  };
}

function createFakeAudioContextClass({ sampleRate = 44100, initialState = 'suspended' } = {}) {
  const instances = [];
  class FakeAudioContext {
    constructor() {
      this.sampleRate = sampleRate;
      this.currentTime = 1.0;
      this.state = initialState;
      this.destination = { kind: 'destination' };
      this.nodes = [];
      this.listeners = new Map();
      this.resumeCalls = 0;
      this.suspendCalls = 0;
      this.closeCalls = 0;
      instances.push(this);
    }
    addEventListener(ev, fn) {
      if (!this.listeners.has(ev)) this.listeners.set(ev, new Set());
      this.listeners.get(ev).add(fn);
    }
    removeEventListener(ev, fn) { this.listeners.get(ev)?.delete(fn); }
    setState(next) {
      this.state = next;
      for (const fn of this.listeners.get('statechange') || []) fn({ type: 'statechange' });
    }
    resume() {
      this.resumeCalls++;
      this.setState('running');
      return Promise.resolve();
    }
    suspend() {
      this.suspendCalls++;
      this.setState('suspended');
      return Promise.resolve();
    }
    close() {
      this.closeCalls++;
      this.setState('closed');
      return Promise.resolve();
    }
    createConvolver() {
      throw new Error('ConvolverNode is banned (CD-WF4-08)');
    }
    createBuffer(channels, length, sr) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { numberOfChannels: channels, length, sampleRate: sr, getChannelData: (c) => data[c] };
    }
    createGain() {
      const n = { kind: 'gain', gain: makeFakeParam(1), connections: [], connect(d) { this.connections.push(d); return d; } };
      this.nodes.push(n);
      return n;
    }
    createBiquadFilter() {
      const n = { kind: 'biquad', type: 'lowpass', frequency: makeFakeParam(350), Q: makeFakeParam(1), gain: makeFakeParam(0), connections: [], connect(d) { this.connections.push(d); return d; } };
      this.nodes.push(n);
      return n;
    }
    createDelay(maxDelay = 1) {
      const n = { kind: 'delay', maxDelay, delayTime: makeFakeParam(0), connections: [], connect(d) { this.connections.push(d); return d; } };
      this.nodes.push(n);
      return n;
    }
    createStereoPanner() {
      const n = { kind: 'panner', pan: makeFakeParam(0), connections: [], connect(d) { this.connections.push(d); return d; } };
      this.nodes.push(n);
      return n;
    }
    createDynamicsCompressor() {
      const n = {
        kind: 'compressor',
        threshold: makeFakeParam(-24),
        knee: makeFakeParam(30),
        ratio: makeFakeParam(12),
        attack: makeFakeParam(0.003),
        release: makeFakeParam(0.25),
        connections: [],
        connect(d) { this.connections.push(d); return d; },
      };
      this.nodes.push(n);
      return n;
    }
    createWaveShaper() {
      const n = { kind: 'waveshaper', curve: null, oversample: 'none', connections: [], connect(d) { this.connections.push(d); return d; } };
      this.nodes.push(n);
      return n;
    }
    createBufferSource() {
      const n = {
        kind: 'bufferSource',
        buffer: null,
        loop: false,
        startedAt: null,
        offset: 0,
        stoppedAt: null,
        connections: [],
        connect(d) { this.connections.push(d); return d; },
        start(t = 0, off = 0) { this.startedAt = t; this.offset = off; },
        stop(t = 0) { this.stoppedAt = t; },
      };
      this.nodes.push(n);
      return n;
    }
    createOscillator() {
      const n = {
        kind: 'oscillator',
        type: 'sine',
        frequency: makeFakeParam(440),
        detune: makeFakeParam(0),
        startedAt: null,
        stoppedAt: null,
        connections: [],
        connect(d) { this.connections.push(d); return d; },
        start(t = 0) { this.startedAt = t; },
        stop(t = 0) { this.stoppedAt = t; },
      };
      this.nodes.push(n);
      return n;
    }
  }
  return { FakeAudioContext, instances };
}

function createFakeBrowserEnv() {
  const winListeners = [];
  const docListeners = [];
  const doc = {
    visibilityState: 'visible',
    hidden: false,
    addEventListener(ev, fn, opts) { docListeners.push({ ev, fn, opts }); },
    removeEventListener(ev, fn) {
      for (let i = docListeners.length - 1; i >= 0; i--) if (docListeners[i].ev === ev && docListeners[i].fn === fn) docListeners.splice(i, 1);
    },
    emit(ev) { for (const l of docListeners.filter((x) => x.ev === ev)) l.fn(); },
  };
  const win = {
    addEventListener(ev, fn, opts) { winListeners.push({ ev, fn, opts }); },
    removeEventListener(ev, fn) {
      for (let i = winListeners.length - 1; i >= 0; i--) if (winListeners[i].ev === ev && winListeners[i].fn === fn) winListeners.splice(i, 1);
    },
    emit(ev) { for (const l of winListeners.filter((x) => x.ev === ev)) l.fn(); },
  };
  return { window: win, document: doc, winListeners, docListeners };
}

// ============================================================================
// W6-S5-01: C = 0.851 WaveShaper Limiter Math, Sample-Rate-Agnostic DSP Graph,
//           iOS 'interrupted' Lifecycle, suspendEpoch & S5a/S5b/S5c States
// ============================================================================

test('W6-S5-01: C = 0.851 WaveShaper curve has 0% THD <= 0.70, odd symmetry, and <= 0.927 Gibbs bound (< 0.95)', () => {
  assert.equal(LIMITER_CEILING, 0.851);
  assert.equal(LIMITER_CEILING, BUDGETS.audioLimiterCeiling);
  assert.equal(LIMITER_KNEE, 0.70);
  assert.equal(LIMITER_PRESCALE, 0.25);
  assert.equal(LIMITER_K, 4.0);
  assert.equal(LIMITER_CURVE_POINTS, 4096);
  assert.equal(LIMITER_OVERSAMPLE, '2x');

  // Exact linear unity gain (0.0% THD) for all |x| <= 0.70
  for (const x of [-0.70, -0.68, -0.45, -0.22, 0, 0.22, 0.45, 0.68, 0.70]) {
    assert.equal(evalLimiterTransfer(x), x, `linear knee violated at x=${x}`);
  }

  // Smooth saturation above 0.70 strictly bounded by C = 0.851 (saturates in float64 by x >= 4)
  let prev = 0.70;
  for (const x of [0.75, 0.90, 1.2, 2.0, 4.0, 10.0]) {
    const y = evalLimiterTransfer(x);
    assert.ok(x <= 2.0 ? y > prev : y >= prev, `monotonicity failed at x=${x}`);
    assert.ok(y <= LIMITER_CEILING, `ceiling exceeded at x=${x}: ${y}`);
    assert.equal(evalLimiterTransfer(-x), -y, `odd symmetry failed at x=${x}`);
    prev = y;
  }

  const curve = buildLimiterCurve();
  assert.equal(curve.length, 4096);
  let maxAbs = 0;
  for (let i = 0; i < curve.length; i++) {
    const symErr = Math.abs(curve[i] + curve[curve.length - 1 - i]);
    assert.ok(symErr < 1e-6, `odd symmetry broken at idx=${i}: err=${symErr}`);
    if (Math.abs(curve[i]) > maxAbs) maxAbs = Math.abs(curve[i]);
  }
  // Exact 0.0 interpolated midpoint between indices 2047 & 2048
  assert.equal(curve[2047] + curve[2048], 0);
  assert.ok(maxAbs <= LIMITER_CEILING + 1e-6);

  // Worst-case 8.95% 2x FIR Gibbs step overshoot stays strictly <= 0.9272 < 0.95
  const worstGibbs = maxAbs * LIMITER_WORST_GIBBS_FACTOR;
  assert.ok(worstGibbs <= 0.928, `worst 2x Gibbs ${worstGibbs} exceeded 0.928`);
  assert.ok(worstGibbs < BUDGETS.audioPeakGate, `worst 2x Gibbs ${worstGibbs} >= 0.95`);
});

test('W6-S5-01: Sample-rate-agnostic buildAudioGraph (44.1/48/22.05 kHz), 4-tap DelayNode room glue (0 ConvolverNode) & OQ-WF4-01 defaults', () => {
  assert.equal(AUDIO_DEFAULTS.musicEnabled, false);
  assert.equal(AUDIO_DEFAULTS.sfxEnabled, true);
  assert.equal(AUDIO_DEFAULTS.sfxVolume, 0.75);
  assert.equal(AUDIO_DEFAULTS.musicVolume, 0.40);
  assert.equal(AUDIO_DEFAULTS.musicEnabled, DEFAULT_PREFS.musicEnabled);

  for (const sr of [44100, 48000, 22050]) {
    const { FakeAudioContext } = createFakeAudioContextClass({ sampleRate: sr });
    const ctx = new FakeAudioContext();
    const graph = buildAudioGraph(ctx, { sfx: 0.75, music: 0.40 }, { theme: 'daylight' });

    assert.equal(graph.hasConvolver, false);
    assert.equal(graph.sampleRate, sr);
    assert.equal(graph.ragBuffer.sampleRate, sr);
    assert.equal(graph.ragBuffer.length, sr);
    assert.equal(graph.roomDay.delays.length, 4);
    assert.equal(graph.roomNight.delays.length, 4);
    assert.deepEqual(
      graph.roomDay.delays.map((d) => Number((d.delayTime.value * 1000).toFixed(1))),
      [...ROOM_PROFILES.daylight.tapsMs],
    );
    assert.deepEqual(
      graph.roomNight.delays.map((d) => Number((d.delayTime.value * 1000).toFixed(1))),
      [...ROOM_PROFILES.night_lamp.tapsMs],
    );
    assert.equal(graph.preScaleGain.gain.value, LIMITER_PRESCALE);
    assert.equal(graph.limiter.oversample, '2x');
    assert.equal(graph.limiter.curve.length, 4096);
    assert.equal(graph.sfxTrim.gain.value, BUS_TRIMS.sfx);
    assert.equal(graph.uiTrim.gain.value, BUS_TRIMS.ui);
    assert.equal(graph.musicTrim.gain.value, BUS_TRIMS.music);
    assert.equal(graph.roomReturnTrim.gain.value, BUS_TRIMS.roomReturn);

    // Equal-power room crossfade & polarity LPF update on theme switch
    assert.equal(graph.roomDay.wetGain.gain.value, ROOM_PROFILES.daylight.wet);
    assert.equal(graph.roomNight.wetGain.gain.value, 0);
    assert.equal(graph.musicPolarityLpf.frequency.value, 4200);
    graph.setTheme('night_lamp', 250);
    assert.equal(graph.roomDay.wetGain.gain.value, 0);
    assert.equal(graph.roomNight.wetGain.gain.value, ROOM_PROFILES.night_lamp.wet);
    assert.equal(graph.musicPolarityLpf.frequency.value, 2600);
  }

  // Shared ACTIVE_KEY_REGISTRY Daylight D Major <-> Night Lamp G Major
  assert.equal(ACTIVE_KEY_REGISTRY.daylight.rootMidi, 62);
  assert.equal(ACTIVE_KEY_REGISTRY.night_lamp.rootMidi, 67);
  assert.equal(resolveScaleMidi('daylight', 0), 62);
  assert.equal(resolveScaleMidi('night_lamp', 0), 67);
  assert.ok(Math.abs(midiToHz(69) - 440) < 1e-9);
  assert.equal(computeColumnPan(0), -0.28);
  assert.equal(computeColumnPan(4), 0);
  assert.equal(computeColumnPan(8), 0.28);
});

test('W6-S5-01: Capture-phase first-gesture unlock, iOS interrupted statechange recovery & atomic suspendEpoch guard', () => {
  const { FakeAudioContext, instances } = createFakeAudioContextClass({ sampleRate: 48000, initialState: 'suspended' });
  const env = createFakeBrowserEnv();
  const timers = [];
  const fakeSetTimeout = (fn, ms) => { const id = { fn, ms, cleared: false }; timers.push(id); return id; };
  const fakeClearTimeout = (id) => { if (id) id.cleared = true; };

  const engine = createWebAudioEngine({
    AudioContext: FakeAudioContext,
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
  });
  engine.attachLifecycleListeners(env);

  // Verify capture-phase pointerdown & keydown listeners registered
  const pd = env.winListeners.find((l) => l.ev === 'pointerdown');
  const kd = env.winListeners.find((l) => l.ev === 'keydown');
  assert.equal(pd?.opts?.capture, true);
  assert.equal(kd?.opts?.capture, true);

  // First gesture unlocks AudioContext
  env.window.emit('pointerdown');
  assert.equal(instances.length, 1);
  const ctx = instances[0];
  assert.equal(ctx.state, 'running');
  assert.equal(ctx.resumeCalls, 1);
  assert.equal(engine.getState().audioAvailable, true);
  assert.equal(engine.getState().musicEnabled, false, 'OQ-WF4-01 musicEnabled defaults false');

  // iOS WebKit 'interrupted' statechange marks needsResume and recovers on next user gesture
  ctx.setState('interrupted');
  assert.equal(engine.getState().needsResume, true);
  assert.equal(engine.getState().contextState, 'interrupted');
  env.window.emit('keydown');
  assert.equal(ctx.state, 'running');
  assert.equal(ctx.resumeCalls, 2);
  assert.equal(engine.getState().needsResume, false);

  // Atomic suspendEpoch: rapid tab-hide followed by quick visible return cancels stale delayed suspend
  const epochBeforeHide = engine.getState().suspendEpoch;
  env.document.visibilityState = 'hidden';
  env.document.hidden = true;
  env.document.emit('visibilitychange');
  assert.ok(engine.getState().suspendEpoch > epochBeforeHide);
  assert.equal(timers.length, 1);
  assert.equal(ctx.suspendCalls, 0, 'tab hide ramps before suspending');

  // Verify rampParam called cancelScheduledValues -> setValueAtTime -> linearRampToValueAtTime
  const gateOps = engine.getGraph().masterGate.gain.ops;
  const lastThree = gateOps.slice(-3).map((x) => x.op);
  assert.deepEqual(lastThree, ['cancel', 'setAt', 'linRamp']);

  // Tab returns BEFORE delayed suspend fires -> epoch advances, stale timer must NOT suspend ctx
  env.document.visibilityState = 'visible';
  env.document.hidden = false;
  env.document.emit('visibilitychange');
  assert.equal(timers[0].cleared, true);
  timers[0].fn(); // Even if invoked late, epoch guard blocks stale suspend!
  assert.equal(ctx.suspendCalls, 0);
  assert.equal(ctx.state, 'running');

  // Uncancelled tab-hide DOES suspend ctx after ramp
  env.document.visibilityState = 'hidden';
  env.document.emit('visibilitychange');
  assert.equal(timers.length, 2);
  timers[1].fn();
  assert.equal(ctx.suspendCalls, 1);
  assert.equal(ctx.state, 'suspended');

  // pagehide suspends synchronously without waiting for a timer
  env.window.emit('pointerdown');
  assert.equal(ctx.state, 'running');
  const prevSuspend = ctx.suspendCalls;
  env.window.emit('pagehide');
  assert.equal(ctx.suspendCalls, prevSuspend + 1);
  assert.equal(ctx.state, 'suspended');

  engine.dispose();
});

test('W6-S5-01: Partitioned S5a/S5b/S5c audio states, 150 ms unmuffled audition & >=180 ms throttled live SFX tap', () => {
  const { FakeAudioContext } = createFakeAudioContextClass({ sampleRate: 44100, initialState: 'running' });
  let clockMs = 1000;
  const engine = createWebAudioEngine({
    AudioContext: FakeAudioContext,
    rigContext: createRigContext(),
    nowMs: () => clockMs,
  });
  engine.unlock();
  const g = engine.getGraph();

  // Start in Desk S2_DEEP_FOCUS -> enter Pause S5a_PAUSED_MUFFLE (-10 dB / 900 Hz LP)
  engine.updateGameContext({ phase: 'DESK_ACTIVE', progress: 0.45, emptyCells: 40, conflicts: 0 });
  assert.equal(engine.getState().musicState, AUDIO_MUSIC_STATES.S2_DEEP_FOCUS);

  engine.enterPauseMuffle();
  assert.equal(engine.getState().musicState, AUDIO_MUSIC_STATES.S5a_PAUSED_MUFFLE);
  assert.ok(Math.abs(g.musicStateGain.gain.value - S5_PROFILES.S5a_PAUSED_MUFFLE.gain) < 1e-5);
  assert.equal(g.musicStateFilter.frequency.value, 900);

  // Toggling Music ON while paused transitions smoothly (150 ms) into S5b_AUDIO_AUDITION (0 dB / 20 kHz flat LP)
  const mOn = engine.setMusicEnabled(true);
  assert.equal(mOn.musicState, AUDIO_MUSIC_STATES.S5b_AUDIO_AUDITION);
  assert.equal(g.musicStateGain.gain.value, 1.0);
  assert.equal(g.musicStateFilter.frequency.value, 20000);
  const lastStateRamp = g.musicStateFilter.frequency.ops.slice(-2);
  assert.ok(Math.abs((lastStateRamp[1].t - lastStateRamp[0].t) - 0.15) < 1e-6, 'S5b ramp must be 150 ms');

  // Dragging Music slider from S5a also enters S5b_AUDIO_AUDITION
  engine.enterPauseMuffle();
  const mVol = engine.setMusicVolume(0.55);
  assert.equal(mVol.musicState, AUDIO_MUSIC_STATES.S5b_AUDIO_AUDITION);
  assert.equal(g.musicStateGain.gain.value, 1.0);
  assert.equal(g.musicStateFilter.frequency.value, 20000);

  // Dragging SFX slider enters S5b AND fires >= 180 ms throttled live #2 graphite audition tap
  engine.enterPauseMuffle();
  const s1 = engine.setSfxVolume(0.80, { nowMs: 2000 });
  assert.equal(s1.musicState, AUDIO_MUSIC_STATES.S5b_AUDIO_AUDITION);
  assert.equal(s1.auditionFired, true);
  // 100 ms later (< 180 ms) -> throttled
  const s2 = engine.setSfxVolume(0.85, { nowMs: 2100 });
  assert.equal(s2.auditionFired, false);
  // 180 ms later (>= 180 ms) -> fires again
  const s3 = engine.setSfxVolume(0.90, { nowMs: 2000 + SLIDER_AUDITION_THROTTLE_MS });
  assert.equal(s3.auditionFired, true);

  // S5c_SCRAPBOOK_REPRISE sets -6 dB reprise without clashing with S5a
  engine.enterScrapbookReprise();
  assert.equal(engine.getState().musicState, AUDIO_MUSIC_STATES.S5c_SCRAPBOOK_REPRISE);
  assert.ok(Math.abs(g.musicStateGain.gain.value - S5_PROFILES.S5c_SCRAPBOOK_REPRISE.gain) < 1e-5);

  // Exiting pause/drawer restores prePauseState (S2_DEEP_FOCUS) cleanly at 0 dB
  engine.exitPauseOrDrawer();
  assert.equal(engine.getState().musicState, AUDIO_MUSIC_STATES.S2_DEEP_FOCUS);
  assert.equal(g.musicStateGain.gain.value, 1.0);

  // CD-WF4-12 & CD-WF6-03: S3_DOMINO_FLOW suppressed in Relaxed or Pure Newsprint, allowed in Standard clean endgame
  engine.updateGameContext({ phase: 'DESK_ACTIVE', progress: 0.85, emptyCells: 10, conflicts: 0, relaxedMode: true });
  assert.equal(engine.getState().musicState, AUDIO_MUSIC_STATES.S2_DEEP_FOCUS);
  engine.updateGameContext({ phase: 'DESK_ACTIVE', progress: 0.85, emptyCells: 10, conflicts: 0, relaxedMode: false, pureNewsprint: true });
  assert.equal(engine.getState().musicState, AUDIO_MUSIC_STATES.S2_DEEP_FOCUS);
  engine.updateGameContext({ phase: 'DESK_ACTIVE', progress: 0.85, emptyCells: 10, conflicts: 0, relaxedMode: false, pureNewsprint: false });
  assert.equal(engine.getState().musicState, AUDIO_MUSIC_STATES.S3_DOMINO_FLOW);

  // Verify LUT-driven '4' pen-lift gap scheduled on ctx.currentTime via setValueCurveAtTime
  const lut4 = getAudioStrokeLut(4, 0);
  const res4 = engine.playCue('sfx_inscribe_digit', { digit: 4, col: 6, cell: 15, lut: lut4 });
  assert.equal(res4.played, true);
  assert.equal(res4.scheduled, true);
  const curveOps = g.ctx.nodes.filter((n) => n.kind === 'gain').flatMap((n) => n.gain.ops.filter((o) => o.op === 'curve'));
  assert.ok(curveOps.length >= 3, 'graphite stroke should schedule LUT gain curves');
  const biteCurve = curveOps[curveOps.length - 3].curve;
  assert.ok(Math.min(...biteCurve) <= 0.0002, 'digit 4 28 ms pen-lift must drop graphite curve to near-zero');

  // Zero-GC 64-slot audioTrace ring buffer cap & graceful no-AudioContext fallback
  for (let i = 0; i < 80; i++) engine.logTrace({ cueId: `trace_${i}` });
  assert.equal(engine.audioTrace().length, TRACE_RING_SIZE);
  assert.equal(engine.audioTrace()[TRACE_RING_SIZE - 1].cueId, 'trace_79');

  const noAudioEngine = createWebAudioEngine({ AudioContext: null });
  assert.equal(noAudioEngine.unlock(), false);
  assert.equal(noAudioEngine.getState().audioAvailable, false);
  assert.equal(noAudioEngine.playCue('sfx_inscribe_digit', { digit: 1 }).played, true);

  // rampParam safety check
  const p = makeFakeParam(0.8);
  rampParam(p, 0.2, 0.05, 2.0);
  assert.deepEqual(p.ops.map((o) => o.op), ['cancel', 'setAt', 'linRamp']);
  assert.equal(p.value, 0.2);

  engine.dispose();
});
