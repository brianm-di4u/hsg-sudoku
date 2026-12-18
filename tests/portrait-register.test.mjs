export const tests=[{
  name:'Printed rules register with the mounted puzzle through the result',
  viewports:['mobile'],reducedMotion:true,
  async run(t) {
    const p=t.page, misses=[];
    await p.addInitScript(()=>Object.defineProperty(Navigator.prototype,'userAgent',{get:()=> 'Mozilla/5.0 (Linux; Android 16) Mobile'}));
    await p.reload();
    await p.waitForFunction(()=>!!window.__game);
    for(const width of [414,430]) for(const theme of ['daylight','night_lamp']) {
      const id=width+'-'+theme;
      await p.evaluate(()=>{
        for(const [k,v] of Object.entries({top:8,right:2,bottom:10,left:5}))
          document.documentElement.style.setProperty('--safe-'+k,v+'px');
      });
      await p.setViewportSize({width,height:width===414?896:932});
      await t.game('newGame',{dateKey:'2026-12-12',mode:'classic',tier:'easy'});
      await t.game('act','setPrefs',{theme,deskHandedness:width===414?'left':'right'});
      let start;
      for(const stage of ['active','solved']) {
        if(stage==='solved') await t.game('scene','solved');
        await t.waitIdle();
        const data=await p.evaluate(()=>{
          const get=s=>document.querySelector(s);
          const board=get('#board-well').getBoundingClientRect(),paper=get('.desk-folio').getBoundingClientRect();
          const bar=get('#active-header-bar:not([hidden]),#solved-ribbon:not([hidden])');
          const rule=getComputedStyle(bar,'::after');
          const x=bar.getBoundingClientRect().x+parseFloat(rule.left);
          return {board:[board.x,board.y,board.width,board.height],paper:[paper.x,paper.right],
            offsets:[x-board.left,x+parseFloat(rule.width)-board.right],weight:rule.borderTopWidth,
            min:Math.min(...[...document.querySelectorAll('#desk-top-bar button,#desk-controls button,#keepsake-tray button')]
              .flatMap(e=>{const {width,height}=e.getBoundingClientRect();return width?[width,height]:[]}))};
        });
        t.log(id,stage,JSON.stringify(data));
        start??=data.board;
        t.equal(start,data.board,'stationary grid');
        t.expect(start[2]===start[3] && start[0]>=data.paper[0] && start[0]+start[2]<=data.paper[1] && data.min>=44,'inside paper, 44px tools');
        if(data.offsets.some(x=>x!==0)||parseFloat(data.weight)<2) misses.push([id,stage,data.offsets]);
        await t.shot(id+'-'+stage);
      }
    }
    t.equal(misses,[],'rule endpoints');
  }
}];
