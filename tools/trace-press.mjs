// Exclusive diagnostic only. CDP trace collection affects timing.
// node tools/trace-press.mjs OUT TREE [1440-night_lamp-full ...]
// The meter's short chain runs selection, Notes, correction and idle.
// Use measure-press.mjs separately for uninstrumented extended comparisons.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { installMeter, measurePress } from '../tests/press-meter.mjs';
import { BUDGETS } from '../src/core/config.js';

assert.equal(process.env.HSG_TEST_QUEUE_HELD, '1');
assert.notEqual(process.env.HSG_TEST_QUEUE_MODE, 'functional');
const [out, tree, ...cases] = process.argv.slice(2);
assert.ok(out && tree);
const {chromium} = createRequire(new URL('../shared/test-harness/package.json', import.meta.url))('playwright');
const args = ['--enable-gpu','--ignore-gpu-blocklist','--use-angle='+({win32:'d3d11',darwin:'metal'}[process.platform]||'gl')];
const file = resolve(tree, 'index.html');
const digest = createHash('sha256').update(readFileSync(file)).digest('hex');
const categories = 'blink.user_timing,devtools.timeline,cc,gpu,viz,latencyInfo,input,benchmark,blink';
const heights = {360:580, 414:736, 1440:900};
const available = Object.keys(heights).flatMap(w => ['daylight','night_lamp'].flatMap(t =>
  ['full','reduced'].map(m => [w,t,m].join('-'))));
mkdirSync(out);

async function collect(browser, name, position) {
  const [w,theme,motion] = name.split('-');
  const width = Number(w), height = heights[w], touch = width < 1000;
  const cap = BUDGETS['vram'+(touch?'Mobile':'Desktop')+w+'Bytes'];
  const ctx = await browser.newContext({viewport:{width,height}, deviceScaleFactor:3,
    hasTouch:touch, isMobile:touch, reducedMotion:motion==='full'?'no-preference':'reduce'});
  await ctx.setOffline(true);
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  const events = [], windows = [], errors = [];
  const report = {name,position,digest,args,categories,version:browser.version(),events,windows,errors};
  page.on('pageerror', e => errors.push(String(e)));
  page.on('request', r => { if (!/^(file:|data:)/.test(r.url())) errors.push(r.url()); });
  await page.addInitScript(installMeter);
  await page.addInitScript(() => {
    // Trace and page clocks share this marker. Keep trusted input targets
    // and receipts in the meter so nothing needs a synthetic dispatch.
    performance.mark('press-origin');
    for (const type of ['keydown','pointerup','click']) {
      addEventListener(type, e => { if (e.isTrusted) performance.mark('press-'+type); }, true);
    }
  });
  cdp.on('Tracing.dataCollected', ({value}) => {
    for (const e of value) {
      if (e.name==='thread_name' || e.name.startsWith('press-') ||
          /Presentation|Presented|FrameReporter|EventLatency|LatencyInfo.Flow|SubmitCompositorFrame|SwapBuffers|DrawAndSwap|EventDispatch|UpdateLayoutTree|^Layout$|^Paint$|RasterTask|FinalizeFrame|WaitForToken/.test(e.name) ||
          e.dur>=2000) events.push(e);
    }
  });
  const ready = new Promise(resolve => cdp.once('Tracing.tracingComplete', resolve));
  await cdp.send('Tracing.start', {categories,transferMode:'ReportEvents'});
  try {
    await page.goto(pathToFileURL(file).href);
    await page.evaluate(() => document.fonts.ready);
    report.summary = await measurePress(page,{touch,theme,motion,cap,save:d=>windows.push(d)});
    report.onset = await page.evaluate(() => ({...window.pressMeter.timeline(),
      origin:performance.getEntriesByName('press-origin')[0].startTime}));
    assert.deepEqual(errors, []);
  } catch (error) {
    errors.push(error.stack);
    throw error;
  } finally {
    await cdp.send('Tracing.end');
    const {dataLossOccurred} = await ready;
    report.dataLossOccurred = dataLossOccurred;
    writeFileSync(join(out,name+'-'+position+'.json'), JSON.stringify(report));
    await ctx.close();
    assert.ok(!dataLossOccurred && events.some(e => e.name==='press-origin'));
  }
}

for (const name of cases.length ? cases : available) {
  assert.ok(available.includes(name),name);
  const browser = await chromium.launch({headless:true,args});
  try {
    for (const position of ['fresh','reused']) await collect(browser,name,position);
  } finally { await browser.close(); }
}
