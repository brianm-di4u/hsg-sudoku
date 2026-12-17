import fs from 'node:fs';
import path from 'node:path';
import { M_ALPHA_CELLS } from '../src/core/houses.js';

export const tests = [{
  name:'Keyboard rim stays outside all nine chamfers at phone pitch',
  viewports:['desktop'], reducedMotion:true,
  async run(t) {
    const p=t.page, session=await p.context().newCDPSession(p);
    for(const width of [375,390]) for(const dpr of [1,2]) {
      await session.send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:dpr,mobile:true});
      for(const scheme of ['light','dark']) for(const forced of [false,true]) {
        const tag=[width,dpr,scheme,forced?'forced':'paper'].join('-');
        await p.emulateMedia({forcedColors:forced?'active':'none',colorScheme:scheme});
        await p.evaluate(px=>document.documentElement.style.fontSize=px+'px',forced?32:16);
        await t.game('act','setPrefs',{theme:scheme==='dark'?'night_lamp':'daylight',motionPref:'reduced'});
        await t.game('newGame',{mode:'vein',tier:'easy',dateKey:'2026-12-12'});
        const state=await t.state(), blank=M_ALPHA_CELLS.find(c=>!state.grid[c]);
        for(const digit of [1,3,7,9]) await t.game('act','toggleNote',{cell:blank,digit});
        if(forced) await t.game('act','hint');
        await t.waitIdle();
        if (forced && await p.evaluate(()=>document.documentElement.dataset.hintDock==='two_state')) await p.press('#consult-actions button:last-child','Enter');
        await p.keyboard.press('ArrowRight');
        await t.waitIdle();
        const capture=async name=>{
          const box=await p.locator('#grid-overlay').boundingBox();
          const {data}=await session.send('Page.captureScreenshot',{clip:{...box,scale:1}});
          fs.mkdirSync(t.shotDir,{recursive:true});
          fs.writeFileSync(path.join(t.shotDir,name+'.png'),Buffer.from(data,'base64'));
        };
        await p.evaluate(()=>document.activeElement.blur());
        if(width===390 && dpr===2) await capture(tag+'-before');
        const info=await p.evaluate(cells=>{
          const m=window.__game.layoutMetrics(), all=[...document.querySelectorAll('.grid-cell')];
          const tabs=all.filter(el=>el.tabIndex===0).length;
          const positions=all.map(el=>[el.offsetLeft,el.offsetTop,el.offsetWidth,el.offsetHeight]);
          const checks=cells.map(i=>{
            const el=all[i]; el.focus({preventScroll:true});
            const s=getComputedStyle(el,'::after'), [x,y,w,h]=positions[i];
            const rect=[x+parseFloat(s.left)+1,y+parseFloat(s.top)+1,w-parseFloat(s.left)-parseFloat(s.right)-2,h-parseFloat(s.top)-parseFloat(s.bottom)-2];
            const canvas=[m.colX[i%9],m.rowY[Math.floor(i/9)],m.cellCss,m.cellCss];
            return {i,rect,canvas,focus:document.activeElement===el && el.matches(':focus-visible'),outline:getComputedStyle(el).outlineStyle,border:s.borderWidth};
          });
          const flush=positions.every(([x,y,w,h],i)=>x+w===(i%9===8?m.boardPx:positions[i+1][0]) && y+h===(i>=72?m.boardPx:positions[i+9][1]));
          return {tabs,flush,checks,dpr:devicePixelRatio,width:innerWidth,hint:window.__game.getState().consultDock.kind};
        },[0,80,39,41,...M_ALPHA_CELLS.filter(i=>i!==40),40]);
        t.log(JSON.stringify({tag,...info}));
        if(width===390 && dpr===2) await capture(tag+'-focused');
        t.expect(info.tabs===1 && info.flush && info.width===width && info.dpr===dpr && info.checks.every(c=>c.focus && c.outline==='none' && c.border==='1px' && String(c.rect)===String(c.canvas)),tag+' exterior only');
      }
    }
  },
}];
