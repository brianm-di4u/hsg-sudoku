import { solveMvr } from '../src/core/transforms.js';

export const tests = [{
  name:'The active pencil instruction stays at the tools and leaves room for advice',
  viewports:['mobile'], reducedMotion:true,
  async run(t) {
    const p=t.page, gaps=[];
    for(const [width,height] of [[320,568],[390,844],[430,932]]) {
      await p.setViewportSize({width,height});
      for(const theme of ['daylight','night_lamp']) {
        const id=width+'-'+theme;
        const s=await t.game('newGame',{mode:'classic',tier:'easy',dateKey:'2026-12-12'});
        await t.game('act','setPrefs',{theme,deskHandedness:theme==='daylight'?'left':'right'});
        const cell=s.grid.indexOf(0), solution=Array.from(solveMvr(s.givens,s.mode));
        const pencil='#desk-controls [data-ctrl=pencil]';
        const digit=n=>'#desk-controls [data-digit="'+n+'"]';
        const target='.grid-cell[data-cell="'+cell+'"]';
        let start;
        async function proof(stage) {
          await t.waitIdle();
          const data=await p.evaluate(()=>{
            const rect=e=>{const {x,y,width,height}=e.getBoundingClientRect();return [x,y,width,height];};
            const get=s=>document.querySelector(s);
            const cue=get('#whisper-strip').getBoundingClientRect();
            return {board:rect(get('#board-well')),keys:[...document.querySelectorAll('#desk-controls button')].map(rect).filter(r=>r[2]),
              gap:cue.height?get('#desk-controls').getBoundingClientRect().top-cue.bottom:null};
          });
          t.log(id,stage,JSON.stringify(data));
          start??=data;
          t.equal(data.board,start.board,id+' '+stage+' fixed board');
          if(stage!=='result') {
            t.equal(data.keys,start.keys,id+' fixed keys');
            t.expect(data.keys.length>=15 && data.keys.every(([x,y,w,h])=>x>=0&&y>=0&&w>=44&&h>=44&&x+w<=width&&y+h<=height),id+' targets');
          }
          if(stage==='notes' && height>=740) gaps.push(data.gap);
          await t.shot(id+'-'+stage);
        }
        await proof('rest');
        await p.tap(target);
        await proof('selected');
        await p.tap(pencil);
        await p.tap(digit(solution[cell]));
        t.expect((await t.state()).manualNotes[cell]!==0,'note entered');
        await proof('notes');
        await p.tap(pencil);
        await p.tap(target);
        await t.game('act','placeDigit',{cell,digit:s.grid.slice(0,9).find(Boolean)});
        await proof('duplicate');
        await t.game('act','placeDigit',{cell,digit:solution[cell]});
        await proof('corrected');
        await p.evaluate(solution=>{
          const g=window.__game;
          g.getState().grid.forEach((n,cell)=>{if(!n) g.act('placeDigit',{cell,digit:solution[cell]});});
        },solution);
        await p.waitForFunction(()=>window.__game.getState().deskPhase==='SOLVED_SUMMARY');
        await proof('result');
      }
    }
    t.expect(gaps.every(g=>g!==null&&g>=0&&g<=4),'cue at tray '+JSON.stringify(gaps));
  }
}];
