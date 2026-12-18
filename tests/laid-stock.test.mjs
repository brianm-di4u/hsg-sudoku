// Keep the stock legible under one lamp. Check both sides of a real Notes tap.
function surface() {
  const css=sel=>getComputedStyle(document.querySelector(sel));
  const paper=css('.desk-folio'), key=css('#desk-controls [data-ctrl="pencil"]');
  return {
    paper:paper.backgroundImage, edge:paper.boxShadow, ink:css('.inert-ledger').textShadow,
    key:key.boxShadow, face:key.backgroundImage, image:key.borderImageSource
  };
}

export const tests = [{
  name:'Single laid direction, letterpress and tray contact in each light',
  reducedMotion:true,
  async run(t) {
    const p=t.page;
    await p.setViewportSize(t.viewport==='mobile'?{width:390,height:844}:{width:1280,height:800});
    await t.game('newGame',{mode:'classic',tier:'easy',dateKey:'2026-12-12'});
    for (const theme of ['daylight','night_lamp']) {
      await t.game('act','setPrefs',{theme});
      await t.waitIdle();
      const desk=await p.evaluate(surface);
      const key='#desk-controls [data-ctrl="pencil"]';
      await p.click(key);
      await p.waitForSelector(key+'[aria-pressed="true"]',{timeout:3000});
      const on=await p.evaluate(surface);
      await t.shot(theme+'-notes');
      await p.click(key);
      await p.waitForSelector(key+':not([aria-pressed="true"])',{timeout:3000});
      t.equal(await p.evaluate(surface),desk,'returns to rest');
      t.log(JSON.stringify({theme,desk,on}));
      t.expect(on.image.includes('action-key-gold') && on.image!==desk.image && on.key!==desk.key,'distinct active seat');
      t.equal((desk.paper.match(/repeating-linear-gradient/g)||[]).length,1,'no crossed screen');
      t.expect(desk.paper.includes(theme==='night_lamp'?'radial-gradient':'linear-gradient(124deg') &&
        desk.paper.includes('paper-newsprint') && desk.edge.includes('inset'),'light, paper and lip');
      t.expect(desk.ink.includes('0.5px') && desk.key.includes('1px 2px') && desk.face==='none','shallow ink and key contact');
    }
  }
}];
