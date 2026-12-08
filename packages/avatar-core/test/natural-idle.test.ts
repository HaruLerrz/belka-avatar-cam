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
test('event starts remain physical-time seeded jitter rather than aligning or stretching to output ticks',()=>{
 const reference=events(24),starts=[...reference.keys()];assert(starts.length>25);
 for(let i=1;i<starts.length;i++){const gap=starts[i]!-starts[i-1]!;assert(gap>=4&&gap<=11,'physical gap '+gap);}
 for(const fps of [4,6,8,12]){const actual=events(fps);assert(actual.size>15);for(const [start,frames]of actual){assert(reference.has(start));assert(!frames.has(1),'default .7 curve never forces .85 state');}assert([...actual.keys()].some(start=>Math.abs(start*fps-Math.round(start*fps))>.05));}
 const low=events(4);assert(low.size<reference.size,'low FPS may miss a whole visible blink');assert([...low.values()].some(frames=>!frames.has(6)),'low FPS may miss the peak instead of forcing a closed frame');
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
