import test from 'node:test';
import assert from 'node:assert/strict';
import {NaturalIdle,shortBlinkClosure} from '../src/natural-idle.js';
const eye=(s:ReturnType<NaturalIdle['sample']>)=>s.phase==='closed'||s.phase==='half-open';
function events(fps:number,seed=2310586702,seconds=240){const idle=new NaturalIdle({seed,outputFps:fps}),result=new Map<number,Set<number>>();for(let tick=0;tick<fps*seconds;tick++){const value=idle.sample(tick/fps);if(eye(value)){const start=value.eventStartSeconds!;if(!result.has(start))result.set(start,new Set());result.get(start)!.add(value.frameIndex);}}return result;}
test('short physical blink has a 70ms close and 180ms reopening with no full-closed hold',()=>{
 assert.equal(shortBlinkClosure(-1),0);assert.equal(shortBlinkClosure(0),0);assert.equal(shortBlinkClosure(.07),.7);assert.equal(shortBlinkClosure(.25),0);
 assert(Math.abs(shortBlinkClosure(.035)-.35)<1e-12);assert(Math.abs(shortBlinkClosure(.16)-.35)<1e-12);
 assert(shortBlinkClosure(.069)<.7&&shortBlinkClosure(.071)<.7);assert.throws(()=>shortBlinkClosure(NaN));
});
test('physical-time jitter is preserved while each rate captures one most-closed authored representative',()=>{
 const reference=events(24),starts=[...reference.keys()];assert(starts.length>25);
 for(let i=1;i<starts.length;i++){const gap=starts[i]!-starts[i-1]!;assert(gap>=4&&gap<=11,'physical gap '+gap);}
 for(const fps of [4,6,8,12]){const actual=events(fps);assert(actual.size>15);for(const [start]of actual)assert(reference.has(start));assert([...actual.keys()].some(start=>Math.abs(start*fps-Math.round(start*fps))>.05));}
 for(const fps of[4,6,8,12]){const actual=events(fps);assert.deepEqual([...actual.keys()],[...reference.keys()]);for(const frames of actual.values())assert(frames.has(1),'each visible blink retains the authored most-closed cell at '+fps+'FPS');}
});

test('seed44 regression retains the7.442s closure at4/6/8FPS without a leading slow half-close',()=>{
 for(const fps of[4,6,8]){
  const idle=new NaturalIdle({seed:44,outputFps:fps}),draws=[];
  for(let tick=Math.floor(7*fps);tick<=Math.ceil(8*fps);tick++)draws.push({time:tick/fps,...idle.sample(tick/fps)});
  const closed=draws.filter(v=>v.frameIndex===1);assert.equal(closed.length,1);assert.equal(closed[0]!.time,7.5);assert.equal(closed[0]!.eventStartSeconds,7.372);
  if(fps<=6){assert.equal(draws.filter(v=>v.phase==='half-open').length,0);assert.equal(idle.sample(7.5-1/fps).frameIndex,0);assert.equal(idle.sample(7.5+1/fps).frameIndex,0);}
 }
});

test('all output rates select the most-closed representative once per completed event across many seeds',()=>{
 for(const fps of[4,6,8,24])for(let seed=0;seed<96;seed++){
  const high=new NaturalIdle({seed,outputFps:24}),expected=new Set<number>();
  for(let tick=0;tick<24*46;tick++){const value=high.sample(tick/24);if(value.frameIndex===1&&value.eventStartSeconds!<44)expected.add(value.eventStartSeconds!);}
  const idle=new NaturalIdle({seed,outputFps:fps}),counts=new Map<number,number>();
  for(let tick=0;tick<fps*46;tick++){const value=idle.sample(tick/fps);if(value.frameIndex!==1||value.eventStartSeconds!>=44)continue;const start=value.eventStartSeconds!;assert(tick/fps+1e-9>=start+.07);assert(tick/fps<start+.07+1/fps+1e-9);counts.set(start,(counts.get(start)??0)+1);}
  assert.deepEqual([...counts.keys()],[...expected]);for(const count of counts.values())assert.equal(count,1);
 }
});

test('low-rate closure is causal, occupies one existing output slot and is never caught up after a skipped draw',()=>{
 for(const fps of[4,6])for(let seed=0;seed<96;seed++){
  const idle=new NaturalIdle({seed,outputFps:fps}),closed=new Map<number,number[]>();
  for(let tick=0;tick<fps*45;tick++){const value=idle.sample(tick/fps);assert.notEqual(value.phase,'half-open');if(value.phase==='closed'){const start=value.eventStartSeconds!;assert(tick/fps+1e-9>=start+.07);assert(tick/fps<start+.07+1/fps+1e-9);if(!closed.has(start))closed.set(start,[]);closed.get(start)!.push(tick);assert.equal(idle.sample((tick+1)/fps).phase==='closed',false);}}
  assert(closed.size>=4);for(const ticks of closed.values())assert.equal(ticks.length,1);
 }
});
test('independent consumers and random access agree exactly by seed, content time and FPS',()=>{
 const a=new NaturalIdle({seed:19,outputFps:8}),b=new NaturalIdle({seed:19,outputFps:8});for(let tick=0;tick<1200;tick++){const actual=a.sample(tick/8);if(tick%7===0)assert.deepEqual(b.sample(tick/8),actual);}assert.deepEqual(b.sample(100000),a.sample(100000));
 assert.notDeepEqual(events(8,19),events(8,20));assert.throws(()=>new NaturalIdle({seed:NaN}));assert.throws(()=>new NaturalIdle({outputFps:3}));assert.throws(()=>new NaturalIdle({blinkEnabled:'no' as any}));assert.throws(()=>a.sample(-1));assert.throws(()=>a.sample(1,2));
});
test('microposes keep long quiet intervals; disabling eyes preserves exactly the same pose timeline',()=>{
 const on=new NaturalIdle({seed:1928,outputFps:8}),off=new NaturalIdle({seed:1928,outputFps:8,blinkEnabled:false});let quiet=0,pose=0,previous:ReturnType<NaturalIdle['sample']>|undefined;const frames=new Set<number>(),starts:number[]=[];
 for(let tick=0;tick<4800;tick++){const value=on.sample(tick/8),disabled=off.sample(tick/8);assert(!eye(disabled));if(value.phase==='quiet')quiet++;if(value.phase==='micro-pose'){pose++;frames.add(value.frameIndex);assert.deepEqual(disabled,value);if(previous?.phase!=='micro-pose')starts.push(tick);}else assert.notEqual(disabled.phase,'micro-pose');previous=value;}
 assert(quiet/4800>.8&&pose/4800<.15);assert.deepEqual([...frames].sort(),[3,4]);for(let i=1;i<starts.length;i++){const gap=(starts[i]!-starts[i-1]!)/8;assert(gap>=8&&gap<=25,'pose gap '+gap);}assert(starts.length>15);
});
test('manual ownership and skipped ticks do not replay, catch up or resume an elapsed blink',()=>{
 for(const fps of [4,6,8,12]){const idle=new NaturalIdle({seed:17,outputFps:fps});let visible=0;for(let tick=1;tick<fps*20;tick++)if(eye(idle.sample(tick/fps))){visible=tick/fps;break;}assert(visible>0);assert(!eye(idle.sample(visible+.5)));assert.equal(idle.sample(visible+.1,visible+.1).frameIndex,0);assert.equal(idle.sample(visible+2,visible+2).frameIndex,0);}
});
