import { spawnSync } from 'node:child_process';
import path from 'node:path';
import {MAX_DELIVERY_BYTES} from './release-budget.mjs';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
// This archived PyTorch layout measured 938,405,536 bytes before UI changes.
// Stop before build, staging, or runtime copying; it cannot meet the current download budget.
if(MAX_DELIVERY_BYTES<938_405_536){console.error('舊 PyTorch 完整封裝超過目前 200 MB 下載預算；已在建置／複製前停止。請使用完成驗證後的輕量封裝流程。');process.exit(1);}
if (!args.includes('--skip-build')) {
  const built = spawnSync(process.execPath, ['tools/build.mjs'], { cwd: root, stdio: 'inherit' });
  if (built.status !== 0) process.exit(built.status ?? 1);
}
const result = spawnSync(process.env.BELKA_BUILD_PYTHON || 'python', ['tools/package-native.py', ...args.filter(arg => arg !== '--skip-build')], { cwd: root, stdio: 'inherit' });
if (result.error) console.error(result.error.message);
process.exitCode = result.status ?? 1;
