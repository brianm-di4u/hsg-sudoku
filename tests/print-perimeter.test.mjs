import { solveMvr } from '../src/core/transforms.js';

function measure() {
  const box = el => {
    const {x,y,width,height} = el.getBoundingClientRect();
    return [x,y,width,height];
  };
  const rect = sel => box(document.querySelector(sel));
  const all = sel => Array.from(document.querySelectorAll(sel),box).filter(r=>r[2] && r[3]);
  return {
    sheet:rect('.desk-folio'), board:rect('#board-well'), cells:all('.grid-cell'),
    header:rect('#desk-top-bar'), controls:all('.desk-controls button,.desk-top-bar button,#keepsake-clipping-btn,#keepsake-share-btn'),
    cell:window.__game.layoutMetrics().cellCss,
    shadow:getComputedStyle(document.querySelector('#board-well')).boxShadow
  };
}

// Pair the Android device and uneven safe area traces with identical puzzle seeds.
export const tests = [[320,568],[390,844],[413,812],[414,780],[430,932],[1280,800]].flatMap(([width,height])=>
  ['daylight','night_lamp'].map(theme=>({
    name:'Print perimeter '+width+' '+theme,
    viewports:[width===1280?'desktop':'mobile'], reducedMotion:true,
    async run(t) {
      const p=t.page;
      await p.setViewportSize({width,height});
      await t.game('backGuard',{android:width!==1280});
      const misses=[];
      for (const deskHandedness of ['right','left']) {
        const relaxedDefault=deskHandedness==='left';
        const id=[width,theme,deskHandedness].join('-');
        await p.evaluate(inset=>{
          for (const [side,v] of Object.entries({left:8,top:12,bottom:16}))
            document.documentElement.style.setProperty('--safe-'+side,(inset?v:0)+'px');
          dispatchEvent(new Event('resize'));
        },relaxedDefault && width!==1280);
        await t.game('scene','cover');
        await t.game('act','setPrefs',{theme,deskHandedness,relaxedDefault});
        await p.evaluate(()=>document.fonts.ready);
        await t.shot(id+'-front');
        const ear=await p.evaluate(()=>{
          const el=document.querySelector('#cover-spring-ear'), range=document.createRange();
          range.selectNodeContents(el);
          const r=range.getBoundingClientRect(), s=document.querySelector('.cover-sheet').getBoundingClientRect();
          return [r.left-s.left,s.right-r.right];
        });
        t.expect(Math.min(...ear)>=0,'spring line fits '+ear);
        await t.game('newGame',{mode:'classic',tier:'easy',free:true,issueId:relaxedDefault?42:41});
        const s=await t.state(), solution=solveMvr(s.grid,'classic');
        t.equal(s.activeRules.relaxed,relaxedDefault,'pacing');
        const moves=s.grid.flatMap((v,cell)=>v?[]:[{cell,digit:solution[cell]}]);
        const last=moves.pop();
        await t.game('act','selectCell',{cell:moves[0].cell,source:'user'});
        await t.game('act','toggleNote',moves[0]);
        await t.shot(id+'-first');
        const start=await p.evaluate(measure);
        await p.evaluate(list=>{
          for(const move of list) window.__game.act('placeDigit',move);
        },moves);
        await t.game('act','selectCell',{cell:last.cell,source:'user'});
        await t.shot(id+'-last');
        const late=await p.evaluate(measure);
        await t.game('act','placeDigit',last);
        await p.waitForFunction(()=>window.__game.getState().deskPhase==='SOLVED_SUMMARY');
        await t.shot(id+'-result');
        const solved=await p.evaluate(measure);
        t.log(JSON.stringify({id,ear,start,late,solved}));
        t.equal(start.cells.length,81,'contacts');
        for(const frame of [start,late,solved]) {
          const [x,y,w,h]=frame.board, [left,top,sw,sh]=frame.sheet;
          t.equal(frame.board,start.board,'no recoil');
          t.equal(frame.cells,start.cells,'registered hits');
          t.expect(x>=0 && x+w<=width && y>=0 && y+h<=height,'visible field');
          t.expect(frame.controls.length && frame.controls.every(r=>Math.min(r[2],r[3])>=44),'full targets');
          if (left>=x || left+sw<=x+w || top>=y || top+sh<=y+h || frame.shadow!=='none')
            misses.push([id,x-left,left+sw-x-w,frame.shadow]);
        }
      }
      t.equal(misses,[],'paper beyond grid without floating shadow');
    }
  })));
