// Remove the room light only. Retain the same images, type, gameplay and hit areas.
export const unlit = `
  .desk-folio,.cover-sheet,.pause-curtain,.broadsheet-drawer {
    --pap:none,url(assets/paper-newsprint.webp);
    --lip:transparent;--imprint:transparent;--tfs:none;
    box-shadow:none!important
  }
  [data-theme=night_lamp] :is(.desk-folio,.cover-sheet,.pause-curtain,.broadsheet-drawer) {
    --pap:none,url(assets/paper-newsprint-night.webp)
  }
  .desk-left-ghost::after { background:none!important }
  .desk-props-stage { filter:none!important }
  .desk-prop-img,.broadsheet-clasp-img { filter:url(#hardware)!important }
  .desk-controls { background:var(--t1)!important }
  .broadsheet-desk { background:none!important }
`;

export function registration() {
  const node = sel => document.querySelector(sel);
  const rect = el => {
    const {x,y,width,height} = el.getBoundingClientRect();
    return [x,y,width,height];
  };
  const bounds = sel => Array.from(document.querySelectorAll(sel),rect);
  const column = node('.desk-left-ghost'), style = getComputedStyle(column,'::after');
  const [x,y,w,h] = rect(column);
  const props = node('.desk-props-stage'), paper = getComputedStyle(node('.desk-folio'));
  return {
    board:rect(node('#board-well')), hits:bounds('.grid-cell'),
    type:bounds('.ghost-head,.ghost-copy,.desktop-nameplate,.inert-ledger,.act-label,.digit-num,.digit-rem'),
    rail:rect(node('#desk-rail')), header:rect(node('#desk-top-bar')), column:[x,y,w,h],
    crease:w ? [x+parseFloat(style.left),y+parseFloat(style.top),parseFloat(style.width),parseFloat(style.height)] : null,
    stage:getComputedStyle(props).filter, tools:bounds('.desk-prop-img:not([hidden])'),
    clasp:getComputedStyle(node('.desk-clasp-img')).filter,
    filters:Array.from(props.querySelectorAll("img"),el=>getComputedStyle(el).filter),
    masked:Array.from(props.querySelectorAll('img'),el=>getComputedStyle(el).maskImage!=='none'),
    passive:[props,...props.children].every(el=>getComputedStyle(el).pointerEvents==='none'),
    stock:paper.backgroundRepeat, layers:paper.backgroundImage, leaves:paper.boxShadow
  };
}

export const tests = [{
  name:'Press light follows the page after rotation and leaves the sheet registered',
  reducedMotion:true,
  async run(t) {
    const {page} = t;
    const wide = t.viewport==='desktop';
    await page.setViewportSize(wide?{width:1280,height:800}:{width:390,height:844});
    await t.game('newGame',{mode:'vein',tier:'medium',dateKey:'2026-12-12'});
    const cell = (await t.state()).grid.indexOf(0);
    await t.game('act','selectCell',{cell,source:'user'});
    await t.game('act','toggleNote',{cell,digit:7});
    await page.evaluate(()=>document.fonts.ready);
    for (const [deskHandedness,theme] of [['left','night_lamp'],['right','daylight']]) {
      await t.game('act','setPrefs',{deskHandedness,theme});
      await t.waitIdle();
      const a = await page.evaluate(registration);
      const [x,y,width,height] = a.board;
      const board = () => page.screenshot({clip:{x,y,width,height}});
      const lit = await board();
      const style = await page.addStyleTag({content:unlit});
      const b = await page.evaluate(registration);
      t.expect(lit.equals(await board()),'unchanged grid and ink');
      t.equal([a.board,a.hits,a.type],[b.board,b.hits,b.type],'registered note and type');
      t.equal(a.hits.length,81,'all hit boxes');
      await style.evaluate(el=>el.remove());
      t.log(JSON.stringify(a));
      const cast = /1px 1px 1px\).*3px 5px 3px\)/;
      if (wide) {
        t.expect(a.passive && a.tools.length===3 && cast.test(a.stage) && cast.test(a.clasp),'same page-space contact and cast');
        t.expect(a.masked.every(Boolean),'composite the full alpha plane before rotation');
        t.expect(a.filters.every(f=>f.includes('#hardware')&&!f.includes('drop-shadow')),'lift matte before rotating tools');
      } else t.expect(!a.crease && !a.tools.some(r=>r[2]),'compact sheet without props');
      t.expect(a.stock.split(', ').every(v=>v==='no-repeat') && a.layers.includes('paper-newsprint') &&
        a.layers.includes('repeating-linear-gradient') && a.leaves.includes('inset'),'continuous laid stock and paper lips');
    }
    await page.emulateMedia({forcedColors:'active'});
    await page.waitForFunction(()=>document.documentElement.dataset.forcedColors==='true');
    const fc = await page.evaluate(registration);
    t.expect(!fc.crease && !fc.tools.some(r=>r[2]) && fc.layers==='none' && fc.leaves==='none','no decorative relief in forced colors');
  }
}];
