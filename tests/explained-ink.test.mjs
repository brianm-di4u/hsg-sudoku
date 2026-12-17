const puzzle={mode:'classic',tier:'easy',dateKey:'2026-12-12'};

// Read the actual strip blits, including the location and variant of each note.
// The canvas is rebuilt when moving between nudge, explanation and play.
function observe() {
  window.noteMask=0;
  for (const context of [window.CanvasRenderingContext2D,window.OffscreenCanvasRenderingContext2D]) {
    if (!context) continue;
    const proto=context.prototype, draw=proto.drawImage;
    proto.drawImage=function(source,...args) {
      const [sx,,w,,x,y]=args;
      if (args.length===8 && source.width===18*source.height && w===source.height &&
          x<65 && y<65) window.noteMask |= 1<<Math.floor(sx/(2*w));
      return draw.call(this,source,...args);
    };
  }
}

export const tests = ['daylight','night_lamp'].flatMap(theme=>[false,true].map(forced=>({
  name:'Reserve the explained nine on '+theme+(forced?' system colors':' paper'),
  reducedMotion:forced,
  initScript:observe,
  async run(t) {
    const { page }=t;
    const label=theme+'-'+(forced?'forced':'art');
    const phone=t.viewport==='mobile';
    const size=phone?{width:320,height:568}:{width:1280,height:800};
    await page.setViewportSize(size);
    if (forced) await page.emulateMedia({forcedColors:'active',colorScheme:theme==='daylight'?'light':'dark'});
    const act=(...args)=>t.game('act',...args);
    await act('setPrefs',{theme});
    await t.game('newGame',puzzle);
    await t.waitIdle();
    for (const digit of [2,4,7,9,5]) await act('toggleNote',{cell:0,digit});
    await t.waitIdle();
    async function step(name,action,mask,stage) {
      await page.evaluate(()=>{window.noteMask=0;});
      await act(action);
      await t.waitIdle();
      const s=await t.state();
      const observed=[s.grid[0],s.manualNotes[0],await page.evaluate(()=>window.noteMask),s.consultDock.stage||0];
      t.log(JSON.stringify({label,name,observed}));
      t.equal(observed,[0,346,mask,stage],name+' square, stored mask, painted mask, hint stage');
      await t.shot(label+'-'+name);
    }
    await step('nudge','hint',346,1);
    await step('explain','hint',0,2);
    t.equal((await t.state()).consultDock.hint.placements[0].digit,9,'explained nine');
    await step('dismiss','dismissConsult',346,0);
    await act('hint');
    await step('again','hint',0,2);
    await page.setViewportSize({width:size.height,height:size.width});
    await t.waitIdle();
    t.equal((await t.state()).consultDock.stage,2,'rotation retains explanation');
    await t.shot(label+'-rotate');
    await page.setViewportSize(size);
    await t.waitIdle();
    await act('applyHint');
    t.equal((await t.state()).grid[0],9,'apply alone commits nine');
    await t.shot(label+'-applied');
    await step('undo','undo',346,0);
  }
})));
