import { solveMvr } from '../src/core/transforms.js';

export const tests = [{
  name: 'Opening follows writing and Flow follows the live board',
  async run(t) {
    const p = t.page, mobile = t.viewport === 'mobile';
    const st = await t.game('newGame',{dateKey:'2026-12-12',mode:'classic',tier:'easy'});
    const solution = Array.from(solveMvr(st.givens,'classic'));
    const cells = st.grid.flatMap((v,i) => v ? [] : [i]);
    const act = (...args) => t.game('act',...args);
    await act('setPrefs',{musicEnabled:true,motionPref:'reduced',inputStyle:'cell_first'});
    const check = async (count,phase) => {
      const s = await t.state(), slot = s.slots[s.activeSlotIndex];
      t.log(JSON.stringify([slot.placedCount,slot.filledCount,s.audioState.musicState,s.dominoFlowActive,s.timerRunning]));
      t.equal([slot.placedCount,slot.filledCount,s.audioState.musicState.slice(0,2),s.dominoFlowActive],
        [count,36+count,phase,phase==='S3'],'editable '+count);
    };
    await act('selectCell',{cell:cells[0],toggleDeselect:false});
    await act('togglePencil',true);
    const enter = async digit => mobile ? p.tap('#desk-controls [data-digit="'+digit+'"]') : p.keyboard.press(String(digit));
    await check(0,'S1');
    t.expect(!(await t.state()).firstMoveArmed,'selection free');
    await enter(solution[cells[0]]);
    await check(0,'S1');
    t.expect((await t.state()).timerRunning,'candidate starts clock');
    await act('togglePencil',false);
    await enter(solution[cells[0]]);
    const place = i => act('placeDigit',{cell:cells[i],digit:solution[cells[i]]});
    for(let i=1;i<11;i++) await place(i);
    await check(11,'S1');
    await place(11);
    await check(12,'S2');
    await t.game('scene','cover');
    await t.game('scene','desk');
    await check(12,'S2');
    for(let i=12;i<26;i++) await place(i);
    await check(26,'S2');
    await place(26);
    await check(27,'S3');
    await act('undo');
    await check(26,'S2');
    await act('redo');
    const wrong = 1 + solution[cells[27]]%9;
    await act('placeDigit',{cell:cells[27],digit:wrong});
    await check(28,'S2');
    await act('undo');
    await check(27,'S3');
    for(let i=27;i<44;i++) await place(i);
    await check(44,'S3');
  },
}];
