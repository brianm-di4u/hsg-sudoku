export const tests = [{
  name: 'Guarded Back, Cancel and Escape restore Boxes without stopping a live desk',
  viewports: ['mobile'], reducedMotion: true,
  async run(t) {
    const p = t.page, keys = p.locator('.box-picker button');
    await p.setViewportSize({width:863, height:256});
    await t.game('backGuard',{android:true});
    await t.game('newGame',{mode:'classic',tier:'easy',dateKey:'2026-12-12'});
    await t.game('act','dismissConsult');
    const cell = (await t.state()).grid.indexOf(0);
    await t.game('act','toggleNote',{cell,digit:2});
    await p.waitForFunction(()=>window.__game.getState().elapsedMs >= 1000);
    const back = async () => {
      await p.waitForFunction(()=>window.__game.backGuard().armed);
      const {caught} = await t.game('backGuard');
      await p.evaluate(()=>history.back());
      await p.waitForFunction(n=>window.__game.backGuard().caught===n+1,caught);
    };
    const board = s=>[s.selectedCell,s.grid,s.manualNotes];
    for (const deskHandedness of ['left','right']) {
      await t.game('act','setPrefs',{deskHandedness});
      for (const stage of [1,2]) for (const action of ['Escape','Cancel','Back']) {
        const before = await t.state();
        await keys.first().tap();
        if (stage===2) await keys.nth(2).tap();
        t.equal(await keys.count(),10,'picker open');
        if (action==='Back') await back();
        else if (action==='Escape') await p.keyboard.press(action);
        else await keys.first().tap();
        const after = await t.state();
        const ui = await p.evaluate(()=>[document.activeElement.textContent,
          document.querySelector('#pause-curtain').hidden,!/again to leave/.test(document.querySelector('#ui-toast').innerText)]);
        t.log(JSON.stringify({deskHandedness,stage,action,ui,elapsed:after.elapsedMs,running:after.timerRunning,cell,note:after.manualNotes[cell],guard:await t.game('backGuard')}));
        t.equal(ui,['Boxes',true,true],'focus and no leave warning');
        t.equal(await keys.count(),1,'closed');
        t.equal(board(after),board(before),'retains selection, grid and note');
        t.expect(before.timerRunning && after.timerRunning && after.elapsedMs>=before.elapsedMs,'active time');
      }
    }
    await p.locator('.grid-cell').nth(cell).tap();
    await back();
    t.equal((await t.state()).screen,'paused','closed picker keeps guard');
    t.expect(/again to leave/.test(await p.locator('#ui-toast').innerText()),'leave warning');
  }
}];
