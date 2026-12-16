import { paper } from './press-faces.test.mjs';
// Hold the actual hit owner at each corner. Freeze only the gesture clock.
const issue = {mode:'classic',tier:'easy',dateKey:'2026-12-12'};
export const tests = ['daylight','night_lamp'].map(theme => ({
  name: theme+' fixed rim, count and pending contact',
  viewports:['desktop'],
  async run(t) {
    const {page} = t;
    const act = (...args)=>t.game('act',...args);
    for (const [width,height,zoom,mode] of [[320,568,16,'art'],[320,740,32,'art'],[640,360,16,'forced'],[320,568,16,'plain']]) {
      await page.setViewportSize({width,height});
      await page.emulateMedia({forcedColors:mode==='forced'?'active':'none',colorScheme:theme==='daylight'?'light':'dark'});
      await page.goto(t.origin+'/index.html?art='+(mode==='plain'?0:1));
      await page.waitForFunction(()=>!!window.__game);
      await page.evaluate(px=>{ document.documentElement.style.fontSize=px+'px'; },zoom);
      await act('syncTheme');
      for (const motionPref of ['full','reduced']) {
        const tag = [theme,width,zoom,mode,motionPref].join('-');
        await act('setPrefs',{theme,motionPref,inputStyle:'smart',sfxEnabled:false});
        await t.game('newGame',issue);
        await act('selectCell',{cell:0,toggleDeselect:false});
        await t.waitIdle();
        const before = (await t.state()).grid;
        const sample = (digit,event,ms=0,corner=0) => page.evaluate(async ({digit,event,ms,corner})=>{
          const b=document.querySelector(digit?'[data-digit="9"][data-ctrl]':'[data-ctrl="pencil"]');
          const r=b.getBoundingClientRect();
          const point=(r,c)=>[c&1?r.right-1:r.left+1,c&2?r.bottom-1:r.top+1];
          const [clientX,clientY]=point(r,corner);
          if(event==='down'){
            window.startRim=Math.ceil(performance.now())+1048576; // keep interval boundaries exact
            window.owner=document.elementFromPoint(clientX,clientY);
          }
          if(event){
            Object.defineProperty(performance,'now',{configurable:true,value:()=>window.startRim+ms});
            window.owner.dispatchEvent(new PointerEvent('pointer'+event,{pointerId:67,pointerType:'touch',clientX,clientY,bubbles:true}));
          }
          await new Promise(requestAnimationFrame);
          const bounds=[], bad=[];
          for(const el of document.querySelectorAll('#desk-controls button')){
            const a=el.getBoundingClientRect();
            if(!a.width)continue;
            bounds.push([a.x,a.y,a.width,a.height]);
            if(a.width<44||a.height<44||a.x<0||a.y<0||a.bottom>innerHeight||a.right>innerWidth||
              [0,1,2,3].some(c=>!el.contains(document.elementFromPoint(...point(a,c))))) bad.push(el.ariaLabel);
          }
          const count=b.querySelector('.digit-rem')?.getBoundingClientRect();
          const face=getComputedStyle(b.querySelector('.key-seat')||b,'::before');
          const bar=b.querySelector('.digit-charge');
          return {bounds,bad,face:[face.boxShadow,face.borderLeftWidth],clip:!!count&&(count.bottom>r.bottom||count.left<r.left||count.right>r.right),
            charge:bar?new DOMMatrix(getComputedStyle(bar).transform).a:0,locked:b.dataset.locked};
        },{digit,event,ms,corner});
        try {
          for(const digit of [false,true]){
            const rest=await sample(digit);
            t.log(tag,JSON.stringify(rest));
            t.expect(rest.bounds.length>=15,'tray present');
            const check=async (event,ms,c,held)=>{
              const x=await sample(digit,event,ms,c);
              t.equal(x.bounds,rest.bounds,tag+' fixed '+event);
              t.equal(x.bad,[],tag+' square owners');
              t.expect(!x.clip,'count inside');
              t.equal(JSON.stringify(x.face)!==JSON.stringify(rest.face),held,tag+' contact '+event);
              return x;
            };
            await t.shot(tag+(digit?'-digit':'-action')+'-rest');
            for(let c=0;c<4;c++){
              await check('down',0,c,true);
              if(c===0)await t.shot(tag+(digit?'-digit':'-action'));
              if(c===0&&!digit){
                const ink=await paper(t,tag+'-ink','#desk-controls','.keycap-action:not(:disabled) .act-label:not(.act-label-full)');
                t.log(tag,JSON.stringify(ink.map(s=>[s.text,s.backings.length])));
                t.expect(ink.length>=3&&ink.every(s=>s.backings.length>0),'action lettering visible through bezel');
              }
              await check('cancel',40,c,false);
            }
            t.equal((await t.state()).grid,before,'cancel preserved grid');
            if(digit){
              await check('down',0,0,true);
              for(const ms of [120,170,220,270,320]){
                const x=await check('move',ms,0,true);
                t.log(tag,ms,x.charge,x.locked);
                t.equal(x.charge,ms===320?0:motionPref==='full'?(ms-120)/200:1,'pending '+ms);
                t.equal(x.locked,String(ms===320),'lock '+ms);
                if(ms===320)await t.shot(tag+'-locked');
              }
              await sample(true,'up',320);
              await act('lockDigit',0);
              await sample(true,'down');
              await sample(true,'up',40);
              t.equal((await t.state()).grid[0],9,'valid rim release writes');
              await act('undo');
            }
          }
        } finally {await page.evaluate(()=>{delete performance.now;delete window.owner;});}
      }
    }
  }
}));
