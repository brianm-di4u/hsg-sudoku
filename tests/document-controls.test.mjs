const issue = { mode: 'classic', tier: 'easy', dateKey: '2026-12-12' };
const local = { inputStyle: 'digit_first', motionPref: 'full', theme: 'daylight', musicEnabled: true, musicVolume: .25, sfxEnabled: false, sfxVolume: .55 };
const other = { inputStyle: 'cell_first', motionPref: 'reduced', theme: 'night_lamp', musicEnabled: false, musicVolume: .45, sfxEnabled: true, sfxVolume: .2 };
const defaults = { inputStyle: 'smart', motionPref: 'system', theme: 'daylight', musicEnabled: false, musicVolume: .4, sfxEnabled: true, sfxVolume: .75 };

// Observe a parallel tap at the destination. Neither system volume nor game gain is changed.
function monitor() {
  const meter = window.meter = { writes: 0, starts: 0, ramps: [] };
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest, ...args) {
    if (dest === this.context.destination && this.context instanceof AudioContext) {
      const analyser = this.context.createAnalyser();
      connect.call(this, analyser);
      const samples = new Float32Array(analyser.fftSize);
      meter.ctx = this.context;
      meter.peak = () => {
        analyser.getFloatTimeDomainData(samples);
        return Math.max(...samples.map(Math.abs));
      };
    }
    return connect.call(this, dest, ...args);
  };
  const ramp = AudioParam.prototype.linearRampToValueAtTime;
  AudioParam.prototype.linearRampToValueAtTime = function (value, time) {
    meter.ramps.push({ param: this, value, time });
    return ramp.call(this, value, time);
  };
  for (const proto of [AudioBufferSourceNode.prototype, OscillatorNode.prototype]) {
    const start = proto.start;
    proto.start = function (...args) { meter.starts++; return start.apply(this, args); };
  }
  const write = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) {
    if (k === 'hsg-sudoku:save:v1') {
      meter.writes++;
      if (meter.block) throw new DOMException('full', 'QuotaExceededError');
    }
    return write.call(this, k, v);
  };
}

const state = page => page.evaluate(() => window.__game.getState());
const bytes = page => page.evaluate(() => localStorage.getItem('hsg-sudoku:save:v1'));
const act = (page, command, arg) => page.evaluate(([cmd, value]) => window.__game.act(cmd, value), [command, arg]);

async function secondTab(t) {
  const page = await t.page.context().newPage();
  await page.goto(t.page.url());
  await page.waitForFunction(() => !!window.__game);
  return page;
}

async function unlock(page) {
  await page.mouse.click(1, 1);
  await page.waitForFunction(() => window.meter.ctx?.state === 'running');
}

function contact(type) {
  const cell = document.querySelector('.grid-cell[data-cell="0"]');
  const key = document.querySelector('#desk-controls [data-digit="9"]');
  for (const [el, pointerId] of [[cell, 65], [key, 66]]) {
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new PointerEvent(type, {
      pointerId, pointerType: 'touch', bubbles: true, clientX: r.left + 16, clientY: r.top + 16,
    }));
  }
}

async function markMeter(page) {
  await page.evaluate(() => {
    const m = window.meter;
    m.writes = m.starts = m.ramps.length = 0;
    m.last = window.__game.audioTrace().at(-1)?.seq || 0;
  });
}

