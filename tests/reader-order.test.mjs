import { getClippingById } from '../src/data/clippings.js';
import { formatLockedMorgueStub } from '../src/ui/broadsheet-ui.js';

const order = 'Each fresh solve adds one story. The Press chooses the order, so this story may come later.';

export const tests = ['classic', 'vein'].map(mode => ({
  name: `Locked story guidance before a Classic and a second ${mode} issue`,
  reducedMotion: true,
  async run(t) {
    const p = t.page, mobile = t.viewport === 'mobile';
    const use = selector => mobile ? p.tap(selector) : p.click(selector);
    async function inspect(id, unlocked) {
      await use(`[data-clip-id="${id}"]`);
      await p.waitForFunction(id => document.querySelector('#sr-polite').textContent.startsWith('Clipping #' + id + ' locked.'), id);
      const result = await p.evaluate(() => {
        const stub = document.querySelector('#scrapbook-reader .clip-morgue-stub');
        const note = stub.nextElementSibling;
        const s = window.__game.getState();
        return {
          story: document.querySelector('.clip-card.is-selected').dataset.clipId,
          stub: stub.innerText, adjacent: note.innerText, speech: document.querySelector('#sr-polite').textContent,
          visible: note.checkVisibility() && note.getBoundingClientRect().height > 0,
          read: s.readClippings, unlocked: s.unlockedClippings, count: s.activeClipCount,
        };
      });
      t.log(JSON.stringify(result));
      const stub = formatLockedMorgueStub(getClippingById(id));
      t.equal(result.story, String(id), 'selected story');
      t.equal(result.stub, stub, 'original locked stub');
      t.expect(result.visible, 'adjacent note visible');
      t.equal(result.adjacent, order, 'printed selection order');
      t.equal(result.speech, `Clipping #${id} locked. ${stub} ${order}`, 'spoken selection order');
      t.equal(result.unlocked, unlocked, 'inspection awards nothing');
      t.equal(result.count, unlocked.length, 'archive count');
      t.equal(result.read, unlocked.length ? [1] : [], 'no unrelated reads');
    }
    async function solve(variant, issueId, expected, grant) {
      await t.game('newGame', { free: true, mode: variant, tier: 'easy', issueId });
      await t.game('act', 'triggerVictory');
      await t.game('act', 'animAt', (await t.state()).animClockMs + 1600);
      await t.game('act', 'animAt', null);
      const s = await t.state();
      t.log(JSON.stringify({ variant, issueId, unlocked: s.unlockedClippings, grant: s.newlyUnlockedClippingId, replay: s.practiceReplay }));
      t.equal(s.unlockedClippings, expected, 'actual collection');
      t.equal(s.newlyUnlockedClippingId, grant, 'actual grant');
      t.equal(s.practiceReplay, grant === null, 'same issue is practice');
    }
    await use('#cover-link-scrapbook');
    await inspect(26, []);
    if (mode === 'classic') await t.shot('locked-before-first');
    await use('#scrapbook-reader button');
    await solve('classic', 41, [1], 1);
    await use('#keepsake-clipping-btn');
    if (mobile) await use('#sb-tab-4');
    else await p.press('#sb-tab-all', 'End');
    t.equal(await p.evaluate(() => document.activeElement.id), 'sb-tab-4', 'Legends focused');
    t.expect(await p.isHidden('#scrapbook-reader'), 'Legends clears Alpha Fault');
    await inspect(26, [1]);
    if (mobile) await use('#sb-tab-all');
    else await p.press('#sb-tab-4', 'Home');
    await inspect(28, [1]);
    if (mode === 'classic') await t.shot('locked-after-first');
    await use('#btn-back-solved');
    await solve('classic', 41, [1], null);
    const next = mode === 'classic' ? 8 : 2;
    await solve(mode, 42, [1, next], next);
    await t.game('scene', 'scrapbook');
    await inspect(28, [1, next]);
  },
}));
