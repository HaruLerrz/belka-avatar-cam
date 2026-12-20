import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,readdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {createLiveFraming} from '../../../apps/desktop/live-framing.js';
import {createPreferencesStore} from '../../../apps/desktop/preferences.js';
import {restoreShortcutMapping,type ClipAvatarDocument} from '../../../apps/desktop/shared.js';
import type {FrameMotion} from '../src/live-framing.js';
import {DEFAULT_FRAME_VIEW as base} from '../src/frame-view.js';

const person=(id='a', source='d', approved='b')=>({
 kind:'clips',scene:{id:id.repeat(64),approvedSceneId:approved.repeat(64),modelSpace:'full-scene-v1',view:{...base}},
 source:{source_sha256:source.repeat(64)}
} as ClipAvatarDocument);
const zoom={cx:.6,cy:.4,zoom:2};

async function fixture(t:import('node:test').TestContext){
 const root=await mkdtemp(path.join(tmpdir(),'belka-framing-'));
 t.after(()=>rm(root,{recursive:true,force:true,maxRetries:3,retryDelay:75}));
 let at=12,loads=0;
 const moves:FrameMotion[]=[];
 const open=()=>createLiveFraming({root,now:()=>at,send:m=>moves.push(m),thumbnail:async()=>{
   loads++;return {width:1600,height:900,image:Uint8Array.of(7,8)};
 }});
 return {root,open,moves,advance:(s:number)=>{at+=s;},loads:()=>loads};
}

test('the window can close and reconnect without storing live coordinates or reloading the image',async t=>{
 const f=await fixture(t), service=f.open(), a=person(), g=service.snapshot(a)!.generation;
 await Promise.all([service.details(g),service.details(g)]);
 for(let i=0;i<100;i++)service.command(g,{action:'set',view:{...zoom,cx:.5+i/1000}});
 assert.equal(f.loads(),1);
 assert.equal(f.moves.length,100);
 assert.deepEqual(await readdir(f.root),[]);
 assert.deepEqual(service.snapshot({...a,expressionFamilyId:'x'})!.to,f.moves.at(-1)!.to);
 assert.deepEqual(a.scene?.view,base);
 assert.deepEqual(f.open().snapshot(a)!.to,base);
 const edited=service.snapshot({...a,scene:{...a.scene!,view:zoom}})!;
 assert.notEqual(edited.generation,g);
 assert.deepEqual(edited.to,zoom);
});

test('three named positions survive restart, belong to these layers, approved scene and person, and stay separate from reset',async t=>{
 const f=await fixture(t), service=f.open(), a=person(), g=service.snapshot(a)!.generation;
 await service.details(g);
 for(let slot=0;slot<3;slot++)await service.edit(g,{action:'save',slot,name:'測試 '+slot,view:{...zoom,zoom:1.6+slot/2}});
 const next=f.open();
 let id=next.snapshot(a)!.generation;
 const data=await next.details(id);
 assert.equal(data.slots.length,3);
 assert.deepEqual(next.snapshot(a)!.to,base);
 for(let slot=0;slot<3;slot++){
  const value=next.command(id,{action:'recall',slot});
  assert.equal(value.to.zoom,1.6+slot/2);
  f.advance(1);
 }
 await next.edit(id,{action:'rename',slot:0,name:'新名稱'});
 assert.equal((await next.details(id)).slots[0]?.view.zoom,1.6);
 await next.edit(id,{action:'update',slot:1,name:'更新',view:zoom});
 assert.deepEqual((await next.details(id)).slots[1]?.view,zoom);
 await next.edit(id,{action:'clear',slot:2});
 assert.throws(()=>next.command(id,{action:'recall',slot:2}));
 assert.deepEqual(next.command(id,{action:'reset'}).to,base);
 for(const other of [person('c'),person('a','a'),person('a','d','e')]){
  const old=id;id=next.snapshot(other)!.generation;
  assert.deepEqual((await next.details(id)).slots,[null,null,null]);
  assert.throws(()=>next.command(old,{action:'set',view:zoom}));
  await assert.rejects(next.edit(old,{action:'clear',slot:0}));
 }
 id=next.snapshot(a)!.generation;
 assert.deepEqual((await next.details(id)).slots.map(s=>s?.name),['新名稱','更新',undefined]);
 assert.equal(next.snapshot(null),null);
 const legacy=person();delete legacy.scene!.modelSpace;
 assert.equal(next.snapshot(legacy),null);
 assert.throws(()=>next.command(id,{action:'reset'}));
});

