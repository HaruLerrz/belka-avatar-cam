import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const preparationOnly = args.includes('--download-only') || args.includes('--prepare-runtime');
if (!preparationOnly && !args.includes('--skip-build')) {
  for (const script of ['tools/prepare-models.mjs', 'tools/build.mjs']) {
    const result = spawnSync(process.execPath, [script], { cwd: root, stdio: 'inherit' });
    if (result.status !== 0) process.exit(result.status ?? 1);
  }
}
const result = spawnSync(process.env.BELKA_BUILD_PYTHON || 'python', ['tools/package.py', ...args.filter(arg => arg !== '--skip-build')], { cwd: root, stdio: 'inherit' });
if (result.error) console.error('Packaging requires Python 3.10+ on the developer machine. End-user packages include their own Python runtime.', result.error.message);
process.exitCode = result.status ?? 1;