const issue = { mode:'classic', tier:'easy', dateKey:'2026-12-12' };
const key = d => '#desk-controls [data-digit="' + d + '"]';
export const tests = [{
  name:'Repeated dedicated digit releases before inspection, in Ink and Notes',
  async run(t) {
    const p=t.page, touch=t.viewport==='mobile';
    const activate = selector => touch ? p.tap(selector) : p.click(selector);
    await p.clock.install();
    await t.game('newGame',issue);
    await t.game('act','setPrefs',{inputStyle:'digit_first'});
    const snap=async d=>{
      const s=await t.state();
      const status=await p.locator(key(d)).evaluate(b=>{
        const cue=document.querySelector('#whisper-strip-text');
        return [b.dataset.locked,b.getAttribute('aria-pressed'),b.ariaLabel,
          document.querySelector('#sr-polite').textContent, cue.textContent, cue.scrollWidth<=cue.clientWidth || !cue.clientWidth,
          document.activeElement.id];
      });
      t.log(JSON.stringify([d,s.selectedCell,s.digitFirstLocked,status]));
      return status;
    };
    const initial=await t.state();
    const untouched=async()=>{
      const s=await t.state();
      t.equal([s.grid,s.manualNotes,s.undoDepth,s.firstMoveArmed,s.elapsedMs],
        [initial.grid,initial.manualNotes,0,false,0],'inspection only');
    };
    for(const [width,height] of touch ? [[320,568],[863,256]] : [[1280,800]]) {
      await p.setViewportSize({width,height});
      await p.waitForFunction(w=>window.__game.layoutMetrics().viewportWidth===w,width);
      await t.waitIdle();
      for(const notes of [false,true]) {
        await t.game('act','togglePencil',notes);
        for(const gap of [100,1000]) for(const keyboard of [false,true]) {
          const press=()=>keyboard ? p.keyboard.press('9') : activate(key(9));
          // Drain the pending message and its throttle outside the measured pair.
          await p.clock.fastForward(500);
          await press();
          const locked=await snap(9);
          t.equal(locked.slice(0,2),['true','true'],'pin');
          await p.clock.fastForward(gap);
          await press();
          await p.clock.fastForward(250);
          const free=await snap(9);
          t.equal([free[0],free[1],(await t.state()).digitFirstLocked],['false','false',0],'released');
          t.expect(locked[2].includes('release') && locked[5] && locked[3]==='Digit 9 locked' && free[3].includes('released'),'release guidance and speech');
          if(width===863) {
            for(const n of [0,1,1]) await p.locator('.box-picker button').nth(n).tap();
          } else await activate('.grid-cell[data-cell="0"]');
          await untouched();
        }
        await activate(key(9));
        await activate(key(3));
        t.equal((await t.state()).digitFirstLocked,3,'transfer');
        await t.shot('pin-'+width+'-'+notes);
        await p.keyboard.press('Escape');
        t.equal((await t.state()).digitFirstLocked,0,'Escape');
        await untouched();
      }
    }
  }
},{
  name:'Lock shortcut tells the reader where to get a digit',
  async run(t) {
    const p=t.page;
    await t.game('newGame',issue);
    for(const [keyboardPreset,key] of [['standard','l'],['wasd','x']]) {
      await t.game('act','setPrefs',{inputStyle:'smart',keyboardPreset,singleKeyShortcuts:true});
      await t.game('act','selectCell',{cell:0,toggleDeselect:false});
      await p.keyboard.press(key);
      await p.waitForFunction(()=>document.querySelector('#sr-polite').textContent.includes('filled square'));
      t.expect(await p.isVisible('#ui-toast') && (await p.textContent('#sr-polite')).includes('filled square'),'visible polite guidance');
      const s=await t.state(), cell=s.grid.findIndex(Boolean);
      await t.game('act','selectCell',{cell,toggleDeselect:false});
      await p.keyboard.press(key);
      t.equal((await t.state()).digitFirstLocked,s.grid[cell],'selected source');
      await p.keyboard.press('Escape');
      for(const prefs of [{inputStyle:'cell_first'},{inputStyle:'smart',singleKeyShortcuts:false}]) {
        await t.game('act','setPrefs',prefs);
        await p.keyboard.press(key);
        t.equal((await t.state()).digitFirstLocked,0,'unavailable');
      }
      t.equal((await t.state()).firstMoveArmed,false,'no charge');
    }
  }
}];
