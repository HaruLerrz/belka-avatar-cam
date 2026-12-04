/** Launch the exact unpacked production app hidden, with an isolated profile and no media/output requests. */
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {spawn} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),exe=process.argv[2];
if(!exe||!path.isAbsolute(exe)||path.basename(exe)!=='Belka Avatar Cam.exe')throw new Error('Pass the exact full-package-proof app executable');
const installRoot=path.dirname(exe),proofRoot=path.dirname(installRoot),temp=await fs.realpath(os.tmpdir());
if(path.dirname(proofRoot)!==temp||!/^BelkaBootstrapFullProof-[a-f0-9]{32}$/.test(path.basename(proofRoot))||path.basename(installRoot)!=='app'||await fs.realpath(exe)!==path.resolve(exe))throw new Error('Expected the guarded full-package proof Temp app only');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const stamp=new Date().toISOString().replace(/[:.]/g,'-'),profile=path.join(root,'.cache','packaged-start-proof-'+crypto.randomBytes(5).toString('hex')),out=path.join(root,'artifacts/local/packaged-start-proof',stamp);
await fs.mkdir(out,{recursive:true});await fs.mkdir(profile);
const evidence={status:'running',started:new Date().toISOString(),exe,exeSha256:sha(await fs.readFile(exe)),checks:[],requests:[],pageErrors:[],boundaries:{hidden:true,freshIsolatedProfile:true,packagedApp:true,componentDownload:false,motionInference:false,physicalCamera:false,virtualCamera:false,microphone:false,Webex:false,nativeProbe:'read-only existing registry/files/API-pointer probe only'},profile};
function check(name,pass,details){evidence.checks.push({name,passed:!!pass,...(details?{details}:{})});if(!pass)throw new Error(name);}
const env={...process.env,BELKA_SMOKE:'1',BELKA_TEST_USER_DATA:profile};delete env.ELECTRON_RUN_AS_NODE;delete env.BELKA_TEST_PHOTO;
const child=spawn(exe,['--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--disable-gpu'],{cwd:installRoot,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
let exited=false,exitCode,stdout='',stderr='',browser,page;
const finished=new Promise(resolve=>{child.once('exit',code=>{exited=true;exitCode=code;resolve(code);});child.once('error',error=>{exited=true;stderr+=error.message;resolve(-1);});});
child.stdout.on('data',chunk=>{stdout=(stdout+chunk).slice(-64000);});child.stderr.on('data',chunk=>{stderr=(stderr+chunk).slice(-64000);});
try{
 let port;const deadline=Date.now()+45000;while(Date.now()<deadline&&!exited){try{const text=await fs.readFile(path.join(profile,'DevToolsActivePort'),'utf8'),first=text.split('\n')[0];if(/^\d+$/.test(first)){port=Number(first);break;}}catch{}await new Promise(resolve=>setTimeout(resolve,100));}
 check('Owned packaged app opens an ephemeral loopback debug endpoint',port>0&&port<65536);
 const {chromium}=await import(pathToFileURL('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1203-760-0_26.1203.760.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright/index.mjs').href);
 browser=await chromium.connectOverCDP('http://127.0.0.1:'+port);page=browser.contexts()[0].pages().find(p=>p.url().startsWith('belka://app/'));
 if(!page){await new Promise(resolve=>setTimeout(resolve,1000));page=browser.contexts()[0].pages().find(p=>p.url().startsWith('belka://app/'));}
 check('Production packaged origin is loaded',page?.url()==='belka://app/');
 page.on('pageerror',error=>evidence.pageErrors.push(error.message));page.on('request',request=>evidence.requests.push(request.url()));
 await page.waitForFunction(()=>document.getElementById('component-summary').textContent.includes('790 MB')&&!document.getElementById('select-photo').disabled,null,{timeout:45000});
 const facts=await page.evaluate(async()=>({environment:await window.belka.environment(),components:await window.belka.componentStatus(),dom:{title:document.title,summary:document.getElementById('component-summary').textContent,plan:document.getElementById('component-plan').textContent,outputDisabled:document.getElementById('output').disabled,selectEnabled:!document.getElementById('select-photo').disabled,installEnabled:!document.getElementById('install-components').disabled,emptyVisible:!document.getElementById('empty-state').hidden}}));
 check('Exact packaged dev.4 starts with its bundled lightweight analysis models',facts.environment.appVersion==='0.1.0-dev.4'&&facts.environment.modelsReady&&facts.environment.platform==='win32'&&facts.environment.arch==='x64',facts.environment);
 check('Fresh package uses the on-demand component plan without developer reuse',!facts.components.ready&&!facts.components.plan.reusedDeveloperRuntime&&facts.components.plan.downloadBytes===789711373&&facts.components.plan.expandedBytes===1395437567,facts.components);
 check('Bundled plan matches the pinned production manifest',facts.components.plan.manifestSha256===sha(await fs.readFile(path.join(root,'tools/runtime-bootstrap/runtime-manifest-win32-x64.json'))));
 check('Fresh UI offers a photo and disclosed component installation while keeping output blocked',facts.dom.selectEnabled&&facts.dom.installEnabled&&facts.dom.outputDisabled&&facts.dom.emptyVisible,facts.dom);
 check('No page error or unexpected application request',evidence.pageErrors.length===0&&evidence.requests.every(url=>/^(belka:|blob:|data:|http:\/\/local\.adguard\.org\/)/.test(url)),{pageErrors:evidence.pageErrors,requests:evidence.requests});
 evidence.facts=facts;evidence.status='PASS';
}catch(error){evidence.status='FAIL';evidence.error=String(error.stack??error);process.exitCode=1;}
finally{
 try{if(page&&!page.isClosed())await page.close();}catch{}try{await browser?.close();}catch{}
 if(!exited)await Promise.race([finished,new Promise(resolve=>setTimeout(resolve,8000))]);if(!exited){child.kill();await Promise.race([finished,new Promise(resolve=>setTimeout(resolve,5000))]);}
 evidence.process={pid:child.pid,exited,exitCode,stdout,stderr};
 if(exited){const actual=await fs.realpath(profile);if(path.dirname(actual)!==path.join(root,'.cache')||!/^packaged-start-proof-[a-f0-9]{10}$/.test(path.basename(actual)))throw new Error('Unsafe profile cleanup root');let bytes=0,count=0;const stack=[actual];while(stack.length){const dir=stack.pop();if((await fs.lstat(dir)).isSymbolicLink())throw new Error('Reparse profile');for(const name of await fs.readdir(dir)){const item=path.join(dir,name),info=await fs.lstat(item);if(info.isSymbolicLink()||++count>20000)throw new Error('Unsafe profile entry');if(info.isDirectory())stack.push(item);else if(info.isFile()){bytes+=info.size;if(bytes>128*1024*1024)throw new Error('Profile bound exceeded');}else throw new Error('Unknown profile entry');}}await fs.rm(actual,{recursive:true,force:false,maxRetries:5,retryDelay:200});evidence.cleanup={profileRemoved:true,bytes,entries:count};}
 evidence.finished=new Date().toISOString();await fs.writeFile(path.join(out,'evidence.json'),JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify({status:evidence.status,checks:evidence.checks.length,evidence:path.join(out,'evidence.json'),error:evidence.error}));
}