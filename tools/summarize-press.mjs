// No browser needed. Pass the directory produced by measure-press.mjs.
// Preserve each window's misses even when an aggregate is close to 60 fps.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const dir = process.argv[2];
const all = {};
for (const entry of readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))) {
  if (!entry.isDirectory()) continue;
  const report = JSON.parse(readFileSync(join(dir,entry.name,'trace.json')));
  const {windows,summary,cfg,build} = report;
  assert.ok(summary,report.failure);
  const caches = windows.filter(w=>w.heap);
  const heap = Math.max(...caches.map(w=>w.heap.usedSize));
  // Excludes CSS and internal image caches, counts each visible or hidden
  // DOM image URL once per sample. This is a decoded RGBA estimate only.
  const imageBytes = Math.max(...caches.map(w=>[...new Map(w.images).values()].reduce((a,b)=>a+b,0)));
  const bytes = Math.max(...summary.map(w=>w.bytes),...caches.map(c=>c.stats.totalVramBytes));
  const peak = Math.max(...summary.map(w=>w.high),...caches.map(c=>c.stats.peakFrameDrawCalls));
  const limits = {heap, heapOver:Math.max(0,heap-14*1048576), imageBytes, bytes,
    bytesOver:Math.max(0,bytes-cfg.cap), peak, aboveTarget:peak>35, aboveCeiling:peak>45};
  const active = summary.filter(w=>w.intervals);
  const misses = active.reduce((n,w)=>n+w.missed,0);
  const slow = active.reduce((n,w)=>n+w.over50,0);
  const geometry = windows.find(w=>w.name==='geometry');
  const gaps=a=>a.slice(1).map((v,i)=>v-a[i]);
  const cadence=windows.filter(w=>w.frames?.length).map(w=>{
    const inputs=w.inputs.filter(i=>i.type==='keydown'||i.type==='pointerup');
    const intervals=gaps(w.frames), wall=gaps(w.received||[]);
    return {name:w.name,attention:w.attention,intervals,wall,
      gapsOver50:intervals.filter(g=>g>50),wallOver50:wall.filter(g=>g>50),
      dispatch:inputs.map(i=>i.at-i.ts), firstOpportunity:inputs.map(i=>i.toFrame),
      inputToBoard:inputs.map(i=>{
        const at=report.onset?.ink.find(b=>b.window===w.name&&b.at>=i.at)?.at;
        return at===undefined?null:at-i.ts;
      })};
  });
  all[entry.name] = {sha256:build.sha256, limits, misses, slow, geometry, summary,
    cadence,launchMs:report.launchMs,firstFrame:report.onset?.firstFrame,
    under60:active.filter(w=>w.fps<60).map(w=>w.name),
    above16_67:active.filter(w=>w.p95>16.67).map(w=>w.name),
    above50:active.filter(w=>w.over50).map(w=>w.name)};
  if (build.id==='B') {
    const a = all['A-'+cfg.name+(report.cohort||'')];
    assert.ok(a,'Baseline missing');
    all[entry.name].delta = summary.map((w,i)=>{
      const old = a.summary[i];
      assert.equal(w.name,old.name);
      return {name:w.name, fps:w.fps-old.fps, missed:w.missed-old.missed, taskMs:w.taskMs-old.taskMs,
        p95:w.p95-old.p95, delay:w.p95Delay-old.p95Delay, bytes:w.bytes-old.bytes};
    });
  }
}
assert.ok(Object.keys(all).length);
console.log(JSON.stringify(all,null,2));
