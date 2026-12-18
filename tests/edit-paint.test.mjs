// Count synchronous dirty-cell passes separately from later animation frames.
export const tests=['full','reduced'].map(motionPref=>({
  name:motionPref+' correction repaints the committed board once per edit',
  initScript:function countBoards() {
    const proto=CanvasRenderingContext2D.prototype,draw=proto.drawImage;
    window.boardPasses=0;
    proto.drawImage=function(...args) {
      if (this.canvas.id==='broadsheet-canvas' && args.length===5 && !args[1] && !args[2]) {
        window.boardPasses++;
        window.rasterHints=[args[0],this.canvas].map(c=>c.getContext('2d').getContextAttributes().willReadFrequently);
      }
      return draw.apply(this,args);
    };
  },
  async run(t) {
    await t.game('act','setPrefs',{motionPref,inputStyle:'cell_first'});
    await t.game('newGame',{mode:'classic',tier:'easy',dateKey:'2026-12-12'});
    await t.game('act','selectCell',{cell:0,toggleDeselect:false});
    for (const digit of [2,4,7,9,5]) await t.game('act','toggleNote',{cell:0,digit});
    await t.waitIdle();
    const edits=await t.page.evaluate(()=>{
      const g=window.__game, results=[];
      for (const [action,digit] of [['erase'],['undo'],['placeDigit',6],['erase'],['placeDigit',9]]) {
        const start=g.getState().grid[0], before=g.perfStats(), passes=window.boardPasses;
        g.act(action,{cell:0,digit});
        const after=g.perfStats(), s=g.getState();
        // R1C1 has 20 classic peers. Other copies of the selected digit
        // change tint even outside these houses when a number changes.
        const expected=start===s.grid[0]?1:s.grid.filter((n,i)=>
          i<9 || i%9===0 || (i<27 && i%9<3) || n===(digit||start)).length;
        results.push({action,grid:s.grid[0],mask:s.manualNotes[0],selected:s.selectedCell,
          cells:after.dirtyCellRepaints-before.dirtyCellRepaints, expected,
          builds:after.settledCacheRebuilds-before.settledCacheRebuilds, boards:window.boardPasses-passes});
      }
      return results;
    });
    t.log(JSON.stringify(edits));
    t.equal(await t.page.evaluate(()=>window.rasterHints), [true,false], 'read-mostly settled surface and accelerated display path');
    // An inked digit hides its notes. Erasure reveals the restored mask.
    t.equal(edits.map(e=>[e.grid,e.mask,e.selected]),[[0,0,0],[0,346,0],[6,346,0],[0,346,0],[9,346,0]],'synchronous edit history');
    t.equal(edits.map(e=>[e.cells,e.builds,e.boards]),edits.map(e=>[e.expected,0,1]),'single paint per dirty cell and one board pass');
    await t.waitIdle();
    t.expect(!(await t.state()).perfStats.rAFActive,'loop sleeps');
    await t.shot('corrected');
  }
}));
