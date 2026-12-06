/** Narrow extraction of actual renderer functions, with in-memory bitmap/IPC/DOM seams.
 * No product main, native decoder quality, GPU, global keys, media, or neural inference. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transform} from 'esbuild';
const source=readFileSync(new URL('../../apps/desktop/renderer.ts',import.meta.url),'utf8');
const section=(start,end)=>{const a=source.indexOf(start),b=source.indexOf(end,a);assert(a>=0&&b>a);return source.slice(a,b);};
const loader=section('async function loadClipBitmaps(','function activeAvatarExpression(');
const checks=section('function activeAvatarExpression(','async function consumeAvatarChange(');
const consumer=section('async function consumeAvatarChange(','function draw():void{');
const disposer=section('function dispose():void{','/** Decode one active bank only;');
const compile=async code=>(await transform(code,{loader:'ts',format:'cjs',target:'es2022'})).code;
const loadCode=await compile(loader),handshakeCode=await compile(checks+consumer),disposeCode=await compile(disposer);
function header(width=2,height=2){const bytes=new Uint8Array(24),v=new DataView(bytes.buffer);v.setUint32(16,width);v.setUint32(20,height);return bytes;}
function bitmapHarness(decode){
 return new Function('decode',`let avatarResourceGeneration=1;const blob=x=>x,hasReliableBodyLean=()=>false,createImageBitmap=decode;${loadCode};return {load:document=>loadClipBitmaps(document,false,avatarResourceGeneration),bump:()=>avatarResourceGeneration++};`)(decode);
}
const document=(level=0,name='new')=>({kind:'clips',name,motionBundle:{manifest:{preparation:level?{expression_profile:{level}}:{}},atlases:{idle:{png:header(),width:2,height:2}}}});
function state(level=1){return {motionEpoch:10,aim:{seq:7,atSeconds:11,held:true},body:{seq:9,atSeconds:11.2,held:true},speakingSince:12,lastAction:null,expressionFamily:{activeLevel:level}};}
function handshakeHarness(){
 const records={acks:[],mounts:[],player:[],frames:0,disposes:0,canvas:'old',accepted:[]};let gate=null,ackGate=null,fail=false;
 const env={records,mountGate:()=>gate,mountFailure:()=>fail,ackGate:()=>ackGate};
 const body=`let avatarSwapping=false,avatarChangeRevision=-1,avatarPreparedRevision=-1,avatarResourceGeneration=0,paused=false,timer=undefined,currentDocument=${JSON.stringify(document(0,'old'))},clipEpoch=0,latestAim=null,latestBody=null;const stage={width:1280,height:720},frameRate=6,location={search:'?output'},setTimeout=()=>{};
 const hasExpressionProfile=(b,level)=>b.manifest.preparation.expression_profile?.level===level,message=e=>e.message||String(e),clearInterval=()=>{};
 const clipPlayer={hasSpeaking:true,reset:t=>env.records.player.push(['reset',t]),setExpression:n=>env.records.player.push(['expression',n]),applyAim:v=>env.records.player.push(['aim',v.seq]),trigger:(a,t)=>env.records.player.push([a,t])};
 const acceptControllerView=v=>env.records.accepted.push(v),updatePreviewLabel=()=>{},schedule=()=>{if(avatarSwapping)throw Error('draw before commit');env.records.frames++;env.records.canvas=currentDocument.name;},dispose=()=>{avatarResourceGeneration++;env.records.disposes++;};
 const refreshPreview=()=>schedule();const window={belka:{acknowledgeAvatarChange:async value=>{env.records.acks.push(value);if(value.ok&&env.ackGate())await env.ackGate();}}};
 const mount=async (doc,w,h,fps,since,options)=>{dispose();const generation=avatarResourceGeneration;env.records.mounts.push({doc,w,h,fps,since,options});const pending=env.mountGate();if(pending)await pending;if(generation!==avatarResourceGeneration)throw Error('stale load');if(env.mountFailure())throw Error('controlled decoder failure');currentDocument=doc;};
 ${handshakeCode}
 return {consume:consumeAvatarChange,snapshot:()=>({avatarSwapping,avatarChangeRevision,avatarPreparedRevision,paused,clipEpoch,latestAim,latestBody}),records:env.records};`;
 const h=new Function('env',body)(env);return {...h,hold:promise=>gate=promise,fail:enabled=>fail=enabled,delayAck:promise=>ackGate=promise};
}

test('bitmap loader rejects malformed dimensions or decode-budget excess before allocating',async()=>{
 let calls=0;const h=bitmapHarness(async()=>{calls++;return {width:2,height:2,close(){}};});const bad=document();bad.motionBundle.atlases.idle.png=header(3,2);await assert.rejects(h.load(bad),/尺寸/);assert.equal(calls,0);const huge=document();Object.assign(huge.motionBundle.atlases.idle,{width:6000,height:6000,png:header(6000,6000)});await assert.rejects(h.load(huge),/容量/);assert.equal(calls,0);
});
test('a stale asynchronous bitmap is closed, and a failed later bitmap closes all partially decoded resources',async()=>{
 let release,closed=0;const h=bitmapHarness(()=>new Promise(resolve=>release=()=>resolve({width:2,height:2,close(){closed++;}})));const pending=h.load(document());h.bump();release();await assert.rejects(pending,/取代/);assert.equal(closed,1);
 let count=0;const partial=bitmapHarness(async()=>{if(++count===2)throw Error('controlled second decode');return {width:2,height:2,close(){closed++;}};});const d=document();d.motionBundle.atlases.nod={png:header(),width:2,height:2};await assert.rejects(partial.load(d),/second decode/);assert.equal(closed,2);
});
test('actual dispose closes each unique bitmap once and destroys GPU before another bank loads',()=>{
 const r={closed:0,gpu:0},bitmap={close(){r.closed++;}},other={close(){r.closed++;}};
 const prefix=`let avatarResourceGeneration=0,nativeSceneSize,bodyGpu={destroy(){r.gpu++;}},bodyPixels,bodyFailureReported,signalHasFrame,signalFx,timer,engine,motion,clipPlayer,clipImages={idle:bitmap,alias:bitmap,bg:other},legacyCcd,nativeNeutral=bitmap,nativeBackground=other,nativeForeground,nativeCcd,nativePixels,nativeRaw,nativeFrameKey,releaseUrls,sourceImage,maskImage,closedPatch;const clearInterval=()=>{};`;
 const run=new Function('r','bitmap','other',prefix+disposeCode+';return dispose;')(r,bitmap,other);run();run();assert.deepEqual(r,{closed:2,gpu:1});
});
test('prepare ACK freezes old pixels until matching commit and restores full shared clock/control state',async()=>{
 const h=handshakeHarness(),controller=state(1),doc=document(1);await h.consume({revision:1,phase:'prepare',document:doc,controller});assert.deepEqual(h.records.acks,[{revision:1,ok:true}]);assert.equal(h.records.frames,0);assert.equal(h.records.canvas,'old');assert.equal(h.snapshot().avatarSwapping,true);assert.equal(h.records.mounts[0].options.deferPresentation,true);
 await h.consume({revision:1,phase:'commit',controller});assert.equal(h.records.frames,1);assert.equal(h.records.canvas,'new');assert.equal(h.snapshot().avatarSwapping,false);assert.equal(h.snapshot().clipEpoch,10);assert.equal(h.snapshot().latestAim.seq,7);assert.equal(h.snapshot().latestBody.seq,9);assert(h.records.player.some(v=>v[0]==='expression'&&v[1]===1));assert(h.records.player.some(v=>v[0]==='talk'&&v[1]===12));
 await h.consume({revision:0,phase:'commit',controller});assert.equal(h.records.frames,1);
});
test('failed target remains frozen and rollback requires its own ACK plus same-revision commit',async()=>{
 const h=handshakeHarness();h.fail(true);await h.consume({revision:1,phase:'prepare',document:document(1),controller:state(1)});assert.equal(h.records.acks[0].ok,false);assert.equal(h.records.frames,0);assert.equal(h.records.canvas,'old');h.fail(false);await h.consume({revision:2,phase:'rollback',document:document(0,'restored'),controller:state(0)});assert.deepEqual(h.records.acks[1],{revision:2,ok:true});assert.equal(h.records.frames,0);await h.consume({revision:1,phase:'commit',controller:state(1)});assert.equal(h.records.frames,0);await h.consume({revision:2,phase:'commit',controller:state(0)});assert.equal(h.records.canvas,'restored');assert.equal(h.records.frames,1);
});
test('obsolete pending loads cannot ACK or dispose the newer rollback bank',async()=>{
 let release;const gate=new Promise(resolve=>release=resolve),h=handshakeHarness();h.hold(gate);const pending=h.consume({revision:1,phase:'prepare',document:document(1),controller:state(1)});h.hold(null);await h.consume({revision:2,phase:'rollback',document:document(0,'restored'),controller:state(0)});await h.consume({revision:2,phase:'commit',controller:state(0)});const disposes=h.records.disposes;release();await pending;assert.deepEqual(h.records.acks,[{revision:2,ok:true}]);assert.equal(h.records.disposes,disposes);assert.equal(h.records.canvas,'restored');
});
test('wrong active expression is rejected before mount, without painting an original-photo fallback',async()=>{
 const h=handshakeHarness();await h.consume({revision:1,phase:'prepare',document:document(1),controller:state(3)});assert.equal(h.records.mounts.length,0);assert.equal(h.records.acks[0].ok,false);assert.equal(h.records.frames,0);assert.equal(h.records.canvas,'old');assert(source.includes('function draw():void{\n if(avatarSwapping)return;'));
});

test('a late ACK rejection after commit cannot dispose the successfully committed bank',async()=>{
 let reject;const gate=new Promise((resolve,no)=>reject=no),h=handshakeHarness();h.delayAck(gate);const pending=h.consume({revision:1,phase:'prepare',document:document(1),controller:state(1)});await Promise.resolve();await Promise.resolve();assert.equal(h.snapshot().avatarPreparedRevision,1);await h.consume({revision:1,phase:'commit',controller:state(1)});const disposes=h.records.disposes;reject(Error('controlled late IPC rejection'));await pending;assert.equal(h.records.disposes,disposes);assert.equal(h.snapshot().avatarSwapping,false);assert.equal(h.records.canvas,'new');
});

// Source operations must stay locked through asynchronous bank replacement.
const buttonsCode=await compile(section('function setButtons():void{','function updateDiagnostics('));
test('bank handoff locks source mutations, restores controls, and leaves output Stop available',()=>{
 const controls=new Map(),element=id=>{if(!controls.has(id))controls.set(id,{disabled:false,hidden:false,textContent:'',classList:{toggle(){}}});return controls.get(id);};
 const body=`let preparing=false,avatarSwapping=true,sceneComplete=true,currentDocument={kind:'clips',motionBundle:{},scene:{modelSpace:'full-scene-v1'}},repairBusy=false,editingFraming=false,foregroundUpgradeOperation,componentsReady=true,componentsInstalling=false,componentsReleasing=false,accelerationChanging=false,setupCanManage=true,setupCanInstall=true,macGuideState,outputState='stopped',progressArea='',pendingMotion=true,accelerationInfo={},componentPlan={},preparationFinalizing=false,macPlatform=false,bodyFailureReported=false,expressionFamily,hasSource=true,aiInstructionsReady=true,activeSourceHash='source',sceneWorkflow,existingSceneSourceId,bodyWorkflowSaved,currentSource={};
 const document={querySelectorAll:()=>[]},hasCurrentNeutralAnalysis=()=>true,needsForegroundTextureUpgrade=()=>false,hasLookControl=()=>true,hasReliableBodyLean=()=>true,hasCameraGaze=()=>true,hasCurrentSpeaking=()=>true,endProgress=()=>{},renderExpressionControls=()=>{},updateSpeakingControls=()=>{},componentReleaseButtons=()=>{},updateSceneSteps=()=>{};
 ${buttonsCode};return {run:(swap,state)=>{avatarSwapping=swap;outputState=state;setButtons();}};`;
 const h=new Function('element',body)(element);h.run(true,'stopped');for(const id of ['select-photo','import-motion','export-motion','output','adjust-framing','acceleration-mode'])assert.equal(element(id).disabled,true,id);assert.equal(element('cancel-preparation').hidden,true);h.run(true,'sending');assert.equal(element('output').disabled,false);h.run(false,'stopped');assert.equal(element('select-photo').disabled,false);assert.equal(element('import-motion').disabled,false);assert.equal(element('output').disabled,false);
});
