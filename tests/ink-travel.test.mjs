// Exercise the production renderer at a fixed point in a pencil stroke.
// The separate explained-ink test drives the shipped inline build through the UI.
export const tests = [{
  name:'Single, elimination and peer masks in transit and at rest',
  viewports:['desktop'],
  async run(t) {
    await t.page.setViewportSize({width:1300,height:820});
    await t.page.goto(t.origin+'/index.html');
    await t.page.waitForFunction(()=>!!window.__game);
    for (const theme of ['daylight','night_lamp']) {
      const results=await t.page.evaluate(async theme=>{
        const {createRigContext}=await import('/src/core/rig-context.js');
        const {createBroadsheetCanvas}=await import('/src/render/broadsheet-canvas.js');
        const {computeBoardLayoutMetrics}=await import('/src/render/layout-metrics.js');
        const {M_ALPHA_CENTER_CELL}=await import('/src/core/houses.js');
        const sheet=document.createElement('div');
        sheet.style.cssText='position:fixed;inset:0;z-index:99999;background:#ddd;color:black;font:14px monospace';
        document.body.append(sheet);
        const out=[];
        for (const width of [320,1280]) for (const mode of ['classic','vein']) {
          const rig=createRigContext({theme,animClockMs:0});
          const engine=createBroadsheetCanvas({rigContext:rig,nowFn:()=>rig.animClockMs});
          const metrics=computeBoardLayoutMetrics({width,height:width===320?568:800,dpr:2});
          engine.setLayout(metrics);
          const cell=mode==='classic'?0:M_ALPHA_CENTER_CELL;
          const x=metrics.colX[cell%9], y=metrics.rowY[Math.floor(cell/9)], c=metrics.cellCss;
          const row=document.createElement('div');
          row.textContent=theme+' '+mode+' '+c+'px'; row.append(document.createElement('br'));
          sheet.append(row);
          const grid=new Uint8Array(81), manualNotes=new Uint16Array(81);
          const state={mode,grid,givens:new Uint8Array(81),manualNotes,selectedCell:cell,puzzleInstanceId:'proof'};
          const single={stage:2,targetCells:[cell],proofCells:[],houses:[],overlayNotes:[{cell,mask:256}]};
          const elimination={...single,overlayNotes:[{cell,mask:346,eliminatedMask:16},{cell:cell+1,mask:2,eliminatedMask:2}]};
          function frame(hint,clock,caption) {
            rig.animClockMs=clock;
            engine.setBoardState({...state,activeHint:hint});
            engine.renderAt(clock);
            const copy=document.createElement('canvas');
            copy.width=copy.height=c*2;
            copy.getContext('2d').drawImage(engine.boardCanvas,(x+metrics.boardOriginX)*2,(y+metrics.boardOriginY)*2,c*2,c*2,0,0,c*2,c*2);
            if (caption) {
              const box=document.createElement('div');
              box.style.cssText='display:inline-flex;vertical-align:top;flex-direction:column;margin:4px;width:126px';
              box.textContent=caption;
              box.append(copy);
              row.append(box);
            }
            // The peer wash can change the shared cell edge. Compare
            // the central slot for a moving five, the whole interior for hints.
            if (!hint) {
              const pad=Math.round(c*0.75);
              return copy.getContext('2d').getImageData(pad,pad,2*(c-pad),2*(c-pad)).data.join(',');
            }
            return copy.toDataURL();
          }
          const empty=frame(single,0);
          manualNotes[cell]=346;
          engine.enqueueNote(cell,5,false,100,{noStartLoop:true});
          const open=frame(null,125,'writing 5');
          const live=frame(single,125,'explained');
          const back=frame(null,125,'dismissed');
          grid[cell+1]=5;
          const blocked=frame(null,125,'peer');
          rig.pureNewsprint=true;
          const pure=frame(null,125,'Pure');
          grid[cell+1]=0;
          // Pure has its own Vein surface. Compare against the same rules without the peer.
          const pureOpen=frame(null,125);
          rig.pureNewsprint=false;
          const undo=frame(null,125);
          const whole=frame(null,250,'settled');
          const retained=frame({...elimination,overlayNotes:elimination.overlayNotes.map(o=>({...o,eliminatedMask:0}))},250);
          const settled=frame(single,250,'explained');
          const slash=frame(elimination,250,'elimination');
          out.push({mode,c,live:live===empty,settled:settled===empty,returned:back===open,
            peer:blocked!==open,pure:pure===pureOpen && pure!==blocked,undo:undo===open,travel:whole!==open,
            elimination:slash!==settled && slash!==retained,stored:manualNotes[cell]===346});
          engine.dispose();
        }
        return out;
      },theme);
      t.log(JSON.stringify(results));
      await t.shot(theme+'-moving');
      for (const {mode,c,...checks} of results) {
        t.expect(Object.values(checks).every(Boolean),theme+' '+mode+' '+c+' '+JSON.stringify(checks));
      }
    }
  }
}];

tests.push({
  name:'Monochrome Medium tray separates the cue, selected match, pin, clash and focus',
  viewports:['desktop'],
  async run(t) {
    await t.page.setViewportSize({width:320,height:568});
    const act=(...args)=>t.game('act',...args);
    await t.page.addStyleTag({content:'#desk-controls {filter:grayscale(1)}'});
    for (const theme of ['daylight','night_lamp']) {
      await act('setPrefs',{theme});
      await t.game('newGame',{mode:'classic',tier:'medium',dateKey:'2026-12-12'});
      await act('dismissConsult');
      const s=await t.state(), clue=s.grid.findIndex(d=>d>0), digit=s.grid[clue];
      await act('selectCell',{cell:clue,toggleDeselect:false});
      await t.waitIdle();
      await t.shot(theme+'-match');
      await act('placeDigit',{cell:s.grid.indexOf(0),digit});
      await act('lockDigit',digit);
      await t.page.keyboard.press('Tab');
      await t.page.locator('#desk-controls [data-ctrl=pencil]').focus();
      await t.waitIdle();
      const key=t.page.locator('#desk-controls [data-digit="'+digit+'"]');
      t.expect(/locked.*duplicate/.test(await key.getAttribute('aria-label')),'spoken lock and duplicate');
      await t.shot(theme+'-clash');
    }
  }
});
