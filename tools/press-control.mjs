// Replay the exact trusted press sequence of a short game trace on a plain
// counter. No game, Canvas, synthetic dispatch, timed input delay or warmup.
// Separate event delivery from display feedback with read-press-trace.
import assert from 'node:assert/strict';

export const counter = '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><output>0</output>';

export async function replay(page, stock, windows) {
  let count = 0;
  await page.evaluate(() => {
    const output = document.querySelector('output');
    const press = e => {
      if (!e.isTrusted) return;
      output.value = String(+output.value + 1);
      const item = {type:e.type,key:e.code,ts:e.timeStamp,at:performance.now(),x:e.clientX,y:e.clientY};
      window.receipts.push(item);
      requestAnimationFrame(() => { item.toFrame = performance.now()-item.ts; });
    };
    for (const type of ['pointerup','keydown']) addEventListener(type,press,true);
  });
  for (const w of stock.windows.filter(w=>['notes','correction'].includes(w.name))) {
    const inputs = w.inputs.filter(i=>['pointerup','keydown'].includes(i.type));
    await page.evaluate(() => new Promise(resolve => {
      window.receipts = [];
      requestAnimationFrame(resolve);
    }));
    for (const i of inputs) {
      if (i.type==='keydown') await page.keyboard.press(i.key);
      else if (stock.name.startsWith('1440-')) await page.mouse.click(i.x,i.y);
      else await page.touchscreen.tap(i.x,i.y);
      assert.equal(await page.evaluate(()=>Number(document.querySelector('output').value)),++count);
    }
    await page.waitForFunction(()=>window.receipts.every(i=>Number.isFinite(i.toFrame)));
    const actual = await page.evaluate(()=>window.receipts);
    const sequence = items => items.map(i=>[i.type,i.key,i.x,i.y]);
    assert.deepEqual(sequence(actual),sequence(inputs));
    windows.push({name:w.name,inputs:actual.map((i,j)=>({...i,target:inputs[j].target}))});
  }
  assert.equal(count,13);
  // Match the game's two-second observation after correction. Without
  // this tail the last releases can lose their feedback at trace stop.
  await page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,2000)));
  return [{name:'counter',count}];
}
