export const tests = [{
  name:'Compact Vein, Filled and Relaxed letter bounds inside the landscape ledger',
  viewports:['mobile'], reducedMotion:true,
  async run(t) {
    const p=t.page;
    await t.game('backGuard',{android:true});
    await t.game('act','setPrefs',{pureNewsprint:true,largePrint:true,relaxedDefault:true});
    await t.game('newGame',{mode:'vein',tier:'easy',dateKey:'2026-12-12'});
    await t.game('act','dismissConsult');
    for (const [width,height] of [[568,320],[640,360],[863,256],[915,412]]) {
      await p.setViewportSize({width,height});
      await p.waitForFunction(w=>window.__game.layoutMetrics().viewportWidth===w,width);
      await t.waitIdle();
      const metrics=await p.evaluate(()=>{
        const ledger=document.querySelector('#land-ledger'), box=ledger.getBoundingClientRect();
        const buttons=[...document.querySelectorAll('#landscape-active-bar button')].map(e=>e.getBoundingClientRect().toJSON());
        const text=[...ledger.querySelectorAll('span')].filter(n=>!n.children.length && n.offsetWidth).map(n=>{
          const range=document.createRange();
          range.selectNodeContents(n);
          const r=range.getBoundingClientRect();
          return [n.textContent,parseFloat(getComputedStyle(n).fontSize),r.left-box.left,box.right-r.right,r.top-box.top,box.bottom-r.bottom];
        });
        return {buttons,text};
      });
      t.log(JSON.stringify({width,...metrics}));
      await t.shot('ledger-'+width);
      t.equal(metrics.text.map(r=>r[0]),['Filled','35/81','4/9','Relaxed'],'retains all fields');
      t.expect(metrics.text.every(([,size,...edges])=>size>=11 && Math.min(...edges)>=0),'letter bounds at '+width);
      t.expect(metrics.buttons.length===3 && metrics.buttons.every(b=>b.width>=44 && b.height>=44 && b.left>=32 && b.right<=width-32),'Android targets at '+width);
    }
  }
}];
