import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,mkdir,writeFile,rm,link} from 'node:fs/promises';
import os from 'node:os';import path from 'node:path';
import {createMotionDiagnostics} from '../../../apps/desktop/motion-diagnostics.js';
const context={operation:'prepare' as const,mode:'light' as const,stage:'rendering'};
async function fixture(){const root=await mkdtemp(path.join(os.tmpdir(),'belka-motion-diagnostic-test-'));return{root,logs:path.join(root,'logs'),cleanup:()=>rm(root,{recursive:true,force:true,maxRetries:3,retryDelay:100})};}
const failure=(details:any={})=>Object.assign(Error('本機動作備料失敗'),{name:'MotionPreparationError',code:'worker-failed',details:{stderr:'Traceback\nValueError: actual worker failure',stage:'look-control',workerCode:'ValueError',workerMessage:'actual worker failure',exitCode:1,...details}});
test('typed worker failure persists original bounded details and a direct human reason',async()=>{
 const f=await fixture();try{const e=failure(),result=await createMotionDiagnostics({root:f.logs}).capture(e,context);assert.equal(result?.saved,true);assert.match(result!.reason,/actual worker failure/);assert.equal(result!.stage,'look-control');const bytes=await readFile(path.join(f.logs,'last-motion-error.json')),receipt=JSON.parse(bytes.toString());assert.ok(bytes.length<=65536);assert.deepEqual(receipt.error.details,e.details);assert.deepEqual(receipt.context,context.operation?{operation:'prepare',mode:'light'}:{});assert.deepEqual((await readdir(f.logs)),['last-motion-error.json']);}finally{await f.cleanup();}
});
test('decoded budget code is explained as capacity, never a missing component',async()=>{
 const f=await fixture();try{const result=await createMotionDiagnostics({root:f.logs}).capture(failure({workerCode:'NativeDecodedBudgetError',workerMessage:'requiredBytes=103000000 availableBytes=100000000 limitBytes=100663296 clip=look-control'}),context);assert.match(result!.reason,/96 MiB/);assert.match(result!.reason,/讓 AI 重整鏡頭畫面/);assert.match(result!.reason,/第 1 階段.*原圖與元件保留/);assert.doesNotMatch(result!.reason,/未安裝|下載|缺少元件/);}finally{await f.cleanup();}
});
test('cancelled and AbortError failures produce neither receipt nor failed diagnostic',async()=>{
 const f=await fixture();try{const store=createMotionDiagnostics({root:f.logs});for(const e of [Object.assign(Error('cancel'),{code:'cancelled'}),Object.assign(Error('abort'),{name:'AbortError'})])assert.equal(await store.capture(e,context),null);assert.deepEqual(await readdir(f.root),[]);}finally{await f.cleanup();}
});
test('large, multilingual and media-like payloads remain bounded and do not leak pixel arrays',async()=>{
 const f=await fixture();try{const result=await createMotionDiagnostics({root:f.logs}).capture(failure({workerMessage:'failed at C:\\Users\\student\\photo.png',stderr:'pixels = [1,2,3,4]\nlandmarks478: [0.2,0.4]\n{"landmarks": [\n [9,8],\n [7,6]\n],"rgba":[4,3,2,1]}\ndata:image/png;base64,'+'a'.repeat(1000)+'\n'+'錯誤診斷'.repeat(30000)}),context);assert.equal(result?.saved,true);assert.doesNotMatch(result!.reason,/Users|student/);const bytes=await readFile(path.join(f.logs,'last-motion-error.json')),receipt=JSON.parse(bytes.toString());assert.ok(bytes.length<=65536);assert.ok(receipt.error.details.stderr.length<=32768);assert.doesNotMatch(bytes.toString(),/data:image|\[1,2,3,4\]|\[0.2,0.4\]|a{256}|\[9,8\]|\[7,6\]|\[4,3,2,1\]/);}finally{await f.cleanup();}
});
test('unknown or linked fixed log is preserved and diagnostics still reach caller',async()=>{
 for(const kind of ['unknown','linked','directory'] as const){const f=await fixture();try{await mkdir(f.logs);const target=path.join(f.logs,'last-motion-error.json');if(kind==='directory')await mkdir(target);else{await writeFile(target,kind==='linked'?JSON.stringify({schemaVersion:1,kind:'belka-motion-diagnostic'}):'private notes');if(kind==='linked')await link(target,path.join(f.root,'retain.json'));}const before=kind==='directory'?null:await readFile(target),result=await createMotionDiagnostics({root:f.logs}).capture(failure(),context);assert.equal(result?.saved,false);assert.match(result!.reason,/actual worker failure/);if(before)assert.deepEqual(await readFile(target),before);assert.deepEqual(await readdir(f.logs),['last-motion-error.json']);}finally{await f.cleanup();}}
});
test('serialized writes leave one valid receipt and storage failure never replaces worker cause',async()=>{
 const f=await fixture();try{const store=createMotionDiagnostics({root:f.logs}),results=await Promise.all([store.capture(failure({workerMessage:'first'}),context),store.capture(failure({workerMessage:'second'}),context)]);assert.ok(results.every(x=>x?.saved));assert.equal(JSON.parse(await readFile(path.join(f.logs,'last-motion-error.json'),'utf8')).id,results[1]!.id);const blocked=path.join(f.root,'blocked');await writeFile(blocked,'private');const result=await createMotionDiagnostics({root:blocked}).capture(failure(),context);assert.equal(result?.saved,false);assert.match(result!.reason,/actual worker failure/);assert.equal(await readFile(blocked,'utf8'),'private');}finally{await f.cleanup();}
});
