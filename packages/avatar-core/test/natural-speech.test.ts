import {test} from 'node:test';import assert from 'node:assert/strict';
import {NaturalSpeech,SPEECH_PHRASE_ANCHORS,SPEECH_SCHEDULE_BLOCK_SECONDS,SPEECH_REFERENCE_MOTION_SECONDS} from '../src/natural-speech.js';
test('four authored phrase paths run forward, with exact anchors between phrases and no random frame hopping',()=>{const n=new NaturalSpeech({seed:13});let previous:ReturnType<NaturalSpeech['sample']>|undefined;const phrases=new Set<number>();for(let i=0;i<18000;i++){const s=n.sample(i/1000);phrases.add(s.phrase);assert(s.frameIndex>=s.phrase*12&&s.frameIndex<=s.phrase*12+12);if(previous&&s.phraseStartSeconds===previous.phraseStartSeconds)assert(s.frameIndex>=previous.frameIndex);else if(previous)assert.equal(previous.phase,'pause');if(s.phase==='pause')assert(SPEECH_PHRASE_ANCHORS.includes(s.frameIndex as any));previous=s;}assert.equal(phrases.size,4);});
test('normal4/6/8FPS sampling keeps frequent closed anchors and all four phrases without stretching motion',()=>{for(const fps of[4,6,8])for(let phase=0;phase<40;phase++){const n=new NaturalSpeech({seed:44}),seen=new Set<number>(),motion=new Set<number>();for(let i=0;i<fps*36;i++){const s=n.sample(phase/(40*fps)+i/fps);if(s.phase==='pause')seen.add(s.phraseStartSeconds);else motion.add(s.phrase);}assert.ok(seen.size>=24&&seen.size<=48,'Low FPS may miss a short pause but must retain frequent actual closed poses');assert.equal(motion.size,4);}});
test('same seed and content time agree across histories, FPS sampling and direct late seeks',()=>{const a=new NaturalSpeech({seed:19}),b=new NaturalSpeech({seed:19});for(let i=0;i<3000;i++){const t=i/8,s=a.sample(t);if(i%17===0)assert.deepEqual(s,b.sample(t));}for(const t of[3600,86400,365*86400,1e9])assert.deepEqual(a.sample(t),new NaturalSpeech({seed:19}).sample(t));});
test('phrase order, motion durations and pauses vary by block and seed, without an invariant single vowel period',()=>{function signature(seed:number,offset:number){const n=new NaturalSpeech({seed}),parts=new Map<number,unknown>();for(let i=0;i<1800;i++){const s=n.sample(offset+i/100);parts.set(s.phraseStartSeconds,[s.phrase,s.motionEndSeconds-s.phraseStartSeconds,s.phraseEndSeconds-s.motionEndSeconds]);}return [...parts.values()];}const a=signature(1,0);assert.notDeepEqual(a,signature(1,18));assert.notDeepEqual(a,signature(2,0));assert.equal(a.length,24);for(const p of a as number[][]){assert(p[1]!>=.46046-1e-9&&p[1]!<=.54054+1e-9);assert(p[2]!>=.18&&p[2]!<=.35);}assert.equal(SPEECH_SCHEDULE_BLOCK_SECONDS,18);});
test('invalid seed and time fail before frame selection',()=>{for(const seed of[-1,1.5,NaN,2**32])assert.throws(()=>new NaturalSpeech({seed}));for(const t of[-1,NaN,Infinity,Number.MAX_VALUE])assert.throws(()=>new NaturalSpeech().sample(t));});


test('actual phase durations stay near the half-second reference with bounded short pauses for varied seeds and blocks',()=>{
 assert.ok(Math.abs(SPEECH_REFERENCE_MOTION_SECONDS-.5005)<1e-12);
 for(const seed of[0,1,2,13,44,512,99999,0xffffffff])for(const block of[0,1,7,200]){
  const n=new NaturalSpeech({seed}),origin=block*18,counts=[0,0,0,0];let start=origin,motionTotal=0,pauseTotal=0,previous=-1;
  for(let i=0;i<24;i++){
   const s=n.sample(start+1e-7),motion=s.motionEndSeconds-s.phraseStartSeconds,pause=s.phraseEndSeconds-s.motionEndSeconds;
   assert.ok(Math.abs(s.phraseStartSeconds-start)<1e-7);assert.ok(motion>=.46046-1e-9&&motion<=.54054+1e-9);assert.ok(pause>=.18-1e-9&&pause<=.35+1e-9);assert.notEqual(s.phrase,previous);counts[s.phrase]=(counts[s.phrase]??0)+1;previous=s.phrase;
   const mid=n.sample((s.phraseStartSeconds+s.motionEndSeconds)/2);assert.equal(mid.phase,'motion');assert.ok(mid.frameIndex>s.phrase*12&&mid.frameIndex<s.phrase*12+12);
   const closed=n.sample((s.motionEndSeconds+s.phraseEndSeconds)/2);assert.equal(closed.phase,'pause');assert.equal(closed.frameIndex,(s.phrase+1)*12);
   motionTotal+=motion;pauseTotal+=pause;start=s.phraseEndSeconds;
  }
  assert.ok(Math.abs(start-origin-18)<1e-7);assert.deepEqual(counts,[6,6,6,6]);assert.ok(motionTotal/24<.55);assert.ok(Math.abs(motionTotal+pauseTotal-18)<1e-7);
 }
});
test('different4/6/8FPS histories and direct late joins select the same phrase and frame at shared seconds',()=>{
 for(const at of[.1,.5,.8,1.6,5.25,17.99,18.01,36.7,3600.5]){
  const expected=new NaturalSpeech({seed:71}).sample(at);
  for(const fps of[4,6,8]){const n=new NaturalSpeech({seed:71});for(let i=0;i<Math.min(at*fps,1000);i++)n.sample(i/fps);assert.deepEqual(n.sample(at),expected);}
 }
});
