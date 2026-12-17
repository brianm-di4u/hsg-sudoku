import { readFileSync } from 'node:fs';
import { solveMvr } from '../src/core/transforms.js';

// Resolve the printed word and both outside rule edges in the local plate
// coordinate system. Exclude the six-pixel rim when reading the face.
async function inkBounds({png,pose,width}){
  const bytes=Uint8Array.from(atob(png),c=>c.charCodeAt(0));
  const img=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
  const canvas=document.createElement('canvas');
  canvas.width=img.width; canvas.height=img.height;
  const ctx=canvas.getContext('2d');
  ctx.drawImage(img,0,0);
  const data=ctx.getImageData(0,0,img.width,img.height).data;
  const ratio=img.width/width, a=pose.angleDeg*Math.PI/180;
  const cos=Math.cos(a),sin=Math.sin(a);
  const word=[Infinity,-Infinity,Infinity,-Infinity], rule=word.slice();
  for(let i=0;i<data.length;i+=4){
    if(data[i]-data[i+1]<=56||data[i]-data[i+2]<=54) continue;
    const x=(i/4%img.width+.5)/ratio-pose.centerX;
    const y=(Math.floor(i/4/img.width)+.5)/ratio-pose.centerY;
    const u=x*cos+y*sin,v=y*cos-x*sin;
    const inset=Math.min(pose.width/2-Math.abs(u),pose.height/2-Math.abs(v));
    if(inset<=-1) continue;
    const b=inset>6?word:rule;
    b[0]=Math.min(b[0],u); b[1]=Math.max(b[1],u);
    b[2]=Math.min(b[2],v); b[3]=Math.max(b[3],v);
  }
  img.close();
  return [...word,...rule].map(n=>Math.round(n*100)/100);
}

export const tests=[{
  name:'Visible imprint at both transfers', reducedMotion:false,
  async run(t){
    const p=t.page, act=(...args)=>t.game('act',...args);
    const sizes=t.viewport==='mobile'?[[320,568],[390,844],[844,390]]:[[1280,800]];
    for(const fallback of [false,true]){
      await p.evaluate(async fallback=>{
        await document.fonts.ready;
        if(fallback) for(const s of document.styleSheets) {
          if(s.href?.includes('masthead')) s.disabled=true;
          if(!s.href) for(const rule of [...s.cssRules].reverse()){
            if(rule.type===CSSRule.FONT_FACE_RULE && rule.cssText.includes('Old Standard')) s.deleteRule([...s.cssRules].indexOf(rule));
          }
        }
      },fallback);
      for(const [width,height] of sizes) for(const theme of ['daylight','night_lamp']){
        await p.setViewportSize({width,height});
        await act('clearAllData');
        const st=await t.game('newGame',{mode:'classic',tier:'easy',dateKey:'2026-12-12'});
        const solution=Array.from(solveMvr(st.givens,'classic')), last=st.grid.lastIndexOf(0);
        await p.evaluate(({solution,last,theme})=>{
          const g=window.__game;
          g.act('setPrefs',{motionPref:'reduced',theme,sfxEnabled:false});
          const {grid}=g.getState();
          solution.forEach((digit,cell)=>{ if(!grid[cell] && cell!==last) g.act('placeDigit',{cell,digit}); });
          g.act('setPrefs',{motionPref:'full'});
          g.act('selectCell',{cell:last,toggleDeselect:false});
          g.act('animAt',g.getState().animClockMs);
        },{solution,last,theme});
        await p.keyboard.press(String(solution[last]));
        await p.waitForFunction(()=>window.__game.getState().victoryStartMs>=0);
        const start=(await t.state()).victoryStartMs;
        let board,previous;
        for(const ms of [275,1009,1010,1130,1249,1250,1555]){
          await act('animAt',start+ms);
          const m=await p.evaluate(()=>{
            const g=window.__game,v=g.victoryFlipState();
            const rect=document.querySelector('#board-well').getBoundingClientRect();
            const visible=[...document.querySelectorAll('.solved-stamp,#victory-flip-stamp')].filter(el=>
              el.getClientRects().length && +getComputedStyle(el).opacity);
            const el=visible[0], box=el?.getBoundingClientRect(), style=el&&getComputedStyle(el);
            const matrix=style&&new DOMMatrix(style.transform);
            let opacity=1;
            for(let n=el;n;n=n.parentElement) opacity*=getComputedStyle(n).opacity;
            return {opacity,owner:v.activeStampOwner,pose:v.flip,board:[rect.x,rect.y,rect.width],count:visible.length,
              family:[...document.fonts].some(f=>f.family.includes('Old Standard')&&f.status==='loaded'),
              scale:matrix&&Math.hypot(matrix.a,matrix.b),font:el&&parseFloat(getComputedStyle(el.firstElementChild||el).fontSize),
              center:el&&[box.x+box.width/2,box.y+box.height/2],size:el&&[parseFloat(style.width),parseFloat(style.height)]};
          });
          const id=[width,theme,+fallback,ms].join('-');
          t.log(JSON.stringify({id,...m}));
          board??=m.board;
          t.equal(m.family,!fallback,'font fixture');
          t.equal(m.board,board,'fixed board');
          t.equal(m.count,ms<1010?0:1,'single visible owner');
          t.equal(m.owner,ms<1010?'canvas':ms<1250?'dom_flip':'dom_ribbon','reported owner');
          if(ms>=1010){
            const {centerX,centerY,width:w,height:h,font}=m.pose;
            t.equal(m.opacity,1,'fresh ink remains undimmed');
            t.expect(Math.abs(m.scale-1)<.001,'no anisotropic type');
            t.expect([centerX,centerY,w,h,font].every((n,i)=>Math.abs(n-[...m.center,...m.size,m.font][i])<=1),'plate, center and type');
          }
          if(ms!==1555){
            const {file}=await t.shot(id,{wait:false});
            if([1009,1010,1249,1250].includes(ms)){
              const png=readFileSync(file).toString('base64');
              const bounds=await p.evaluate(inkBounds,{png,pose:m.pose,width});
              t.log(JSON.stringify({id,bounds}));
              t.expect(bounds.every(Number.isFinite),'printed rule and word');
              if(ms===1010||ms===1250) t.expect(bounds.every((v,i)=>Math.abs(v-previous[i])<=1),id+' ink continuity');
              previous=bounds;
            }
          }
        }
        await act('animAt',null);
      }
    }
  }
}];
