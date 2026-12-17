export const tests = [{
  name: 'Intentional archive jumps return to the requested clipping and ledger caller',
  reducedMotion: true,
  async run(t) {
    const p = t.page;
    await t.game('newGame', {free:true, mode:'classic', tier:'easy', issueId:41});
    await t.game('act','triggerVictory');
    await t.game('act','animAt',(await t.state()).animClockMs + 1600);
    await t.game('act','animAt',null);
    await p.press('#keepsake-clipping-btn','Enter');
    async function inspect(selector) {
      const state = await p.locator(selector).evaluate(el => {
        const rect = el.getBoundingClientRect(), panel = el.closest('.drawer-body') || document.querySelector('#drawer-pressroom');
        const view = panel.getBoundingClientRect();
        return {focused:el===document.activeElement, title:el.innerText, top:rect.top, scroll:panel.scrollTop,
          visible:rect.bottom>view.top && rect.top<view.bottom && rect.height>0};
      });
      t.log(JSON.stringify(state));
      t.expect(state.visible && state.title.length>0, selector+' in view');
      return state.focused;
    }
    for (const selector of ['#btn-close-pressroom','#btn-back-solved','#sb-tab-all']) await inspect(selector);
    for (const [caller,target] of [['[data-clip-id="26"]','#scrapbook-reader [role=heading]'],
        ['[data-clip-id="1"]','.clip-reader-title'],['#btn-jump-ledgers','#scrapbook-ledgers-section h3']]) {
      await p.press(caller,'Enter');
      t.expect(await p.locator(target).count() === 1, 'one named heading');
      t.expect(await inspect(target), 'focused destination');
      await p.keyboard.press('Shift+Tab');
      t.expect(await inspect(caller), 'focused caller');
      t.equal((await t.state()).readClippings,[1],'only earned story read');
    }
  },
}]);
