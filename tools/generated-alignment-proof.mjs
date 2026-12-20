import { build } from 'esbuild';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import path from 'node:path';
import electron from 'electron';
const root = path.resolve('.');
const folder = path.join(root, 'artifacts/local/generated-alignment-proof');
await mkdir(folder, { recursive: true });
const renderer = `
import { alignGeneratedClosedEyes } from './packages/avatar-core/src/generated-alignment.ts';
const load = url => new Promise((resolve,reject) => { const img=new Image();img.onload=()=>{const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;c.getContext('2d').drawImage(img,0,0);resolve(c);};img.onerror=()=>reject(new Error('Image load failed '+url));img.src=url;});
window.runAlignmentProof = async () => {
 const reference=await load('/reference.png'),generated=await load('/generated.png');
 const options={faceModelUrl:'/face.task',wasmRoot:'/wasm',onProgress:console.log};
 const negatives=[];
 try{await alignGeneratedClosedEyes(reference,reference,options);negatives.push({test:'unedited open-eye photo',rejected:false});}catch(error){negatives.push({test:'unedited open-eye photo',rejected:true,code:error.code,message:error.message,metrics:error.metrics});}
 const blank=document.createElement('canvas');blank.width=512;blank.height=512;blank.getContext('2d').fillStyle='white';blank.getContext('2d').fillRect(0,0,512,512);
 try{await alignGeneratedClosedEyes(reference,blank,options);negatives.push({test:'no generated face',rejected:false});}catch(error){negatives.push({test:'no generated face',rejected:true,code:error.code,message:error.message});}
 let aligned;
 try{aligned=await alignGeneratedClosedEyes(reference,generated,options);}catch(error){return JSON.stringify({ok:false,error:{code:error.code,message:error.message,metrics:error.metrics},negatives,input:{width:generated.width,height:generated.height},reference:{width:reference.width,height:reference.height}});}
 const composite=document.createElement('canvas');composite.width=reference.width;composite.height=reference.height;composite.getContext('2d').drawImage(reference,0,0);composite.getContext('2d').drawImage(aligned.canvas,0,0);
 const ref=reference.getContext('2d').getImageData(0,0,reference.width,reference.height).data,out=composite.getContext('2d').getImageData(0,0,reference.width,reference.height).data,patch=aligned.canvas.getContext('2d').getImageData(0,0,reference.width,reference.height).data;
 let changedOutside=0,changedInside=0,x0=reference.width,y0=reference.height,x1=0,y1=0;
 for(let i=0;i<ref.length;i+=4){const pixel=i/4,x=pixel%reference.width,y=Math.floor(pixel/reference.width);if(patch[i+3]>0){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);}if(Math.abs(out[i]-ref[i])+Math.abs(out[i+1]-ref[i+1])+Math.abs(out[i+2]-ref[i+2])>0){if(patch[i+3]===0)changedOutside++;else changedInside++;}}
 x0=Math.max(0,x0-20);y0=Math.max(0,y0-20);x1=Math.min(reference.width,x1+20);y1=Math.min(reference.height,y1+20);
 const comparison=document.createElement('canvas'),w=x1-x0,h=y1-y0;comparison.width=w*2;comparison.height=h+24;const c=comparison.getContext('2d');c.fillStyle='#141414';c.fillRect(0,0,w*2,h+24);c.fillStyle='white';c.font='14px sans-serif';c.fillText('original',8,17);c.fillText('AI eye patches aligned',w+8,17);c.drawImage(reference,x0,y0,w,h,0,24,w,h);c.drawImage(composite,x0,y0,w,h,w,24,w,h);
 return JSON.stringify({ok:changedOutside===0&&negatives.every(n=>n.rejected),metrics:aligned.metrics,warnings:aligned.warnings,negatives,pixelCheck:{changedInside,changedOutside},images:{'aligned-eyes':aligned.canvas.toDataURL('image/png'),'closed-composite':composite.toDataURL('image/png'),'eyes-before-after':comparison.toDataURL('image/png')}});
};`;
await build({ stdin: { contents: renderer, resolveDir: root, sourcefile: 'generated-alignment-proof-renderer.ts' }, outfile: path.join(folder, 'runner.js'), bundle: true, platform: 'browser', format: 'esm' });
const main = `
const {app,BrowserWindow}=require('electron');const http=require('node:http'),fs=require('node:fs/promises'),path=require('node:path');
const root=${JSON.stringify(root)},folder=${JSON.stringify(folder)};
app.whenReady().then(async()=>{const server=http.createServer(async(req,res)=>{try{const url=new URL(req.url,'http://localhost').pathname;let file;if(url==='/'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><script type="module" src="/runner.js"></script>');return;}if(url==='/runner.js')file=path.join(folder,'runner.js');else if(url==='/reference.png')file=path.join(root,'artifacts/local/photo-proof/source.png');else if(url==='/generated.png')file=path.join(root,'artifacts/local/ai-workflow-fixture/closed-eyes-v1.png');else if(url==='/face.task')file=path.join(root,'local-data/models/face_landmarker.task');else if(/^\\/wasm\\/[\\w.-]+$/.test(url))file=path.join(root,'node_modules/@mediapipe/tasks-vision/wasm',path.basename(url));else{res.writeHead(404);res.end();return;}res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.wasm')?'application/wasm':'application/octet-stream');res.end(await fs.readFile(file));}catch(error){res.writeHead(500);res.end(String(error));}});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const win=new BrowserWindow({show:false,webPreferences:{contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});win.webContents.on('console-message',(_,level,message)=>console.log('[renderer]',message));let exit=0;try{await win.loadURL('http://127.0.0.1:'+server.address().port+'/');for(let i=0;i<100;i++){if(await win.webContents.executeJavaScript('typeof window.runAlignmentProof === "function"'))break;await new Promise(resolve=>setTimeout(resolve,50));}const result=JSON.parse(await win.webContents.executeJavaScript('window.runAlignmentProof().catch(error=>JSON.stringify({ok:false,error:{message:String(error),stack:error.stack}}))'));for(const[name,data]of Object.entries(result.images??{}))await fs.writeFile(path.join(folder,name+'.png'),Buffer.from(data.split(',')[1],'base64'));delete result.images;await fs.writeFile(path.join(folder,'evidence.json'),JSON.stringify(result,null,2)+'\\n');console.log(JSON.stringify(result));if(!result.ok)exit=1;}catch(error){console.error(String(error));exit=1;}finally{win.destroy();server.close();app.exit(exit);}});
`;
await writeFile(path.join(folder, 'main.cjs'), main);
const raw = await readFile(path.join(root, 'artifacts/local/ai-workflow-fixture/closed-eyes-v1.png'));
await writeFile(path.join(folder, 'RAW-REFERENCE.json'), JSON.stringify({ generatedRaw: 'artifacts/local/ai-workflow-fixture/closed-eyes-v1.png', generatedSha256: createHash('sha256').update(raw).digest('hex'), generatedBytes: raw.length, canonicalReference: 'artifacts/local/photo-proof/source.png', purpose: 'Real generated-eye alignment; original raw preserved; no identity-quality acceptance claim.' }, null, 2) + '\n');
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(electron, [path.join(folder, 'main.cjs')], { stdio: 'inherit', windowsHide: true, env });
const timer = setTimeout(() => child.kill(), 120000); child.on('exit', code => { clearTimeout(timer); process.exitCode = code ?? 1; });
