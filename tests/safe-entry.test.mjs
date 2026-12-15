export const tests = [{
  name: 'Every grid target agrees with its divider, short tablets use one side rail and very short frames offer large navigation keys',
  viewports: ['mobile'], reducedMotion:true,
  async run(t) {
    const p = t.page;
    await t.game('newGame',{mode:'classic',tier:'easy',dateKey:'2026-12-12'});
    await t.game('act','dismissConsult');
    await t.game('backGuard',{android:true});
    for (const [width,height] of [[320,568],[340,640],[345,640],[390,844],[413,812],[414,780],[430,932],[768,541],[800,600],[844,335],[863,256]]) {
      await p.setViewportSize({width,height});
      await p.evaluate(() => {
        for (const [side,n] of Object.entries({left:8,right:0,top:12,bottom:16}))
          document.documentElement.style.setProperty('--safe-'+side,n+'px');
        window.dispatchEvent(new Event('resize'));
      });
      await p.waitForFunction(w=>window.__game.layoutMetrics().viewportWidth===w,width);
      const audit = await p.evaluate(()=>{
        const box = selector => document.querySelector(selector).getBoundingClientRect();
        const cells = [...document.querySelectorAll('.grid-cell')].map(b=>b.getBoundingClientRect());
        const board = box('#board-well'), canvas = box('.broadsheet-canvas'), keys = box('#desk-controls');
        const min = rects => Math.min(...rects.flatMap(r=>[r.width,r.height]));
        const external = [...document.querySelectorAll('button:not(.grid-cell)')].filter(e=>e.getClientRects().length && !e.closest('[hidden],[inert]') && getComputedStyle(e).visibility!=='hidden');
        const errors = [];
        const check = (x,y,i) => {
          if (document.elementFromPoint(x,y)?.dataset.cell !== String(i)) errors.push([i,x,y]);
        };
        cells.forEach((q,i)=>{
          check(q.left+1,q.top+1,i); check(q.right-1,q.bottom-1,i);
        });
        return { errors, min:min(cells), controls:min(external.map(e=>e.getBoundingClientRect())),
          left:board.left, right:innerWidth-board.right, bottom:innerHeight-board.bottom,
          aligned:board.left===canvas.left && Math.abs(board.bottom-canvas.bottom)<=.5,
          side:keys.left>=board.right||keys.right<=board.left,
          navigator:external.filter(e=>e.closest('#square-nav')).length };
      });
      t.log(width,height,JSON.stringify(audit));
      t.equal(audit.errors, [], 'both sides of every divider at '+width);
      t.expect(audit.aligned && audit.left>=8 && audit.right>=0 && audit.bottom>=16,'safe board '+width);
      t.expect(audit.controls>=44,'external contacts '+width);
      if (width>=768) t.expect(audit.side,'side rail '+width);
      if (height===256) {
        t.equal(audit.navigator,5,'large arrows and stamp while nine 33px rows are physically impossible');
        if (audit.navigator) {
          const button = p.locator('#square-nav button[data-col="1"]');
          await button.tap();
          const first = (await t.state()).selectedCell;
          await button.tap();
          t.equal((await t.state()).selectedCell,Math.floor(first/9)*9+(first+1)%9,'advance one square');
        }
      } else t.expect(audit.min>=(width<414||height<=540?33:44),'grid minimum '+width);
      if (width>=345 && width<414) t.expect(Math.min(audit.left,audit.right)>=24,'feasible edge '+width);
      if ([320,414,768,863].includes(width)) await t.shot('grid-'+width);
      if (width === 320) {
        await t.game('act','pause',{instant:true});
        const edges = await p.evaluate(()=>[...document.querySelectorAll('.pause-inner button')]
          .filter(b=>b.getClientRects().length)
          .map(b=>b.getBoundingClientRect()).filter(b=>b.width<innerWidth*.6)
          .flatMap(b=>[b.left,innerWidth-b.right]));
        t.expect(edges.length>0 && Math.min(...edges)>=32,'Pause keeps the full side guard');
        await t.game('act','resume');
      }
      if (height === 256) {
        await t.game('act','setPrefs',{largePrint:true});
        await t.game('act','hint');
        const bottom = await p.evaluate(()=>document.querySelector('#consult-actions').getBoundingClientRect().bottom);
        t.expect(bottom>0 && bottom<=height-16,'consultation actions respect the bottom inset');
      }
    }
  },
}];
