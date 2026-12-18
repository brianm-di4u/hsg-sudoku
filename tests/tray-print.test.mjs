import { solveMvr } from '../src/core/transforms.js';
import { checkPrint, expanded, paper } from './press-faces.test.mjs';

const selector = d => '#desk-controls [data-digit="' + d + '"]';
const day = '2026-12-12';

async function key(t, name, {digit=1, locked=false, duplicate=false, retired=false, pure=false, surplus=false, sample=false} = {}) {
  const sel = selector(digit);
  const info = await t.page.locator(sel).evaluate(b => {
    const r = b.getBoundingClientRect();
    const pin = b.querySelector('.digit-lock-pin').getBoundingClientRect();
    const emblem = getComputedStyle(b, '::after');
    return { name:b.ariaLabel, badge:b.querySelector('.digit-rem').textContent,
      width:r.width, height:r.height, edge:getComputedStyle(b.querySelector(".digit-num"),"::after").borderInlineStartWidth, match:b.dataset.activeMatch, locked:b.ariaPressed, pin:pin.width,
      filter:getComputedStyle(b).filter, retired:b.dataset.retired, strike:getComputedStyle(b.querySelector('.digit-num')).textDecorationLine,
      symbol:emblem.content, type:parseFloat(emblem.fontSize), ink:emblem.color, bg:emblem.backgroundColor,
      count:window.__game.getState().digitPad[Number(b.dataset.digit)-1] };
  });
  t.log(JSON.stringify({name, info}));
  t.equal(info.edge,info.match==="true"?"2px":"0px",name+" visible match brackets");
  t.expect(info.width >= 44 && info.height >= 44, name + ' full contact');
  t.equal(info.pin > 0 && info.locked === 'true', locked, name + ' pin matches lock');
  t.equal([info.symbol.includes('!'), info.name.includes('duplicate')], [duplicate,duplicate], name + ' independent clash');
  t.equal([info.strike==='line-through', info.retired==='true'],[retired,retired],name + ' strike only for legal ninth');
  if (retired) {
    t.equal(info.badge,'✓',name + ' retirement tick');
    t.equal(info.filter,'none',name + ' no filter pass on the printed ninth');
    await t.shot(name+'-retired');
  }
  if (pure) t.expect(!info.badge && !/placed|remaining|over/.test(info.name),name + ' no counts in Pure');
  if (surplus) t.expect(info.badge==='+1' && info.name.includes('1 over'),name + ' signed Standard surplus');
  if (sample || expanded) {
    const legends = sel + ' .digit-num' + (pure ? '' : ', ' + sel + ' .digit-rem');
    const samples = await paper(t,name,sel,legends);
    if (!retired) checkPrint(t,name,samples);
    if (locked) t.expect(samples[0].bounds[0] > 11, name + ' pin clear of digit');
  }
  return info;
}

