'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto'),{EventEmitter}=require('node:events');
const root=__dirname,entry=fs.readFileSync(path.join(root,'observer-entry.cjs'),'utf8').replace(/^\uFEFF/,''),renderer=fs.readFileSync(path.join(root,'observer-renderer.js'),'utf8').replace(/^\uFEFF/,'');
const results=[];
function mainCase(scenario) {
 const app=new EventEmitter(),wc=new EventEmitter(),records=[],timers=[],handlers=new Map();let quits=0,exits=0,time=0;
 app.isReady=()=>false;app.quit=()=>{quits++;};app.exit=()=>{exits++;};wc.getURL=()=> 'belka://app/';
 let visible=false;const window=Object.assign(new EventEmitter(),{webContents:wc,isVisible:()=>visible});
 const ipcMain={handle:(name,fn)=>handlers.set(name,fn)};const bytes=Buffer.from('controlled fake product, no execution'),mainPath=path.join(root,'mock-dist','main.cjs');
 const fakeProcess={uptime:()=>++time/1000,env:{BELKA_OBSERVER_MAIN:mainPath,BELKA_OBSERVER_MAIN_SHA256:crypto.createHash('sha256').update(bytes).digest('hex'),BELKA_BENCH_SCENARIO:scenario,BELKA_BENCH_EXIT:'1'},stdout:{write:line=>{assert(line.startsWith('BELKA_BENCH '));const row=JSON.parse(line.slice(12));for(const [key,value]of Object.entries(row))if(!['kind','event'].includes(key))assert.equal(typeof value,'number');records.push(row);}}};
 const customRequire=name=>{
  if(name==='electron')return{app,ipcMain};if(name==='node:fs')return{readFileSync:()=>bytes};if(name===mainPath){for(const channel of ['environment','clock','avatar:restore','photo:select','output:start','output:stop'])ipcMain.handle(channel,()=>null);app.emit('ready');app.emit('browser-window-created',{},window);return{};}return require(name);
 };
 vm.runInNewContext(entry,{require:customRequire,process:fakeProcess,URL,setTimeout:(fn,ms)=>{timers.push({fn,ms});return timers.length;}},{filename:'observer-entry.cjs'});
 assert(!records.some(x=>x.event==='first-window-visible'));window.emit('ready-to-show');assert(!records.some(x=>x.event==='first-window-visible'));visible=true;window.emit('show');assert(records.some(x=>x.event==='first-window-visible'));
 assert.equal(exits,0);assert(records.some(x=>x.event==='main-handlers-bound'&&x.count===6));
 const send=code=>wc.emit('console-message',{}, {message:'__BELKA_STARTUP_OBSERVER_V1__'+JSON.stringify([code,10])});
 send(4);
 if(scenario==='complete'){assert.equal(timers.length,0);send(6);assert.equal(timers.length,0);send(7);assert.equal(timers[0].ms,300);}
 else assert.equal(timers[0].ms,3300);
 assert.equal(quits,0);timers[0].fn();assert.equal(quits,1);assert(records.some(x=>x.event==='probe-complete')); send(7);assert.equal(timers.length,1);
 // Ignore all non-observer console messages, including arbitrary sensitive strings.
 const count=records.length;wc.emit('console-message',{}, {message:'PRIVATE INPUT SHOULD NEVER BE FORWARDED'});assert.equal(records.length,count);
 results.push({test:'main-'+scenario+'-exit-and-privacy',status:'pass',records:records.length});
}
async function rendererCase() {
 class Target {constructor(id=''){this.id=id;this.listeners=[];}addEventListener(...args){this.listeners.push(args);} }
 class Element extends Target {constructor(id){super(id);this.disabled=false;this.hidden=false;this.width=320;this.height=180;}getAttribute(){return null;}getBoundingClientRect(){return{width:320,height:40};}getClientRects(){return[{}];}}
 class Context {constructor(canvas){this.canvas=canvas;}drawImage(){return'original-draw';}putImageData(){return'original-put';}}
 const nodes=Object.fromEntries(['select-photo','output','pause-preview','preview','empty-state'].map(id=>[id,new Element(id)]));nodes.output.disabled=true;nodes['pause-preview'].disabled=true;nodes['empty-state'].hidden=true;
 const document=Object.assign(new Target(),{readyState:'complete',documentElement:{},getElementById:id=>nodes[id]}),window=Object.assign(new Target(),{belka:{clock:async()=>123}}),records=[],queued=[],timers=[];let mutationCallback,time=0,clicked=0;
 const originalDraw=Context.prototype.drawImage;
 const sandbox={location:{protocol:'belka:',hostname:'app',pathname:'/',search:''},URLSearchParams,window,document,EventTarget:Target,CanvasRenderingContext2D:Context,console:{log:s=>records.push(JSON.parse(s.slice('__BELKA_STARTUP_OBSERVER_V1__'.length)))},performance:{now:()=>++time},queueMicrotask:fn=>queued.push(fn),MutationObserver:class{constructor(cb){mutationCallback=cb;}observe(){}disconnect(){}},setTimeout:(fn,ms)=>{timers.push({fn,ms});return timers.length;},clearTimeout:()=>{},getComputedStyle:()=>({display:'block',visibility:'visible'})};
 vm.runInNewContext(renderer,sandbox,{filename:'observer-renderer.js'});
 const flush=async()=>{for(let i=0;i<12;i++){while(queued.length)queued.shift()();await Promise.resolve();}};
 nodes['select-photo'].addEventListener('click',()=>clicked++);nodes.output.addEventListener('click',()=>clicked++);await flush();
 assert(records.some(x=>x[0]===3));assert(records.some(x=>x[0]===4));assert.equal(clicked,0);
 const context=new Context(nodes.preview);assert.equal(context.drawImage({}), 'original-draw');await flush();assert(records.some(x=>x[0]===5));assert(!records.some(x=>x[0]===6));
 nodes['pause-preview'].disabled=false;nodes.output.disabled=false;mutationCallback();await flush();assert(!records.some(x=>x[0]===6));
 context.putImageData({});await flush();assert(records.some(x=>x[0]===6));assert(records.some(x=>x[0]===7));assert.equal(Context.prototype.drawImage,originalDraw);assert.equal(clicked,0);
 results.push({test:'renderer-real-binding-clock-and-post-ready-write',status:'pass',events:records.map(x=>x[0])});
}
function storageCase(){const tail=fs.readFileSync(path.join(root,'observer-baseline-tail.cjs'),'utf8');const records=[];const product="function __belkaBenchOriginalStorage(){records.push('body');return 42;} const value=configurePlatformStorage(); if(value!==42)throw Error('return changed'); async function restoreAvatar(){} async function ensureActiveFamily(){} async function initializeAcceleration(){}";vm.runInNewContext(product+'\n'+tail,{records,process:{uptime:()=>1,stdout:{write:line=>records.push(JSON.parse(line.slice(12)).event)}}});assert.deepEqual(records,['storage-check-start','body','storage-check-end']);results.push({test:'storage-hoisted-wrapper-preserves-sync-return',status:'pass'});}
(async()=>{storageCase();mainCase('empty');mainCase('complete');await rendererCase();const result={schemaVersion:1,status:'PASS_MOCK_ONLY',productExecuted:false,electronLoaded:false,browserOpened:false,cameraOpened:false,results};fs.writeFileSync(path.join(root,'observer-mock-check.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));})().catch(()=>{console.error('Observer mock failed; no product was executed');process.exitCode=1;});
