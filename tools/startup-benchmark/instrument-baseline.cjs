'use strict';
// Private staging helper: target SHA is required; only files below this exact evidence round are writable.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const [target, expected] = process.argv.slice(2);
const root = fs.realpathSync(__dirname);
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const fail = code => {process.stdout.write(JSON.stringify({kind:'belka-baseline-instrument-v1',status:'failed',code})+'\n');process.exit(2);};
if (!target || !path.isAbsolute(target) || !/^[a-f0-9]{64}$/.test(expected||'')) fail(1);
const real = fs.realpathSync(target), relative = path.relative(root,real);
if (!relative || relative.startsWith('..') || path.isAbsolute(relative) || path.basename(real)!=='main.cjs') fail(2);
let current = path.dirname(real);
while (current !== root) {if(fs.lstatSync(current).isSymbolicLink())fail(3);const next=path.dirname(current);if(next===current)fail(3);current=next;}
const info = fs.lstatSync(real);if (!info.isFile() || info.isSymbolicLink() || info.nlink!==1) fail(4);
const original=fs.readFileSync(real);if(sha(original)!==expected)fail(5);
const code=original.toString('utf8');
for(const name of ['restoreAvatar','ensureActiveFamily','initializeAcceleration']) {
  const matches=code.match(new RegExp('async function '+name+'\\(', 'g'))||[];if(matches.length!==1)fail(6);
}
if(code.includes('belka-baseline-phase-tail-v1') || code.includes('__belkaBenchOriginalStorage'))fail(7);
if((code.match(/function configurePlatformStorage\(/g)||[]).length!==1)fail(10);
const rewritten=code.replace('function configurePlatformStorage(', 'function __belkaBenchOriginalStorage(');
const tail=fs.readFileSync(path.join(root,'observer-baseline-tail.cjs'),'utf8').replace(/^\uFEFF/,'');
const after=Buffer.from(rewritten+'\n// belka-baseline-phase-tail-v1\n'+tail+'\n');
const backup=real+'.benchmark-original';fs.writeFileSync(backup,original,{flag:'wx'});
if(sha(fs.readFileSync(real))!==expected)fail(8);
fs.writeFileSync(real,after);
if(sha(fs.readFileSync(backup))!==expected || sha(fs.readFileSync(real))!==sha(after))fail(9);
process.stdout.write(JSON.stringify({kind:'belka-baseline-instrument-v1',status:'pass',originalBytes:original.length,originalSha256:expected,instrumentedBytes:after.length,instrumentedSha256:sha(after),backupPreserved:true})+'\n');
