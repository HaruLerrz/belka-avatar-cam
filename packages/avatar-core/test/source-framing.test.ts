import assert from 'node:assert/strict';
import test from 'node:test';
import {assessSourceFraming} from '../src/source-framing.js';
function face(x:number,y:number,w:number,h:number){const points=Array.from({length:478},()=>({x:x+w/2,y:y+h/2}));points[10]={x:x+w/2,y};points[152]={x:x+w/2,y:y+h};points[234]={x,y:y+h/2};points[454]={x:x+w,y:y+h/2};return points;}
const close=(a:number,b:number)=>assert(Math.abs(a-b)<1e-10,a+' differs from '+b);
test('a wider ordinary view keeps its off-center subject and full 16:9 scene',()=>{const p=face(.12,.41,.15,.30),r=assessSourceFraming({width:1280,height:720,landmarks:p});assert.equal(r.requiresRepair,false);assert.deepEqual(r.metrics.viewport,{x:0,y:0,width:1280,height:720});close(r.metrics.outputFaceHeightRatio,.30);close(r.metrics.face.x,153.6);assert.equal(p[234]!.x,.12);});
test('portrait face fill is measured after the real 16:9 output crop, exposing the hidden zoom',()=>{const r=assessSourceFraming({width:640,height:960,landmarks:face(.38,.35,.24,.30)});assert.equal(r.requiresRepair,true);assert.deepEqual(r.reasons,['too-close']);close(r.metrics.sourceFaceHeightRatio,.30);close(r.metrics.outputFaceHeightRatio,.80);close(r.metrics.viewport.width,640);close(r.metrics.viewport.height,360);close(r.metrics.viewport.y,287.04);});
test('square and portrait sources are accepted when their projected camera distance is already reasonable',()=>{for(const input of [{width:1000,height:1000,landmarks:face(.4,.664,.2,.2)},{width:640,height:960,landmarks:face(.43,.775,.14,.135)}]){const r=assessSourceFraming(input);assert.equal(r.requiresRepair,false);assert(r.metrics.outputFaceHeightRatio<.4);}});
test('internal policy can match a chosen reference without changing source coordinates',()=>{const landmarks=face(.4,.64,.2,.28),before=JSON.stringify(landmarks);assert.equal(assessSourceFraming({width:1000,height:1000,landmarks}).requiresRepair,false);assert.equal(assessSourceFraming({width:1000,height:1000,landmarks,policy:{maxFaceHeightRatio:.4}}).requiresRepair,true);assert.equal(JSON.stringify(landmarks),before);});
test('an actually clipped face is reported separately from camera distance',()=>{const r=assessSourceFraming({width:1280,height:720,landmarks:face(-.01,.44,.15,.3)});assert.deepEqual(r.reasons,['cropped-face']);assert.equal(r.requiresRepair,true);});
test('damaged detector data and invalid dimensions are errors rather than an invented AI repair requirement',()=>{for(const input of [{width:0,height:720,landmarks:face(.4,.3,.2,.3)},{width:1280,height:720,landmarks:face(.4,.3,.2,.3).slice(0,467)},{width:1280,height:720,landmarks:face(NaN,.3,.2,.3)},{width:1280,height:720,landmarks:Array.from({length:478},()=>({x:.5,y:.5}))}])assert.throws(()=>assessSourceFraming(input),RangeError);});


test('a face lifted high like a professional portrait is routed for roomier lower placement',()=>{
 const high=assessSourceFraming({width:1280,height:720,landmarks:face(.4,.12,.2,.30)});
 assert.deepEqual(high.reasons,['face-too-high']);assert(high.faceCenter.y<.52);
 const lower=assessSourceFraming({width:1280,height:720,landmarks:face(.4,.43,.2,.30)});
 assert.equal(lower.requiresRepair,false);close(lower.faceCenter.y,.58);assert.deepEqual(lower.predictedViewport,{x:0,y:0,width:1280,height:720});
 const fixedSquare=assessSourceFraming({width:1024,height:1024,landmarks:face(.4,.69,.2,.16)});
 assert.equal(fixedSquare.requiresRepair,false);assert(fixedSquare.faceCenter.y>.56&&fixedSquare.faceCenter.y<.62);
});
