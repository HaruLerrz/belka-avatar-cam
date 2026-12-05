/** Actual built renderer in an isolated hidden harness; never load product main/preload. */
import {spawn,spawnSync} from 'node:child_process';
import {mkdir,stat,writeFile,mkdtemp,realpath} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import electron from 'electron';
const here=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(here,'../..');
const args=process.argv.slice(2),option=name=>{const i=args.indexOf(name);return i<0?undefined:args[i+1];};
if(args.some((value,i)=>i%2===0&&!['--photo','--out','--positive-bank','--positive-source-sha256'].includes(value))||args.length%2)throw new Error('Usage: node tools/renderer-import-ui-proof/run.mjs --photo <local-opaque-expression-photo.png> [--positive-bank <verified AI-photo merged-bank> --positive-source-sha256 <reviewed canonical SHA256>] [--out <new ignored artifact directory>]');
const positiveBank=option('--positive-bank'),positiveSourceSha256=option('--positive-source-sha256');if(positiveBank&&(!path.isAbsolute(positiveBank)||!/^[a-f0-9]{64}$/.test(positiveSourceSha256??''))||!positiveBank&&positiveSourceSha256)throw new Error('A positive AI-photo bank requires its explicit absolute directory and reviewed canonical source SHA256');
const photo=option('--photo');if(!photo)throw new Error('--photo is required; this fixture never downloads a portrait');
const timestamp=new Date().toISOString().replace(/[:.]/g,'-'),out=path.resolve(option('--out')??path.join(root,'artifacts/local/renderer-import-ui-proof',timestamp));
if(!out.startsWith(path.join(root,'artifacts/local/renderer-import-ui-proof')+path.sep))throw new Error('Fresh ignored evidence directory required');
const photoInfo=await stat(path.resolve(photo));if(!photoInfo.isFile()||photoInfo.size>15*1024*1024)throw new Error('Expected a local opaque expression photo no larger than 15 MiB');
await mkdir(path.dirname(out),{recursive:true});await mkdir(out); // Reserve exactly this run; never reuse prior evidence.
const tempRoot=await realpath(os.tmpdir()),profile=await mkdtemp(path.join(tempRoot,'BelkaPhotoWorkflowFixture-'));
const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
const child=spawn(electron,[path.join(here,'main.cjs'),out,path.resolve(photo),profile,positiveBank??'',positiveSourceSha256??''],{cwd:root,stdio:'inherit',windowsHide:true,env});
let timedOut=false;
const timeout=setTimeout(()=>{timedOut=true;child.kill();},180000);
function cleanupOwnedProfile(){
 // This exact directory was created by this invocation. Checks and deletion stay
 // in one PowerShell process; no paths are enumerated in a different shell.
 const literal=value=>"'"+value.replace(/'/g,"''")+"'";
 const script="\nparam([string]$TaskProfile,[string]$TaskTemp)\n$ErrorActionPreference='Stop'\n$taskFull=[IO.Path]::GetFullPath($TaskProfile)\n$taskTempFull=(Resolve-Path -LiteralPath $TaskTemp).ProviderPath.TrimEnd('\\')\n$taskResolved=(Resolve-Path -LiteralPath $taskFull).ProviderPath.TrimEnd('\\')\nif (-not [String]::Equals([IO.Path]::GetDirectoryName($taskResolved),$taskTempFull,[StringComparison]::OrdinalIgnoreCase) -or\n    -not [String]::Equals($taskResolved,$taskFull,[StringComparison]::OrdinalIgnoreCase) -or\n    [IO.Path]::GetFileName($taskResolved) -notmatch '^BelkaPhotoWorkflowFixture-[A-Za-z0-9]+$') { throw 'Profile is outside this run dedicated Temp scope' }\n$taskCursor=[IO.Path]::GetPathRoot($taskFull)\nforeach($taskPart in $taskFull.Substring($taskCursor.Length).Split('\\')){\n if($taskPart -eq ''){continue}\n $taskCursor=[IO.Path]::Combine($taskCursor,$taskPart)\n if(((Get-Item -LiteralPath $taskCursor -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'Reparse path forbids profile cleanup'}\n}\n$taskQueue=New-Object 'System.Collections.Generic.Queue[string]'\n$taskQueue.Enqueue($taskFull)\n[long]$taskBytes=0\n[int]$taskEntries=0\nwhile($taskQueue.Count -gt 0){\n foreach($taskItem in @(Get-ChildItem -LiteralPath $taskQueue.Dequeue() -Force)){\n  if(($taskItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'Reparse entry forbids profile cleanup'}\n  $taskEntries++\n  if($taskEntries -gt 20000){throw 'Profile entry bound exceeded'}\n  if($taskItem.PSIsContainer){$taskQueue.Enqueue($taskItem.FullName)}else{$taskBytes+=$taskItem.Length}\n  if($taskBytes -gt 134217728){throw 'Profile inspection size bound exceeded'}\n }\n}\n$taskRemoved=$false\nfor($taskAttempt=0;$taskAttempt -lt 10;$taskAttempt++){\n try{Remove-Item -LiteralPath $taskFull -Recurse -Force;$taskRemoved=$true;break}\n catch{if($taskAttempt -eq 9){throw};Start-Sleep -Milliseconds 200}\n}\nif(-not $taskRemoved -or (Test-Path -LiteralPath $taskFull)){throw 'Profile cleanup was incomplete'}\n[pscustomobject]@{status='PASS';profile=$taskFull;bytesBeforeCleanup=$taskBytes;entries=$taskEntries;removed=$true}|ConvertTo-Json -Compress\n";
 const bound='& { '+script+' } -TaskProfile '+literal(profile)+' -TaskTemp '+literal(tempRoot);
 const systemRoot=process.env.SystemRoot??'C:\\Windows';
 const result=spawnSync(path.join(systemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(bound,'utf16le').toString('base64')],{windowsHide:true,encoding:'utf8',timeout:20000,maxBuffer:1024*1024,env:{...process.env,PSModulePath:path.join(systemRoot,'System32/WindowsPowerShell/v1.0/Modules')}});
 if(result.error||result.status!==0)throw new Error('Own temporary profile retained: '+profile+'; '+(result.error?.message??result.stderr?.slice(-3000)));
 return JSON.parse(result.stdout.trim());
}
child.once('error',async error=>{
 clearTimeout(timeout);process.exitCode=1;let cleanup;
 try{cleanup=cleanupOwnedProfile();}catch(issue){cleanup={status:'FAILED',profile,error:String(issue.message??issue)};}
 console.error(error);await writeFile(path.join(out,'launcher.json'),JSON.stringify({status:'FAILED',error:String(error.message??error),cleanup},null,2)+'\n');
});
child.once('exit',async code=>{
 clearTimeout(timeout);let cleanup;
 try{cleanup=cleanupOwnedProfile();}catch(error){cleanup={status:'FAILED',profile,error:String(error.message??error)};}
 const report={status:code===0&&!timedOut&&cleanup.status==='PASS'?'PASS':'FAIL',processExit:code,timedOut,cleanup,scope:'Only this launcher-created profile was removed; no screenshots, source photos, builds or old failures were deleted'};
 await writeFile(path.join(out,'launcher.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({fixtureLauncher:report.status,profileRemoved:cleanup.removed??false,temporaryProfileBytes:cleanup.bytesBeforeCleanup??null,evidence:path.join(out,'evidence.json')}));
 process.exitCode=report.status==='PASS'?0:1;
});
