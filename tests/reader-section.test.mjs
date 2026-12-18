import { getClippingById } from '../src/data/clippings.js';

export const tests = [false, true].map(keyboard => ({
  name: `Section changes keep only compatible articles by ${keyboard ? 'keyboard' : 'pointer'}`,
  reducedMotion: true,
  initScript: () => {
    const now = performance.now.bind(performance);
    window.cueOffset = 0;
    performance.now = () => window.fixedKeyClock ?? now() + window.cueOffset;
  },
  async run(t) {
    const p = t.page;
    const activate = selector => keyboard ? p.press(selector, 'Enter')
      : t.viewport === 'mobile' ? p.tap(selector) : p.click(selector);
    if (keyboard) {
      await p.evaluate(() => localStorage.setItem('hsg-sudoku:save:v1', JSON.stringify({
        schemaVersion: 1, revision: 5, tabId: 'reader', updatedAt: Date.now(),
        activeSlotIndex: 0, slots: [null, null, null], attemptFlags: {},
        clippings: { unlocked: [8], read: [], claimedInstanceIds: [] },
      })));
      await p.reload();
      await t.waitIdle();
    }
    await t.game('newGame', { mode: 'classic', tier: 'easy', dateKey: '2026-12-12' });
    await t.game('act', 'triggerVictory');
    await t.game('act', 'animAt', (await t.state()).animClockMs + 1600);
    await t.game('act', 'animAt', null);
    const issue = (await t.state()).puzzleInstanceId;
    const open = () => activate('#keepsake-clipping-btn');
    await open();
    t.equal((await t.state()).unlockedClippings.includes(8), keyboard, 'unread fixture present only for keyboard');
    let beat = 'all';
    async function inspect(reader, since = null, changed = false) {
      const a = await p.evaluate(since => {
        const root = document.querySelector('#scrapbook-reader');
        const cards = [...document.querySelectorAll('.clip-card')];
        const ids = list => list.map(c => Number(c.dataset.clipId));
        return {
          selected: document.querySelector('.chip-filter[aria-selected=true]').dataset.beat,
          labelled: document.querySelector('#scrapbook-panel').getAttribute('aria-labelledby'),
          focus: document.activeElement.id, read: window.__game.getState().readClippings,
          cards: ids(cards), marked: ids(cards.filter(c => c.matches('.is-selected'))),
          current: ids(cards.filter(c => c.ariaCurrent === 'true')),
          reader: root.hidden ? null : Number(root.querySelector('.clip-era').textContent.match(/#(\d+)/)[1]),
          title: root.hidden ? '' : root.querySelector('.clip-reader-title')?.textContent || '',
          cues: window.__game.audioTrace().filter(e => e.seq > since && e.cueId === 'sfx_ui_keycap' && !e.flushedFromQueue).map(e => e.suppressed),
        };
      }, since);
      t.log(JSON.stringify(a));
      t.equal(a.selected, beat, 'selected section');
      t.equal(a.labelled, 'sb-tab-' + beat, 'labelled panel');
      t.equal(a.cards, Array.from({ length: beat === 'all' ? 28 : 7 }, (_, i) => (beat === 'all' ? 0 : (beat - 1) * 7) + i + 1), 'matching cards');
      t.equal(a.read, [1], 'only first article read');
      t.equal(a.reader, reader, 'reader matches section');
      t.equal(a.title, reader === 1 ? getClippingById(1).headline : '', 'visible headline');
      for (const key of ['marked', 'current']) t.equal(a[key], reader ? [reader] : [], key + ' card');
      if (since !== null) {
        t.equal(a.focus, a.labelled, 'focused filter');
        t.equal(a.cues, changed ? [false] : [], 'one audible key cue per change');
      }
    }
    async function change(next, reader, key) {
      const since = await p.evaluate(() => {
        window.cueOffset += 100; // Exercise separate actions outside the keycap debounce.
        return window.__game.audioTrace().at(-1)?.seq || 0;
      });
      if (keyboard) await p.press('#sb-tab-' + beat, key);
      else await activate('#sb-tab-' + next);
      const changed = next !== beat;
      beat = next;
      await inspect(reader, since, changed);
    }
    await inspect(1);
    await change('1', 1, 'ArrowRight');
    if (!keyboard) await t.shot('waters-reader');
    await change('all', 1, 'Home');
    await change('4', null, 'End');
    if (!keyboard) await t.shot('legends-cards');
    await change('4', null, 'End');
    await activate('[data-clip-id="26"]');
    await inspect(26);
    await change('all', 26, 'Home');
    await change('1', null, 'ArrowRight');
    await change('all', null, 'Home');
    await activate('[data-clip-id="1"]');
    await inspect(1);
    if (keyboard) {
      await change('1', 1, 'ArrowRight');
      await change('2', null, 'ArrowRight');
    }
    await change('3', null, 'ArrowRight');
    await change('all', null, 'Home');
    await activate('#btn-back-solved');
    t.equal((await t.state()).puzzleInstanceId, issue, 'return to same issue');
    await open();
    await inspect(1);
    const controls = await p.evaluate(() => ['btn-back-solved', 'scrapbook-filters'].every(id => {
      const b = document.getElementById(id), frame = b.closest('.drawer-body').getBoundingClientRect();
      const r = b.getBoundingClientRect();
      return r.top >= frame.top && r.bottom <= frame.bottom;
    }));
    t.expect(controls, 'Back and tabs visible after reopening');
    const burst = await p.evaluate(()=>{
      document.querySelector('.chip-filter[aria-selected=true]').focus();
      window.fixedKeyClock=performance.now()+100;
      const start=window.__game.audioTrace().at(-1).seq;
      for(let i=0;i<3;i++) document.querySelector('.chip-filter[aria-selected=true]')
        .dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,repeat:i>0}));
      delete window.fixedKeyClock;
      return window.__game.audioTrace().filter(e=>e.seq>start && e.cueId==='sfx_ui_keycap' && !e.flushedFromQueue).length;
    });
    t.equal(burst,1,'held changes share one keycap');
    t.equal(await p.evaluate(()=>document.activeElement.id),'sb-tab-3','held arrow moved three sections');
    await t.game('act','setPrefs',{sfxEnabled:false,musicEnabled:false});
    const since=await p.evaluate(()=>{
      window.cueOffset+=300;
      return window.__game.audioTrace().at(-1).seq;
    });
    if(keyboard) await p.press('.chip-filter[aria-selected=true]','Home');
    else await activate('#sb-tab-all');
    const muted=await p.evaluate(since=>({
      selected:document.querySelector('.chip-filter[aria-selected=true]').id,
      focus:document.activeElement.id,
      cues:window.__game.audioTrace().filter(e=>e.seq>since && e.cueId==='sfx_ui_keycap').map(e=>e.reason)
    }),since);
    t.log(JSON.stringify({burst,muted}));
    t.equal(muted,{selected:'sb-tab-all',focus:'sb-tab-all',cues:['sfx_muted']},'muted selection and focus');
  },
}));
