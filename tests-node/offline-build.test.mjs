import test from 'node:test';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { runPipelineChecks } from '../tools/check-pipeline.mjs';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { Script } from 'node:vm';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import * as original from '../src/data/seeds-packed.js';
import { addDaysToDateKey, resolveDailyEdition } from '../src/core/daily.js';
import { transformSeed, solveMvr } from '../src/core/transforms.js';
const text = fs.readFileSync(new URL('../index.html',import.meta.url),'utf-8');
test('all 513 shipped codes, accessors and 4000 transformed Daily grids and solutions match the canonical bank', () => {
  const start = text.indexOf('const __m0=');
  const stop = text.indexOf('})();', text.indexOf('function decodeIntroAlphaSeed(')) + 5;
  const modules = text.slice(start, stop);
  const name = [...modules.matchAll(/const (__m\d+)=\(\(\)=>/g)].at(-1)[1];
  const bytes = Buffer.byteLength(modules.slice(modules.lastIndexOf('const ' + name + '=')));
  console.log('Shipped puzzle module bytes', bytes);
  assert.ok(bytes <= 14800, 'Keep the shipped puzzle bank and decoder within 14800 bytes');
  const staged = new Script('(()=>{ "use strict"; '+modules+';return '+name+';})()').runInThisContext();
  assert.equal(staged.INTRO_ALPHA_SEED_ID, original.INTRO_ALPHA_SEED_ID);
  assert.deepEqual(Object.keys(staged).sort(), ['INTRO_ALPHA_SEED_ID','decodeBankSeed','decodeIntroAlphaSeed','getSeedCount']);
  for (const mode of ['thermal_vein', true, 'classic']) {
    for (const i of [-65, -1, 0, 1, 2, 3, 4, 63, 64, 127]) {
      const out = new Uint8Array(81).fill(8);
      assert.equal(staged.decodeBankSeed(mode, 'easy', i, out), out);
      assert.deepEqual(out, original.decodeBankSeed(mode, 'easy', i));
    }
  }
  for (const index of [NaN, Infinity, 0.5]) {
    assert.throws(() => staged.decodeBankSeed('classic', 'easy', index), TypeError);
  }
  const digest = createHash('sha256');
  for(const mode of original.SEED_MODES) for(const tier of original.SEED_TIERS) {
    assert.equal(staged.getSeedCount(mode,tier),64);
    for(let i=0;i<64;i++) {
      const actual=staged.decodeBankSeed(mode,tier,i);
      const code=original.encodeSeed(actual);
      assert.equal(code,original.getPackedSeedString(mode,tier,i));
      digest.update(code);
    }
  }
  const primer=original.encodeSeed(staged.decodeIntroAlphaSeed());
  assert.equal(primer,original.PACKED_INTRO_ALPHA);
  digest.update(primer);
  const digestHex=digest.digest('hex');
  assert.equal(digestHex, 'a42699c47e8e549ad0986903233865761b205cda36ffc8e207a9be50a8076d32');
  function materialize(bank, mode, tier, issue) {
    const clues=transformSeed(bank.decodeBankSeed(mode,tier,issue.seedIdx),mode,issue.transformSeed);
    const solution=solveMvr(clues,mode);
    assert.ok(solution);
    return { clues, solution };
  }
  const ms={baseline:[],candidate:[]};
  for(let i=0;i<500;i++) {
    const day = addDaysToDateKey('2026-01-01',i);
    for(const mode of original.SEED_MODES) for(const tier of original.SEED_TIERS) {
      const issue = resolveDailyEdition(day,mode,tier,64);
      const pair={};
      for(const id of i%2 ? ['baseline','candidate'] : ['candidate','baseline']) {
        const start=performance.now();
        pair[id]=materialize(id==='baseline'?original:staged,mode,tier,issue);
        ms[id].push(performance.now()-start);
      }
      assert.deepEqual(pair.baseline,pair.candidate);
    }
  }
  function summary(values) {
    values.sort((a,b)=>a-b);
    return {n:values.length,p50:values[values.length/2],p99:values[Math.floor(values.length*.99)],max:values.at(-1),over2:values.filter(v=>v>=2).length};
  }
  console.log({codes:513,digestHex,editions:4000,
    materializeMs:Object.fromEntries(Object.entries(ms).map(([key,values])=>[key,summary(values)]))});
});

test('offline build is repeatable, checks links and refuses interrupted or stale staging', t => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sudoku-export-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  for (const name of ['src','assets','package.json','vendor','tools','shared/tools','art-src/fonts','art-src/art.json','art-src/PROMPTS.md','index.html']) {
    fs.cpSync(path.join(root, name), path.join(cwd, name), { recursive: true });
  }
  const read = name => fs.readFileSync(path.join(cwd,name),'utf8');
  const canonical = JSON.parse(read('assets/manifest.json'));
  const inline = JSON.parse(text.match(/const ART_MANIFEST = (\{[^\n]*\});/)[1]);
  const images = Object.entries(canonical).filter(([,v]) => v?.file);
  assert.equal(images.length, 25);
  for (const [key,v] of images) {
    assert.deepEqual(inline[key], {file:v.file});
    assert.ok(v.sha256 && createHash('sha256').update(fs.readFileSync(path.join(cwd,'assets',v.file))).digest('hex').startsWith(v.sha256));
  }
  for (const k of ['mastheadFontStyle','mastheadFontFamily','mastheadFontCss']) assert.equal(inline[k],canonical[k]);
  assert.equal(Object.keys(inline).length,28);
  const hash = data => createHash('sha256').update(data).digest('hex');
  const manifestHash = hash(read('assets/manifest.json'));
  console.log({manifestHash, pageHash:hash(text), runtimeKeys:Object.keys(inline)});
  function build(broken, expected, env = process.env) {
    const manifest = read('assets/manifest.json');
    const input = read('src/data/seeds-packed.js');
    const { status, stdout, stderr } = spawnSync(process.execPath,['tools/export-offline.mjs'],{cwd,encoding:'utf8',env});
    const log = stdout + stderr;
    assert.equal(status, broken ? 1 : 0, log);
    assert.match(log, expected);
    console.log('exit', status, log.match(expected)[0]);
    assert.equal(text === read('index.html'), true);
    console.log('preserved page', hash(read('index.html')), 'inventory', hash(manifest));
    assert.deepEqual(fs.readdirSync(cwd).filter(x=>x.startsWith('.offline-')),[]);
    assert.equal(read('assets/manifest.json'), manifest);
    assert.equal(read('src/data/seeds-packed.js'), input);
  }
  function broken(name, edit, expected) {
    const before = read(name);
    const after = edit(before);
    assert.notEqual(after, before);
    fs.writeFileSync(path.join(cwd,name),after);
    try { build(true, expected); }
    finally { fs.writeFileSync(path.join(cwd,name),before); }
  }
  broken('src/index.html',s=>s.replace('styles/broadsheet.css','styles/missing.css'),/missing.css/);
  broken('assets/manifest.json',s=>s.replace('cover-hero.webp','absent-hero.webp'),/absent-hero/);
  broken('assets/manifest.json',s=>s.replace(images[0][1].sha256,'1234567890abcdef'),/sha256 mismatch/);
  broken('src/core/state.js',s=>s.replace('decodeBankSeed,','encodeSeed as writeSeed, decodeBankSeed,'),/Missing runtime seed accessor: encodeSeed/);
  broken('src/core/state.js',s=>"import * as full from '../data/seeds-packed.js';\n"+s,/Import named runtime seed accessors only/);
  // Inject a stale link only in the private projection, after staging and before inline.
  fs.writeFileSync(path.join(cwd,'interrupt.mjs'), `
    import fs from 'node:fs';
    import path from 'node:path';
    if (path.basename(process.argv[1]) === 'inline.mjs') {
      const stage = process.argv[2];
      if (path.dirname(stage) !== process.cwd() || !path.basename(stage).startsWith('.offline-')) throw Error('unsafe stage');
      const target = path.join(stage,'assets/manifest.json');
      const projected = JSON.parse(fs.readFileSync(target));
      projected['clip-geology'].file = 'missing-local.webp';
      fs.writeFileSync(target,JSON.stringify(projected));
      fs.copyFileSync('assets/manifest.json','during.json');
      fs.copyFileSync('index.html','during.html');
    }
  `);
  build(true,/Stale index.html/,{...process.env,NODE_OPTIONS:'--import=./interrupt.mjs'});
  assert.equal(hash(read('during.json')),manifestHash);
  assert.deepEqual(JSON.parse(read('during.json')),canonical);
  assert.equal(hash(read('during.html')),hash(text));
  console.log('during staged fault',manifestHash,hash(text),images.length,'full image records');
  broken('assets/manifest.json',s=>{
    const audit=JSON.parse(s);
    audit['clip-geology'].hueAudit.orangeSharePct=2;
    return JSON.stringify(audit);
  },/Yellowstone-orange share/);
  broken('assets/manifest.json',s=>{
    const audit=JSON.parse(s);
    Object.values(audit).find(item=>item?.opaquePaperInteriorPx===0).opaquePaperInteriorPx=1;
    return JSON.stringify(audit);
  },/opaquePaperInteriorPx/);
  const candidate = path.join(cwd,'stale.html');
  fs.writeFileSync(candidate,text.replace('"file":"cover-hero.webp"','"file":"different.webp"'));
  const stale = runPipelineChecks(cwd,{candidate});
  assert.ok(stale.failures.some(v=>v.includes('Stale index.html')));
  build(false,/OK check-pipeline/);
  build(false,/OK check-pipeline/);
});