test('malformed requests and unexpected slot files never replace valid or unknown bytes',async t=>{
 const f=await fixture(t), service=f.open(), a=person(), g=service.snapshot(a)!.generation;
 await service.details(g);
 for(const input of [null,{action:'set',view:{...zoom,zoom:4}},{action:'reset',path:'x'},{action:'recall',slot:4},{action:'recall',slot:'1'}])assert.throws(()=>service.command(g,input));
 for(const name of [' ','a'.repeat(25),'\u202ehello','hi\nx',{}])await assert.rejects(service.edit(g,{action:'save',slot:0,name,view:zoom}));
 await service.edit(g,{action:'save',slot:0,name:'A',view:zoom});
 const folder=path.join(f.root,'camera-shots'),[filename]=await readdir(folder);
 assert.match(filename!,/^[a-f0-9]{64}\.json$/);
 const file=path.join(folder,filename!);
 await writeFile(file,'{"unknown":true}');
 await assert.rejects(service.edit(g,{action:'clear',slot:0}));
 const fresh=f.open(), id=fresh.snapshot(a)!.generation;
 assert((await fresh.details(id)).warning);
 await assert.rejects(fresh.edit(id,{action:'save',slot:1,name:'B',view:zoom}));
 assert.deepEqual(fresh.command(id,{action:'set',view:zoom}).to,zoom);
 assert.equal(await readFile(file,'utf8'),'{"unknown":true}');
});

test('optional global shortcuts operate without the remote, with late load and stale context guards',async t=>{
 const f=await fixture(t), service=f.open(), a=person();
 const g=service.snapshot(a)!.generation;
 const pending=service.shortcut('right',()=>true);
 service.snapshot(person('f'));
 await assert.rejects(pending);
 assert.equal(f.moves.length,0);
 const id=service.snapshot(a)!.generation;
 assert.notEqual(g,id);
 await service.details(id);
 await service.edit(id,{action:'save',slot:0,name:'近景',view:zoom});
 const reopened=f.open();
 reopened.snapshot(a);
 await reopened.shortcut('right',()=>false);
 assert.equal(f.moves.length,0);
 for(const key of ['shot1','right','left','up','down','reset'] as const){
  await reopened.shortcut(key,()=>true);f.advance(1);
 }
 assert.deepEqual(f.moves[0]!.to,zoom);
 assert(f.moves[1]!.to.cx<zoom.cx);
 assert(f.moves[3]!.to.cy<zoom.cy);
 assert.deepEqual(f.moves.at(-1)!.to,base);
 assert.equal(f.loads(),3);
});

test('legacy preferences keep five actions, disabled means disabled, camera shortcuts are optional and checked for collisions',async t=>{
 const {root}=await fixture(t);
 const actions=restoreShortcutMapping(null);
 const initial=createPreferencesStore({root,platform:'win32'});
 await initial.update({globalEnabled:false,shortcuts:actions});
 const next=createPreferencesStore({root,platform:'win32'});
 assert.deepEqual((await next.get()).shortcuts,actions);
 assert.equal((await next.get()).framingKeys,undefined);
 for(const framingKeys of [{left:'Ctrl+Alt+0'},{reset:'Control+Alt+1'},{right:'Alt+T',up:'Option+T'},{bogus:'Ctrl+J'},{up:'Up'}]){
  await assert.rejects(next.update({framingKeys}));
 }
 const keys={left:'Control+Alt+Left',shot1:'Control+Shift+J',reset:'Alt+Z'};
 await next.update({framingKeys:keys,controller:{mode:'camera'}});
 const restored=await createPreferencesStore({root,platform:'win32'}).get();
 assert.equal(restored.controller.mode,'camera');
 assert.equal(restored.globalEnabled,false);
 assert.deepEqual(restored.framingKeys,keys);
 await assert.rejects(next.update({shortcuts:{...actions,nod:'Ctrl+Shift+J'}}));
 assert.deepEqual((await next.update({framingKeys:{}})).framingKeys,{});
});

