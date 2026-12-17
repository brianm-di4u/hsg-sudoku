export const tests = [{
  name:'Unsampled Pressroom entry at the day boundary',
  reducedMotion:true,
  initScript:()=>{
    window.now = new Date(2026,11,12,23,59,58).getTime();
    Date.now = ()=>window.now;
  },
  async run(t) {
    const p = t.page, mobile = t.viewport==='mobile';
    if (mobile) await p.setViewportSize({width:320,height:568});
    await t.game('newGame',{mode:'classic',tier:'easy',dateKey:'2026-12-12'});
    await t.game('act','toggleNote',{cell:0,digit:9});
    await t.waitIdle();
    const tick = n=>p.evaluate(ms=>{ window.now+=ms; },n);
    // Deliver the click and advance together so the one-second HUD cannot sample first.
    await p.evaluate(()=>{ window.now+=1300; document.getElementById('btn-menu').click(); });
    const s = await t.state();
    t.equal([s.drawerOpen,s.elapsedMs,s.timerRunning],['pressroom',1300,false],'settle live entry');
    await tick(5000);
    await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await tick(27000);
    t.equal((await t.state()).elapsedMs,1300,'interruption excluded');
    await p.locator('#btn-close-pressroom')[mobile?'tap':'click']();
    await tick(1099);
    const end = await t.state();
    t.equal([end.elapsedMs,end.timerRunning,end.dateKey],[2399,true,s.dateKey],'single resume, original issue');
    await p.waitForFunction(()=>/0:02$/.test(document.querySelector('#hdr-timer').textContent),null,{timeout:3000});
    t.log(JSON.stringify([s.elapsedMs,end.elapsedMs,await p.locator('#hdr-timer').textContent()]));
    await t.shot('resumed');
  }
}];
