import { solveMvr } from '../src/core/transforms.js';

export const tests = [9, 2, null].map(digit => ({
  name: 'Checked history, ledger and reopened Press Proof, ' + (digit || 'free visible clash'),
  reducedMotion: true,
  initScript: () => {
    window.pressTime = new Date(2026,11,12,10).valueOf();
    Date.now = () => window.pressTime;
  },
  async run(t) {
    const p = t.page;
    const act = (name,arg) => t.game('act',name,arg);
    const check = value => act('setActiveSlotRule',{ruleKey:'autoCheck',value});
    await t.game('newGame',{mode:'classic', tier:'easy', dateKey:'2026-12-12'});
    const { givens } = await t.state();
    const key = solveMvr(givens,'classic');
    if (digit) {
      await act('placeDigit',{cell:0,digit});
      await act('undo');
    }
    await check(true);
    t.expect((await t.state()).cleanInkEligible,'empty enable stays clean');
    if (digit) {
      await act('redo');
      const st = await t.state();
      t.log(JSON.stringify({digit,caret:st.proofreadErrors[0],clean:st.cleanInkEligible,used:st.autoCheckUsed,box:st.boxEvents[0]}));
      await t.shot('checked-'+digit);
      t.equal(st.proofreadErrors[0],Number(digit===2),'caret only on wrong value');
      t.expect(st.autoCheckUsed && !st.cleanInkEligible && st.boxEvents[0]===2,'answered Redo spends seal and marks consulted box');
    }
    await check(false);
    if (!digit) {
      await act('placeDigit',{cell:0,digit:givens.slice(0,9).find(Boolean)});
      await act('undo');
    }
    await p.reload();
    await p.waitForFunction(()=>window.__game?.getState().ready);
    await act('openDesk');
    t.equal((await t.state()).cleanInkEligible,!digit,'reloaded seal');
    await p.evaluate(key => {
      const game = window.__game, {grid} = game.getState();
      key.forEach((digit,cell) => {
        if (digit!==grid[cell]) {
          window.pressTime += 100;
          game.act('placeDigit',{cell,digit});
        }
      });
    },Array.from(key));
    await p.waitForSelector('#keepsake-share-btn:visible');
    const st = await t.state();
    t.equal(st.ledgers.classic.bestTimesMs.easy,digit ? null : st.elapsedMs,'timed best');
    t.equal(st.lastCompletion.cleanInk,!digit,'final earned seal');
    t.expect(!await p.isVisible('#keepsake-score'),'offline fixture never offers public share');
    await p.click('#keepsake-share-btn');
    const card = await p.inputValue('#keepsake-share-text');
    t.log(card);
    t.expect(card.includes(digit ? 'Assisted · Auto-Check' : 'Clean Ink'),'private proof');
    await t.shot('proof-'+(digit || 'free'));
  },
}));
