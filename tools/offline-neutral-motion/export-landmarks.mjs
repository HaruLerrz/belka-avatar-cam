import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import path from 'node:path';
import electron from 'electron';
const root=path.resolve('.');
const folder=path.resolve(process.argv[2]??path.join(root,'artifacts/local/neutral-motion-proof/source'));
const sourceImage=path.resolve(process.argv[3]??path.join(folder,'pexels-oscarcwilliams-15326033.jpg'));
if(!folder.startsWith(path.join(root,'artifacts/local/neutral-motion-proof')+path.sep))throw new Error('Output must stay in the ignored neutral-motion proof directory');
await mkdir(folder,{recursive:true});
const renderer=`import {FaceLandmarker,FilesetResolver} from '@mediapipe/tasks-vision';
window.exportNeutral=async()=>{
 const response=await fetch('/photo.jpg'),bitmap=await createImageBitmap(await response.blob());
 const scale=Math.min(1,1280/bitmap.width,960/bitmap.height),canvas=document.createElement('canvas');
 canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
 canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
 const vision=await FilesetResolver.forVisionTasks('/wasm');
 const detector=await FaceLandmarker.createFromOptions(vision,{baseOptions:{modelAssetPath:'/face.task',delegate:'CPU'},runningMode:'IMAGE',numFaces:2,minFaceDetectionConfidence:.6,minFacePresenceConfidence:.6,outputFaceBlendshapes:true});
 let result;try{result=detector.detect(canvas);}finally{detector.close();}
 if(result.faceLandmarks.length!==1)throw new Error('Need exactly one real face');
 const landmarks=result.faceLandmarks[0],blendshapes=Object.fromEntries((result.faceBlendshapes?.[0]?.categories??[]).map(c=>[c.categoryName,c.score]));
 return {width:canvas.width,height:canvas.height,normalized:true,landmarks,blendshapes,png:canvas.toDataURL('image/png')};
};`;
await build({stdin:{contents:renderer,sourcefile:'export-neutral.ts',resolveDir:root},bundle:true,format:'esm',platform:'browser',outfile:path.join(folder,'export-runner.js')});
const main=`const {app,BrowserWindow}=require('electron');const fs=require('node:fs/promises');const http=require('node:http');const path=require('node:path');const crypto=require('node:crypto');
const root=${JSON.stringify(root)},folder=${JSON.stringify(folder)},sourceImage=${JSON.stringify(sourceImage)};
app.whenReady().then(async()=>{let win;const server=http.createServer(async(req,res)=>{try{const name=new URL(req.url,'http://localhost').pathname;let file;
 if(name==='/'){res.setHeader('Content-Type','text/html');res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' blob:; img-src 'self' blob: data:; worker-src 'self' blob:;");res.end('<!doctype html><script type="module" src="/runner.js"></script>');return;}
 if(name==='/runner.js')file=path.join(folder,'export-runner.js');else if(name==='/photo.jpg')file=sourceImage;else if(name==='/face.task')file=path.join(root,'local-data/models/face_landmarker.task');else if(/^\\/wasm\\/[\\w.-]+$/.test(name))file=path.join(root,'node_modules/@mediapipe/tasks-vision/wasm',path.basename(name));else{res.writeHead(404).end();return;}
 res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.wasm')?'application/wasm':'application/octet-stream');res.end(await fs.readFile(file));}catch(error){res.writeHead(500).end(String(error));}});
 try{await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));win=new BrowserWindow({show:false,webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true}});win.webContents.session.setPermissionRequestHandler((_,__,cb)=>cb(false));await win.loadURL('http://127.0.0.1:'+server.address().port+'/');
 for(let i=0;i<100;i++){if(await win.webContents.executeJavaScript('typeof window.exportNeutral==="function"'))break;await new Promise(r=>setTimeout(r,30));}
 const result=JSON.parse(await win.webContents.executeJavaScript('window.exportNeutral().then(JSON.stringify)'));const bytes=Buffer.from(result.png.split(',')[1],'base64');delete result.png;
 const sha=data=>crypto.createHash('sha256').update(data).digest('hex');result.schemaVersion=1;result.source_sha256=sha(bytes);result.original_sha256=sha(await fs.readFile(sourceImage));result.provenance=JSON.parse(await fs.readFile(path.join(folder,'SOURCE.json'),'utf8'));result.model='MediaPipe FaceLandmarker float16/v1';result.physicalCameraOpened=false;result.microphoneOpened=false;
 await fs.writeFile(path.join(folder,'canonical-neutral.png'),bytes);await fs.writeFile(path.join(folder,'landmarks.json'),JSON.stringify(result,null,2)+'\\n');console.log(JSON.stringify({ok:true,width:result.width,height:result.height,landmarks:result.landmarks.length,sha256:result.source_sha256,neutralBaseline:{mouthSmileLeft:result.blendshapes.mouthSmileLeft,mouthSmileRight:result.blendshapes.mouthSmileRight,jawOpen:result.blendshapes.jawOpen}}));
 }catch(error){console.error(error);process.exitCode=1;}finally{if(win)win.destroy();server.close();app.exit(process.exitCode??0);}});`;
const mainFile=path.join(folder,'export-main.cjs');await writeFile(mainFile,main);
const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
const child=spawn(electron,[mainFile],{cwd:root,env,stdio:'inherit',windowsHide:true});
const timer=setTimeout(()=>child.kill(),90000);
const code=await new Promise(resolve=>child.on('exit',resolve));clearTimeout(timer);process.exitCode=code??1;