async function checkLevels(t, page, pref, expectQuiet) {
  const sx = pref.sfxEnabled ? pref.sfxVolume : 0, mu = pref.musicEnabled ? pref.musicVolume : 0;
  const expected = [sx, sx, sx, mu, mu];
  const bus = await page.evaluate(values => {
    const m = window.meter;
    const index = m.ramps.findIndex((r, i) => values.every((v, j) => m.ramps[i + j]?.value === v && m.ramps[i + j]?.time === r.time));
    m.outputs = index < 0 ? [] : m.ramps.slice(index, index + values.length);
    m.end = Math.max(m.ctx.currentTime, ...m.outputs.map(o => o.time));
    return index;
  }, expected);
  t.expect(bus >= 0, 'all five output ramps applied as one group');
  if (bus < 0) return;
  await page.waitForFunction(quiet => {
    const m = window.meter;
    return m.ctx.currentTime >= m.end && (!quiet || m.peak() < 1e-5);
  }, expectQuiet, { timeout: 5000 });
  const sample = await page.evaluate(() => {
    const m = window.meter;
    return { gains: m.outputs.map(o => +o.param.value.toFixed(3)), starts: m.starts, peak: m.peak(), writes: m.writes,
      events: window.__game.audioTrace().filter(e => e.seq > m.last).map(e => [e.cueId, e.auditionTap || false]) };
  });
  t.log('audio', JSON.stringify(sample));
  t.equal(sample.gains, expected, 'actual effect, stamp, key, music and ambience gains');
  t.expect(sample.events.every(([id, tap]) => !tap && id !== 'music_victory_tag'), 'no slider preview or replayed ending');
  t.equal(sample.writes, 0, 'synchronization made no storage writes');
  if (expectQuiet) t.expect(sample.peak < 1e-5, 'master output quiet');
}

async function controls(t, page, pref, reduced) {
  const actual = await page.evaluate(() => {
    const s = window.__game.getState(), a = s.audioState, ds = document.documentElement.dataset;
    const sel = key => document.querySelector('[data-pref="' + key + '"][aria-pressed="true"]')?.dataset.val;
    const sound = key => [document.getElementById('qs-' + key + '-toggle').getAttribute('aria-checked') === 'true',
      +document.getElementById('qs-' + key + '-slider').value / 100];
    return {
      motion: [s.motionPref, s.prefs.motionPref, sel('motionPref'), ds.motionPref, s.reducedMotion, a.reducedMotion, ds.motion],
      style: [s.inputStyle, s.prefs.inputStyle, sel('inputStyle')],
      theme: [ds.theme, s.theme, a.theme],
      visible: [...sound('sfx'), ...sound('music')],
      audio: [a.sfxEnabled, a.sfxVolume, a.musicEnabled, a.musicVolume],
      focus: document.activeElement.id, paused: s.explicitPaused, phase: s.deskPhase, score: a.musicState,
    };
  });
  t.log('controls', JSON.stringify(actual));
  const p = pref.motionPref, audio = [pref.sfxEnabled, pref.sfxVolume, pref.musicEnabled, pref.musicVolume];
  t.equal(actual.motion, [p, p, p, p, reduced, reduced, reduced ? 'reduced' : 'full'], 'visible and effective motion');
  t.equal(actual.style, Array(3).fill(pref.inputStyle), 'visible and effective input');
  t.equal(actual.theme, Array(3).fill(pref.theme), 'theme across render, prefs and audio');
  t.equal(actual.visible, audio, 'shown levels');
  t.equal(actual.audio, audio, 'engine levels');
}

