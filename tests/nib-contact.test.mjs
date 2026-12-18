export const tests = [{
  name:'Canvas contact, replacement and release track the hand clock',
  viewports:['desktop'],
  async run(t) {
    await t.page.setViewportSize({width:1500,height:1260});
    await t.page.goto(t.origin+'/index.html');
    await t.page.waitForFunction(()=>!!window.__game);
    const failures=[];
    for (const theme of ['daylight','night_lamp']) {
      const result = await t.page.evaluate(async theme=>{
        const {createRigContext}=await import('/src/core/rig-context.js');
        const {createBroadsheetCanvas}=await import('/src/render/broadsheet-canvas.js');
        const {computeBoardLayoutMetrics}=await import('/src/render/layout-metrics.js');
        const {createMotionFsm}=await import('/src/render/motion-fsm.js');
        const sheet=document.createElement('div');
        sheet.style.cssText='position:fixed;inset:0;z-index:99999;background:#ddd;color:black;font:14px monospace';
        document.body.append(sheet);
        const errors=[], traces=[];
        for (const width of [320,1280]) for (const kind of ['replace','final','ordinary','reduced-final','reduced-ordinary']) {
          const reducedMotion=kind.startsWith('reduced'), final=kind.endsWith('final');
          const rig=createRigContext({theme,reducedMotion,animClockMs:0});
          const cv=createBroadsheetCanvas({rigContext:rig,requestAnimationFrame:()=>1,cancelAnimationFrame:()=>{}});
          const fsm=createMotionFsm({rigContext:rig,canvas:cv});
          const m=computeBoardLayoutMetrics({width,height:width===320?568:800,dpr:2}), c=m.cellCss;
          cv.setLayout(m);
          const cell=kind==='replace'?8:80, puzzleInstanceId='daily:classic:2026-12-12:easy';
          const grid=Uint8Array.from({length:81},(_,i)=>(Math.floor(i/9)*3+Math.floor(i/27)+i%9+1)%9+1);
          if (!final) grid[0]=0;
          grid[cell]=0;
          const state={grid,mode:'classic',givens:new Uint8Array(81),manualNotes:new Uint16Array(81),selectedCell:-1,puzzleInstanceId};
          cv.setBoardState(state);
          const row=document.createElement('div');
          row.style.cssText='display:flex;align-items:center;gap:4px;margin:6px';
          row.textContent=theme+' '+kind+' '+c;
          sheet.append(row);
          const ctx=cv.boardCanvas.getContext('2d'), draw=ctx.drawImage.bind(ctx);
          let tips=0;
          ctx.drawImage=(src,...args)=>{
            if (args.length===4 && args[2]<=20) {
              tips++;
              const tr=ctx.getTransform();
              if (tr.b || tr.c) errors.push('rotated grip');
              const px=tr.e+tr.a*(args[0]+args[2]/24), py=tr.f+tr.d*(args[1]+args[3]*23/24);
              if (px<0 || px>=cv.boardCanvas.width || py<0 || py>=cv.boardCanvas.height) errors.push('tip outside');
            }
            return draw(src,...args);
          };
          function write(digit) {
            grid[cell]=digit;
            if (final) fsm.triggerVictory({cell,digit,puzzleInstanceId});
            else fsm.commitDigitStroke({cell,digit,puzzleInstanceId});
          }
          write(kind==='replace'?4:9);
          const trace=[];
          const times=kind==='replace'?[0,53,80,95,110,130,131,180]:[0,159,160,170,174,175,190,200,205,220,244,245,275];
          for (const ms of times) {
            rig.animClockMs=ms;
            if (kind==='replace' && ms===131) write(7);
            tips=0;
            const {handMode,activeStrokes}=fsm.animAt(ms);
            const expected=Number(!reducedMotion && ms<(final?175:245));
            if (tips!==expected || (handMode==='NIB_WRITING')!==!!expected ||
                activeStrokes!==Number(!reducedMotion && ms<(final?160:200))) errors.push({kind,c,ms,tips,handMode,activeStrokes});
            trace.push([ms,tips,handMode,activeStrokes]);
            if (kind!=='replace' && ![159,160,170,174,175,190,200,205,220,244].includes(ms)) continue;
            const copy=document.createElement('canvas');
            copy.width=copy.height=2*c;
            copy.getContext('2d').drawImage(cv.boardCanvas,2*(m.boardOriginX+m.colX[8]),2*(m.boardOriginY+m.rowY[Math.floor(cell/9)]),2*c,2*c,0,0,2*c,2*c);
            const box=document.createElement('div');
            box.textContent=ms+'ms';
            copy.style.display='block';
            box.append(copy); row.append(box);
          }
          traces.push({kind,c,trace});
          cv.dispose();
        }
        return {errors,traces};
      },theme);
      t.log(theme+' '+JSON.stringify(result));
      await t.shot(theme+'-contact');
      failures.push(...result.errors);
    }
    t.expect(!failures.length,JSON.stringify(failures));
  }
}];
