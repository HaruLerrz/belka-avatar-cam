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
 t.after(()=>rm(root,{recursive:true,force:true}));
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
 await next.edit(id,{action:'save',slot:1,name:'更新',view:zoom});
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
