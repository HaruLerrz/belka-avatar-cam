import assert from 'node:assert/strict';
import test from 'node:test';
import childProcess from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {lstatSync,mkdtempSync,mkdirSync,writeFileSync,readFileSync,readdirSync,rmdirSync,unlinkSync,symlinkSync,renameSync,realpathSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {configureDesktopStorage,assertLocalWindowsExecutable,storageFolderFor,PortableStorageError,type StorageApp,type StoragePathName,type StorageOptions} from '../../../apps/desktop/portable-storage.js';
const marker={schemaVersion:1,kind:'belka-portable',dataDirectory:'data'};
function fixture(){const root=mkdtempSync(path.join(tmpdir(),'belka-portable-test-')),appFolder=path.join(root,'app');mkdirSync(appFolder);const exePath=path.join(appFolder,'Belka Avatar Cam.exe');writeFileSync(exePath,'not an executable; never run');return{root,appFolder,exePath};}
function cleanup(root:string):void{
 const resolved=realpathSync(root),relative=path.relative(realpathSync(tmpdir()),resolved);assert(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative)&&path.basename(resolved).startsWith('belka-portable-test-'));
 function remove(value:string):void{const info=lstatSync(value);if(info.isDirectory()&&!info.isSymbolicLink()){for(const name of readdirSync(value))remove(path.join(value,name));rmdirSync(value);}else unlinkSync(value);}
 remove(resolved);
}
function appMock(){const calls:{name:StoragePathName;value:string}[]=[],state={defaultReads:0};const app:StorageApp={getPath:()=>{state.defaultReads++;return 'original-AppData-location';},setPath:(name,value)=>calls.push({name,value})};return{app,calls,state};}
function options(exePath:string,extra:Partial<StorageOptions>={}):StorageOptions{return{platform:'win32',packaged:true,exePath,inspectWindowsLocation:()=>({driveType:3,reparsePath:null}),...extra};}
function putMarker(appFolder:string,value:unknown=marker):void{writeFileSync(path.join(appFolder,'belka-portable.json'),JSON.stringify(value));}
const rejects=(code:string)=>(error:unknown)=>error instanceof PortableStorageError&&error.code===code&&error.message.includes('完整程式資料夾')&&error.message.includes('本機可寫入');

test('packaged portable marker routes every persistent Electron path beside this executable before defaults are read',t=>{
 const f=fixture();t.after(()=>cleanup(f.root));putMarker(f.appFolder);const m=appMock(),result=configureDesktopStorage(m.app,options(f.exePath));
 assert.deepEqual(result,{portable:true,appFolder:f.appFolder,dataPath:path.join(f.appFolder,'data')});assert.equal(m.state.defaultReads,0);
 assert.deepEqual(m.calls,[{name:'userData',value:result.dataPath},{name:'sessionData',value:path.join(result.dataPath,'session')},{name:'logs',value:path.join(result.dataPath,'logs')},{name:'crashDumps',value:path.join(result.dataPath,'crashDumps')}]);
 for(const{value}of m.calls){assert(lstatSync(value).isDirectory());assert(!readdirSync(value).some(name=>name.startsWith('.belka-write-check-')));}
});

test('no marker and developer startup retain the existing storage and do not probe or create portable data',t=>{
 const f=fixture();t.after(()=>cleanup(f.root));let probes=0;const probe=()=>{probes++;throw new Error('must not inspect normal storage');};
 for(const packaged of [true,false]){const m=appMock(),result=configureDesktopStorage(m.app,options(f.exePath,{packaged,inspectWindowsLocation:probe}));assert.equal(result.portable,false);assert.equal(result.dataPath,'original-AppData-location');assert.equal(m.state.defaultReads,1);assert.deepEqual(m.calls,[]);}
 putMarker(f.appFolder,{malformed:true});const m=appMock();assert.equal(configureDesktopStorage(m.app,options(f.exePath,{packaged:false,inspectWindowsLocation:probe})).portable,false);assert.equal(probes,0);assert.equal(existsSync(path.join(f.appFolder,'data')),false);
});

test('explicit test override wins over malformed packaged marker and isolates sessions, logs and crashes too',t=>{
 const f=fixture();t.after(()=>cleanup(f.root));putMarker(f.appFolder,{invalid:true});const m=appMock(),override=path.join(f.root,'test-profile');
 const result=configureDesktopStorage(m.app,options(f.exePath,{testUserData:override,inspectWindowsLocation:()=>{throw new Error('test override must not probe marker');}}));
 assert.deepEqual(result,{portable:false,dataPath:override,appFolder:f.appFolder});assert.equal(m.state.defaultReads,0);assert.equal(m.calls.length,4);assert(m.calls.every(item=>item.value===override||item.value.startsWith(override+path.sep)));assert(!existsSync(path.join(f.appFolder,'data')));
});

