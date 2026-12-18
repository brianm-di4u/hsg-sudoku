import { solveMvr } from '../src/core/transforms.js';

export const tests = ['relaxed','pure-relaxed','timed'].map(route => ({
  name: 'Fold, lamp and finish with opposite future defaults · '+route,
  reducedMotion: true,
  initScript: () => {
    window.now = new Date(2026,11,12,12).getTime();
    Date.now = () => window.now;
  },
  async run(t) {
    const p = t.page, mobile = t.viewport==='mobile';
    if (mobile) await p.setViewportSize({width:320,height:568});
    const use = id => p.locator('#'+id)[mobile?'tap':'click']();
    const relaxed = route!=='timed', pure = route==='pure-relaxed', mode = pure?'vein':'classic';
    await t.game('act','setPrefs',{relaxedDefault:relaxed,pureNewsprint:pure});
    await t.game('newGame',{mode,tier:'easy',dateKey:'2026-12-12'});
    const s = await t.state(), digits = Array.from(solveMvr(s.givens,mode));
    const blanks = digits.map((_,i)=>i).filter(i=>!s.grid[i]);
    const first = blanks.shift();
    await t.game('act','placeDigit',{cell:first,digit:digits[first]});
    await t.game('act','setPrefs',{relaxedDefault:!relaxed,applyToActiveSlot:false});
    await p.evaluate(()=>{ window.now+=3000; });
    await use('btn-menu');
    t.equal(await p.textContent('#pause-subtitle'),'Close panel to return to your sheet','drawer owns fold');
    await use('btn-close-pressroom');
    await use('btn-pause');
    const caption = await p.innerText('#pause-subtitle');
    await t.shot(route+'-fold');
    await p.evaluate(()=>{ window.now+=30000; });
    await use('pause-lamp-toggle');
    const fold = await t.state();
    t.log(JSON.stringify({caption,active:fold.activeRules,future:fold.prefs.relaxedDefault,elapsed:fold.elapsedMs}));
    t.equal([fold.activeRules.relaxed,fold.activeRules.pureNewsprint,fold.prefs.relaxedDefault,fold.timerRunning,fold.elapsedMs],
      [relaxed,pure,!relaxed,false,relaxed?0:3000],'selected issue owns pace');
    t.equal(await p.innerText('#pause-subtitle'),caption,'lamp preserves caption');
    await use('btn-resume');
    const timer = await p.innerText('#hdr-timer');
    t.equal((await t.state()).timerRunning,!relaxed,'resume respects pace');
    t.expect(relaxed ? timer==='Relaxed' : /0:03$/.test(timer),'visible pace');
    const flow = await p.evaluate(({digits,blanks})=>{
      window.now+=2000;
      const game = window.__game;
      let flow = false;
      for (const cell of blanks) {
        game.act('placeDigit',{cell,digit:digits[cell]});
        flow ||= game.getState().dominoFlowActive;
      }
      return flow;
    },{digits,blanks});
    await use('keepsake-share-btn');
    const end = await t.state(), proof = await p.inputValue('#keepsake-share-text');
    const best = end.ledgers[mode].bestTimesMs.easy, receipt = end.lastCompletion;
    t.log(JSON.stringify({timer,flow,best,receipt,proof}));
    t.equal([flow,receipt.relaxed,receipt.pureNewsprint,receipt.cleanInk,receipt.elapsedMs,best],
      [!relaxed,relaxed,pure,true,relaxed?null:5000,relaxed?null:5000],'chronology and seals');
    t.expect(relaxed ? proof.includes('Relaxed') && !/\d:\d\d/.test(proof) : proof.includes('0:05'),'printed pace');
    t.expect(!await p.isVisible('#keepsake-score'),'no fixture score');
    await t.shot(route+'-proof');
    t.equal(caption,relaxed?'Relaxed · board concealed':'Clock paused · board concealed','explicit fold');
  }
}));
