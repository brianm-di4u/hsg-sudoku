export const tests = [{
  name: 'Short desks fetch only visible plates, including after draft restore',
  reducedMotion: true,
  initScript: () => {
    window.assignments = [];
    const proto = HTMLImageElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'src');
    Object.defineProperty(proto, 'src', { ...desc, set(url) {
      if (/clasp|clip-geology/.test(url)) window.assignments.push([this.id, url]);
      desc.set.call(this, url);
    } });
  },
  async run(t) {
    const p = t.page, draft = t.viewport === 'mobile';
    const resize = async height => {
      await p.setViewportSize({width:1280,height});
      await p.waitForFunction(h => document.documentElement.dataset.compactDesktop === String(h < 620)
        && document.documentElement.dataset.midDesktop === String(h >= 620 && h < 760), height);
      await t.waitIdle();
    };
    await resize(600);
    await t.game('newGame',{mode:'classic',tier:'easy',dateKey:'2026-12-12'});
    if (draft) {
      await t.game('act','toggleNote',{cell:(await t.state()).grid.indexOf(0),digit:2});
      await t.game('act','setPrefs',{openDirectToDesk:true});
      await p.waitForFunction(()=>JSON.parse(localStorage.getItem('hsg-sudoku:save:v1'))?.prefs.openDirectToDesk);
      await resize(720);
    }
    await p.reload();
    await t.waitIdle();
    if (!draft) await t.game('newGame',{mode:'classic',tier:'easy',dateKey:'2026-12-12'});
    t.equal((await t.state()).screen,'desk','desk before finish');
    const snapshot = async () => {
      await t.waitIdle();
      const result = await p.evaluate(() => ({
        assigned:window.assignments,
        requests:performance.getEntriesByType('resource').map(e=>e.name).filter(u=>/clasp|clip-geology/.test(u)),
        slots:['desk-clasp-img','keepsake-clip-thumb'].map(id=>{
          const el=document.getElementById(id);
          return [el.getAttribute('src'),getComputedStyle(el).display,el.getBoundingClientRect().width];
        })
      }));
      t.log(JSON.stringify(result));
      return result;
    };
    await t.game('act','triggerVictory');
    await t.game('act','animAt',(await t.state()).animClockMs+1600);
    await t.game('act','animAt',null);
    await p.waitForSelector('#keepsake-clipping-btn');
    if (draft) await p.waitForSelector('#keepsake-clip-thumb');
    const short = await snapshot();
    const unwanted = draft ? /clasp/ : /clasp|clip-geology/;
    t.expect(!unwanted.test(JSON.stringify(short)),'no hidden source or request');
    t.expect(short.slots[0][2]===0 && Boolean(short.slots[1][2])===draft,'visible slots');
    await t.shot('short-result');
    await p.click('#keepsake-clipping-btn');
    await p.waitForSelector('.clip-woodcut-img');
    t.expect((await snapshot()).requests.some(url=>url.includes('clip-geology')),'reader loads plate');
    await p.click('#btn-back-solved');
    await resize(800);
    await p.waitForSelector('#desk-clasp-img');
    await p.waitForSelector('#keepsake-clip-thumb');
    const tall = await snapshot();
    t.expect(tall.slots.every(([url,,width])=>url && width>0),'tall desk');
    for(const id of ['desk-clasp-img','keepsake-clip-thumb'])
      t.equal(tall.assigned.filter(([slot])=>slot===id).length,1,'one assignment '+id);
    await t.shot('restored-result');
    await p.evaluate(()=>{window.late=document.querySelector('#keepsake-clip-thumb').onload;});
    await resize(600);
    await p.evaluate(()=>window.late?.());
    t.expect((await snapshot()).slots[1][0]===null && await p.$eval('#keepsake-clip-thumb',el=>el.hidden),'late callback ignored');
  }
}];

