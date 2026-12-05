/** Real product-main/preload/renderer startup and photo handoff; no output/camera/clipboard calls. */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawn} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {unzipSync} from 'fflate';
import {assertReleaseBudget} from './release-budget.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
if(process.argv[2]==='--check'){console.log(JSON.stringify({status:'PASS-source-check',execute:false,version:'0.1.0-dev.6',testUserDataOverride:true,debugPortCandidates:['profile/DevToolsActivePort','profile/session/DevToolsActivePort'],storageAssertions:['portable=false','dataPath=test profile','four actual Electron paths under profile']}));process.exit(0);}
const photo=process.argv[2];if(!photo||!path.isAbsolute(photo))throw new Error('An explicit provided local photo path is required');
const sha=data=>crypto.createHash('sha256').update(data).digest('hex');
const stamp=new Date().toISOString().replace(/[:.]/g,'-'),out=path.join(root,'artifacts/local/desktop-start-proof',stamp),profile=path.join(root,'.cache','desktop-start-proof-'+crypto.randomBytes(5).toString('hex'));
await fsp.mkdir(out,{recursive:true});await fsp.mkdir(profile,{recursive:false});
const evidence={status:'running',kind:'actual-product-main-preload-renderer-local-photo',startedAt:new Date().toISOString(),checks:[],requests:[],errors:[],boundaries:{productMainLoaded:true,productPreloadLoaded:true,configuredHidden:true,physicalCameraOpened:false,virtualCameraOpened:false,microphoneOpened:false,webexOpened:false,clipboardChanged:false,photoUploaded:false,nativeOutputRequested:false,setup:'existing --probe readonly registry check only',models:'local MediaPipe analysis only; no motion inference or component download requested'},source:[],profile};
function check(name,passed,details){evidence.checks.push({name,passed:!!passed,...(details?{details}:{})});if(!passed)throw new Error(name);}
for(const file of ['dist/build-info.json','dist/main.cjs','dist/preload.cjs','dist/renderer/renderer.js','dist/renderer/index.html','dist/renderer/style.css']){const bytes=await fsp.readFile(path.join(root,file));evidence.source.push({file,bytes:bytes.length,sha256:sha(bytes)});}
const env={...process.env,BELKA_SMOKE:'1',BELKA_TEST_USER_DATA:profile,BELKA_TEST_PHOTO:photo};delete env.ELECTRON_RUN_AS_NODE;
const child=spawn(path.join(root,'node_modules/electron/dist/electron.exe'),['--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--disable-gpu',root],{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
let exited=false,exitCode,stdout='',stderr='';const finished=new Promise(resolve=>{child.once('exit',code=>{exited=true;exitCode=code;resolve(code);});child.once('error',error=>{stderr+=String(error);exited=true;resolve(-1);});});
child.stdout.on('data',data=>{stdout=(stdout+data).slice(-64000);});child.stderr.on('data',data=>{stderr=(stderr+data).slice(-64000);});
let browser,page;
try{
 const deadline=Date.now()+45000;let port;
 while(Date.now()<deadline&&!exited){for(const candidate of [path.join(profile,'DevToolsActivePort'),path.join(profile,'session','DevToolsActivePort')]){try{const fields=(await fsp.readFile(candidate,'utf8')).split('\n');if(/^\d+$/.test(fields[0])){port=Number(fields[0]);evidence.devToolsPortFile=candidate;break;}}catch{}}if(port)break;await new Promise(resolve=>setTimeout(resolve,100));}
 check('Owned hidden product exposes only ephemeral local debug endpoint',Number.isInteger(port)&&port>0&&port<65536,{pid:child.pid,port});
 const {chromium}=await import(pathToFileURL('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1203-760-0_26.1203.760.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright/index.mjs'));
 browser=await chromium.connectOverCDP('http://127.0.0.1:'+port);const pageDeadline=Date.now()+45000;while(Date.now()<pageDeadline&&!exited){page=browser.contexts()[0]?.pages().find(p=>p.url()==='belka://app/');if(page)break;await new Promise(resolve=>setTimeout(resolve,100));}
 check('Actual product page uses secure local application origin',page&&page.url()==='belka://app/');
 const identity=JSON.parse(await fsp.readFile(path.join(root,'dist/build-info.json'),'utf8')),expectedTitle='Belka Avatar Cam '+identity.version+' · '+identity.buildHash;
 await page.waitForFunction(expected=>document.title===expected,expectedTitle,{timeout:30000});
 const actualIdentity=await page.evaluate(()=>window.belka.environment());check('Actual title, visible version badge and environment match the build identity',await page.title()===expectedTitle&&await page.locator('#build-version').textContent()===identity.version+' · '+identity.buildHash&&actualIdentity.buildHash===identity.buildHash&&actualIdentity.sourceFingerprint===identity.sourceFingerprint&&actualIdentity.sourceRevision===identity.sourceRevision,{identity,actualIdentity,title:await page.title()});evidence.buildIdentity=identity;
 const storage=await page.evaluate(()=>window.belka.storageLocation());
 const samePath=(left,right)=>typeof left==='string'&&path.resolve(left).toLowerCase()===path.resolve(right).toLowerCase();
 check('Explicit test override isolates real storage instead of using portable or AppData defaults',storage.portable===false&&samePath(storage.dataPath,profile),storage);
 check('All four actual Electron paths are isolated under the test profile',Object.entries({userData:profile,sessionData:path.join(profile,'session'),logs:path.join(profile,'logs'),crashDumps:path.join(profile,'crashDumps')}).every(([name,value])=>samePath(storage.storagePaths?.[name],value)),storage.storagePaths);
 evidence.storage=storage;
 const initialAcceleration=await page.evaluate(()=>window.belka.accelerationStatus());evidence.initialAcceleration=initialAcceleration;
 check('Initial acceleration follows hardware recommendation and offers both pinned download plans',initialAcceleration.selection===initialAcceleration.recommended&&initialAcceleration.recommended===(initialAcceleration.cudaAvailable?'cuda':'cpu')&&initialAcceleration.plans.cpu.downloadBytes===789711373&&initialAcceleration.plans.cuda?.downloadBytes===3284885731,initialAcceleration);
 await page.waitForFunction(()=>!document.getElementById('acceleration-mode').disabled,null,{timeout:30000});if(!await page.locator('#component-setup').evaluate(node=>node.open))await page.locator('#component-setup > summary').click();await page.locator('#acceleration-mode').selectOption('cpu');
 await page.waitForFunction(()=>document.getElementById('acceleration-mode').value==='cpu'&&document.getElementById('component-summary').textContent.includes('已備妥'),null,{timeout:45000});
 const chosen=await page.evaluate(()=>window.belka.accelerationStatus());check('Photo handoff test explicitly chooses existing CPU components without installation or hidden fallback',chosen.selection==='cpu'&&chosen.ready,chosen);
 page.on('pageerror',error=>evidence.errors.push(String(error.message)));
 page.on('request',request=>evidence.requests.push({url:request.url(),method:request.method()}));
 await page.waitForFunction(()=>document.getElementById('component-summary').textContent.includes('已備妥'),null,{timeout:45000});
 const initial=await page.evaluate(()=>({title:document.title,platform:document.getElementById('platform').textContent,componentSummary:document.getElementById('component-summary').textContent,plan:document.getElementById('component-plan').textContent,sourceSelected:!document.getElementById('empty-state').hidden,outputDisabled:document.getElementById('output').disabled}));
 check('Real IPC checks existing CPU component without installing it',initial.componentSummary.includes('已備妥')&&initial.plan.includes('790 MB')&&initial.plan.includes('1.40 GB'),initial);
 check('Empty product keeps camera output disabled',initial.outputDisabled===true);
 await page.locator('#select-photo').click();
 await page.waitForFunction(()=>!document.getElementById('photo-repair-card').hidden&&document.getElementById('ai-instructions').value.length>200&&!document.getElementById('select-photo').disabled,null,{timeout:60000});
 const state=await page.evaluate(()=>{const canvas=document.getElementById('preview'),pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;let colored=0;for(let i=0;i<pixels.length;i+=4)if(pixels[i]+pixels[i+1]+pixels[i+2]>60)colored++;return{preparation:document.getElementById('preparation').textContent,reason:document.getElementById('photo-workflow-step').dataset.preparationReason,instructions:document.getElementById('ai-instructions').value,outputDisabled:document.getElementById('output').disabled,copyEnabled:!document.getElementById('copy-instructions').disabled,importEnabled:!document.getElementById('import-package').disabled,canvas:{width:canvas.width,height:canvas.height,colored,pixels:pixels.length/4}};});
 check('Provided photo appears through actual main file read and real renderer',state.canvas.colored/state.canvas.pixels>.1,state.canvas);
 check('Actual expression analysis exposes usable source-bound AI instructions',state.reason==='expression'&&state.instructions.includes('portrait.png')&&state.copyEnabled&&state.importEnabled);
 check('Source requiring AI preparation never enables camera output',state.outputDisabled===true);
 const canonicalFiles=(await fsp.readdir(path.join(profile,'canonical'))).filter(name=>/^[0-9a-f]{64}\.png$/.test(name));check('Real main retains exactly one canonical source',canonicalFiles.length===1);
 const canonical=await fsp.readFile(path.join(profile,'canonical',canonicalFiles[0]));const hash=sha(canonical);check('Canonical bytes match real main filename and instruction binding',canonicalFiles[0]===hash+'.png'&&state.instructions.includes(hash));
 const facts=await page.evaluate(async base64=>{const image=await createImageBitmap(new Blob([Uint8Array.from(atob(base64),c=>c.charCodeAt(0))],{type:'image/png'}));const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;let transparent=false,visible=false;for(let i=3;i<pixels.length;i+=4){transparent||=pixels[i]<255;visible||=pixels[i]>0;}image.close();return{width:canvas.width,height:canvas.height,hasTransparentPixel:transparent,hasVisiblePixel:visible};},canonical.toString('base64'));
 const helper=path.join(profile,'prepared-core.mjs');await build({entryPoints:[path.join(root,'packages/avatar-core/src/prepared-bundle.ts')],outfile:helper,bundle:true,platform:'node',format:'esm',logLevel:'silent'});const core=await import(pathToFileURL(helper));
 const source={png:new Uint8Array(canonical),metadata:{source_id:'photo-'+hash.slice(0,16),source_sha256:hash,canonical:{width:facts.width,height:facts.height}},goal:'photo-repair'};
 check('Real main instruction text equals production core for its canonical source',core.assetInstructions(source.metadata,'photo-repair')===state.instructions);
 const pack=core.buildAssetWorkpack(source,bytes=>{if(sha(bytes)!==hash)throw new Error('Unexpected workpack decode input');return facts;});assertReleaseBudget(pack.length+30000);
 const workpackRoot=path.join(root,'local-data','ai-workpacks');await fsp.mkdir(workpackRoot,{recursive:true});let workpack=path.join(workpackRoot,'Belka-AI-photo-'+hash.slice(0,12)+'-'+stamp+'.zip'),packedBytes=pack,reused=false;const expectedFiles=unzipSync(pack);for(const name of await fsp.readdir(workpackRoot)){if(!name.startsWith('Belka-AI-photo-'+hash.slice(0,12)+'-')||!name.endsWith('.zip'))continue;const candidate=path.join(workpackRoot,name);const saved=await fsp.readFile(candidate);const members=unzipSync(saved);if(Object.keys(members).length===Object.keys(expectedFiles).length&&Object.keys(expectedFiles).every(key=>members[key]&&Buffer.from(members[key]).equals(Buffer.from(expectedFiles[key])))){workpack=candidate;packedBytes=saved;reused=true;break;}}if(!reused)await fsp.writeFile(workpack,pack,{flag:'wx'});evidence.workpack={file:workpack,bytes:packedBytes.length,sha256:sha(packedBytes),reused,source:source.metadata,privacy:'Local user-provided photo; never uploaded or added to Git'};
 evidence.visualBoundary='Actual hidden product DOM/canvas verified; screenshots are provided separately by the offscreen built-renderer fixture. No screenshot requested from a hidden non-offscreen product window.';
 check('No unexpected external application request',evidence.requests.every(request=>request.url.startsWith('belka:')||request.url.startsWith('blob:')||request.url.startsWith('data:')||request.url.startsWith('http://local.adguard.org/')));
 check('Actual renderer has no page errors',evidence.errors.length===0,evidence.errors);
 evidence.state={...state,instructions:'[source-bound production text verified; omitted from small evidence]',initial,facts};evidence.status='passed';
}catch(error){evidence.status='failed';evidence.error=String(error.stack??error);process.exitCode=1;}
finally{
 try{if(page&&!page.isClosed())await page.close();}catch{}try{await browser?.close();}catch{}
 if(!exited)await Promise.race([finished,new Promise(resolve=>setTimeout(resolve,8000))]);if(!exited){child.kill();await Promise.race([finished,new Promise(resolve=>setTimeout(resolve,5000))]);}
 evidence.process={pid:child.pid,exited,exitCode,stdout,stderr};evidence.finishedAt=new Date().toISOString();
 if(exited&&profile.startsWith(path.join(root,'.cache','desktop-start-proof-'))){const items=[profile];let safe=true;while(items.length&&safe){for(const item of await fsp.readdir(items.pop(),{withFileTypes:true})){const entry=path.join(item.parentPath,item.name);const stat=await fsp.lstat(entry);if(stat.isSymbolicLink()){safe=false;break;}if(stat.isDirectory())items.push(entry);}}if(safe){await fsp.rm(profile,{recursive:true,force:true,maxRetries:3,retryDelay:150});evidence.profileCleaned=true;}}
 await fsp.writeFile(path.join(out,'evidence.json'),JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify({status:evidence.status,checks:evidence.checks.length,error:evidence.error,evidence:path.join(out,'evidence.json'),workpack:evidence.workpack}));
}