test('reconnecting during an edit sees the same name and position as a fresh process',async t=>{
 const f=await fixture(t), service=f.open(), a=person(), g=service.snapshot(a)!.generation;
 await service.details(g);
 const value={name:'近景',view:zoom};
 // No I/O can finish between these two calls. Request a new session's copy
 // while the old one is still writing its first file.
 const saving=service.edit(g,{action:'save',slot:2,...value});
 const reopening=service.details(g);
 const [saved,shown]=await Promise.all([saving,reopening]);
 const next=f.open(), id=next.snapshot(a)!.generation;
 const disk=await next.details(id);
 assert.deepEqual(saved[2],value);
 assert.deepEqual(disk.slots[2],value);
 assert.deepEqual(shown.slots[2],disk.slots[2]);
 service.command(g,{action:'reset'});
 assert.deepEqual(service.command(g,{action:'recall',slot:2}).to,zoom);
 assert.deepEqual(next.command(id,{action:'recall',slot:2}).to,zoom);
});

test('a stale create cannot overwrite an occupied slot, and update cannot create one',async t=>{
 const f=await fixture(t), service=f.open(), g=service.snapshot(person())!.generation;
 await service.details(g);
 const value={name:'近景',view:zoom};
 await service.edit(g,{action:'save',slot:2,...value});
 const folder=path.join(f.root,'camera-shots');
 const file=path.join(folder,(await readdir(folder))[0]!);
 const bytes=await readFile(file);
 await assert.rejects(service.edit(g,{action:'save',slot:2,name:'過期空位',view:base}));
 await assert.rejects(service.edit(g,{action:'update',slot:0,...value}));
 assert.deepEqual(await readFile(file),bytes);
 assert.deepEqual((await service.details(g)).slots[2],value);
 await service.edit(g,{action:'update',slot:2,name:'遠景',view:base});
 const fresh=f.open();
 assert.deepEqual((await fresh.details(fresh.snapshot(person())!.generation)).slots[2],{name:'遠景',view:base});
});

async function coldStart(t:import('node:test').TestContext){
 const f=await fixture(t), initial=f.open(), a=person(), g=initial.snapshot(a)!.generation;
 await initial.details(g);
 const second={cx:.65,cy:.5,zoom:2.5};
 await initial.edit(g,{action:'save',slot:0,name:'近景',view:zoom});
 await initial.edit(g,{action:'save',slot:1,name:'右側',view:second});
 let ready!:()=>void;
 const barrier=new Promise<void>(resolve=>{ready=resolve;});
 let reads=0;
 const service=createLiveFraming({root:f.root,now:()=>12,send:m=>f.moves.push(m),thumbnail:async()=>{
   reads++;await barrier;return {width:1600,height:900,image:Uint8Array.of(7,8)};
 }});
 const id=service.snapshot(a)!.generation;
 return {service,ready,id,moves:f.moves,reads:()=>reads,second};
}

for(const target of ['shot2','reset','shot3'] as const){
 test('cold shortcut burst keeps the last usable target: shot1 then '+target,async t=>{
  const {service,ready,moves,reads,second}=await coldStart(t);
  const one=service.shortcut('shot1',()=>true);
  const two=service.shortcut(target,()=>true);
  assert.equal(reads(),1);
  assert.equal(moves.length,0);
  ready();
  await Promise.all([one,two]);
  assert.deepEqual(moves.map(m=>m.to),[target==='shot2'?second:target==='reset'?base:zoom]);
 });
}

