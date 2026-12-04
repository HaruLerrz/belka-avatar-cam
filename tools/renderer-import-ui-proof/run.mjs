/** Offline renderer integration only. Does not load the product main or preload. */
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import electron from 'electron';
const here=path.dirname(fileURLToPath(import.meta.url));
const root=path.resolve(here,'../..');
const args=process.argv.slice(2);
const option=name=>{const i=args.indexOf(name);return i<0?undefined:args[i+1];};
if(args.some((value,i)=>i%2===0&&!['--photo','--out'].includes(value))||args.length%2)throw new Error('Usage: node tools/renderer-import-ui-proof/run.mjs --photo <local-photo.png> [--out <new ignored artifact directory>]');
const photo=option('--photo');
if(!photo)throw new Error('--photo is required; the fixture never downloads a portrait');
const timestamp=new Date().toISOString().replace(/[:.]/g,'-');
const out=path.resolve(option('--out')??path.join(root,'artifacts/local/renderer-import-ui-proof',timestamp));
const allowed=path.join(root,'artifacts/local/renderer-import-ui-proof');
if(!out.startsWith(allowed+path.sep))throw new Error('Evidence must remain under ignored artifacts/local/renderer-import-ui-proof');
await mkdir(path.dirname(out),{recursive:true});
await readFile(path.resolve(photo)); // Check input exists before creating an Electron process.
const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
const child=spawn(electron,[path.join(here,'main.cjs'),out,path.resolve(photo)],{cwd:root,stdio:'inherit',windowsHide:true,env});
let timedOut=false;
const timeout=setTimeout(()=>{timedOut=true;child.kill();},180000);
child.once('error',error=>{clearTimeout(timeout);console.error(error);process.exitCode=1;});
child.once('exit',async code=>{clearTimeout(timeout);if(timedOut){await writeFile(out+'.timeout.json',JSON.stringify({status:'TIMEOUT',seconds:180,scope:'isolated hidden renderer fixture only'})+'\n');}process.exitCode=code??1;});
