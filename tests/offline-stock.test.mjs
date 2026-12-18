// Read the shipped page directly. Keep the old 384px tiling as a detector control.
export const tests = [{
  name:'One sheet per offline surface, both lamps, through the earned article',
  reducedMotion:true, fileUrl:true,
  async run(t) {
    const p=t.page;
    await p.setViewportSize(t.viewport==='desktop'?{width:1280,height:800}:{width:390,height:844});
    t.equal(await p.evaluate(()=>location.protocol),'file:','no server');
    const inspect=selector=>p.$eval(selector,el=>{
      const style=getComputedStyle(el);
      return style.backgroundImage.includes('paper-newsprint') &&
        style.backgroundRepeat.split(', ').every(x=>x==='no-repeat') &&
        style.backgroundSize.split(', ').every(x=>x==='100% 100%');
    });
    async function check(selector,label) {
      await t.waitIdle();
      await p.waitForSelector(selector);
      t.expect(await inspect(selector),'continuous sheet '+label);
      await t.shot(label);
    }
    const control=await p.addStyleTag({content:'.cover-sheet{background-size:384px 384px!important;background-repeat:repeat!important}'});
    t.expect(!await inspect('.cover-sheet'),'detect old tile');
    await control.evaluate(el=>el.remove());
    for(const theme of ['daylight','night_lamp']) {
      await t.game('scene','cover');
      await t.game('act','setPrefs',{theme,deskHandedness:'right'});
      await check('.cover-sheet','cover-'+theme);
      await t.game('newGame',{mode:'classic',tier:'easy',dateKey:'2026-12-12'});
      await check('.desk-folio','desk-'+theme);
      await t.game('act','pause',{instant:true});
      await check('#pause-curtain','pause-'+theme);
      await t.game('act','openDrawer','pressroom');
      await check('#drawer-pressroom','drawer-'+theme);
      await t.game('act','closeDrawer');
      await t.game('act','resume');
    }
    await t.game('act','triggerVictory');
    await t.game('act','animAt',(await t.state()).animClockMs+1600);
    await t.game('act','animAt',null);
    await p.waitForFunction(()=>['keepsake-seal-img','keepsake-clip-thumb'].every(id=>{
      const el=document.getElementById(id);
      return el.naturalWidth>0 && el.clientWidth>0;
    }));
    await t.shot('offline-seal');
    await p.click('#keepsake-clipping-btn');
    await p.waitForFunction(()=>document.querySelector('.clip-woodcut-img')?.naturalWidth===768);
    await t.shot('offline-article');
  }
}];

