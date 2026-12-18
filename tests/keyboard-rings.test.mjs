export const tests=['daylight','night_lamp'].flatMap(theme=>['none','active'].map(forcedColors=>({
  name:theme+' '+forcedColors+' Keyboard Notes and unavailable edges remain distinct without color',
  viewports:['desktop'],
  async run(t) {
    const p=t.page;
    await p.emulateMedia({forcedColors});
    await t.game('act','setPrefs',{theme,motionPref:'reduced'});
    await t.game('newGame',{mode:'classic',tier:'easy',dateKey:'2026-12-12'});
    const square='.grid-cell[data-cell="0"]';
    await p.click(square);
    await p.focus(square);
    for (const key of ['n','2','n','Backspace','z']) {
      await p.keyboard.press(key);
      const r=await p.evaluate(()=>{
        const get=s=>document.querySelector('#desk-controls '+s);
        const a=get('[data-ctrl=undo]'), b=get('[data-ctrl=redo]'), d=get('[data-digit="2"]');
        return {focus:document.activeElement.dataset.cell,mask:window.__game.getState().manualNotes[0],
          bevel:getComputedStyle(d.querySelector('.key-seat'),'::before').boxShadow,
          well:getComputedStyle(b).boxShadow,
          italic:getComputedStyle(d.querySelector('.digit-num')).fontStyle,
          ring:getComputedStyle(d,'::before').borderStyle,
          undo:[a.disabled,getComputedStyle(a).borderStyle],redo:[b.disabled,getComputedStyle(b).borderStyle]};
      });
      t.log(theme,forcedColors,key,JSON.stringify(r));
      t.equal(r.focus,'0','keyboard stays on R1C1');
      if(key==='2'||key==='z') {
        t.equal(r.mask,2,'manual note retained');
        const notes=key==='2';
        t.equal([r.italic,r.ring],notes?['italic','solid']:['normal','none'],'double edge only in pencil');
        if(notes){
          if(forcedColors==='none'){
            for(const shadow of [r.bevel,r.well]) {
              const offsets=shadow.match(/-?[\d.]+px/g);
              t.expect(offsets?.length>=4 && offsets.filter((_,i)=>i%4===2).every(n=>n==='0px'),'crisp recessed edge');
            }
          }
          t.equal(r.undo,[false,'solid'],'enabled');
          t.equal(r.redo,[true,forcedColors==='active'?'dashed':'solid'],'unavailable');
        }
        await t.shot([theme,forcedColors,key].join('-'));
      }
    }
  }
})));
