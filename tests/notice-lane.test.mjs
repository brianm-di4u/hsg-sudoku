// A notice can be transparent to hit testing and still hide a key.
export const tests = [];
for (const [width,height] of [[320,568],[390,844],[844,335]]) for (const hand of ['left','right']) tests.push({
  name:'Active notice, storage priority and Back '+width+' '+hand,
  reducedMotion:true,viewports:['mobile'],
  initScript:()=>{
    const write=Storage.prototype.setItem;
    Storage.prototype.setItem=function(...args){
      if(window.full) throw new DOMException('Full','QuotaExceededError');
      return write.apply(this,args);
    };
  },
  async run(t){
    const p=t.page, tag=width+'-'+hand;
    await p.setViewportSize({width,height});
    await t.game('backGuard',{android:true});
    await t.game('act','setPrefs',{deskHandedness:hand});
    await t.game('newGame',{mode:'classic',tier:'easy',dateKey:'2026-12-12'});
    await t.game('act','dismissConsult');
    await t.waitIdle();
    const origin=await p.locator('#board-well').boundingBox();
    const header=width>height?'#btn-land-':'#btn-';
    async function inspect(stage,match) {
      const data=await p.evaluate(()=>{
        const n=document.querySelector('#ui-toast'), q=n.getBoundingClientRect();
        const errors=[], areas={};
        const region=e=>[e.x,e.y,e.width,e.height];
        let cells=0,keys=0;
        for(const b of document.querySelectorAll('button,.consult-prose-scroll,.inert-ledger,textarea')){
          if(!b.getClientRects().length||getComputedStyle(b).visibility==='hidden')continue;
          const box=b.getBoundingClientRect();
          if(b.matches('.grid-cell'))cells++;
          if(b.dataset.ctrl)keys++;
          const d=b.matches(':focus-visible')?4:0;
          if((box.right+d>q.left&&box.left-d<q.right&&box.top-d<q.bottom&&box.bottom+d>q.top)
            ||box.bottom>innerHeight+.01||box.y<0)errors.push([b.id||b.dataset.ctrl,region(box)]);
        }
        for(const id of ['board-well','desk-controls','consult-dock','desk-rail'])areas[id]=region(document.getElementById(id).getBoundingClientRect());
        return {msg:n.innerText,box:region(q),cells,keys,errors,areas,
          inside:q.width>0&&q.height>0&&q.left>=0&&q.right<=innerWidth&&q.y>=0&&q.bottom<=innerHeight&&n.scrollHeight<=n.clientHeight};
      });
      t.log(tag,stage,JSON.stringify(data));
      t.expect(match.test(data.msg)&&data.inside&&!data.errors.length,stage+' '+JSON.stringify(data));
      t.equal(await p.locator('#board-well').boundingBox(),origin,'stable board');
      if(['blocked','occupied'].includes(stage))t.equal([data.cells,data.keys],[81,15],'all contacts inspected');
      if(hand==='right')await t.shot(tag+'-'+stage);
    }
    const cell=()=>p.tap('[data-cell="0"]'), key=d=>p.tap('[data-digit="'+d+'"]');
    await cell();
    await p.waitForFunction(()=>history.state?.hsgGuard);
    await p.evaluate(()=>{history.back()});
    await p.waitForFunction(()=>window.__game.getState().screen==='paused');
    await t.waitIdle();
    await inspect('back',/again to leave/);
    await p.tap('#btn-resume');
    await t.waitIdle();
    t.expect(!await p.isVisible('#ui-toast'),'clear on resume');
    await t.game('act','selectCell',{cell:0,toggleDeselect:false});
    await p.tap('[data-ctrl=pencil]');
    await key(1);
    await inspect('blocked',/Blocked/);
    await key(9);
    t.equal((await t.state()).manualNotes[0],256,'next digit writes note');
    await p.tap('[data-ctrl=pencil]');
    await key(9);
    await p.tap('[data-ctrl=pencil]');
    await key(3);
    await inspect('occupied',/Erase/);
    await p.tap('[data-ctrl=erase]');
    t.equal((await t.state()).grid[0],0,'immediate correction');
    await p.evaluate(()=>{
      window.alerts=[];
      new MutationObserver(()=>{const s=document.querySelector('#sr-assertive').textContent;if(s.includes('full'))window.alerts.push(s)})
        .observe(document.querySelector('#sr-assertive'),{childList:true,subtree:true});
      window.full=true;
    });
    await key(9);
    await p.tap('[data-ctrl=hint]');
    await p.waitForFunction(()=>window.__game.getState().saveStatus.quotaExceeded,null,{timeout:3500});
    await t.game('act','setPrefs',{deskHandedness:hand});
    await p.waitForFunction(()=>window.alerts.length,null,{timeout:3000});
    await inspect('quota',/full/);
    t.expect(await p.isVisible('#consult-dock'),'guidance visible');
    await t.game('act','dismissConsult');
    await key(1);
    for(const id of ['[data-digit="8"]',header+'pause',header+'menu']){
      await p.focus(id);
      await inspect('priority-'+id.replace(/\W/g,''),/full/);
    }
    t.equal(await p.evaluate(()=>window.alerts.length),1,'one assertive warning');
    t.equal(await p.getAttribute(header+'menu','data-alert'),'true','Menu badge');
    await p.evaluate(()=>{
      window.full=false;
      const key='hsg-sudoku:save:v1',oldValue=localStorage.getItem(key),doc=JSON.parse(oldValue);
      doc.tabId='other-editor';
      doc.revision+=5;
      doc.updatedAt=Date.now()+5000;
      const slot=doc.slots[doc.activeSlotIndex];
      slot.grid[0]=4;
      slot.moveCount++;
      const newValue=JSON.stringify(doc);
      localStorage.setItem(key,newValue);
      dispatchEvent(new StorageEvent('storage',{key,newValue,oldValue}));
    });
    await p.waitForFunction(()=>window.__game.getState().saveStatus.tabConflict,null,{timeout:2500});
    await inspect('conflict',/Another tab/);
    await p.tap(header+'menu');
    await t.waitIdle();
    t.expect(await p.isVisible('#pressroom-wire-text')&&!await p.isVisible('#ui-toast'),'drawer owns notice');
  }
});
