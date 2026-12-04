import { build } from 'esbuild';
import { readdir, mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
const tests = (await readdir('packages/avatar-core/test')).filter(name => name.endsWith('.test.ts'));
if (!tests.length) throw new Error('No tests found');
await mkdir('build/test', { recursive: true });
for (const test of tests) {
  await build({ entryPoints: ['packages/avatar-core/test/' + test], outfile: 'build/test/' + test.replace(/\.ts$/, '.mjs'), bundle: true, platform: 'node', format: 'esm', packages: 'external' });
}
const result = spawnSync(process.execPath, ['--test', ...tests.map(name => 'build/test/' + name.replace(/\.ts$/, '.mjs'))], { stdio: 'inherit' });
process.exitCode = result.status ?? 1;