test('invalid, oversized and escaping portable markers fail visibly without falling back to AppData',t=>{
 const f=fixture();t.after(()=>cleanup(f.root));const invalid=[null,[],{}, {...marker,schemaVersion:2},{...marker,kind:'other'},{...marker,dataDirectory:'../outside'},{...marker,dataDirectory:'C:\\outside'},{...marker,extra:true}];
 for(const value of invalid){putMarker(f.appFolder,value);const m=appMock();assert.throws(()=>configureDesktopStorage(m.app,options(f.exePath)),rejects('invalid-marker'));assert.equal(m.state.defaultReads,0);assert.deepEqual(m.calls,[]);}
 for(const text of ['{', ' '.repeat(4097)]){writeFileSync(path.join(f.appFolder,'belka-portable.json'),text);const m=appMock();assert.throws(()=>configureDesktopStorage(m.app,options(f.exePath)),rejects('invalid-marker'));assert.equal(m.state.defaultReads,0);}
 assert.equal(existsSync(path.join(f.appFolder,'data')),false);
});

test('network, device and drive-relative executable paths are rejected before any network filesystem lookup',()=>{
 for(const exe of ['\\\\server\\share\\Belka.exe','\\\\?\\C:\\Belka.exe','\\\\.\\device\\Belka.exe','C:Belka.exe','relative/Belka.exe'])assert.throws(()=>assertLocalWindowsExecutable(exe),rejects('unsafe-location'));
 assert.doesNotThrow(()=>assertLocalWindowsExecutable('C:\\My App\\Belka.exe'));
 const m=appMock();assert.throws(()=>configureDesktopStorage(m.app,options('\\\\server\\share\\Belka.exe')),rejects('unsafe-location'));assert.equal(m.state.defaultReads,0);assert.deepEqual(m.calls,[]);
});

test('mapped network drive and native reparse metadata reject before creating data or applying Electron paths',t=>{
 const f=fixture();t.after(()=>cleanup(f.root));putMarker(f.appFolder);
 for(const inspection of [{driveType:4,reparsePath:null},{driveType:3,reparsePath:f.appFolder}]){const m=appMock();assert.throws(()=>configureDesktopStorage(m.app,options(f.exePath,{inspectWindowsLocation:()=>inspection})),rejects('unsafe-location'));assert.equal(m.state.defaultReads,0);assert.deepEqual(m.calls,[]);}
 assert.equal(existsSync(path.join(f.appFolder,'data')),false);
});

test('real data and fixed components junctions preserve the outside target and never follow it',t=>{
 const f=fixture();t.after(()=>cleanup(f.root));putMarker(f.appFolder);const external=path.join(f.root,'outside');mkdirSync(external);writeFileSync(path.join(external,'keep.txt'),'unchanged');
 const data=path.join(f.appFolder,'data');symlinkSync(external,data,'junction');let m=appMock();assert.throws(()=>configureDesktopStorage(m.app,options(f.exePath)),rejects('unsafe-location'));assert.equal(readFileSync(path.join(external,'keep.txt'),'utf8'),'unchanged');assert.deepEqual(m.calls,[]);unlinkSync(data);
 mkdirSync(data);symlinkSync(external,path.join(data,'components'),'junction');m=appMock();assert.throws(()=>configureDesktopStorage(m.app,options(f.exePath)),rejects('unsafe-location'));assert.equal(readFileSync(path.join(external,'keep.txt'),'utf8'),'unchanged');assert.deepEqual(m.calls,[]);
});

test('an executable ancestor junction is refused even when its marker is valid',t=>{
 const f=fixture();t.after(()=>cleanup(f.root));putMarker(f.appFolder);const alias=path.join(f.root,'alias');symlinkSync(f.appFolder,alias,'junction');const m=appMock();assert.throws(()=>configureDesktopStorage(m.app,options(path.join(alias,'Belka Avatar Cam.exe'))),rejects('unsafe-location'));assert.deepEqual(m.calls,[]);assert(!existsSync(path.join(f.appFolder,'data')));
});

test('unwritable portable storage reports how to move the folder and never applies a partial fallback',t=>{
 const f=fixture();t.after(()=>cleanup(f.root));putMarker(f.appFolder);const m=appMock();assert.throws(()=>configureDesktopStorage(m.app,options(f.exePath,{checkWritable:()=>{throw Object.assign(new Error('fixture ACL denied'),{code:'EACCES'});}})),rejects('not-writable'));assert.equal(m.state.defaultReads,0);assert.deepEqual(m.calls,[]);
});

