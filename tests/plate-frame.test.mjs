import { getClippingById } from '../src/data/clippings.js';

export const tests = [{
  name:'Earned plates retain landmarks from tray to article and back',
  reducedMotion:true,
  async run(t) {
    const p=t.page, narrow=t.viewport==='mobile';
    const resize=async width=>{
      await p.setViewportSize({width,height:width===1280?800:844});
      await t.waitIdle();
    };
    await resize(narrow?390:1280);
    await p.evaluate(()=>localStorage.setItem('hsg-sudoku:save:v1',JSON.stringify({
      schemaVersion:1,revision:5,tabId:'plates',updatedAt:Date.now(),
      activeSlotIndex:0,slots:[null,null,null],attemptFlags:{},
      clippings:{unlocked:[2,3,4,5,6,7],read:[],claimedInstanceIds:[]}
    })));
    await p.reload();
    await t.waitIdle();
    const board=()=>p.locator('#board-well').boundingBox();
    async function inspect(id,reader,theme) {
      const article=getClippingById(id);
      const selector=reader?'.clip-woodcut-img':'#keepsake-clip-thumb';
      await p.waitForSelector(selector);
      await p.waitForFunction(sel=>document.querySelector(sel)?.naturalWidth>0,selector);
      const data=await p.$eval(selector,el=>{
        const css=getComputedStyle(el);
        return {url:el.getAttribute('src'),width:el.clientWidth,height:el.clientHeight,
          origin:css.transformOrigin,position:css.objectPosition,board:document.querySelector('#board-well').getBoundingClientRect().toJSON(),
          requests:performance.getEntriesByType('resource').filter(e=>e.name.includes('/clip-')).map(e=>e.name)};
      });
      const title=await p.textContent(reader?'.clip-reader-title':'#keepsake-clip-title');
      t.log(JSON.stringify({id,reader,theme,title,...data}));
      t.equal(title,article.headline,'named article');
      t.equal(data.url,'assets/clip-'+['geology','landmarks','civic','legends'][article.beat-1]+'.webp','section plate');
      t.expect(data.requests.every(url=>['geology','landmarks','civic','legends'].slice(0,article.beat).some(k=>url.endsWith('clip-'+k+'.webp'))),'only seen plates');
      if(reader) {
        const [x,y]=article.cropPos.split(' ').map(parseFloat);
        const [ox,oy]=data.origin.split(' ').map(parseFloat);
        t.expect(Math.abs(ox-data.width*x/100)<1 && Math.abs(oy-data.height*y/100)<1,'frame scales about print focus');
        t.expect(data.width/data.height<1.85,'reader preserves plate height');
      } else if(narrow && id===1) {
        const shift=(432-768*data.height/data.width)*parseFloat(data.position.split(' ')[1])/100;
        t.expect(shift<190 && shift+768*data.height/data.width>360,'steam and entire grate rim');
      }
      await t.shot((reader?'article':'tray')+'-'+id+'-'+theme+'-'+p.viewportSize().width);
    }
    for(const id of [1,8,15,22]) {
      await t.game('newGame',{mode:'classic',tier:'easy',free:true,issueId:800+id});
      await t.game('act','triggerVictory');
      await t.game('act','animAt',(await t.state()).animClockMs+1600);
      await t.game('act','animAt',null);
      t.equal((await t.state()).newlyUnlockedClippingId,id,'earned plate');
      for(const theme of ['daylight','night_lamp']) {
        await t.game('act','setPrefs',{theme});
        await t.waitIdle();
        const rect=await board();
        await inspect(id,false,theme);
        await p.click('#keepsake-clipping-btn');
        await inspect(id,true,theme);
        if(id===1 && theme==='daylight') {
          if(narrow) {
            await p.click('#btn-back-solved');
            await resize(320);
            await inspect(id,false,theme);
            await p.click('#keepsake-clipping-btn');
            await inspect(id,true,theme);
          }
          for(let n=2;n<=7;n++) {
            await p.click('[data-clip-id="'+n+'"]');
            await inspect(n,true,theme);
          }
        }
        await p.click('#btn-back-solved');
        if(p.viewportSize().width===320) await resize(390);
        await t.waitIdle();
        t.equal(await board(),rect,'registered solved board');
      }
    }
  }
}];

