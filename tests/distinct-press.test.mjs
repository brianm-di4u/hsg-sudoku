export const tests = [{
  name:'Touch echoes, trusted Enter and assistive clicks within a single edit',
  reducedMotion:true,
  async run(t) {
    const p=t.page,k=p.keyboard;
    await t.game('act','setPrefs',{inputStyle:'cell_first',keyboardPreset:'wasd'});
    await t.game('newGame',{mode:'classic',tier:'easy',dateKey:'2026-12-12'});
    const cell=(await t.state()).grid.indexOf(0);
    await p.evaluate(cell=>{
      const keys=window.keys=[];
      document.addEventListener('keydown',e=>keys.push([e.key,e.repeat,e.isTrusted,performance.now()]),true);
      const target=document.querySelector('[data-cell="'+cell+'"]'), pencil=document.querySelector('[data-ctrl=pencil]');
      const r=target.getBoundingClientRect();
      const tap={bubbles:true,pointerId:55,pointerType:'touch',clientX:r.x+8,clientY:r.y+8};
      for(const type of ['pointerdown','pointerup']) target.dispatchEvent(new PointerEvent(type,tap));
      window.touch=performance.now();
      pencil.focus();
    },cell);
    await k.press('Enter');
    const delay=await p.evaluate(()=>window.keys[0][3]-window.touch);
    t.log('touch to Enter '+delay);
    t.expect(delay<100 && (await t.state()).pencilMode,'independent keyboard activation');
    const counts=await p.evaluate(cell=>{
      const key=document.querySelector('[data-ctrl=pencil]'),r=key.getBoundingClientRect();
      const tap={bubbles:true,pointerId:56,pointerType:'touch',clientX:r.x+8,clientY:r.y+8};
      const state=()=>window.__game.getState();
      for(const type of ['pointerdown','pointerup']) key.dispatchEvent(new PointerEvent(type,tap));
      const after=state().pencilMode;
      key.dispatchEvent(new PointerEvent('click',tap));
      const echo=state().pencilMode;
      document.querySelector('[data-cell="'+(cell+1)+'"]').click();
      const other=state().selectedCell;
      document.querySelector('[data-cell="'+cell+'"]').click();
      return [after,echo,other,state().selectedCell];
    },cell);
    t.equal(counts,[false,false,cell+1,cell],'matching echo dropped and both virtual actions accepted');
    async function hold(code,delta) {
      const before=(await t.state()).undoDepth;
      await k.down(code); await k.down(code); await k.down(code); await k.up(code);
      const state=await t.state();
      t.log(JSON.stringify({code,before,after:state.undoDepth,notes:state.manualNotes[cell],keys:await p.evaluate(()=>window.keys.slice(-3))}));
      t.equal(state.undoDepth-before,delta,code+' history');
    }
    await k.down('Shift'); await hold('Digit9',1); await k.up('Shift');
    for(const erase of ['Backspace','e']) {
      await hold('Digit1',1);
      await hold(erase,1);
      t.equal((await t.state()).manualNotes[cell],256,'notes intact');
    }
    await hold('r',-3);
    await k.press('Control+Home');
    await hold('ArrowRight',0);
    t.equal((await t.state()).selectedCell,3,'repeat navigation');
  },
}];
