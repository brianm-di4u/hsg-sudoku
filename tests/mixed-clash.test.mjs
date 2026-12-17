export const tests = [{
  name:'Mixed row diagnosis and repair', reducedMotion:true,
  async run(t) {
    const p=t.page, tap=t.viewport==='mobile'?'tap':'click';
    if (tap==='tap') await p.setViewportSize({width:320,height:568});
    await t.game('newGame',{mode:'classic',tier:'easy',dateKey:'2026-12-12'});
    for (const [cell,digit] of [[0,6],[1,1]]) await t.game('act','placeDigit',{cell,digit});
    await t.waitIdle();
    for (const [cell,digit] of [[1,1],[0,6]]) {
      await p.locator('[data-ctrl=hint]')[tap]();
      const s=await t.state();
      const text=await p.locator('#consult-body').innerText();
      t.log(text,JSON.stringify(s.consultDock));
      t.expect(text.includes('Duplicate '+digit+' visible in Row 1.'),'named group');
      t.equal(s.consultDock.hint.cells.map(i=>s.grid[i]),[digit,digit],'only that group');
      await t.shot('group-'+digit);
      await p.getByRole('button',{name:'Jump to Clash'})[tap]();
      const jump=await t.state();
      t.equal([jump.selectedCell,jump.cleanInkEligible],[cell,true],'editable member, free');
      await t.game('act','erase',{cell});
    }
  }
}];
