import { solveMvr } from '../src/core/transforms.js';

const issue = { mode: 'vein', tier: 'easy', dateKey: '2026-12-12' };
const frames = [[568,320], [863,256], [863,309], [863,310]];
const picker = '.box-picker button';

async function resize(page, width, height) {
  await page.setViewportSize({ width, height });
  await page.waitForFunction(([w,h]) => {
    const m = window.__game.layoutMetrics();
    return m.viewportWidth === w && m.viewportHeight === h;
  }, [width,height]);
  // Layout metrics update before the header swaps orientation.
  await page.waitForFunction(()=> (innerWidth>innerHeight && innerHeight<=540 ?
    document.querySelector('#landscape-active-bar') : document.querySelector('#active-header-bar')).getClientRects().length>0);
}

async function prepare(t, android, hand) {
  await t.game('backGuard', { android });
  await t.game('act','setPrefs',{ deskHandedness:hand, theme:hand==='left'?'night_lamp':'daylight', largePrint:hand==='left' });
  await t.page.evaluate(() => {
    for (const [side,n] of Object.entries({left:8,right:0,top:12,bottom:16}))
      document.documentElement.style.setProperty('--safe-'+side,n+'px');
    window.dispatchEvent(new Event('resize'));
  });
}

function geometry() {
  const box = e => e.getBoundingClientRect();
  const cells = [...document.querySelectorAll('.grid-cell')];
  const buttons = [...document.querySelectorAll('button:not(.grid-cell)')].filter(e =>
    e.getClientRects().length && !e.closest('[hidden],[inert]') && getComputedStyle(e).visibility !== 'hidden');
  const bounds = e => { const q=box(e); return [q.left, q.top, q.width, q.height]; };
  const board = box(document.querySelector('#board-well')), canvas = box(document.querySelector('.broadsheet-canvas'));
  const missed = [];
  for (const cell of cells) {
    const q = box(cell);
    for (const x of [q.left+1,q.right-1]) for (const y of [q.top+1,q.bottom-1])
      if (document.elementFromPoint(x,y) !== cell) missed.push([cell.dataset.cell,x,y]);
  }
  const min = list => Math.min(...list.flatMap(e=>bounds(e).slice(2)));
  const margins = e => { const q=box(e); return [q.left, innerWidth-q.right,q.top,innerHeight-q.bottom]; };
  const side = buttons.map(e => [e.id || e.dataset.ctrl || e.textContent,...margins(e),box(e).width>innerWidth*.6?12:32]);
  return { width:innerWidth,height:innerHeight,min:min(cells), external:min(buttons),
    aligned:board.left===canvas.left && Math.abs(board.bottom-canvas.bottom)<=.5, missed,
    board:margins(document.querySelector('#board-well')),
    buttons:side.filter(([,l,r,t,b,g])=>l<g||r<g||t<12||b<16),
    rects:cells.map(bounds), keys:buttons.map(bounds) };
}

function check(t, g) {
  t.expect(g.rects.length===81 && !g.missed.length && g.aligned, '81 divider contacts and Canvas at '+g.width);
  t.expect(g.external>=44 && g.keys.length>=18, 'all external controls at '+g.width);
  t.expect(g.board.every((v,i)=>v>=[8,0,12,16][i]), 'physical insets at '+g.width);
}