test('a cold shortcut cannot supersede a newer manual command or a disabled binding',async t=>{
 const {service,ready,id,moves}=await coldStart(t);
 const opened=service.details(id);
 const one=service.shortcut('shot1',()=>true);
 const two=service.shortcut('shot2',()=>true);
 ready();
 await opened;
 const manual={cx:.4,cy:.5,zoom:2};
 service.command(id,{action:'set',view:manual});
 await Promise.all([one,two]);
 assert.deepEqual(moves.map(m=>m.to),[manual]);
 const off=await coldStart(t);
 let enabled=true;
 const late=off.service.shortcut('shot1',()=>enabled);
 enabled=false;off.ready();
 await late;
 assert.equal(off.moves.length,0);
});

test('the last still-enabled key wins on cold start and repeated targets do not queue',async t=>{
 const f=await coldStart(t);
 let enabled=true;
 const keys=[
  f.service.shortcut('shot1',()=>true), f.service.shortcut('shot2',()=>true),
  f.service.shortcut('shot1',()=>true), f.service.shortcut('reset',()=>enabled)
 ];
 enabled=false; f.ready();
 await Promise.all(keys);
 assert.deepEqual(f.moves.map(m=>m.to),[zoom]);
 assert.equal(f.reads(),1);
});

test('a failed write leaves the previous view available when the controller reconnects',async t=>{
 const f=await fixture(t), service=f.open(), g=service.snapshot(person())!.generation;
 await service.details(g);
 const value={name:'第一機位',view:zoom};
 await service.edit(g,{action:'save',slot:0,...value});
 const folder=path.join(f.root,'camera-shots');
 const file=path.join(folder,(await readdir(folder))[0]!);
 await writeFile(file,'{"changed":true}');
 const failure=assert.rejects(service.edit(g,{action:'rename',slot:0,name:'不應套用'}));
 const reconnect=service.details(g);
 await failure;
 assert.deepEqual((await reconnect).slots[0],value);
 assert.equal(await readFile(file,'utf8'),'{"changed":true}');
});

for(const key of ['shot1','reset'] as const){
 test(key+' revokes the current grab without publishing late moves or releases',async t=>{
  const f=await fixture(t), service=f.open(), doc=person(), g=service.snapshot(doc)!.generation;
  await service.details(g);
  const shot={cx:.65,cy:.5,zoom:2.5}, held={cx:.4,cy:.5,zoom:2}, late={...held,cx:.375};
  await service.edit(g,{action:'save',slot:0,name:'近景',view:shot});
  const pointer=(id:number,phase:string,view=held)=>service.command(g,{action:'set',view,grab:{id,phase}});
  pointer(1,'start');
  const target=await service.shortcut(key,()=>true);
  assert.deepEqual(target?.to,key==='reset'?base:shot);
  const count=f.moves.length;
  assert.equal(pointer(1,'move',late),target);
  assert.equal(pointer(1,'end',late),target);
  assert.equal(service.snapshot(doc),target);
  assert.equal(f.moves.length,count);
  const next=pointer(2,'start');
  assert.equal(pointer(1,'end',late),next);
  const released=pointer(2,'end',late);
  assert.deepEqual(released.to,late);
  assert.equal(pointer(2,'move'),released);
  assert.equal(pointer(2,'end'),released);
  assert.equal(f.moves.length,count+2);
 });
}

test('invalid grabs, disabled shortcuts and empty slots do not displace a live grab',async t=>{
 const f=await fixture(t), service=f.open(), g=service.snapshot(person())!.generation;
 await service.details(g);
 const pointer=(grab:unknown,view=zoom)=>service.command(g,{action:'set',view,grab});
 pointer({id:1,phase:'start'});
 for(const grab of [null,{},...[-1,0,1.5,Number.MAX_SAFE_INTEGER+1,'2'].map(id=>({id,phase:'start'})),
   {id:2,phase:'bad'},{id:2,phase:'start',extra:true}]){
  assert.throws(()=>pointer(grab));
 }
 assert.throws(()=>pointer({id:2,phase:'start'},{...zoom,zoom:NaN}));
 await assert.rejects(service.shortcut('shot3',()=>true));
 await service.shortcut('reset',()=>false);
 assert.equal(f.moves.length,1);
 const last={...zoom,cx:.45};
 assert.deepEqual(pointer({id:1,phase:'move'},last).to,last);
 assert.equal(f.moves.length,2);
});
