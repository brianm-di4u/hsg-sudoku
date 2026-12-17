import assert from 'node:assert/strict';
import test from 'node:test';
import { computeBoardLayoutMetrics, hitTestBoardPoint } from '../src/render/layout-metrics.js';

function inspect(input, min) {
  const m = computeBoardLayoutMetrics(input);
  const { boardPx, voronoiRect } = m;
  for (const [i, {x,y,width,height}] of voronoiRect.entries()) {
    assert.ok(width >= min && height >= min, JSON.stringify([input,i,x,y,width,height,min]));
    for (const u of [x,x+width-.01]) for (const v of [y,y+height-.01])
      assert.equal(hitTestBoardPoint(m,u,v),i);
  }
  assert.equal(voronoiRect.reduce((a,b)=>a+b.width*b.height,0),boardPx**2);
  assert.ok(boardPx <= m.usableH);
  return m;
}
test('all 111 portrait widths keep actual hits and use 24px gutters wherever possible', () => {
  for (let width=320; width<=430; width++) for (const android of [true,false]) {
    const edge = android ? (width >= 400 ? 32 : 24) : 0;
    const min = width >= 414 ? 44 : 33;
    const m = inspect({ width,height:width<360?568:width<400?640:780, android, physicalLeft:8,physicalRight:0,
      safeTop:12,safeBottom:16,safeLeft:edge||8,safeRight:edge }, min);
    assert.ok(m.boardScreenX>=8 && m.boardScreenX+m.boardPx<=width);
    if (android && width>=min*9+48) assert.ok(m.boardScreenX>=24 && width-m.boardScreenX-m.boardPx>=24);
  }
});
test('short tablets have a side tray, compact heights fall back to a measured overview', () => {
  for (const [width,height] of [[768,541],[800,600],[844,335],[844,390],[863,256],[863,309],[863,310]]) {
    const min = height>540 ? 44 : Math.min(33, Math.floor((height-28-2)/9));
    const m = inspect({width,height,safeLeft:32,safeRight:32,safeTop:12,safeBottom:16},min);
    assert.ok(m.rightPaneWidthPx>=244);
    if (min < 33) {
      assert.ok(m.navigatorWidth);
      assert.ok(Math.min(...m.voronoiRect.map(r=>r.width))<33,'unwaived shortfall remains measurable');
    }
  }
});

test('568×320 keeps the largest whole contact pitch beside the tray with and without insets', () => {
  for (const android of [true,false]) for (const inset of [true,false]) {
    const m = inspect({ width:568, height:320, android, safeLeft:android?24:8, safeRight:android?24:0,
      safeTop:inset?12:0, safeBottom:inset?16:0 }, inset ? 32 : 33);
    assert.equal(m.boardPx, inset ? 288 : 297);
    assert.ok(m.rightPaneWidthPx >= 205);
  }
});
