import test from 'node:test';
import assert from 'node:assert/strict';
import {frameRect,DEFAULT_FRAME_VIEW} from '../src/frame-view.js';
import {sceneOutputRect,sceneContentRect} from '../src/scene-view.js';
import {dragFrame,checkedView,mirroredFrame,zoomFrame,stepFrame,replaceFrame,newerFrame,sampleFrame,SHOT_SECONDS,type FrameMotion} from '../src/live-framing.js';

const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
const standard={width:1280,height:720};
const original=DEFAULT_FRAME_VIEW;
const start:FrameMotion={generation:1,revision:0,from:original,to:original,startedAt:0,duration:0};
for(const [width,height,horizontal,vertical] of [
 [1280,720,false,false], [960,720,false,true], [1680,720,true,false],
 [1123,843,false,true],[641,959,false,true],[2239,889,true,false]
] as const){
 test(`mirror, axis limits, content and held grab point at ${width}x${height}`,()=>{
  const size={width,height}, axes=mirroredFrame(size,original),content=sceneContentRect(width,height);
  assert.equal(axes.horizontal,horizontal);
  assert.equal(axes.vertical,vertical);
  const anchor=zoomFrame(size,original,1);
  for(const x of [-5,-.1,0,.1,5])for(const y of [-4,-.08,0,.08,4]){
   const view=dragFrame(size,anchor,x,y),raw=frameRect(width,height,view);
   const box=mirroredFrame(size,view),crop=sceneOutputRect(width,height,view);
   near(raw.width/raw.height,16/9);
   near(box.left,1-(crop.x-content.x+crop.width)/content.width);
   near(box.top,(crop.y-content.y)/content.height);
   if(Math.abs(x)<1)near(box.left,mirroredFrame(size,anchor).left+x);
   if(Math.abs(y)<1)near(box.top,mirroredFrame(size,anchor).top+y);
   assert(crop.x>=content.x-1e-8&&crop.y>=content.y-1e-8);
   assert(crop.x+crop.width<=content.x+content.width+1e-8);
   assert(crop.y+crop.height<=content.y+content.height+1e-8);
  }
 });
}
test('the map, step keys and output use the same reflected directions and limits',()=>{
 const view=zoomFrame(standard,original,1);
 assert.equal(zoomFrame(standard,view,9).zoom,3);
 assert.deepEqual(zoomFrame(standard,view,-9),original);
 const right=stepFrame(standard,view,'right');
 assert(right.cx<view.cx);
 near(view.cx-stepFrame(standard,view,'right',true).cx,4*(view.cx-right.cx));
 assert(stepFrame(standard,view,'down').cy>view.cy);
 assert.deepEqual(dragFrame(standard,view,0,0),view);
 for(const bad of [null,[],{}, {...view,extra:1},{...view,zoom:0},{...view,cx:NaN},{...view,cy:Infinity},{...view,cx:-1}])assert.throws(()=>checkedView(standard,bad));
});
test('one monotonic timeline at 4/6/8 fps, direct takeover and supersession without a queue',()=>{
 const end=dragFrame(standard,zoomFrame(standard,original,2),1,1);
 const move=replaceFrame(start,end,7,true);
 for(const fps of [4,6,8]){
  const positions=Array.from({length:fps+1},(_,i)=>sampleFrame(move,7+i/fps));
  assert.deepEqual(positions[0],original);
  assert.deepEqual(positions.find(v=>v.zoom===3),end);
  assert(positions[1]!.zoom>1&&positions[1]!.zoom<3);
  assert.deepEqual(positions[Math.ceil(fps*SHOT_SECONDS)],end);
 }
 for(let i=0;i<100;i++){
  const t=7+SHOT_SECONDS*i/100,at=sampleFrame(move,t),box=mirroredFrame(standard,at);
  near(box.left+box.width,1);near(box.top+box.height,1);
  const stop=replaceFrame(move,at,t,false);
  assert.deepEqual(sampleFrame(stop,500),at);
  const reset=replaceFrame(move,original,t,true);
  assert.deepEqual(sampleFrame(reset,t),at);
  assert.deepEqual(sampleFrame(reset,t+SHOT_SECONDS),original);
  assert(newerFrame(reset,move)&&!newerFrame(move,reset));
  assert(!newerFrame(reset,{...move,generation:2}));
 }
});
