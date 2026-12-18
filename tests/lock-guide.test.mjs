const issue = {mode:'classic', tier:'easy', dateKey:'2026-12-12'};
const blankPrompt = 'Select a filled square to lock its digit.';
const cell = n => '.grid-cell[data-cell="'+n+'"]';
const digit = '#desk-controls [data-digit="1"]';
const used = s => [s.grid, s.manualNotes, s.undoDepth, s.redoDepth, s.firstMoveArmed, s.elapsedMs];
const fit = el => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && el.scrollWidth <= el.clientWidth + 1;
};

export const tests = [{
  name:'Desk guide and keyboard reference follow the selected style and preset',
  async run(t) {
    const p = t.page, touch = t.viewport === 'mobile';
    const use = sel => touch ? p.tap(sel) : p.click(sel);
    const errors = [];
    await t.game('newGame', issue);
    for (const width of touch ? [320,430] : [1440]) {
      await p.setViewportSize({width, height:touch ? (width === 320 ? 568 : 860) : 960});
      await p.waitForFunction(w => window.__game.layoutMetrics().viewportWidth === w, width);
      if (await p.isVisible('#consult-dock[data-dock-state="ONBOARDING_WHISPER"]')) await use('#consult-actions button');
      for (const [keyboardPreset,inputStyle,singleKeyShortcuts,expected] of [
        ['standard','smart',true,'L'], ['wasd','smart',true,'X'], ['wasd','digit_first',true,'X'],
        ['standard','cell_first',true,'Cell-First'], ['wasd','smart',false,'off'], ['arrows_numpad','smart',true,'L']
      ]) {
        const tag = [width,keyboardPreset,inputStyle,singleKeyShortcuts].join('-');
        await t.game('act','setPrefs',{keyboardPreset,inputStyle,singleKeyShortcuts,largePrint:width===320});
        const check = (ok,why) => { if (!ok) errors.push(tag+' '+why); };
        if (!touch) {
          const guide = p.locator('.colophon-note-copy');
          const text = await guide.innerText();
          t.log(tag,text);
          check(await guide.evaluate(fit),'visible guide');
          check(!/\(or press|Hold a key/.test(text),'hardware and tray distinct');
          check((inputStyle==='smart')===text.includes('Hold a tray digit'),'Smart hold');
          if (expected.length===1 && keyboardPreset!=='arrows_numpad') check(text.includes('filled square and press '+expected),'source');
          else check(!/press [LX]\b/i.test(text),'no stale binding');
          if (keyboardPreset==='wasd' && singleKeyShortcuts) await t.shot('guide-'+tag);
        }
        await use('#btn-menu');
        await use('#tab-colophon');
        const list = p.locator('.kbd-ref-list');
        await list.evaluate(el => el.scrollIntoView({block:'center',behavior:'instant'}));
        const text = await list.innerText();
        t.log(tag,text);
        check(!/[LX] Lock/.test(text),'unqualified lock');
        const lock = list.locator('#lock-help');
        if (await lock.count()) {
          await lock.scrollIntoViewIfNeeded();
          const label = await lock.innerText();
          check(await lock.evaluate(fit),'lock help cropped');
          check(expected.length===1 ? label.includes('filled square and press '+expected) :
            label.includes(expected) && !/press [LX]/i.test(label),'current method');
        } else errors.push(tag+' missing method');
        if (keyboardPreset==='standard' || !singleKeyShortcuts) await t.shot('reference-'+tag);
        await use('#btn-close-pressroom');
      }
    }
    t.equal(errors,[],'live help');
  }
}, {
  name:'First selection, live refusal, recovery and tray hold versus hardware entry',
  viewports:['desktop'],
  async run(t) {
    const p = t.page;
    await p.setViewportSize({width:1440,height:960});
    await p.clock.install();
    await t.game('newGame',issue);
    const initial = await t.state();
    const blank = initial.selectedCell;
    t.log('first square',blank,initial.grid[blank]);
    t.expect(blank>=0 && !initial.grid[blank] && initial.grid[4]===1,'first suggestion and printed one');
    if (await p.isVisible('#consult-dock[data-dock-state="ONBOARDING_WHISPER"]')) await p.click('#consult-actions button');
    const errors = [];
    const inspect = async (event, pin, live) => {
      await p.clock.fastForward(250);
      const s = await t.state();
      const speech = await p.textContent('#sr-polite');
      const toast = await p.isVisible('#ui-toast') ? await p.textContent('#ui-toast') : '';
      t.log(JSON.stringify({event,cell:s.selectedCell,pin:s.digitFirstLocked,speech,toast,undo:s.undoDepth,armed:s.firstMoveArmed,elapsed:s.elapsedMs}));
      t.equal(used(s),used(initial),'free inspection');
      t.equal(s.digitFirstLocked,pin,event);
      if (live) t.equal(speech,live,event+' polite');
      if (pin && toast===blankPrompt) errors.push(event+' stale prompt');
      if (live!=='Cell-First uses no locks.' && [toast,speech].includes('Cell-First uses no locks.')) errors.push(event+' stale style');
      if (live===blankPrompt) t.equal(toast,blankPrompt,'visible instruction');
    };
    for (const [keyboardPreset,key] of [['standard','l'],['wasd','x']]) {
      await t.game('act','setPrefs',{keyboardPreset,inputStyle:'smart',singleKeyShortcuts:true});
      if ((await t.state()).selectedCell!==blank) await p.click(cell(blank));
      await p.keyboard.press(key);
      await inspect(key+' on blank',0,blankPrompt);
      await t.shot('blank-'+key);
      await p.click(cell(4));
      if (await p.isVisible('#ui-toast') || await p.textContent('#sr-polite')===blankPrompt) errors.push(key+' stale selection');
      await p.keyboard.down(key);
      await p.keyboard.down(key);
      await p.keyboard.up(key);
      await inspect(key+' with repeat',1,'Digit 1 locked');
      await t.shot('pin-'+key);
      await p.keyboard.press(key);
      await inspect(key+' release',0,'Digit lock released');
      for (const prefs of [{inputStyle:'cell_first'},{inputStyle:'smart',singleKeyShortcuts:false}]) {
        await t.game('act','setPrefs',prefs);
        await p.keyboard.press(key);
        await inspect(key+' '+prefs.inputStyle,0,prefs.inputStyle==='cell_first'?'Cell-First uses no locks.':null);
      }
    }
    await t.game('act','setPrefs',{keyboardPreset:'standard',singleKeyShortcuts:true});
    await p.click(cell(blank));
    await p.hover(digit);
    await p.mouse.down();
    await p.clock.runFor(350);
    await p.mouse.up();
    await inspect('tray hold',1,'Digit 1 locked');
    await p.keyboard.press('Escape');
    await p.keyboard.down('1');
    await p.clock.runFor(350);
    await p.keyboard.up('1');
    const s = await t.state();
    t.log('hardware hold',s.grid[blank],s.digitFirstLocked,s.undoDepth,s.firstMoveArmed);
    t.equal([s.grid[blank],s.digitFirstLocked,s.undoDepth,s.firstMoveArmed],[1,0,1,true],'hardware writes once');
    t.equal(errors,[],'retire prompt');
  }
}];
