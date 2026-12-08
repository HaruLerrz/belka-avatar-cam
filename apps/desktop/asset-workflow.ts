import { clipboard, dialog, ipcMain, nativeImage, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { createHash } from 'node:crypto';
import {
  AssetBundleError, BUNDLE_LIMITS, assetInstructions, assetCorrectionInstructions, buildAssetWorkpack, importPreparedPhotoResult,
  validateWorkflowSource, type DecodeImage, type GeneratedInputs, type NamedBytes, type WorkflowSource,
} from '../../packages/avatar-core/src/prepared-bundle.js';
import {bodyLayerPersonInstructions,bodyLayerRoomInstructions} from '../../packages/avatar-core/src/body-layer-instructions.js';
export type { GeneratedInputs } from '../../packages/avatar-core/src/prepared-bundle.js';

export interface AssetWorkflowOptions {
  writeExport?: (file:string,bytes:Uint8Array)=>Promise<void>;
  getWindow: () => BrowserWindow | null;
  getSource: () => WorkflowSource | null;
}
const decodeImage: DecodeImage = bytes => {
  const image = nativeImage.createFromBuffer(Buffer.from(bytes));
  if (image.isEmpty()) throw new AssetBundleError('圖片無法解碼。');
  const size = image.getSize();
  const bitmap = image.toBitmap();
  if (bitmap.byteLength !== size.width * size.height * 4) throw new AssetBundleError('圖片位元組尺寸不符。');
  let hasTransparentPixel = false, hasVisiblePixel = false;
  for (let i = 3; i < bitmap.byteLength; i += 4) {
    const alpha = bitmap[i]!;
    if (alpha < 255) hasTransparentPixel = true;
    if (alpha > 0) hasVisiblePixel = true;
    if (hasTransparentPixel && hasVisiblePixel) break;
  }
  return { ...size, hasTransparentPixel, hasVisiblePixel };
};
const channels = ['assets:instructions', 'assets:copy-instructions', 'assets:body-instructions', 'assets:copy-body-instructions', 'assets:export', 'assets:import', 'assets:import-files', 'assets:report-issue'] as const;

/** Register once in trusted main. No network calls, native-path IPC, or implicit image upload. */
export function registerAssetWorkflow(options: AssetWorkflowOptions): () => void {
  let lastImportIssue: { sourceKey: string; reason: string } | undefined;
  const keyOf = (source: WorkflowSource): string => JSON.stringify({ metadata: source.metadata, goal: source.goal ?? 'eyelids' });
  const rememberIssue = (source: WorkflowSource, error: unknown): void => {
    const reason = error instanceof AssetBundleError ? error.message : source.goal === 'body-layer' ? '請一起提供真正透明的人物PNG與完整空房間PNG，或包含這兩張圖的ZIP。不需要JSON。' : source.goal === 'photo-repair' ? '檔案讀取失敗或內容不完整，請重新提供完整不透明的人像 PNG。' : '檔案讀取失敗或內容不完整，請重新匯出完整的 PNG 與 result.json。';
    lastImportIssue = { sourceKey: keyOf(source), reason: reason.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 800) };
  };
  const instructionsFor = (source: WorkflowSource): string =>
    lastImportIssue?.sourceKey === keyOf(source)
      ? assetCorrectionInstructions(source.metadata, lastImportIssue.reason, source.goal)
      : assetInstructions(source.metadata, source.goal);
  const trusted = (event: IpcMainInvokeEvent): BrowserWindow => {
    const window = options.getWindow();
    const frame = event.senderFrame;
    if (!window || window.isDestroyed() || event.sender !== window.webContents || !frame
      || frame.processId !== window.webContents.mainFrame.processId
      || frame.routingId !== window.webContents.mainFrame.routingId
      || !frame.url.startsWith('belka://app/')) throw new AssetBundleError('無效的素材操作來源。');
    return window;
  };
  const sourceSnapshot = (): WorkflowSource => {
    const source = options.getSource();
    if (!source) { lastImportIssue = undefined; throw new AssetBundleError('請先選一張照片，再複製提示詞或匯出素材工作包。'); }
    validateWorkflowSource(source, decodeImage); // Bound all image/geometry inputs before deep cloning.
    const snapshot: WorkflowSource = { png: source.png.slice(), metadata: {
      source_id: source.metadata.source_id, source_sha256: source.metadata.source_sha256,
      canonical: { ...source.metadata.canonical },
    }, ...(source.goal === undefined ? {} : { goal: source.goal }),
      ...(source.regions === undefined ? {} : { regions: source.regions.map(region => ({ region_id: region.region_id, box: [...region.box] as const, polygon: region.polygon.map(point => [...point] as const) })) }),
      ...(source.masks === undefined ? {} : { masks: Object.fromEntries(Object.entries(source.masks).map(([name, bytes]) => [name, bytes.slice()])) }),
    };
    if (lastImportIssue && lastImportIssue.sourceKey !== keyOf(snapshot)) lastImportIssue = undefined;
    return snapshot;
  };
  const stillCurrent = (source: WorkflowSource): void => {
    const current = options.getSource();
    if (!current || (current.goal ?? 'eyelids') !== (source.goal ?? 'eyelids') || current.metadata.source_id !== source.metadata.source_id
      || current.metadata.source_sha256 !== source.metadata.source_sha256
      || current.metadata.canonical.width !== source.metadata.canonical.width
      || current.metadata.canonical.height !== source.metadata.canonical.height
      || createHash('sha256').update(current.png).digest('hex') !== source.metadata.source_sha256) {
      throw new AssetBundleError('目前照片已變更，請使用目前照片的工作包重新匯入。');
    }
  };
  const importFiles = (files: readonly NamedBytes[], source: WorkflowSource, label: string): GeneratedInputs => {
    try {
      stillCurrent(source);
      const imported = importPreparedPhotoResult(files, source, decodeImage, label);
      stillCurrent(source);
      lastImportIssue = undefined;
      return Object.assign(imported, { originalSource: { ...source.metadata, canonical: { ...source.metadata.canonical } } });
    } catch (error) { rememberIssue(source, error); throw error; }
  };
  ipcMain.handle('assets:report-issue', (event, issue: unknown) => {
    trusted(event);
    const reasons = {
      'generated-alignment': '程式無法可靠地將生成素材對齊目前人像。請保留對應主要人像的原始臉部位置、頭部大小、姿態及眼口相對位置；閉眼圖只將雙眼自然閉合。可使用工具原生解析度，請維持同一構圖與五官位置，重交整張 PNG 與相同來源的 result.json。不要要求使用者手動縮放、裁切、對齊、修圖或編輯 JSON。',
      'closed-eyes-not-closed': '閉眼素材的雙眼仍未自然閉合，無法啟用眨眼。請只將雙眼自然閉合，保留對應主要人像的原始臉部位置、頭部大小、姿態、嘴巴及背景；請確認兩眼確實閉合。重交整張 PNG 與相同來源的 result.json，由程式自動對齊；不要要求使用者手動修改圖片或 JSON。',
    } as const;
    if (typeof issue !== 'string' || !Object.hasOwn(reasons, issue)) throw new AssetBundleError('不支援的素材修正原因。');
    const source = sourceSnapshot();
    lastImportIssue = { sourceKey: keyOf(source), reason: reasons[issue as keyof typeof reasons] };
    return '已準備素材修正提示，請再按「複製提示詞」交給原素材工具重做。';
  });
  ipcMain.handle('assets:instructions', event => {
    trusted(event);
    return instructionsFor(sourceSnapshot());
  });
  ipcMain.handle('assets:copy-instructions', async event => {
    trusted(event);
    await clipboard.writeText(instructionsFor(sourceSnapshot()));
    return '已複製指令；請再儲存參考照片，將照片一起附給 AI。';
  });
  const bodyInstructionsFor=(source:WorkflowSource,role:unknown):string=>{
    if(source.goal!=='body-layer')throw new AssetBundleError('請先確認完整場景，進入第 2 階段後再複製拆圖指令。');
    if(role!=='person'&&role!=='room')throw new AssetBundleError('不支援的拆圖指令。');
    return role==='person'?bodyLayerPersonInstructions(source.metadata):bodyLayerRoomInstructions(source.metadata);
  };
  ipcMain.handle('assets:body-instructions',(event,role:unknown)=>{trusted(event);return bodyInstructionsFor(sourceSnapshot(),role);});
  ipcMain.handle('assets:copy-body-instructions',async(event,role:unknown)=>{
    trusted(event);const source=sourceSnapshot(),text=bodyInstructionsFor(source,role);stillCurrent(source);
    await clipboard.writeText(text);stillCurrent(source);return text;
  });
  ipcMain.handle('assets:export', async event => {
    const window = trusted(event);
    const source = sourceSnapshot();
    const photoReference = source.goal === 'photo-repair'||source.goal === 'body-layer';
    const result = await dialog.showSaveDialog(window, {
      title: photoReference ? '儲存給 AI 的參考照片' : '匯出 AI 素材工作包',
      defaultPath: photoReference ? 'source.png' : `belka-avatar-workpack-${Date.now()}.zip`,
      filters: [{ name: photoReference ? '參考照片 PNG' : 'AI 素材工作包', extensions: [photoReference ? 'png' : 'zip'] }],
    });
    if (result.canceled || !result.filePath) return null;
    stillCurrent(source);
    // Ordinary photo preparation needs a directly attachable image, never an archive.
    const bytes = photoReference ? source.png : buildAssetWorkpack(source, decodeImage);
    await (options.writeExport ?? writeFile)(result.filePath, bytes);
    return basename(result.filePath);
  });
  ipcMain.handle('assets:import', async event => {
    const window = trusted(event);
    const source = sourceSnapshot();
    try {
    const result = await dialog.showOpenDialog(window, {
      title: source.goal === 'body-layer' ? '一起選透明人物與空房間兩張PNG，或包含它們的ZIP' : source.goal === 'photo-repair' ? '匯入 AI 生成的人像 PNG，或進階 ZIP／PNG＋JSON' : '匯入 AI 回傳的 ZIP 或整組 PNG 與 JSON', properties: ['openFile', 'multiSelections'],
      filters: [{ name: '素材 ZIP／PNG／JSON', extensions: ['zip', 'png', 'json'] }],
    });
    if (result.canceled || !result.filePaths.length) return null;
    if (result.filePaths.length > BUNDLE_LIMITS.files) throw new AssetBundleError('一次最多選擇 20 個檔案。');
    const stats = await Promise.all(result.filePaths.map(path => stat(path)));
    if (stats.some(file => !file.isFile() || file.size > BUNDLE_LIMITS.fileBytes)
      || stats.reduce((sum, file) => sum + file.size, 0) > BUNDLE_LIMITS.expandedBytes) throw new AssetBundleError('檔案大小超過每檔 32 MB 或總計 96 MB。');
    const files = await Promise.all(result.filePaths.map(async path => ({ name: basename(path), bytes: await readFile(path) })));
    const label = files.length === 1 ? files[0]!.name : 'AI 素材（多個檔案）';
    return importFiles(files, source, label);
    } catch (error) { rememberIssue(source, error); throw error; }
  });
  ipcMain.handle('assets:import-files', (event, input: unknown) => {
    trusted(event);
    const source = sourceSnapshot();
    try {
    if (!Array.isArray(input) || input.length < 1 || input.length > BUNDLE_LIMITS.files) throw new AssetBundleError('一次請拖入 1–20 個檔案。');
    const files: NamedBytes[] = input.map((value: unknown) => {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new AssetBundleError('拖放檔案格式不符。');
      const file = value as Record<string, unknown>;
      if (Object.keys(file).some(key => key !== 'name' && key !== 'bytes') || typeof file.name !== 'string'
        || !(file.bytes instanceof Uint8Array) || !['.png', '.json', '.zip'].includes(extname(file.name).toLowerCase())) throw new AssetBundleError('請拖入生成的人像 PNG，或進階素材 ZIP／PNG 與 JSON；不接受檔案路徑或網址。');
      return { name: file.name, bytes: file.bytes };
    });
    return importFiles(files, source, files.length === 1 ? files[0]!.name : 'AI 素材（拖放檔案）');
    } catch (error) { rememberIssue(source, error); throw error; }
  });
  return () => { for (const channel of channels) ipcMain.removeHandler(channel); };
}
