// Observe the live board, reconstructing endpoint cells from trimmed path ends.
export function installLinks() {
  const g=window.__game, ctx=document.querySelector('#broadsheet-canvas').getContext('2d');
  const {colX,rowY,cellCss:c}=g.layoutMetrics();
  let links=[],start;
  const {clearRect,moveTo,quadraticCurveTo}=ctx;
  ctx.clearRect=function(...args){links=[];return clearRect.apply(this,args);};
  ctx.moveTo=function(x,y){start=[x,y];return moveTo.call(this,x,y);};
  ctx.quadraticCurveTo=function(cx,cy,x,y){
    if (this.getLineDash().join()==='4,4') {
      const dx=x-start[0],dy=y-start[1], scale=.52*c/Math.hypot(dx,dy);
      const cell=(a,b)=>rowY.findIndex(v=>v>b)*9+colX.findIndex(v=>v>a)-10;
      links.push([cell(start[0]-dx*scale,start[1]-dy*scale),cell(x+dx*scale,y+dy*scale)]);
    }
    return quadraticCurveTo.call(this,cx,cy,x,y);
  };
  window.linkFrame=()=>{
    const {conflictPairs,conflicts,grid,animClockMs}=g.getState();
    const {activeAnimations,rAFActive}=g.perfStats();
    return {links,animClockMs,pairs:conflictPairs.map(p=>[p.a,p.b]),center:grid[40],
      rings:conflicts.flatMap((x,i)=>x?[i]:[]),activeAnimations,rAFActive};
  };
}
