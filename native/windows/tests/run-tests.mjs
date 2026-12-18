import {spawn,execFileSync} from 'node:child_process';
import net from 'node:net';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
const bin=path.join(root,'artifacts/local/native-windows/bin');
const run=path.join(root,'artifacts/local/native-windows/tests',new Date().toISOString().replaceAll(':','-'));
await mkdir(run,{recursive:true});
const evidence={startedAt:new Date().toISOString(),kind:'native-prototype-unregistered',physicalCameraOpened:false,deviceRegistered:false,receiverVerified:false,checks:[],processes:[],binaries:{}};
for(const file of ['BelkaAvatarCamBroker.exe','BelkaAvatarCamSource.dll','BelkaAvatarCamSource.Test.dll','BelkaNativeSourceSmoke.exe']){
 const bytes=await readFile(path.join(bin,file));evidence.binaries[file]={bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
}
const live=new Set();
const delay=ms=>new Promise(r=>setTimeout(r,ms));
function packet(session,sequence,w,h,color=33){
 const bytes=Buffer.alloc(48+w*h*4);bytes.write('BVC1');bytes[4]=1;bytes[5]=1;bytes[6]=1;
 Buffer.from(session.replaceAll('-',''),'hex').copy(bytes,8);bytes.writeUInt32LE(sequence,24);bytes.writeUInt16LE(w,28);bytes.writeUInt16LE(h,30);bytes.writeUInt32LE(w*4,32);bytes.writeUInt32LE(w*h*4,36);bytes.writeBigUInt64LE(BigInt(sequence)*100000n,40);
 for(let i=48;i<bytes.length;i+=4){bytes[i]=color;bytes[i+1]=110;bytes[i+2]=210;bytes[i+3]=255;}return bytes;
}
function stop(session){const b=Buffer.alloc(48);b.write('BVC1');b[4]=1;b[5]=2;Buffer.from(session.replaceAll('-',''),'hex').copy(b,8);return b;}
function start(width=320,height=180,extra=[]){
 const session=randomUUID(),request=randomUUID();
 const child=spawn(path.join(bin,'BelkaAvatarCamBroker.exe'),['--session',session,'--request-id',request,'--width',String(width),'--height',String(height),'--fps','13','--buffer-ms','0','--first-frame-timeout-ms','5000','--report-interval-ms','100',...extra,'--simulate'],{cwd:root,windowsHide:true,stdio:['pipe','pipe','pipe']});
 const r={session,request,pid:child.pid,receipts:[],stderr:'',child,closed:false,code:null};let pending='';
 live.add(r);evidence.processes.push(r);
 child.stdout.setEncoding('utf8');child.stdout.on('data',chunk=>{pending+=chunk;let index;while((index=pending.indexOf('\n'))>=0){const line=pending.slice(0,index);pending=pending.slice(index+1);if(line.trim())try{r.receipts.push(JSON.parse(line));}catch{r.invalidStdout=(r.invalidStdout??'')+line;}}});
 child.stderr.setEncoding('utf8');child.stderr.on('data',s=>r.stderr+=s);
 child.stdin.on('error',()=>{});
 r.exit=new Promise((resolve,reject)=>{child.on('error',reject);child.on('close',code=>{r.code=code;r.closed=true;live.delete(r);resolve(code);});});
 return r;
}
async function until(r,predicate,timeout=5000){const end=Date.now()+timeout;while(Date.now()<end){const result=predicate(r);if(result)return result;if(r.closed)throw new Error('broker closed: '+r.stderr+' receipts '+JSON.stringify(r.receipts));await delay(10);}throw new Error('timeout: '+r.stderr+' receipts '+JSON.stringify(r.receipts));}
async function write(r,b){await new Promise((resolve,reject)=>r.child.stdin.write(b,e=>e?reject(e):resolve()));}
async function finish(r){if(!r.closed)r.child.stdin.end(stop(r.session));return await Promise.race([r.exit,delay(3000).then(()=>{throw new Error('broker stop exceeded 3000ms');})]);}
const selected = process.argv.includes('--pixel-only') ? new Set(['direct-DLL-pixels-formats-and-ack','identity-guard-production','actual-photographic-BGRA-preserved']) : null;
async function check(name,fn){if(selected&&!selected.has(name))return;try{const detail=await fn();evidence.checks.push({name,pass:true,...(detail??{})});process.stdout.write('PASS '+name+'\n');}catch(error){evidence.checks.push({name,pass:false,error:String(error),stack:error.stack});process.stdout.write('FAIL '+name+': '+error+'\n');}finally{for(const r of live){r.child.stdin.end();r.child.kill();await r.exit.catch(()=>{});}}}
function processEvidence(r){return {pid:r.pid,session:r.session,request:r.request,receipts:r.receipts,stderr:r.stderr,code:r.code,closed:r.closed};}
await check('readonly-probe',async()=>{const raw=execFileSync(path.join(bin,'BelkaAvatarCamBroker.exe'),['--probe'],{encoding:'utf8',windowsHide:true});const probe=JSON.parse(raw);assert.equal(probe.event,'probe');assert.equal(probe.evidence,'readonly');assert.equal(probe.protocolVersion,1);assert.equal(typeof probe.supported,'boolean');return {probe};});
await check('stop-before-first-frame',async()=>{const r=start();await until(r,r=>r.receipts.find(x=>x.event==='device_opened'));const opened=r.receipts.find(x=>x.event==='device_opened');assert.equal(opened.frameServerAccess?.processQueryLimited,true);assert.equal(opened.frameServerAccess?.tokenQuery,true);assert.equal(await finish(r),0);assert(!r.receipts.some(x=>x.event==='first_frame'));return {process:processEvidence(r)};});
for(const [name,mutate] of [
 ['wrong-magic',b=>{b[0]=0;}],
 ['wrong-session',b=>{b[8]^=1;}],
 ['wrong-stride',b=>{b.writeUInt32LE(320*4-4,32);}],
 ['wrong-payload-size',b=>{b.writeUInt32LE(0xffffffff,36);}],
 ['odd-dimensions',b=>{b.writeUInt16LE(319,28);}],
 ['nonopaque-pixels',b=>{b[51]=0;}],
 ['truncated-header',b=>b.subarray(0,17)],
 ['truncated-payload',b=>b.subarray(0,148)],
]){
 await check(name,async()=>{const r=start();await until(r,r=>r.receipts.find(x=>x.event==='device_opened'));let b=packet(r.session,0,320,180);b=mutate(b)??b;r.child.stdin.end(b);const code=await Promise.race([r.exit,delay(3000).then(()=>{throw new Error('negative input did not stop');})]);assert.equal(code,2);assert(r.receipts.some(x=>x.event==='error'&&x.code==='protocol_error'));assert(!r.receipts.some(x=>x.event==='first_frame'));return {process:processEvidence(r)};});
}
await check('latest-frame-pacing-buffer-bounds',async()=>{const r=start(320,180,['--buffer-ms','200']);await until(r,r=>r.receipts.find(x=>x.event==='device_opened'));for(let n=0;n<24;n++)await write(r,packet(r.session,n,320,180,n));await until(r,r=>r.receipts.find(x=>x.event==='frames'&&x.sentFrames>=8));const frames=r.receipts.filter(x=>x.event==='frames');const last=frames.at(-1);assert.equal(last.lastSequence,23);assert(last.queue.dropped>0);assert(last.queue.pending<=8);assert(last.queue.retainedBytes<=9*320*180*4);assert(last.actualFps>6&&last.actualFps<=14.5);assert.equal(await finish(r),0);return {process:processEvidence(r)};});
await check('single-pipe-owner-and-clean-restart',async()=>{const a=start();await until(a,r=>r.receipts.find(x=>x.event==='device_opened'));const b=start();assert.equal(await b.exit,2);assert(b.receipts.some(x=>x.event==='error'&&x.code==='pipe_unavailable'));await write(a,packet(a.session,0,320,180));await until(a,r=>r.receipts.find(x=>x.event==='first_frame'));assert.equal(await finish(a),0);const c=start();await until(c,r=>r.receipts.find(x=>x.event==='device_opened'));assert.equal(await finish(c),0);return {processes:[a,b,c].map(processEvidence)};});
await check('direct-DLL-pixels-formats-and-ack',async()=>{
 const r=start(320,180);await until(r,r=>r.receipts.find(x=>x.event==='device_opened'));const input=packet(r.session,0,320,180,33);await write(r,input);await until(r,r=>r.receipts.find(x=>x.event==='first_frame'));
 const outputs=[];
 for(const [w,h] of [[320,180],[640,360],[1280,720]])for(const format of ['RGB32','NV12']){
  const target=path.join(run,'pixels-'+w+'-'+format+'.raw');
  const raw=execFileSync(path.join(bin,'BelkaNativeSourceSmoke.exe'),[path.join(bin,'BelkaAvatarCamSource.Test.dll'),target,format,String(w),String(h),'4'],{encoding:'utf8',windowsHide:true,timeout:8000});
  const result=JSON.parse(raw);assert.equal(result.mediaTypeCount,6);const bytes=await readFile(target);
  if(format==='RGB32'){assert.equal(bytes.length,w*h*4);for(let i=0;i<bytes.length;i+=4){assert.equal(bytes[i],33);assert.equal(bytes[i+1],110);assert.equal(bytes[i+2],210);assert.equal(bytes[i+3],255);}}
  else {assert.equal(bytes.length,w*h*3/2);const y=((66*210+129*110+25*33+128)>>8)+16,u=((-38*210-74*110+112*33+128)>>8)+128,v=((112*210-94*110-18*33+128)>>8)+128;assert(bytes.subarray(0,w*h).every(b=>b===y));for(let i=w*h;i<bytes.length;i+=2){assert.equal(bytes[i],u);assert.equal(bytes[i+1],v);}}
  outputs.push({format,width:w,height:h,sha256:createHash('sha256').update(bytes).digest('hex'),result});
 }
 await until(r,r=>r.receipts.find(x=>x.event==='frames'&&x.deliveredToMediaSource>=12));
 assert.equal(await finish(r),0);
 return {outputs,process:processEvidence(r),meaning:'Real source state machine and pixels over simulated broker; no registered OS camera or meeting receiver receipt.'};
});
for(const policy of ['owner-mismatch','session-mismatch','production']){
 await check('identity-guard-'+policy,async()=>{
  const r=start(320,180);await until(r,r=>r.receipts.find(x=>x.event==='device_opened'));
  await write(r,packet(r.session,0,320,180,33));await until(r,r=>r.receipts.find(x=>x.event==='first_frame'));
  const target=path.join(run,'refusal-'+policy+'.raw');
  const dll=policy==='production'?'BelkaAvatarCamSource.dll':'BelkaAvatarCamSource.Test.dll';
  const result=JSON.parse(execFileSync(path.join(bin,'BelkaNativeSourceSmoke.exe'),[path.join(bin,dll),target,'RGB32','320','180','4',policy],{encoding:'utf8',windowsHide:true,timeout:8000}));
  const bytes=await readFile(target);
  for(let i=0;i<bytes.length;i+=4){assert.equal(bytes[i],0);assert.equal(bytes[i+1],0);assert.equal(bytes[i+2],0);assert.equal(bytes[i+3],255);}
  await until(r,r=>r.receipts.find(x=>x.event==='frames'&&x.sentFrames>=2));
  assert(r.receipts.filter(x=>x.event==='frames').every(x=>x.consumerDelivered===0));
  assert.equal(await finish(r),0);return {result,process:processEvidence(r),meaning:'Identity refusal yields only opaque black; no photograph delivered.'};
 });
}
await check('stop-with-partial-pipe-request',async()=>{
 const r=start();await until(r,r=>r.receipts.find(x=>x.event==='device_opened'));
 const client=net.createConnection('\\\\.\\pipe\\BelkaAvatarCam.Native.v1');
 client.on('error',()=>{});
 await new Promise((resolve,reject)=>{client.once('connect',resolve);client.once('error',reject);});
 client.write(Buffer.from('BVR'));
 const before=Date.now();assert.equal(await finish(r),0);const elapsed=Date.now()-before;client.destroy();
 assert(elapsed<2000);return {elapsedMs:elapsed,process:processEvidence(r)};
});
await check('offline-placeholder-and-shutdown',async()=>{const target=path.join(run,'offline.bgra');const result=JSON.parse(execFileSync(path.join(bin,'BelkaNativeSourceSmoke.exe'),[path.join(bin,'BelkaAvatarCamSource.Test.dll'),target,'RGB32','640','360','3'],{encoding:'utf8',windowsHide:true,timeout:8000}));const bytes=await readFile(target);for(let i=0;i<bytes.length;i+=4){assert.equal(bytes[i],0);assert.equal(bytes[i+1],0);assert.equal(bytes[i+2],0);assert.equal(bytes[i+3],255);}return {result};});
await check('actual-photographic-BGRA-preserved',async()=>{
 const photo=path.join(root,'artifacts/local/native-windows/photo-input.bgra');let bytes;try{bytes=await readFile(photo);}catch{return {skipped:true,reason:'Prepare optional photo-input.bgra from public NASA proof before this case.'};}
 assert.equal(bytes.length,640*360*4);const r=start(640,360);await until(r,r=>r.receipts.find(x=>x.event==='device_opened'));const input=packet(r.session,0,640,360);bytes.copy(input,48);await write(r,input);await until(r,r=>r.receipts.find(x=>x.event==='first_frame'));
 const target=path.join(run,'photo-received.bgra');const result=JSON.parse(execFileSync(path.join(bin,'BelkaNativeSourceSmoke.exe'),[path.join(bin,'BelkaAvatarCamSource.Test.dll'),target,'RGB32','640','360','5'],{encoding:'utf8',windowsHide:true,timeout:8000}));const received=await readFile(target);assert.deepEqual(received,bytes);assert.equal(await finish(r),0);return {result,sourceSha256:createHash('sha256').update(bytes).digest('hex'),receivedSha256:createHash('sha256').update(received).digest('hex'),process:processEvidence(r)};
});
evidence.processes=evidence.processes.map(processEvidence);
evidence.completedAt=new Date().toISOString();evidence.pass=evidence.checks.every(x=>x.pass);evidence.summary={passed:evidence.checks.filter(x=>x.pass).length,total:evidence.checks.length,liveProcesses:live.size};
await writeFile(path.join(run,'evidence.json'),JSON.stringify(evidence,null,2));
process.stdout.write(JSON.stringify({run,...evidence.summary,pass:evidence.pass})+'\n');
if(!evidence.pass)process.exitCode=1;
