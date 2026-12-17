export const tests=[{
  name:'Matched Primer frames keep both routes off moving and settled ink',
  viewports:['desktop'],
  async run(t){
    await t.page.setViewportSize({width:1320,height:880});
    await t.page.goto(t.origin+'/index.html');
    await t.page.waitForFunction(()=>!!window.__game);
    for(const theme of ['daylight','night_lamp']) {
      const data=await t.page.evaluate(async theme=>{
        const {createGameState}=await import('/src/core/state.js');
        const {createRigContext}=await import('/src/core/rig-context.js');
        const {createBroadsheetCanvas}=await import('/src/render/broadsheet-canvas.js');
        const {computeBoardLayoutMetrics}=await import('/src/render/layout-metrics.js');
        const {buildForcedColorsCanvasPalette}=await import('/src/ui/broadsheet-ui.js');
        const sheet=document.createElement('div');
        sheet.style.cssText='position:fixed;inset:0;z-index:999999;background:#bbb;color:black;font:16px monospace';
        document.body.append(sheet);
        const results=[];
        for(const [width,height] of [[320,568],[390,844],[1280,800]]) {
          const m=computeBoardLayoutMetrics({width,height,dpr:2}), c=m.cellCss;
          const line=document.createElement('div');
          sheet.append(line);
          for(const kind of ['five','seven','note','hint','writing','erasing']) {
            const reducedMotion=kind==='note'||kind==='seven', forcedColors=kind==='hint';
            const rig=createRigContext({theme,reducedMotion,forcedColors});
            const cv=createBroadsheetCanvas({rigContext:rig,requestAnimationFrame:()=>1,cancelAnimationFrame(){}});
            cv.setLayout(m);
            if(forcedColors) cv.setForcedColorsPalette(buildForcedColorsCanvasPalette({
              canvas:'#000',canvasText:'#fff',highlight:'#ff0',linkText:'#0ff'}));
            const g=createGameState({storage:{getItem:()=>null,setItem(){}},nowFn:()=>1000});
            g.openIntroAlpha();
            g.setPrefs({sfxEnabled:false});
            const mixed=kind==='seven', cell=mixed?31:32;
            if(mixed||kind==='five'||kind==='writing') g.placeDigit(cell,mixed?7:5);
            if(kind==='note') g.toggleNote(cell,5);
            g.placeDigit(40,mixed?1:8);
            const state=g.getState();
            const pair=state.conflictPairs.find(p=>p.isVeinNonCollinear);
            if(kind==='hint') state.activeHint={stage:2,targetCells:[cell],houses:[],overlayNotes:[{cell,mask:16}]};
            const canvas=cv.boardCanvas, ctx=canvas.getContext('2d');
            const x=m.colX[cell%9]+m.boardOriginX,y=m.rowY[Math.floor(cell/9)]+m.boardOriginY;
            const d=m.effectiveDpr, size=c*d;
            const pixels=()=>new Uint32Array(ctx.getImageData(x*d,y*d,size,size).data.buffer);
            const blank=structuredClone(state);
            blank.grid[cell]=blank.manualNotes[cell]=0;
            blank.activeHint=null;
            cv.setBoardState(blank);
            const paper=pixels();
            cv.setBoardState(state);
            if(kind==='writing') cv.enqueueStroke(cell,5,0,{noStartLoop:true});
            if(kind==='erasing') cv.enqueueNote(cell,5,true,0,{noStartLoop:true});
            cv.triggerVeinArc(pair.a,pair.b,kind==='hint'?'hint':'conflict',0,{noStartLoop:true});
            const stroke=ctx.stroke;
            let suppress=false;
            ctx.stroke=function(...args) {
              if(!suppress||this.getLineDash().join()!=='4,4') return stroke.apply(this,args);
            };
            const frames=[];
            for(const ms of [16,100,180]) {
              const frame=off=>{
                suppress=off;
                cv.renderAt(ms);
                return new Uint32Array(ctx.getImageData(0,0,canvas.width,canvas.height).data.buffer);
              };
              const no=frame(true), marks=pixels(), yes=frame(false), linked=pixels();
              let ink=0,hit=0,exposed=0,inside=0;
              for(let i=0;i<yes.length;i++) if(yes[i]!==no[i]) exposed++;
              for(let i=0;i<paper.length;i++) {
                const gap=Math.min(i%size,size-1-i%size,Math.floor(i/size),size-1-Math.floor(i/size));
                if(gap<Math.ceil(size*.11)) continue;
                if(marks[i]!==paper[i]) {
                  ink++;
                  if(marks[i]!==linked[i]) hit++;
                }
                if(marks[i]!==linked[i]) inside++;
              }
              frames.push({ms,ink,hit,exposed,inside});
              if(ms===100) {
                const box=document.createElement('span'),copy=document.createElement('canvas');
                box.style.cssText='display:inline-flex;flex-direction:column;margin:4px';
                copy.width=copy.height=204;
                copy.getContext('2d').drawImage(canvas,(m.boardOriginX+m.colX[4])*d,
                  (m.boardOriginY+m.rowY[1])*d,4.2*size,4.2*size,0,0,204,204);
                box.textContent=theme+' '+c+' '+kind;
                box.append(copy);line.append(box);
              }
            }
            const start=performance.now();
            for(let i=181;i<=200;i++) cv.renderAt(i);
            const paintMs=(performance.now()-start)/20;
            const {fullBoardBuffers,peakFrameDrawCalls}=cv.perfStats();
            g.undo();
            cv.setBoardState(g.getState(),{clockMs:201});
            cv.renderAt(600);
            results.push({kind,c,pair:[pair.a,pair.b],frames,paintMs,fullBoardBuffers,peakFrameDrawCalls,idle:cv.isIdle()});
            cv.dispose();
          }
        }
        return results;
      },theme);
      t.log(JSON.stringify(data));
      await t.shot('clearance-'+theme,{wait:false});
      t.equal([...new Set(data.map(d=>d.c))],[33,41,62],'cell sizes');
      for(const d of data) {
        const label=theme+' '+d.kind+' '+d.c;
        t.equal(d.pair,d.kind==='seven'?[14,40]:[25,40],label+' endpoints');
        t.expect(d.frames.every(f=>!f.hit&&f.exposed>0),label+' clear ink with dashes exposed');
        for(const f of d.frames) {
          if(d.kind==='erasing'&&f.ms>=65) {
            t.expect(f.ink===0&&f.inside>0,label+' empty after 65ms, dash returns');
          } else t.equal(f.inside,0,label+' reserved interior at '+f.ms);
        }
        t.expect(d.frames.some(f=>f.ink>0),label+' mark present');
        t.expect(d.idle&&d.fullBoardBuffers===2&&d.peakFrameDrawCalls<=35,label+' settled in budget');
      }
    }
  }
}];

