import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const playwrightPath=process.env.BELKA_PLAYWRIGHT||'C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1203-760-0_26.1203.760.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright/index.mjs';
const {_electron}=await import(pathToFileURL(playwrightPath).href);
const base=path.join(root,'artifacts/local/obs-setup-smoke');
const run=path.join(base,'run-'+new Date().toISOString().replaceAll(':','-').replaceAll('.','-'));
const profile=path.join(base,'profile');
const installer='OBS-Studio-33.0.3-Windows-x64-Installer.exe';
const pinnedSHA='700be33c01468c2a1e43820bbcc49ba914f570f0f82250022bb680fba43b2a67';
const cache=path.join(profile,'setup-downloads/obs-33.0.3');
const destination=path.join(cache,installer);
const result={startedAt:new Date().toISOString(),evidence:'realOS',scope:'Native setup IPC, cached official installer integrity and Windows Authenticode; installer not executed.',checks:[],mainLog:[],rendererErrors:[],snapshots:[],buildBefore:{},buildAfter:{},launchInvoked:false,installerExecuted:false,camera:'not tested',meetingApp:'not tested'};
const digest=async filename=>{const hash=createHash('sha256');for await(const chunk of createReadStream(filename))hash.update(chunk);return hash.digest('hex');};
const tracked=['dist/main.cjs','dist/preload.cjs','dist/renderer/renderer.js','dist/renderer/index.html'];
const hashes=async()=>Object.fromEntries(await Promise.all(tracked.map(async filename=>[filename,await digest(path.join(root,filename))])));
await mkdir(run,{recursive:true});
const save=async()=>writeFile(path.join(run,'evidence.json'),JSON.stringify(result,null,2)+'\n');
const check=async(name,fn)=>{const at=new Date().toISOString();try{const details=await fn();result.checks.push({name,status:'pass',at,details});console.log('PASS '+name);return details;}catch(error){result.checks.push({name,status:'fail',at,message:String(error),stack:error.stack});throw error;}finally{await save();}};
let app,page;
try{
  result.buildBefore=await hashes();
  await check('preseed exact official installer into isolated profile',async()=>{
    const source=path.join(root,'.cache/obs-setup',installer);
    assert.equal(await digest(source),pinnedSHA);assert.equal((await stat(source)).size,193809816);
    await mkdir(cache,{recursive:true});await copyFile(source,destination);
    assert.equal(await digest(destination),pinnedSHA);
    return{source,destination,sha256:pinnedSHA,bytes:193809816};
  });
  const env={...process.env,BELKA_SMOKE:'1',BELKA_SIMULATE:'1',BELKA_TEST_USER_DATA:profile};delete env.ELECTRON_RUN_AS_NODE;delete env.BELKA_TEST_PHOTO;
  app=await _electron.launch({executablePath:path.join(root,'node_modules/electron/dist/electron.exe'),args:[root],cwd:root,env,timeout:30000});
  app.process().stdout?.on('data',chunk=>{if(result.mainLog.length<100)result.mainLog.push(String(chunk).slice(-4000));});
  app.process().stderr?.on('data',chunk=>{if(result.mainLog.length<100)result.mainLog.push(String(chunk).slice(-4000));});
  page=await app.firstWindow();
  page.on('pageerror',error=>result.rendererErrors.push(String(error)));
  await page.waitForFunction(()=>typeof window.belka?.setupStatus==='function'&&typeof window.belka?.downloadSetup==='function',{timeout:30000});
  await page.evaluate(()=>{window.__obsSetupSmoke={events:[]};window.belka.onSetupProgress(snapshot=>window.__obsSetupSmoke.events.push(snapshot));});
  await check('actual app uses isolated profile and hidden native window',async()=>{
    const state=await app.evaluate(({app,BrowserWindow})=>({userData:app.getPath('userData'),platform:process.platform,architecture:process.arch,electron:process.versions.electron,windows:BrowserWindow.getAllWindows().map(win=>({url:win.webContents.getURL(),visible:win.isVisible()}))}));
    assert.equal(path.normalize(state.userData),path.normalize(profile));assert.equal(state.platform,'win32');assert.equal(state.architecture,'x64');assert.ok(state.windows.every(win=>!win.visible));return state;
  });
  const expectedSnapshot=snapshot=>{
    assert.equal(snapshot.state,'ready',snapshot.message+' '+snapshot.diagnostic);
    assert.equal(snapshot.version,'33.0.3');assert.equal(snapshot.installerName,installer);assert.equal(snapshot.sha256,pinnedSHA);
    assert.equal(snapshot.receivedBytes,193809816);assert.equal(snapshot.totalBytes,193809816);
    assert.equal(snapshot.signature?.state,'verified');assert.equal(snapshot.signature?.method,'Windows Authenticode');assert.ok(snapshot.signature.publisher.startsWith('CN="OBS Project, LLC",'));
    assert.ok(['registered','approval-required','not-found','unknown'].includes(snapshot.cameraRegistration));
  };
  await check('setupStatus performs real native hash and Authenticode verification',async()=>{
    const snapshot=await page.evaluate(()=>window.belka.setupStatus());result.snapshots.push(snapshot);expectedSnapshot(snapshot);return snapshot;
  });
  await check('downloadSetup returns verified cached installer without a new download',async()=>{
    const snapshot=await page.evaluate(()=>window.belka.downloadSetup());result.snapshots.push(snapshot);expectedSnapshot(snapshot);
    const events=await page.evaluate(()=>window.__obsSetupSmoke.events);assert.ok(events.every(event=>event.state!=='downloading'));return{snapshot,events};
  });
  await check('ready state enables actual UI launch button without launching installer',async()=>{
    await page.waitForFunction(()=>document.getElementById('launch-setup')?.disabled===false);
    await page.locator('#setup').evaluate(element=>{element.open=true;});
    const ui=await page.evaluate(()=>({message:document.getElementById('setup-status')?.textContent,downloadDisabled:document.getElementById('download-setup')?.disabled,launchDisabled:document.getElementById('launch-setup')?.disabled,launchText:document.getElementById('launch-setup')?.textContent}));
    assert.equal(ui.launchDisabled,false);assert.match(ui.message,/核對完成/);
    return{ui,launchInvoked:false};
  });
  // Hidden BrowserWindows can stall Chromium's page.screenshot. Native capture has an explicit stayHidden option.
  // Visual capture is supplementary: core checks above assert the actual native bridge and UI enabled state.
  try{
    await page.evaluate(()=>document.getElementById('launch-setup').scrollIntoView({block:'center'}));
    const captured=await Promise.race([
      app.evaluate(async({BrowserWindow})=>{const win=BrowserWindow.getAllWindows().find(window=>window.webContents.getURL()==='belka://app/');const image=await win.capturePage(undefined,{stayHidden:true,stayAwake:true});return{empty:image.isEmpty(),size:image.getSize(),png:image.toPNG().toString('base64'),visible:win.isVisible()};}),
      new Promise((_,reject)=>setTimeout(()=>reject(new Error('Native hidden capture unavailable after 5 seconds')),5000)),
    ]);
    assert.equal(captured.visible,false);assert.equal(captured.empty,false);
    const screenshot=path.join(run,'ready-installer-not-launched.png');await writeFile(screenshot,Buffer.from(captured.png,'base64'));result.visualEvidence={status:'captured',screenshot,size:captured.size,windowVisible:false};
  }catch(error){result.visualEvidence={status:'unavailable',reason:String(error),coreAssertionsUnaffected:true};}
  await check('cached native installer remains byte-identical and app build stayed fixed',async()=>{
    assert.equal(await digest(destination),pinnedSHA);result.buildAfter=await hashes();assert.deepEqual(result.buildBefore,result.buildAfter);assert.deepEqual(result.rendererErrors,[]);return{installerSHA256:pinnedSHA,buildHashes:result.buildAfter,rendererErrors:result.rendererErrors};
  });
  result.status='pass';
}catch(error){result.status='fail';result.failure={message:String(error),stack:error.stack};try{result.buildAfter=await hashes();}catch{}if(page&&!page.isClosed()){try{result.ui=await page.locator('body').innerText();}catch{}}console.error(String(error));process.exitCode=1;
}finally{
  if(app){try{await app.close();result.appExitedGracefully=true;}catch(error){result.appExitedGracefully=false;result.closeError=String(error);app.process().kill();}}
  result.finishedAt=new Date().toISOString();await save();console.log(JSON.stringify({status:result.status,evidence:path.join(run,'evidence.json'),launchInvoked:false,installerExecuted:false,checks:result.checks.map(test=>({name:test.name,status:test.status}))}));
}