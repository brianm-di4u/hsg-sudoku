const issue = { mode: 'classic', tier: 'easy', dateKey: '2026-12-12' };
const digit = '[data-ctrl="digit"][data-digit="9"]';

export const tests = ['full','reduced','system'].map(motionPref => ({
  name: 'Smart pending sign and switch travel ' + motionPref,
  async run(t) {
    const { page } = t;
    const full = motionPref === 'full';
    const theme = t.viewport === 'mobile' ? 'night_lamp' : 'daylight';
    const prefs = patch => t.game('act', 'setPrefs', patch);
    await page.emulateMedia({reducedMotion:'reduce'});
    await prefs({inputStyle:'smart', theme, motionPref, sfxEnabled:false});
    await t.game('newGame', issue);
    await t.game('act','selectCell',{cell:0,toggleDeselect:false});
    await t.waitIdle();
    const initial = (await t.state()).grid;
    t.equal(initial[0],0,'open cell');
    const key = page.locator(digit);
    const sample = async (type, ms) => {
      const record = await key.evaluate(async (el,{type,ms}) => {
        if (type === 'down') window.startHold = performance.now();
        Object.defineProperty(performance,'now',{configurable:true,value:()=>window.startHold+ms});
        const r = el.getBoundingClientRect();
        el.dispatchEvent(new PointerEvent('pointer'+type,{bubbles:true,pointerId:55,pointerType:'mouse',
          clientX:r.left+22, clientY:r.top+22}));
        await new Promise(requestAnimationFrame);
        const s = window.__game.getState();
        const bar = getComputedStyle(el.querySelector('.digit-charge'));
        return [ms,new DOMMatrix(bar.transform).a,el.dataset.locked,s.digitFirstLocked,s.grid[0],s.moveCount,
          getComputedStyle(el.querySelector('.digit-lock-pin')).display];
      },{type,ms});
      t.log(theme,motionPref,type,JSON.stringify(record));
      return record;
    };
    try {
      await sample('down',0);
      for (const ms of [119,170,220,270,320]) {
        const lock = ms === 320;
        const x = ms < 120 || lock ? 0 : full ? (ms-120)/200 : 1;
        t.equal(await sample('move',ms), [ms,x,String(lock),lock?9:0,0,0,lock?'block':'none'],'hold '+ms);
        if (ms === 220 || lock) await t.shot(theme+'-'+motionPref+'-'+ms);
      }
      await sample('up',320);
      await t.game('act','lockDigit',0);
      await sample('down',0);
      await sample('move',220);
      t.equal(await sample('cancel',270),[270,0,'false',0,0,0,'none'],'cancel');
      await sample('down',0);
      await sample('move',170);
      await prefs({motionPref:full?'reduced':'full'});
      t.equal(await sample('up',330),[330,0,'false',0,0,0,'none'],'changed preference clears detached release');
    } finally {
      await page.evaluate(()=>{delete performance.now; delete window.startHold;});
    }
    await prefs({motionPref,inputStyle:'digit_first'});
    await key.press('Enter');
    t.equal((await t.state()).digitFirstLocked,9,'timing free pin');
    await key.press('Escape');
    t.equal((await t.state()).digitFirstLocked,0,'timing free release');
    t.equal((await t.state()).grid,initial,'no writes');
    await t.game('act','openDrawer','pressroom');
    await page.locator('#tab-settings').click();
    const sw = page.locator('#set-conflict');
    await sw.scrollIntoViewIfNeeded();
    const track = await sw.evaluate(el=>{
      const read=()=>{
        const style=getComputedStyle(el,'::after');
        return [el.ariaChecked,style.transform,style.transitionDuration,
          getComputedStyle(document.querySelector('#qs-sfx-slider')).getPropertyValue('--dm').trim()];
      };
      const before=read(); el.click(); return [before,read()];
    });
    t.log(JSON.stringify(track));
    t.expect(track[0][0]!==track[1][0],'switch changed');
    if (!full) {
      t.expect(track[0][1]!==track[1][1],'thumb settles synchronously');
      t.equal(track[1].slice(2),['0s','0ms'],'switch and slider have zero duration');
    }
    await t.shot(theme+'-'+motionPref+'-switch');
  }
}));