tests.push({
  name:'Grouped Vein response, pending-only work and two simultaneous links',
  viewports:['desktop'],
  async run(t){
    await t.page.goto(t.origin+'/index.html');
    const result=await t.page.evaluate(async()=>{
      const {createRigContext}=await import('/src/core/rig-context.js');
      const {createBroadsheetCanvas}=await import('/src/render/broadsheet-canvas.js');
      const {createMotionFsm}=await import('/src/render/motion-fsm.js');
      const {computeBoardLayoutMetrics}=await import('/src/render/layout-metrics.js');
      const {HOUSES}=await import('/src/core/houses.js');
      const rig=createRigContext(), cues=[];
      const cv=createBroadsheetCanvas({rigContext:rig,requestAnimationFrame:()=>1,cancelAnimationFrame(){}});
      cv.setLayout(computeBoardLayoutMetrics({width:390,height:844,dpr:2}));
      const fsm=createMotionFsm({rigContext:rig,canvas:cv,audio:{playCue:id=>cues.push(id)}});
      const ctx=cv.boardCanvas.getContext('2d');
      const state={grid:Array(81).fill(0),conflicts:Array(81).fill(0),mode:'vein',puzzleInstanceId:'A'};
      HOUSES[27].cells.forEach((cell,i)=>state.grid[cell]=i+1);
      cv.setBoardState(state);
      const grouped=fsm.triggerHouseSweeps([{houseIndex:2},{houseIndex:27}]);
      cv.setBoardState(state);
      const vein=[cv.renderAt(100),cv.renderAt(460)];
      state.grid=Array.from({length:81},(_,i)=>(i%9+Math.floor(i/9)*3+Math.floor(i/27))%9+1);
      state.mode='classic';
      cv.setBoardState(state);
      const alpha=[],strokeRect=ctx.strokeRect;
      ctx.strokeRect=function(...args){alpha.push(this.globalAlpha);return strokeRect.apply(this,args);};
      fsm.triggerHouseSweeps([2,16,20].map(houseIndex=>({houseIndex})));
      cv.setBoardState(state);
      alpha.length=0;
      cv.renderAt(100);
      const triple=alpha.slice();
      state.grid[18]=state.grid[34]=0;
      cv.setBoardState(state);
      alpha.length=0;
      const pending=cv.renderAt(35),before=alpha.length,active=cv.renderAt(91);
      cv.setBoardState({...state,puzzleInstanceId:'B'});
      const cancelled=cv.isIdle();
      state.mode='vein';
      state.grid.fill(0);
      const local={a:10,b:14,digit:1,isVeinNonCollinear:false};
      const pairs=[{a:14,b:40,digit:1},{a:25,b:66,digit:8}];
      for(const p of pairs) {
        p.isVeinNonCollinear=true;
        state.grid[p.a]=state.grid[p.b]=p.digit;
        state.conflicts[p.a]=state.conflicts[p.b]=1;
      }
      state.grid[10]=1;state.conflicts[10]=1;
      state.conflictPairs=[local,...pairs];
      cv.setBoardState(state);
      const paths=[],curve=ctx.quadraticCurveTo;
      ctx.quadraticCurveTo=function(...args){
        if(this.getLineDash().join()==='4,4') paths.push(args);
        return curve.apply(this,args);
      };
      const counts=[];
      for(const ps of [state.conflictPairs,[...pairs].reverse().concat(local)]) {
        fsm.triggerDiagnostic({kind:'conflict',pairs:ps});
        cv.setBoardState(state);
        paths.length=0;
        cv.renderAt(80);
        counts.push(paths.length);
      }
      cv.setBoardState({...state,conflictPairs:[],conflicts:Array(81).fill(0)});
      const cleared=cv.isIdle();
      cv.dispose();
      return {grouped,vein,cues,triple,pending,before,active,cancelled,counts,cleared};
    });
    t.log(JSON.stringify(result));
    t.equal(result.grouped.fired,1,'Vein priority');
    t.equal(result.vein,[1,0],'460ms grouped response');
    t.equal(result.triple,[1,.72,.58],'three diminishing edges');
    t.equal([result.pending,result.before,result.active],[1,0,1],'only pending box stays alive');
    t.expect(result.cancelled&&result.cleared,'edition and correction barriers');
    t.equal(result.counts,[2,2],'two links regardless of order');
    t.equal(result.cues,['sfx_vein_complete','sfx_house_complete','sfx_conflict_vein_arc','sfx_conflict_vein_arc'],'one cue per edit');
  }
});
