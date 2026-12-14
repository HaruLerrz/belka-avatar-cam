/** Offline Mac candidate only. Reuse verified caches; never download or build implicitly. */
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const result=spawnSync(process.env.BELKA_BUILD_PYTHON||'python',['-B','tools/package-macos-bootstrap.py',...process.argv.slice(2)],{cwd:root,stdio:'inherit',shell:false,windowsHide:true,env:{...process.env,BELKA_NODE_EXE:process.execPath,PYTHONDONTWRITEBYTECODE:'1'}});
if(result.error)console.error(result.error.message);
process.exitCode=result.status??1;
