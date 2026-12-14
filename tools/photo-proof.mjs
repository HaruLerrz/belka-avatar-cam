import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import electron from 'electron';
const folder = 'artifacts/local/photo-proof';
await mkdir(folder, { recursive: true });
const url = 'https://images-assets.nasa.gov/image/KSC-99pp0310/KSC-99pp0310~large.jpg';
let photo;
try { photo = await readFile(folder + '/nasa-KSC-99pp0310.jpg'); } catch (error) {
  if (error.code !== 'ENOENT') throw error;
  const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error('NASA photo HTTP ' + response.status);
  photo = Buffer.from(await response.arrayBuffer()); await writeFile(folder + '/nasa-KSC-99pp0310.jpg', photo);
}
await writeFile(folder + '/SOURCE.json', JSON.stringify({ asset: 'NASA KSC-99pp0310 official portrait of Eileen Collins', url, sourcePage: 'https://www.nasa.gov/former-astronaut-eileen-collins/', licenseSource: 'https://www.nasa.gov/nasa-brand-center/images-and-media/', usage: 'Educational/informational software-feasibility test; generated movement; no endorsement or promotional use.', photoSha256: createHash('sha256').update(photo).digest('hex'), retrievedAt: new Date().toISOString() }, null, 2) + '\n');
await build({ entryPoints: ['tools/photo-proof-renderer.ts'], outfile: folder + '/runner.js', bundle: true, platform: 'browser', format: 'esm', sourcemap: true });
const child = spawn(electron, ['tools/photo-proof-main.cjs', ...process.argv.slice(2)], { stdio: 'inherit', windowsHide: true });
const timeout = setTimeout(() => child.kill(), 180000);
child.on('exit', code => { clearTimeout(timeout); process.exitCode = code ?? 1; });
