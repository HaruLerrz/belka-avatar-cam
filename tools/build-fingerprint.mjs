/** Stable production-source identity. No docs, tests, generated artifacts, timestamps or absolute machine paths. */
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFile} from 'node:child_process';
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const fixedFiles=['package.json','package-lock.json','tsconfig.json','tools/build.mjs','tools/build-fingerprint.mjs',
 'tools/light-motion/light_renderer.py','tools/light-motion/component-manifest-win32-x64.json',
 'tools/native-motion/native_worker.py','tools/native-motion/native_math.py','tools/native-motion/speech-motion-v3.json','tools/native-motion/speech-motion-v4.json','tools/native-motion/speech-motion-v4-provenance.json',
 'schemas/motion-bundle.schema.json',
 'tools/speaking-motion/speaking_worker.py','tools/speaking-motion/speaking_math.py',
 'tools/runtime-bootstrap/installer.py','tools/runtime-bootstrap/installer-cuda.py','tools/runtime-bootstrap/runtime-manifest-win32-x64.json','tools/runtime-bootstrap/runtime-manifest-win32-x64-cuda.json',
 'tools/runtime-bootstrap/installer-macos.py','tools/runtime-bootstrap/mac_archive.py','tools/runtime-bootstrap/runtime-manifest-darwin-arm64.json','tools/runtime-bootstrap/runtime-manifest-darwin-x64.json',
 'helpers/virtualcam/virtualcam_helper.py','helpers/virtualcam/frame_protocol.py',
 ...['bank.py','proof.py','neutral_math.py','bank_math.py','render_core.py'].map(name=>'tools/offline-neutral-motion/'+name)];
const ignored=new Set(['docs','test','tests','__tests__','fixtures','node_modules','dist','build','bin','obj','out','.git']);
const nativeText=/\.(?:cs|cpp|c|h|hpp|mm|m|swift|json|plist|entitlements|manifest|rc|def|vcxproj|props|targets|cmake|xcconfig|pbxproj)$/i;
const appFiles=/\.(?:ts|tsx|js|mjs|cjs|html|css|json|svg|png|ico|woff2?)$/i;
const binary=/\.(?:png|ico|woff2?)$/i;
function relativeName(value){if(typeof value!=='string'||!value||value.startsWith('/')||value.includes('\\')||value.includes(':')||value.split('/').some(part=>!part||part==='.'||part==='..'))throw new Error('Invalid relative production file');return value;}
export function fingerprintProductionFiles(files){
 const rows=files.map(file=>{const name=relativeName(file.path);const bytes=Buffer.from(file.bytes),normalized=binary.test(name)?bytes:Buffer.from(bytes.toString('utf8').replace(/\r\n/g,'\n'));return{path:name,bytes:normalized.length,sha256:hash(normalized)};}).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
 if(new Set(rows.map(row=>row.path.toLowerCase())).size!==rows.length)throw new Error('Duplicate production input');
 return{sourceFingerprint:hash(Buffer.from(rows.map(row=>row.path+'\0'+row.bytes+'\0'+row.sha256+'\n').join(''))),files:rows};
}
export async function collectProductionFiles(projectRoot){
 const root=path.resolve(projectRoot),names=new Set();
 async function add(relative,optional=true){const target=path.join(root,...relativeName(relative).split('/'));let stat;try{stat=await fs.lstat(target);}catch(error){if(optional&&error.code==='ENOENT')return;throw error;}if(!stat.isFile()||stat.isSymbolicLink())throw new Error('Production input must be a regular file: '+relative);names.add(relative);}
 for(const name of fixedFiles)await add(name,name!=='package.json');
 async function walk(relative,kind){const dir=path.join(root,...relative.split('/'));let entries;try{entries=await fs.readdir(dir,{withFileTypes:true});}catch(error){if(error.code==='ENOENT')return;throw error;}
  for(const entry of entries){const child=relative+'/'+entry.name;if(entry.isSymbolicLink())throw new Error('Production source link refused: '+child);if(entry.isDirectory()){if(!ignored.has(entry.name.toLowerCase()))await walk(child,kind);continue;}if(!entry.isFile())continue;
   if(/(?:\.test\.|\.spec\.)/i.test(entry.name))continue;
   if(kind==='native'){if(/test|proof|fixture/i.test(entry.name)||!nativeText.test(entry.name)&&entry.name!=='CMakeLists.txt')continue;}
   else if(kind==='packages'){if(!/^packages\/[^/]+\/src\//.test(child)||!appFiles.test(entry.name))continue;}
   else if(!appFiles.test(entry.name))continue;await add(child,false);
  }
 }
 await walk('apps','apps');await walk('packages','packages');await walk('native','native');
 return Promise.all([...names].sort().map(async name=>({path:name,bytes:await fs.readFile(path.join(root,...name.split('/')))})));
}
export async function gitSourceRevision(projectRoot){return await new Promise(resolve=>execFile('git',['rev-parse','HEAD'],{cwd:projectRoot,windowsHide:true,timeout:3000,maxBuffer:1024,encoding:'utf8'},(error,stdout)=>{const value=stdout?.trim();resolve(!error&&/^[a-f0-9]{40}$/.test(value)?value:null);}));}
export async function createBuildMetadata(projectRoot,sourceRevision){
 const files=await collectProductionFiles(projectRoot),{sourceFingerprint}=fingerprintProductionFiles(files),pkg=JSON.parse(await fs.readFile(path.join(projectRoot,'package.json'),'utf8'));
 if(typeof pkg.version!=='string'||!/^[0-9A-Za-z][0-9A-Za-z.+-]{0,79}$/.test(pkg.version))throw new Error('Invalid build version');
 return{schemaVersion:1,version:pkg.version,buildHash:sourceFingerprint.slice(0,12),sourceFingerprint,sourceRevision:sourceRevision===undefined?await gitSourceRevision(projectRoot):sourceRevision,productionFiles:files.length};
}