async function trial(t, variant, pure) {
  const { page } = t, label = variant + (pure ? '-pure' : '-standard');
  const use = sel => t.viewport === 'mobile' ? page.tap(sel,{timeout:3000}) : page.click(sel,{timeout:3000});
  const act = (...a) => t.game('act',...a);
  // The outgoing sheet flushes on pagehide. Clear in the new document,
  // before boot, so a legal ninth cannot leak into the next rule sample.
  await page.goto(t.origin + '/index.html?art=' + (variant.endsWith('plain') ? 0 : 1));
  await page.waitForFunction(() => !!window.__game);
  await act('setPrefs',{theme:variant.startsWith('day') ? 'daylight' : 'night_lamp',
    inputStyle:'digit_first', pureNewsprint:pure, conflictFirst:true, autoCheck:false});
  await act('setDate', day);
  await t.game('newGame',{mode:'classic',tier:'easy',dateKey:day});
  await t.waitIdle();
  const start = await t.state();
  const opens = start.grid.map((v,i) => !v ? i : -1).filter(i => i>=0);
  t.equal(start.digitPad[0].placedCount,6,'six printed ones');
  await act('selectCell',{cell:start.grid.indexOf(1),toggleDeselect:false});
  const match = await key(t,label+'-match',{pure});
  t.equal(match.match, String(!pure), 'legal match in Standard only');
  await act('toggleNote',{cell:0,digit:9});
  const cell = i => '.grid-cell[data-cell="' + i + '"]';
  await use(selector(1));
  await use(cell(0));
  await key(t,label+'-first',{pure,duplicate:true,locked:true});
  await act('lockDigit',0);
  await act('selectCell',{cell:0,toggleDeselect:false});
  const clash = await key(t,label+'-selected',{pure,duplicate:true});
  t.equal(clash.match,String(!pure),'selected duplicate retains permitted match edge');
  await act('undo');
  await key(t,label+'-undo',{pure});
  await use(selector(1));
  for (const i of opens.slice(0,3)) await use(cell(i));
  const ninth = await key(t,label+'-nine',{pure,locked:true,duplicate:true});
  t.equal(ninth.count.placedCount,9,'ninth remains editable');
  await use(cell(opens[3]));
  const tenth = await key(t,label+'-ten',{pure,locked:true,duplicate:true,surplus:!pure,sample:true});
  t.equal(tenth.count.placedCount,10,'ten conflicting ones');
  if (expanded) await t.shot(label+'-ten');
  await act('setPrefs',{conflictFirst:false});
  await act('lockDigit',0);
  await key(t,label+'-quiet',{pure,surplus:!pure});
  await act('undo');
  await act('setPrefs',{conflictFirst:true});
  await key(t,label+'-back-to-nine',{pure,duplicate:true});
  for (let i=0;i<3;i++) await act('undo');
  const solution = solveMvr(start.givens,'classic');
  for (const i of opens) if (solution[i]===1) await act('placeDigit',{digit:1,cell:i});
  await key(t,label+'-legal-nine',{pure,retired:!pure});
}

export const tests = ['day','night'].map(light => ({
  name: light + ' signed tenth, conflict mark and lock coexist independently of retirement and Pure',
  reducedMotion:true,
  initScript:()=>localStorage.clear(),
  async run(t) {
    for (const mode of expanded ? ['art','plain','forced'] : ['art']) {
      if (mode==='forced') await t.page.emulateMedia({forcedColors:'active',colorScheme:light==='night'?'dark':'light'});
      for (const pure of [false,true]) await trial(t,light+'-'+mode,pure);
    }
  }
}));

tests.push({
  name:'Smart charge, pin and Notes dash leave the numbers clear',
  viewports:['desktop'],
  async run(t) {
    const { page } = t;
    const dimensions = expanded ? [[320,568],[844,335],[390,844],[1280,800]] : [[320,568]];
    for (const [width,height] of dimensions) for (const deskHandedness of expanded ? ['right','left'] : ['right']) {
      await page.setViewportSize({width,height});
      await t.game('act','setPrefs',{deskHandedness,inputStyle:'smart'});
      await t.game('newGame',{mode:'classic',tier:'easy',dateKey:day});
      await t.game('act','selectCell',{cell:0,toggleDeselect:false});
      await t.waitIdle();
      for (const pencil of [false,true]) {
        await t.game('act','togglePencil',pencil);
        for (const digit of [1,4,8,9]) {
          const id = [width,deskHandedness,pencil,digit].join('-');
          const b = page.locator(selector(digit));
          await b.evaluate(el => {
            const point = el.getBoundingClientRect();
            const now = performance.now();
            Object.defineProperty(performance,'now',{configurable:true,value:()=>now});
            el.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerId:55,pointerType:'mouse',clientX:point.x+22,clientY:point.y+22}));
            Object.defineProperty(performance,'now',{configurable:true,value:()=>now+220});
          });
          try {
            await page.waitForFunction(sel=>document.querySelector(sel+' .digit-charge').style.transform==='scaleX(0.5)',selector(digit),{timeout:2000});
            const info = await key(t,id+'-charge',{digit,sample:true});
            t.expect(info.width>=44 && info.height>=44,id+' no shrink');
          } finally {
            await b.evaluate(el=>{
              el.dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,pointerId:55}));
              delete performance.now;
            });
          }
          t.equal((await t.state()).digitFirstLocked,0,id+' cancel drops charge');
          await t.game('act','lockDigit',digit);
          await key(t,id+'-pin',{digit,locked:true,sample:true});
          await t.game('act','lockDigit',0);
        }
      }
    }
  }
});