test('same folder reuses data; a moved folder follows its executable; a separate copy gets separate data',t=>{
 const f=fixture();t.after(()=>cleanup(f.root));putMarker(f.appFolder);const first=configureDesktopStorage(appMock().app,options(f.exePath));writeFileSync(path.join(first.dataPath,'keep.txt'),'personal local data');
 assert.equal(configureDesktopStorage(appMock().app,options(f.exePath)).dataPath,first.dataPath);
 const moved=path.join(f.root,'moved');assert(path.relative(f.root,moved)==='moved');renameSync(f.appFolder,moved);const next=configureDesktopStorage(appMock().app,options(path.join(moved,'Belka Avatar Cam.exe')));assert.equal(next.dataPath,path.join(moved,'data'));assert.equal(readFileSync(path.join(next.dataPath,'keep.txt'),'utf8'),'personal local data');
 const other=path.join(f.root,'other');mkdirSync(other);writeFileSync(path.join(other,'Belka Avatar Cam.exe'),'fixture');putMarker(other);const separate=configureDesktopStorage(appMock().app,options(path.join(other,'Belka Avatar Cam.exe')));assert.notEqual(separate.dataPath,next.dataPath);assert(!existsSync(path.join(separate.dataPath,'keep.txt')));
});

test('startup inspects only fixed roots and ancestors, without recursively enumerating installed models or cached jobs',t=>{
 const f=fixture();t.after(()=>cleanup(f.root));putMarker(f.appFolder);const nested=path.join(f.appFolder,'data','components','large-runtime','deep');mkdirSync(nested,{recursive:true});writeFileSync(path.join(nested,'do-not-enumerate.txt'),'fixture');let inspected:readonly string[]=[];
 configureDesktopStorage(appMock().app,options(f.exePath,{inspectWindowsLocation:(_drive,paths)=>{inspected=paths;return{driveType:3,reparsePath:null};}}));assert(inspected.includes(path.join(f.appFolder,'data','components')));assert(!inspected.some(value=>value.includes('large-runtime')));
});

test('open-folder accepts only the trusted app/data enum and never treats input as a filesystem path',()=>{
 const location={portable:true,dataPath:'C:\\Belka\\data',appFolder:'C:\\Belka'};assert.equal(storageFolderFor(location,'app'),location.appFolder);assert.equal(storageFolderFor(location,'data'),location.dataPath);
 for(const target of [undefined,null,'C:\\elsewhere','../data','APP','',{},['data']])assert.throws(()=>storageFolderFor(location,target));
});

test('a slow Windows drive inspection gets one bounded attempt and a timeout cannot create portable data', {skip:process.platform!=='win32'},t=>{
 const f=fixture();t.after(()=>cleanup(f.root));putMarker(f.appFolder);
 const m=appMock(),data=path.join(f.appFolder,'data');
 let calls=0,budget=0,fail=true;
 const inspect=(_file:string,_args:readonly string[],opts:{timeout:number;windowsHide:boolean;input:string})=>{
  calls++;budget=opts.timeout;
  assert.equal(opts.windowsHide,true);
  assert.ok(JSON.parse(opts.input).paths.includes(f.exePath));
  // A valid read in a fresh Windows guest took 5,947 ms. Model the deadline without a wall-clock sleep.
  if(fail||budget<5947)throw Object.assign(new Error('slow metadata query'),{code:'ETIMEDOUT'});
  return '{"driveType":3,"reparsePath":null}';
 };
 t.mock.method(childProcess,'execFileSync',inspect);
 syncBuiltinESMExports();
 try{
  const launch=()=>configureDesktopStorage(m.app,{platform:'win32',packaged:true,exePath:f.exePath});
  assert.throws(launch,rejects('unsafe-location'));
  assert.equal(calls,1);assert.equal(m.calls.length,0);assert.equal(m.state.defaultReads,0);assert(!existsSync(data));
  fail=false;
  assert.equal(launch().portable,true);
  assert.equal(calls,2);assert(budget>=5947&&budget<=15000);assert.equal(m.calls.length,4);
 }finally{t.mock.restoreAll();syncBuiltinESMExports();}
});

test('the real bounded Windows metadata query accepts the local fixture without opening any GUI', {skip:process.platform!=='win32'},t=>{
 const f=fixture();t.after(()=>cleanup(f.root));putMarker(f.appFolder);const m=appMock();const result=configureDesktopStorage(m.app,{platform:'win32',packaged:true,exePath:f.exePath});assert.equal(result.portable,true);assert.equal(m.calls.length,4);
});
