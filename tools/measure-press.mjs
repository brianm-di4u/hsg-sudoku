// From the game tree, inside one exclusive queue reservation:
// node tools/measure-press.mjs OUT BEFORE [AFTER] [--case=360-daylight-full]
// Pass immutable offline game directories. Pairs alternate A/B then B/A.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BUDGETS } from '../src/core/config.js';
import { installMeter, measurePress } from '../tests/press-meter.mjs';

assert.equal(process.env.HSG_TEST_QUEUE_HELD,'1','Use the exclusive test queue');
const {chromium} = createRequire(new URL('../shared/test-harness/package.json',import.meta.url))('playwright');
const [out,...inputs] = process.argv.slice(2).filter(a=>!a.startsWith('--'));
const filter = process.argv.find(a=>a.startsWith('--case='))?.slice(7);
assert.ok(out && [1,2].includes(inputs.length));
const builds = inputs.map((tree,index)=>{
  const file = resolve(tree,'index.html');
  return {url:pathToFileURL(file).href,id:index?'B':'A',sha256:createHash('sha256').update(readFileSync(file)).digest('hex')};
});
const cases = [];
for (const [width,height,cap] of [[360,580,BUDGETS.vramMobile360Bytes],[1440,900,BUDGETS.vramDesktop1440Bytes],[414,736,BUDGETS.vramMobile414Bytes]]) {
  for (const motion of ['full','reduced']) for (const theme of ['daylight','night_lamp']) {
    const name = [width,theme,motion].join('-');
    if (!filter || name===filter) cases.push({name,width,height,cap,theme,motion,touch:width<1000});
  }
}
assert.ok(cases.length);
mkdirSync(out);
const args = ['--enable-gpu','--ignore-gpu-blocklist','--use-angle='+({win32:'d3d11',darwin:'metal'}[process.platform]||'gl')];
const browser = await chromium.launch({headless:true,args});
async function run(cfg,build) {
  const path = join(out,build.id+'-'+cfg.name);
  mkdirSync(path);
  const {width,height,touch} = cfg;
  const ctx = await browser.newContext({viewport:{width,height},hasTouch:touch,isMobile:touch,deviceScaleFactor:3,
    reducedMotion:cfg.motion==='full'?'no-preference':'reduce'});
  const windows = [], requests = [], errors = [];
  const page = await ctx.newPage();
  page.setDefaultTimeout(6500);
  page.on('request',r=>requests.push(r.url()));
  page.on('pageerror',e=>errors.push(String(e)));
  await ctx.setOffline(true);
  await page.addInitScript(installMeter);
  const report = {cfg,build,args,version:browser.version(),windows,requests,errors};
  const save = () => writeFileSync(join(path,'trace.json'),JSON.stringify(report));
  try {
    await page.goto(build.url);
    await page.evaluate(()=>document.fonts.ready);
    report.summary = await measurePress(page,{...cfg,extended:true,save:d=>windows.push(d),
      shot:name=>cfg.motion==='full' && page.screenshot({path:join(path,name+'.png'),scale:'css'})});
    assert.deepEqual(errors,[]);
    assert.deepEqual(requests.filter(x=>!x.startsWith('file:')&&!x.startsWith('data:')),[]);
    console.log(path,'completed');
  } catch(e) {
    report.failure = String(e.stack);
    console.error(path,e);
    process.exitCode = 1;
  } finally {
    save();
    await ctx.close();
  }
}
try {
  for (const [i,cfg] of cases.entries()) {
    for (const build of i%2?builds.toReversed():builds) await run(cfg,build);
    if (process.exitCode) break;
  }
} finally { await browser.close(); }
