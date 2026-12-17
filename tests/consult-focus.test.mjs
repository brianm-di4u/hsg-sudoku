export const tests = ['hint','proofread'].flatMap(command => [false,true].map(pureNewsprint => ({
  name: 'Keyboard consultation ' + command + (pureNewsprint?' Pure':' Standard'),
  async run(t) {
    const {page} = t;
    const compact = t.viewport === 'mobile';
    await page.setViewportSize(compact ? {width:320,height:568} : {width:1280,height:800});
    const press = k=>page.keyboard.press(k);
    const caller = page.locator('[data-ctrl="'+command+'"]');
    const dock = page.locator('#consult-actions');
    const active = page.locator(':focus');
    for (const largePrint of [false,true]) {
      const tag = [command,pureNewsprint,largePrint].join('-');
      await t.game('newGame',{mode:'classic',tier:'easy',dateKey:largePrint?'2026-12-05':'2026-12-04'});
      const prefs = ()=>t.game('act','setPrefs',{pureNewsprint,largePrint,motionPref:'reduced',sfxEnabled:false});
      await prefs();
      await t.waitIdle();
      const initial = (await t.state()).grid;
      const trace = async (name, pattern) => {
        const state = await page.evaluate(()=>{
          const el = document.activeElement;
          const box = el.getBoundingClientRect();
          const g = window.__game.getState();
          return [el.textContent.trim().slice(0,45),el.getAttribute('aria-describedby'),
            box.top>=0 && box.bottom<=innerHeight && box.left>=0 && box.right<=innerWidth &&
              document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)?.closest('button')===el,
            g.consultDock?.kind,g.pendingConfirmation?.kind,g.moveCount,box.toJSON()];
        });
        const ax = await dock.ariaSnapshot();
        t.log(tag,name,JSON.stringify(state),ax);
        t.expect(pattern.test(state[0]) && state[2],name+' visible safe focus '+JSON.stringify(state));
        t.expect(state[1]?.includes('consult-body') && ax.includes(state[0]),name+' accessible action with question');
        t.equal((await t.state()).grid,initial,name+' no mutation');
      };
      await caller.focus();
      await press('Enter');
      { // The first paid step always has a safe exit.
        await trace('consent',/^Keep/);
        await prefs();
        await trace('redraw consent',/^Keep/);
        await t.shot(tag+'-keep');
        await press('Shift+Tab');
        t.expect(/Show Hint|Check Board Now/.test(await active.textContent()),'explicit consent action');
        await press('Tab');
        await trace('back',/^Keep/);
        await press('Shift+Tab');
        await press('Enter');
      }
      if (command==='hint') {
        const exit = /Dismiss|Let Me Try/;
        await trace('nudge',exit);
        await press('Shift+Tab');
        t.equal((await active.textContent()).trim(),'Explain Why','intentional advance');
        await page.keyboard.down('Enter');
        await trace('explanation',exit);
        await page.keyboard.down('Enter');
        await page.keyboard.up('Enter');
        await trace('held enter',exit);
        await prefs();
        await trace('redraw',exit);
      } else {
        await trace('clean',/Continue/);
        await prefs();
        await trace('redraw',/Continue/);
      }
      await t.shot(tag+'-safe');
      await press('Enter');
      const returned = await active.evaluate(el=>[el.dataset.ctrl,el.dataset.cell,el.ariaLabel]);
      t.log(tag,JSON.stringify(returned));
      t.expect((returned[0]===command || returned[1]!==undefined) && returned[2],'named return');
      t.equal((await t.state()).grid,initial,'dismissal no edit');
    }
  }
})));
