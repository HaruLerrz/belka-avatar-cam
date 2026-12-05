/** Runs the production asset IPC handlers with only Electron dialog/image boundaries mocked. No GUI/upload/files exported. */
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),file=process.argv[2];if(!file||!path.isAbsolute(file))throw new Error('Explicit local public PNG fixture required');
const png=fs.readFileSync(file);assert(png.length<3*1024**2&&png.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])));
const size={width:png.readUInt32BE(16),height:png.readUInt32BE(20)};assert(size.width*size.height<=4e6);
const hash=b=>crypto.createHash('sha256').update(b).digest('hex'),metadata={source_id:'export-proof',source_sha256:hash(png),canonical:size};
let source={png:new Uint8Array(png),metadata,goal:'photo-repair'},selection={canceled:false,filePath:path.join(root,'artifacts/local/never-created-source.png')},dialogOptions,writes=[],duringDialog;
const handlers=new Map(),mainFrame={processId:123,routingId:456},webContents={mainFrame},window={isDestroyed:()=>false,webContents},event={sender:webContents,senderFrame:{...mainFrame,url:'belka://app/'}};
const electron={clipboard:{writeText:async()=>{throw new Error('No clipboard permission in fixture');}},ipcMain:{handle:(name,fn)=>handlers.set(name,fn),removeHandler:name=>handlers.delete(name)},dialog:{showSaveDialog:async(w,o)=>{assert.equal(w,window);dialogOptions=o;if(duringDialog)duringDialog();return selection;}},nativeImage:{createFromBuffer:bytes=>{assert(Buffer.from(bytes).equals(png),'Decoder receives only the exact opaque public fixture');return{isEmpty:()=>false,getSize:()=>size,toBitmap:()=>Buffer.alloc(size.width*size.height*4,255)};}}};
const code=require('esbuild').buildSync({entryPoints:[path.join(root,'apps/desktop/asset-workflow.ts')],bundle:true,platform:'node',format:'cjs',external:['electron'],write:false}).outputFiles[0].text,m={exports:{}};new Function('require','module','exports',code)(name=>name==='electron'?electron:require(name),m,m.exports);
const dispose=m.exports.registerAssetWorkflow({getWindow:()=>window,getSource:()=>source,writeExport:async(file,bytes)=>writes.push({file,bytes:Buffer.from(bytes)})});
const checks=[];function check(name,test){assert(test,name);checks.push({name,passed:true});}
(async()=>{
 const exported=await handlers.get('assets:export')(event);
 check('Photo preparation exports exact original canonical PNG bytes, without ZIP/JSON',writes.length===1&&writes[0].bytes.equals(png)&&exported==='never-created-source.png');
 check('Native save dialog defaults to a PNG with understandable title',dialogOptions.defaultPath==='source.png'&&dialogOptions.filters[0].extensions.join()==='png'&&dialogOptions.title.includes('參考照片'));
 writes=[];selection={canceled:true};check('Cancel writes no file and returns null',await handlers.get('assets:export')(event)===null&&writes.length===0);
 selection={canceled:false,filePath:path.join(root,'artifacts/local/never-created-source.png')};duringDialog=()=>{source=null;};await assert.rejects(()=>handlers.get('assets:export')(event),/照片已變更/);check('Changing source during save rejects stale export without writing',writes.length===0);duringDialog=undefined;
 source={png:new Uint8Array(png),metadata,goal:'eyelids'};const result=await handlers.get('assets:export')(event),members=require('fflate').unzipSync(writes[0].bytes);
 check('Advanced eyelid workflow retains its complete source-bound ZIP',result==='never-created-source.png'&&Buffer.from(members['source.png']).equals(png)&&Boolean(members['instructions.txt'])&&dialogOptions.filters[0].extensions.join()==='zip');
 writes=[];await assert.rejects(()=>handlers.get('assets:export')({...event,sender:{}}),/無效/);check('Untrusted sender cannot reach save dialog or export',writes.length===0);
 source={png:new Uint8Array(png),metadata:{...metadata,source_sha256:'0'.repeat(64)},goal:'photo-repair'};await assert.rejects(()=>handlers.get('assets:export')(event));check('Corrupt source binding is rejected before export',writes.length===0);
 dispose();check('Disposed workflow removes all IPC handlers',handlers.size===0);
 const out=path.join(root,'artifacts/local/asset-reference-export-proof',new Date().toISOString().replace(/[:.]/g,'-'));fs.mkdirSync(out,{recursive:true});const evidence={status:'PASS',checks,sourceSha256:metadata.source_sha256,boundaries:{realProductionIPCHandlers:true,electronDialogAndImageDecoder:'mocked; decoder restricted to exact known opaque public fixture',GUI:false,clipboard:false,network:false,actualExportFileWritten:false,privatePhoto:false}};fs.writeFileSync(path.join(out,'evidence.json'),JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify({status:'PASS',checks:checks.length,evidence:path.join(out,'evidence.json')}));
})().catch(e=>{console.error(e);process.exitCode=1;});
