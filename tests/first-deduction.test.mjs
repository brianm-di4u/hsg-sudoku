import { derivedValidMask, maskToDigits } from '../src/core/human-solver.js';
import { HOUSES, getCellHousesForMode } from '../src/core/houses.js';

export const tests = [{
  name: 'First Move teaches exclusion on the Dec 12 desk without giving away a digit',
  async run(t) {
    const p = t.page, touch = t.viewport === 'mobile';
    const use = selector => touch ? p.tap(selector) : p.click(selector);
    const width = touch ? 320 : 1440, errors = [];
    await p.setViewportSize({width,height:touch ? 568 : 960});
    await p.waitForFunction(w => window.__game.layoutMetrics().viewportWidth === w, width);
    await t.game('act','setDate','2026-12-12');
    await use('#cover-primary-cta');
    const start = await t.state();
    t.equal([start.mode,start.tier,start.dateKey],['classic','easy','2026-12-12'],'fixed issue');
    const grid = Array.from(start.grid);
    const options = grid.map((_,i) => maskToDigits(derivedValidMask(grid,i)));
    const unique = i => getCellHousesForMode(i).filter(h => options[i].some(d =>
      HOUSES[h].cells.every(j => j === i || !options[j].includes(d))));
    const single = start.selectedCell;
    t.equal(options[single],[8],'dated suggestion');
    const hidden = options.findIndex((a,i) => a.length > 1 && unique(i).some(h => h < 9)
      && i % 9 < 8 && options[i+1].length > 1 && !unique(i+1).length);
    t.expect(hidden >= 0,'row has a hidden single beside an open choice');
    const idle = await t.game('act','advanceIdleMs',22000);
    t.expect(idle.whisperFired && idle.idleElapsedMs < 60000,'free invitation');
    for (const [kind,i,clue,short] of [
      ['single',single,'only one legal number','only one legal number'],
      ['hidden',hidden,'only here in this row','One spot for a digit'],
      ['multiple',hidden+1,'Find a square','Find a one-digit square']
    ]) {
      const check = (pass,reason) => { if (!pass) errors.push(kind+' '+reason); };
      if (kind !== 'single') {
        if (!touch && kind === 'multiple') await p.keyboard.press('ArrowRight');
        else await use('.grid-cell[data-cell="'+i+'"]');
      }
      const state = await t.state(), tip = state.onboardingWhisper;
      t.log(JSON.stringify({kind,i,options:options[i],houses:unique(i),tip,elapsed:state.elapsedMs}));
      t.equal(state.selectedCell,i,'live selection');
      t.equal([state.firstMoveArmed,state.elapsedMs,Array.from(state.grid)],[false,0,grid],'inspection is free');
      check(tip.shortText.includes(short) && !/\d/.test(tip.shortText),'summary');
      check(tip.text.includes('No repeats in a row, column or box') && tip.text.includes(clue),'exclusion and deduction');
      check(!/\d/.test(tip.text.replace('1–9','')),'private answer');
      check(tip.text.includes(touch ? 'tap Got It, then a digit' : 'press 1–9'),'entry method');
      check((kind === 'single') === tip.text.includes('one legal number'),'truthful single');
      check(await p.isVisible('#desk-controls [data-digit="1"]'),'tray');
      if (touch) {
        await t.shot(kind+'-short');
        const ribbon = p.locator('#header-swap-text');
        check(await ribbon.evaluate(el => el.scrollWidth <= el.clientWidth && el.clientWidth > 0),'unclipped summary');
        await use('#btn-header-swap-reopen');
      }
      await t.shot(kind+'-expanded');
      const body = p.locator('#consult-body');
      check((await body.innerText()).includes(tip.text),'mounted copy');
      const fit = await body.evaluate(el => {
        const r = el.getBoundingClientRect(), sc = el.parentElement;
        return [r.left,r.right,r.top,r.bottom,sc.clientHeight,sc.scrollHeight,sc.clientWidth,sc.scrollWidth];
      });
      t.log(kind,JSON.stringify(fit));
      const [left,right,top,bottom,height,full,space,line] = fit;
      check(left >= 0 && right <= width && top >= 0 && bottom <= (touch ? 568 : 960) && height >= full && space >= line,'full cue visible');
    }
    if (touch) await use('#consult-actions button');
    await use('.grid-cell[data-cell="'+single+'"]');
    if (touch) await use('#desk-controls [data-digit="8"]');
    else await p.keyboard.press('8');
    const after = await t.state();
    t.equal([after.grid[single],after.firstMoveArmed,after.onboardingWhisper],[8,true,null],'first entry retires cue');
    t.equal(errors,[],'first move checks');
  }
}];
