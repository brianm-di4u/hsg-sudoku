export const tests=[false,true].map(pureNewsprint=>({
  name:'Manual repair and a separate Apply '+pureNewsprint,
  reducedMotion:true,
  initScript:()=>{
    window.wall=new Date(2026,11,12,23,59,59).getTime();
    Date.now=()=>window.wall;
  },
  async run(t) {
    const p=t.page, phone=t.viewport==='mobile';
    if (phone) await p.setViewportSize({width:320,height:568});
    const hit=loc=>phone?loc.tap({timeout:3000}):loc.click({timeout:3000});
    const press=sel=>hit(p.locator(sel));
    const first=()=>press('#consult-actions button:first-child');
    const hint=()=>phone?press('[data-ctrl=hint]'):p.keyboard.press('h');
    await t.game('act','setPrefs',{pureNewsprint});
    await t.game('newGame',{mode:'classic',tier:'easy',dateKey:'2026-12-12'});
    await t.game('act','placeDigit',{cell:0,digit:6});
    await t.waitIdle();
    await hint();
    t.equal((await t.state()).consultDock.stage,0,'free diagnosis');
    await press('#consult-actions button:last-child');
    t.expect((await t.state()).pendingConfirmation?.message.includes('Clean Ink'),'dock Check also asks');
    await press('#consult-actions button:last-child');
    if ((await t.state()).consultDock.stage !== 0) await hint();
    await hit(p.getByRole('button',{name:'Jump to Clash'}));
    t.equal((await t.state()).selectedCell,0,'editable member');
    await press('[data-ctrl=undo]');
    const st=await t.state();
    t.equal([st.grid[0],st.cleanInkEligible,st.pureNewsprintEligible,st.proofreadCount],[0,true,pureNewsprint,0],'manual repair');
    await p.evaluate(()=>{ window.wall+=765;document.querySelector('#btn-menu').click(); });
    await p.evaluate(()=>{
      Object.defineProperty(document,'hidden',{value:true,configurable:true});
      document.dispatchEvent(new Event('visibilitychange'));
      window.wall+=5000;
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    t.equal((await t.state()).elapsedMs,765,'hidden at midnight');
    await press('#btn-close-pressroom');
    await p.evaluate(()=>{window.wall+=1000;});
    t.equal((await t.state()).elapsedMs,1765,'resume after hide');
    await hint();
    await first();
    await first();
    await p.keyboard.press('h');
    t.equal((await t.state()).grid,st.grid,'no automatic apply');
    const since=await p.evaluate(()=>performance.now());
    await p.waitForFunction(start=>performance.now()-start>=350,since,{timeout:2000});
    await first();
    const end=await t.state();
    t.log(JSON.stringify([end.grid[0],end.nudgesUsed,end.hintsUsed,end.elapsedMs,end.dateKey]));
    t.equal(end.grid[0],9,'explicit apply');
    await t.shot('applied-'+pureNewsprint);
  }
}));
