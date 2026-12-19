import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,realpathSync,lstatSync,readdirSync,rmdirSync,unlinkSync} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {parseMacCameraRoute,readMacCameraRoute} from '../../../apps/desktop/mac-camera-backend.js';
import {nativeFilesPresent,resolveNativeCamera} from '../../../apps/desktop/camera-backend.js';

const pkg={name:'belka-avatar-cam'};
function fixture(){return mkdtempSync(path.join(tmpdir(),'belka-mac-route-'));}
function clean(folder:string){const target=realpathSync(folder),base=realpathSync(tmpdir()),relative=path.relative(base,target);assert(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative)&&path.basename(target).startsWith('belka-mac-route-'));function remove(file:string){const item=lstatSync(file);if(item.isDirectory()&&!item.isSymbolicLink()){for(const name of readdirSync(file))remove(path.join(file,name));rmdirSync(file);}else unlinkSync(file);}remove(target);}

test('native package selects native CMIO and missing native files do not switch it to OBS',t=>{
 const root=fixture();t.after(()=>clean(root));writeFileSync(path.join(root,'package.json'),JSON.stringify({...pkg,belkaMacCameraBackend:'native-cmio'}));
 // A leftover OBS helper cannot change the route selected by the app manifest.
 mkdirSync(path.join(root,'resources','virtualcam'),{recursive:true});writeFileSync(path.join(root,'resources','virtualcam','virtualcam_helper.py'),'not executed');
 assert.deepEqual(readMacCameraRoute(root,true),{backend:'native-cmio'});
 const command=resolveNativeCamera({platform:'darwin',arch:'arm64',packaged:true,root,resourcesPath:path.join(root,'resources')});
 assert.equal(command?.backend,'native-cmio');assert.equal(nativeFilesPresent(command),false);
});

test('OBS candidate remains an explicit supported package route',()=>{
 assert.deepEqual(parseMacCameraRoute({...pkg,belkaMacCameraBackend:'obs-cmioextension'},true),{backend:'obs-cmioextension'});
});

test('development defaults to native and accepts only a tracked explicit prototype choice',()=>{
 assert.deepEqual(parseMacCameraRoute(pkg,false),{backend:'native-cmio'});
 assert.deepEqual(parseMacCameraRoute({...pkg,belkaMacCameraBackend:'obs-cmioextension'},false),{backend:'obs-cmioextension'});
 assert.equal(parseMacCameraRoute({...pkg,belkaMacCameraBackend:'obs'},false).backend,null);
});

test('missing unknown foreign or malformed packaged identity fails closed',()=>{
 for(const value of [null,[],{},pkg,{name:'foreign',belkaMacCameraBackend:'native-cmio'},...['obs','native-mf','',null,true,{}].map(belkaMacCameraBackend=>({...pkg,belkaMacCameraBackend}))]){
  const route=parseMacCameraRoute(value,true);assert.equal(route.backend,null);assert.match(route.error??'',/重新取得.*完整版本/);
 }
});

test('corrupt app manifest returns a recoverable setup error and preserves unrelated saved data',t=>{
 const root=fixture();t.after(()=>clean(root));writeFileSync(path.join(root,'package.json'),'{invalid');writeFileSync(path.join(root,'saved-fixture.txt'),'preserve');
 const route=readMacCameraRoute(root,true);assert.equal(route.backend,null);assert.match(route.error??'',/人物與設定保留/);assert.equal(readFileSync(path.join(root,'saved-fixture.txt'),'utf8'),'preserve');
});

test('absent directory and oversized manifests cannot select a camera route',t=>{
 const root=fixture();t.after(()=>clean(root));assert.equal(readMacCameraRoute(root,true).backend,null);
 mkdirSync(path.join(root,'package.json'));assert.equal(readMacCameraRoute(root,true).backend,null);rmdirSync(path.join(root,'package.json'));
 writeFileSync(path.join(root,'package.json'),' '.repeat(16385));assert.equal(readMacCameraRoute(root,true).backend,null);
});
