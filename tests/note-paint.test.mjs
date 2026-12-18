// Count synchronous work inside the edit, independently of refresh rate.
// Animation frames may continue after an edit in full motion.
export const tests=['full','reduced'].map(motionPref=>({
  name:motionPref+' note edits publish once in the input task',
  initScript:function countBoards() {
    const proto=CanvasRenderingContext2D.prototype,draw=proto.drawImage;
    window.boardPasses=0;
    proto.drawImage=function(...args) {
      if (this.canvas.id==='broadsheet-canvas' && args.length===5 && !args[1] && !args[2]) window.boardPasses++;
      return draw.apply(this,args);
    };
  },
  async run(t) {
    await t.game('act','setPrefs',{motionPref,inputStyle:'cell_first'});
    await t.game('newGame',{mode:'classic',tier:'easy',dateKey:'2026-12-12'});
    await t.game('act','selectCell',{cell:0,toggleDeselect:false});
    await t.game('act','togglePencil',true);
    await t.waitIdle();
    for (const [digit,expected] of [[2,2],[4,10],[2,8],[4,0]]) {
      const edit=await t.page.evaluate(digit=>{
        const game=window.__game;
        const before=game.perfStats(), ink=window.boardPasses;
        const result=game.act('toggleNote',{cell:0,digit});
        const after=game.perfStats();
        return {
          ok:result.ok,notes:game.getState().manualNotes[0],
          cells:after.dirtyCellRepaints-before.dirtyCellRepaints,
          builds:after.settledCacheRebuilds-before.settledCacheRebuilds,
          board:window.boardPasses-ink
        };
      },digit);
      t.log(JSON.stringify(edit));
      t.equal([edit.ok,edit.notes],[true,expected],'committed in order');
      t.equal([edit.cells,edit.builds,edit.board],[1,0,1],'one cell and one board pass before return');
      await t.waitIdle();
      if (expected===10) await t.shot('pair');
    }
    t.expect(!(await t.state()).perfStats.rAFActive,'loop sleeps');
  }
}));
