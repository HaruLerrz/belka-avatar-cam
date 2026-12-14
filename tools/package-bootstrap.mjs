/** Package an already-built Windows dev.4 bootstrap app; never build or stage implicitly. */
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {assertReleaseBudget} from './release-budget.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const args=process.argv.slice(2);
if(!args.includes('--help'))assertReleaseBudget(0);
const result=spawnSync(process.env.BELKA_BUILD_PYTHON||'python',['tools/package-bootstrap.py',...args],{
 cwd:root,stdio:'inherit',shell:false,windowsHide:true,env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}
});
if(result.error)console.error(result.error.message);
process.exitCode=result.status??1;