export const tests = [{
  name:'Both hands retain portrait floors and the largest available inset landscape overview',
  viewports:['mobile'], reducedMotion:true,
  async run(t) {
    await t.game('newGame', issue);
    await t.game('act','dismissConsult');
    for (const android of [true,false]) for (const hand of ['left','right']) {
      await prepare(t,android,hand);
      const rows = [];
      for (const [width,height] of [...Array.from({length:111}, (_,i)=>[320+i,i<40?568:i<80?640:780]),
        [640,360],[844,335],[844,390],[768,541],[800,600], ...frames]) {
        await resize(t.page,width,height);
        const g=await t.page.evaluate(geometry);
        check(t,g);
        const floor = width<414 || height<=540 ? 33 : 44;
        const minimum = width>height ? Math.min(floor,Math.floor((height-28)/9)) : floor;
        t.expect(g.min>=minimum, 'available contact floor '+width+'×'+height+' observed '+g.min+' expected '+minimum);
        const {rects,keys,...summary}=g;
        if (android && width>=floor*9+48) t.expect(Math.min(...g.board.slice(0,2))>=24,'feasible strip '+width);
        rows.push({...summary,deficit:Math.max(0,floor-g.min)});
        if (android && g.buttons.length) t.log('button guard',hand,width,height,JSON.stringify(g.buttons));
        if (android && hand==='left' && [320,414,430,568].includes(width)) await t.shot('inset-'+width);
      }
      t.log('margins',JSON.stringify({android,hand,rows}));
    }
  },
},{
  name:'Tap every square at full size via its box without losing the fit overview or a locked note',
  viewports:['mobile'], reducedMotion:true,
  async run(t) {
    const p=t.page;
    const st=await t.game('newGame',issue);
    await t.game('act','dismissConsult');
    const solution=solveMvr(st.grid,issue.mode), blank=st.grid.indexOf(0), digit=solution[blank];
    const center=([x,y,w,h])=>[x+w/2,y+h/2];
    const tap=rect=>p.touchscreen.tap(...center(rect));
    const readKeys=async n=>{
      const keys=await p.locator(picker).evaluateAll(list=>list.map(e=>{
        const q=e.getBoundingClientRect();
        return [q.left,q.top,q.width,q.height,e.innerText,e.getAttribute('aria-label'),
          document.elementFromPoint(q.left+q.width/2,q.top+q.height/2)===e];
      }));
      if (keys.length!==n || keys.some(([x,y,w,h,,,hit])=>!hit||w<44||h<44||x<8||y<12||
        x+w>p.viewportSize().width||y+h>p.viewportSize().height-16)) throw Error('Incomplete picker contacts '+JSON.stringify(keys));
      return keys;
    };
    for (const android of [true,false]) for (const hand of ['right','left']) {
      await prepare(t,android,hand);
      for (const [width,height] of frames) {
        const tag=[width,height,android,hand].join('-');
        await resize(p,width,height);
        await t.waitIdle();
        const g=await p.evaluate(geometry);
        check(t,g);
        t.log('overview',tag,JSON.stringify(g));
        if (android && hand==='right') await t.shot('fit-'+tag);
        const [launcher]=await readKeys(1);
        await tap(launcher);
        const [cancel,...boxes]=await readKeys(10);
        if (android && hand==='right') await t.shot('boxes-'+tag);
        await tap(cancel);
        await p.locator(picker).press('Enter');
        await p.keyboard.press('Enter');
        await p.keyboard.press('Enter');
        t.equal((await t.state()).selectedCell,0,'keyboard box and square use the same map');
        const contacts=[], visits=[];
        const select = async i=>{
          const x=i%9, y=Math.floor(i/9);
          const box=Math.floor(y/3)*3+Math.floor(x/3), slot=(y%3)*3+x%3;
          await tap(launcher);
          await tap(boxes[box]);
          const [, ...squares]=await readKeys(10);
          if (!contacts[box]) contacts[box]=squares;
          const target=squares[slot];
          if (!target[5]?.startsWith('Row '+(y+1)+' Col '+(x+1))) throw Error('Misaligned square '+i+' '+target[5]);
          if (i===40 && android && hand==='right') await t.shot('middle-'+tag);
          await tap(target);
          return p.evaluate(()=>[window.__game.getState().selectedCell,Number(document.activeElement.dataset.cell)]);
        };
        for (let i=0;i<81;i++) visits.push(await select(i));
        t.expect(visits.every(([selected,focused],i)=>selected===i && focused===i),'all 81 contact destinations '+tag);
        t.equal((await t.state()).grid,st.grid,'selection alone makes no mark');
        await p.locator('[data-ctrl="pencil"]').tap();
        await t.game('act','setPrefs',{inputStyle:'digit_first'});
        await p.locator('[data-ctrl="digit"][data-digit="'+digit+'"]').tap();
        t.equal((await t.state()).digitFirstLocked,digit,'timing-free lock');
        const row=Math.floor(blank/9), column=blank%9;
        await tap(launcher);
        await tap(boxes[Math.floor(row/3)*3+Math.floor(column/3)]);
        const keys=await readKeys(10), [x,y]=center(keys[1+row%3*3+column%3]);
        await t.touchDrag([x,y],[x+18,y],{steps:3});
        t.equal((await t.state()).manualNotes[blank],0,'drag over slop cancels a locked picker stamp');
        await tap(keys[0]);
        await readKeys(1);
        await select(blank);
        const mask=1<<(digit-1);
        t.equal((await t.state()).manualNotes[blank],mask,'locked candidate');
        await tap(launcher);
        await tap(boxes[0]);
        await p.keyboard.press('Escape');
        await readKeys(1);
        await t.game('act','pause',{instant:true});
        await t.game('act','resume');
        await resize(p,390,844);
        t.equal(await p.locator(picker).count(),0,'no stray picker in portrait');
        const restored=await t.state();
        t.equal(restored.manualNotes[blank],mask,'pause and rotate preserve the candidate');
        if (android && width===568) await t.shot('turned-'+tag);
        await resize(p,width,height);
        await t.game('act','lockDigit',0);
        await t.game('act','setPrefs',{inputStyle:'smart'});
        await t.game('act','togglePencil',false);
        await p.locator('[data-ctrl="undo"]').tap();
        t.equal((await t.state()).manualNotes[blank],0,'undo after rotation');
        t.log('contacts',tag,JSON.stringify({launcher,cancel,boxes,contacts,visits,blank,digit,mask:restored.manualNotes[blank]}));
      }
    }
  },
}];