// Use new pointer contacts, reading hand state before a frame can settle.
async function firstMark(t, page, pref, reduced) {
  const marked = await page.evaluate(() => {
    const g = window.__game;
    const cell = g.getState().grid.findIndex(x => !x);
    const tap = element => {
      const r = element.getBoundingClientRect();
      for (const type of ['pointerdown', 'pointerup']) element.dispatchEvent(new PointerEvent(type, {
        bubbles: true, pointerType: 'touch', pointerId: 11,
        clientX: r.left + r.width / 2, clientY: r.top + r.height / 2,
      }));
    };
    g.act('selectCell', { cell, toggleDeselect: false });
    const before = g.getState().undoDepth;
    tap(document.querySelector('#desk-controls [data-digit="9"]'));
    const pin = g.getState().digitFirstLocked;
    if (pin) tap(document.querySelector('.grid-cell[data-cell="' + cell + '"]'));
    const s = g.getState(), cue = g.audioTrace().filter(e => e.cueId === 'sfx_inscribe_digit').at(-1);
    return { pin, digit: s.grid[cell], delta: s.undoDepth - before, strokes: s.activeStrokes, hand: s.handMode,
      cue: [cue?.gain, !!cue?.scheduled, !!cue?.suppressed], audio: s.audioState.musicState, music: s.audioState.musicEnabled };
  });
  t.log('first mark', JSON.stringify(marked));
  t.equal([marked.pin, marked.digit, marked.delta], [pref.inputStyle === 'digit_first' ? 9 : 0, 9, 1], 'next input follows chosen style');
  t.equal([marked.hand, marked.strokes], reduced ? ['HAND_HIDDEN', 0] : ['NIB_WRITING', 1], 'next stroke follows chosen motion');
  t.equal(marked.cue, [pref.sfxEnabled ? pref.sfxVolume : 0, pref.sfxEnabled, !pref.sfxEnabled], 'next mark uses chosen sound');
  t.equal(marked.music, pref.musicEnabled, 'music remains as chosen');
}

async function clearPair(t) {
  const a = t.page;
  await t.game('newGame', issue);
  await unlock(a);
  await act(a, 'setPrefs', local);
  const b = await secondTab(t);
  await act(b, 'openDesk');
  await unlock(b);
  for (const page of [a, b]) {
    await act(page, 'lockDigit', 4);
    await page.evaluate(contact, 'pointerdown');
    await markMeter(page);
  }
  await act(a, 'clearAllData');
  await b.waitForFunction(() => window.__game.getState().screen === 'cover');
  for (const page of [a, b]) {
    await page.evaluate(contact, 'pointerup');
    const s = await state(page);
    t.equal([s.screen, s.puzzleInstanceId, s.controlsPointerId, s.boardPointerId, s.digitFirstLocked, s.audioState.musicState],
      ['cover', null, null, null, 0, 'S0_COVER_STILLNESS'], 'clean idle cover');
    t.equal(await bytes(page), null, 'nothing resurrected');
    await checkLevels(t, page, defaults, true);
    await act(page, 'openDrawer', 'pressroom');
    await controls(t, page, defaults, true);
    await act(page, 'closeDrawer');
  }
  for (const page of [a, b]) {
    await page.evaluate(spec => window.__game.newGame(spec), issue);
    await firstMark(t, page, defaults, true);
  }
  await b.close();
}

