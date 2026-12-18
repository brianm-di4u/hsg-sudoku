// Measure note paths on the visible board and strip copies on the settled surface.
function observe() {
  window.ink = {moving:0, settled:0};
  for (const type of [window.CanvasRenderingContext2D, window.OffscreenCanvasRenderingContext2D]) {
    if (!type) continue;
    const proto=type.prototype, draw=proto.drawImage, line=proto.lineTo, clear=proto.clearRect;
    proto.clearRect=function(...args) {
      if (this.canvas.id==='broadsheet-canvas') window.ink.moving=0;
      return clear.apply(this,args);
    };
    proto.lineTo=function(...args) {
      if (this.canvas.id==='broadsheet-canvas' && this.strokeStyle==='#4a5675') window.ink.moving++;
      return line.apply(this,args);
    };
    proto.drawImage=function(source,...args) {
      const [sx,,w]=args;
      if (args.length===8 && source.width===18*source.height && w===source.height)
        window.ink.settled |= 1<<Math.floor(sx/(2*w));
      return draw.call(this,source,...args);
    };
  }
}

export const tests=[false,true].flatMap(pure=>[false,true].map(reducedMotion=>({
  name:'Peer during a two '+(pure?'Pure':'Standard')+(reducedMotion?' reduced':' moving'),
  initScript:observe, reducedMotion,
  async run(t) {
    const p=t.page, tap=t.viewport==='mobile', act=(...args)=>t.game('act',...args);
    await t.game('newGame',{mode:'classic',tier:'easy',dateKey:'2026-12-12'});
    await act('dismissConsult');
    await act('setActiveSlotRule',{ruleKey:'pureNewsprint',value:pure});
    await t.waitIdle();
    const cell=i=>'[data-cell="'+i+'"]', digit='[data-digit="2"]';
    const press=(selector,key)=>tap?p.tap(selector):p.keyboard.press(key);
    const base=(await t.state()).animClockMs+500;
    await act('animAt',base);
    if(tap) await p.tap(cell(0));
    else {await p.focus(cell(0)); await p.keyboard.press('Control+Home');}
    const pencil=()=>press('[data-ctrl=pencil]','n');
    await pencil();
    await press(digit,'2');
    const errors=[];
    async function frame(ms,stage) {
      await act('animAt',base+ms);
      const s=await t.state(), label=await p.getAttribute(cell(0),'aria-label');
      const {moving,settled}=await p.evaluate(()=>window.ink);
      const placed=stage==='blocked', visible=placed&&!pure?0:2;
      const drawing=visible && !reducedMotion && ms<95 ? 1 : 0;
      const row={stage,ms,raw:s.manualNotes[0],label,moving,settled,grid:s.grid[1],
        active:s.perfStats.activeAnimations,conflicts:s.conflicts.slice(0,2)};
      t.log(JSON.stringify(row));
      if(s.animClockMs!==base+ms || row.raw!==2 || row.grid!==(placed?2:0) ||
          row.conflicts.some(Boolean) || !label.includes(visible?'Notes 2':'Empty') ||
          Number(moving>0)!==drawing || settled!==(drawing?0:visible) ||
          (placed && row.active!==(reducedMotion?0:2+drawing))) errors.push(row);
    }
    await frame(20,'start');
    await pencil();
    await press(cell(1),'ArrowRight');
    await p.evaluate(()=>{window.ink.settled=0;});
    await press(digit,'2');
    for (const ms of [20,50,96]) {
      await frame(ms,'blocked');
      if(ms===50) await t.shot('peer-'+pure+'-'+reducedMotion);
    }
    await p.evaluate(()=>{window.ink.settled=0;});
    await press('[data-ctrl=undo]','Control+z');
    await frame(500,'undo');
    await act('animAt',null);
    t.equal(errors,[],'note path and strip match accessible mask, raw pencil and visible actor count');
  }
})));
