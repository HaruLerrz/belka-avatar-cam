import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readFile } from 'node:fs/promises';
import path from 'node:path';

/** The installer name is fixed; manifests cannot redirect execution. */
export async function verifiedCameraInstaller(folder: string): Promise<string> {
  const manifestPath = path.join(folder, 'camera-installer-manifest.json');
  const manifestStat = await lstat(manifestPath);
  if (!manifestStat.isFile() || manifestStat.isSymbolicLink() || manifestStat.size > 16384) throw new Error('鏡頭安裝包資訊無效。');
  const value: unknown = JSON.parse(await readFile(manifestPath, 'utf8'));
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('鏡頭安裝包資訊無效。');
  const manifest = value as Record<string, unknown>;
  if (manifest.protocolVersion !== 1 || manifest.installerName !== 'BelkaAvatarCamCameraSetup.exe'
    || typeof manifest.installerSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(manifest.installerSha256)
    || typeof manifest.installerBytes !== 'number' || !Number.isSafeInteger(manifest.installerBytes)
    || manifest.installerBytes < 1 || manifest.installerBytes > 64 * 1024 * 1024) throw new Error('鏡頭安裝包資訊無效。');
  const filename = path.join(folder, 'BelkaAvatarCamCameraSetup.exe');
  const info = await lstat(filename);
  if (!info.isFile() || info.isSymbolicLink() || info.size !== manifest.installerBytes) throw new Error('鏡頭安裝包不完整，請重新安裝 Belka。');
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filename)) hash.update(chunk as Buffer);
  if (hash.digest('hex') !== manifest.installerSha256) throw new Error('鏡頭安裝包完整性檢查失敗，請重新安裝 Belka。');
  return filename;
}