function conflict(name, choice, reverse = false, muted = false, blocked = false) {
  return {
    name, initScript: monitor, reducedMotion: reverse,
    async run(t) {
      const page = t.page, mine = reverse ? other : local, theirs = { ...(reverse ? local : other) };
      if (muted) theirs.musicEnabled = theirs.sfxEnabled = false;
      await t.game('newGame', issue);
      await unlock(page);
      await act(page, 'setPrefs', mine);
      if (muted) await act(page, 'toggleMute');
      await act(page, 'placeDigit', { cell: 0, digit: 9 });
      await act(page, 'selectCell', { cell: 1, toggleDeselect: false });
      await act(page, 'lockDigit', 4);
      await page.evaluate(contact, 'pointerdown');
      await act(page, 'pause');
      await act(page, 'openDrawer', 'pressroom');
      const b = await secondTab(t);
      await act(b, 'openDesk');
      await act(b, 'setPrefs', theirs);
      await act(b, 'placeDigit', { cell: 1, digit: 2 });
      await act(b, 'pause');
      const original = await bytes(b);
      await page.waitForFunction(rev => window.__game.getState().saveStatus.tabConflict?.diskRevision === rev, JSON.parse(original).revision);
      await markMeter(page);
      await page.evaluate(({ choice, blocked }) => {
        window.meter.block = blocked;
        const buttons = [...document.querySelectorAll('#pressroom-wire-actions button')];
        buttons.find(b => b.textContent === choice).click();
      }, { choice, blocked });
      await page.evaluate(contact, 'pointerup');
      const chosen = choice === 'Load Latest' ? theirs : mine;
      const s = await state(page);
      t.equal([s.explicitPaused, s.timerRunning, s.drawerOpen, s.controlsPointerId, s.boardPointerId],
        [true, false, 'pressroom', null, null], 'pause and settings retained, old input dropped');
      t.equal(s.undoDepth, choice === 'Load Latest' ? 2 : 1, 'chosen board history');
      if (choice === 'Load Latest') {
        t.equal(s.digitFirstLocked, 0, 'prior pin gone');
        t.equal(await bytes(page), original, 'no write on adoption');
        await checkLevels(t, page, chosen, true);
      }
      if (blocked) {
        t.expect(!!s.saveStatus.tabConflict, 'blocked write leaves the choice available');
        t.equal(await bytes(page), original, 'remote document not replaced on failed write');
      }
      await controls(t, page, chosen, chosen.motionPref === 'reduced');
      await act(page, 'closeDrawer');
      t.equal((await state(page)).explicitPaused, true, 'closing drawer preserves explicit pause');
      await act(page, 'resume');
      if (choice === 'Load Latest') {
        await page.emulateMedia({ reducedMotion: reverse ? 'no-preference' : 'reduce' });
        await page.waitForFunction(expected => window.__game.getState().osPrefersReduced === expected, !reverse);
        t.equal((await state(page)).reducedMotion, !reverse, 'explicit motion retained across OS change');
      }
      await firstMark(t, page, chosen, chosen.motionPref === 'reduced');
      if (muted) {
        await act(page, 'toggleMute');
        const a = (await state(page)).audioState;
        t.equal([a.sfxEnabled, a.musicEnabled], [true, false], 'first unmute forgets discarded music');
        await act(page, 'toggleMute');
        const c = (await state(page)).audioState;
        t.equal([c.sfxEnabled, c.musicEnabled], [false, false], 'mute again');
      }
      await b.close();
      if (!blocked && !muted && choice === 'Load Latest') await t.shot('adopt-' + chosen.theme);
    },
  };
}

export const tests = [
  { name: 'Local and remote reset agree on the first gesture', reducedMotion: true, initScript: monitor, run: clearPair },
  conflict('Adopt quieter Night Lamp while paused', 'Load Latest'),
  conflict('Adopt Full and Digit First under OS reduction', 'Load Latest', true),
  conflict('Adopt both off after muting a music-only draft', 'Load Latest', false, true),
  conflict('Keep Local retains its own controls', 'Keep Local'),
  conflict('Keep Local blocked by quota keeps the live draft', 'Keep Local', false, false, true),
  {
    name: 'Newer schema remains read-only, visible and playable',
    async run(t) {
      const saved = '{"schemaVersion":99,"untouched":true}';
      await t.page.evaluate(value => localStorage.setItem('hsg-sudoku:save:v1', value), saved);
      await t.page.reload();
      await t.page.waitForFunction(() => window.__game?.getState().saveReadOnly);
      await t.game('newGame', issue);
      await act(t.page, 'placeDigit', { cell: 0, digit: 9 });
      await act(t.page, 'pause');
      await act(t.page, 'openDrawer', 'pressroom');
      await act(t.page, 'clearAllData');
      const s = await t.state();
      t.equal([s.paused, s.undoDepth, s.saveReadOnly], [true, 1, true], 'session draft remains paused');
      t.expect(await t.page.locator('#pressroom-wire-banner').isVisible(), 'notice visible');
      t.expect(/read-only/.test(await t.page.locator('#pressroom-wire-text').innerText()), 'notice explains read-only status');
      t.equal(await bytes(t.page), saved, 'newer bytes unchanged');
    },
  },
];
