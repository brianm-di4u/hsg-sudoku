// node tools/read-press-trace.mjs DIR [DIR...] > deliveries.json
// EventLatency ends with display feedback when display_trace_id is present.
// Neither this nor AnimationFrame::Presentation observes physical photons.
// Use process-local async IDs. Chromium recycles them, and the 64-bit trace
// IDs in args may already have lost precision in the CDP transport.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

function read(file) {
  const {name,counter,events,windows,onset,summary,errors,dataLossOccurred,digest} = JSON.parse(readFileSync(file));
  assert.ok(!dataLossOccurred && !errors.length);
  const marker = events.find(e=>e.name==='press-origin');
  const origin = marker.ts - onset.origin*1000;
  const active = new Map(), deliveries = [];
  for (const e of events.filter(e=>e.name==='EventLatency').sort((a,b)=>a.ts-b.ts)) {
    const id = e.pid+':'+e.id2.local;
    if (e.ph==='b') {
      assert.ok(!active.has(id));
      active.set(id,e);
    } else if (e.ph==='e' && active.has(id)) {
      const start = active.get(id);
      active.delete(id);
      const info = start.args.event_latency;
      if (info.display_trace_id!=null) deliveries.push({
        type:info.event_type, start:(start.ts-origin)/1000, end:(e.ts-origin)/1000
      });
    }
  }
  const actions = [];
  for (const w of windows) for (const i of w.inputs) {
    if (!['keydown','pointerup'].includes(i.type)) continue;
    const type = i.type==='keydown'?'KEY_PRESSED':name.startsWith('1440-')?'MOUSE_RELEASED':'TOUCH_RELEASED';
    const matches = deliveries.filter(d=>d.type===type && Math.abs(d.start-i.ts)<1 && d.end>=i.at);
    const action = {window:w.name, target:i.key??i.target??i.type, ts:i.ts, dispatch:i.at-i.ts, raf:i.toFrame};
    actions.push(action);
    // Never substitute the next arbitrary frame for missing display feedback.
    if (matches.length!==1) continue;
    const {start,end} = matches[0];
    action.feedback = end-start;
    const spans = events.filter(e=>e.dur && e.ts<origin+end*1000 && e.ts+e.dur>origin+start*1000);
    // Longest intersecting span per kind, clipped to the latency interval.
    // Parallel work overlaps. These columns cannot be summed for attribution.
    for (const kind of ['EventDispatch','UpdateLayoutTree','Layout','Paint','RendererRasterWorker','WaitForToken','FinalizeFrame','RasterDecoderImpl::DoEndRasterCHROMIUM::Flush','GPU backpressure via GL_COMMANDS_COMPLETED_CHROMIUM']) {
      const overlaps = spans.filter(e=>(kind==='WaitForToken'||kind==='FinalizeFrame')?e.name.includes(kind):e.name===kind)
        .map(e=>Math.min(end,(e.ts+e.dur-origin)/1000)-Math.max(start,(e.ts-origin)/1000));
      action[kind] = Math.max(0,...overlaps);
    }
  }
  return {file,counter,digest,summary,actions};
}
const result = process.argv.slice(2).flatMap(dir=>readdirSync(dir)
  .filter(name=>name.endsWith('.json')).map(name=>read(join(dir,name))));
assert.ok(result.length && result.every(r=>r.actions.length));
console.log(JSON.stringify(result,null,2));
