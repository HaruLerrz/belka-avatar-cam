import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import {extractPreparedZip,type NamedBytes} from '../../packages/avatar-core/src/prepared-bundle.js';

export interface MotionPreparationConfig {
  /** Trusted main-process paths only. Never accept these from renderer IPC. */
  pythonPath: string; scriptPath: string; sourceRoot: string; sourceReceipt: string;
  modelsRoot: string; workRoot: string; modelsReceipt?: string;
  device?: 'auto' | 'cpu' | 'cuda' | 'directml'; engine?: 'torch'|'onnx'; timeoutMs?: number;
  /** App-bound native patch generator; fixed core remains in the installed runtime. */
  nativeCamera?: boolean; coreRoot?: string;decodedReserveBytes?:0|3686400;withLookControl?:boolean;withLookCamera?:boolean;lookControlAddon?:boolean;lookCameraAddon?:boolean;speakingAddon?:boolean;expressionAddon?:boolean;
  /** Trusted immutable base-family binding, not an idle atlas addon. */
  expressionProfile?:{readonly level:1|2|3;readonly baseBundleSha256:string;readonly baseNeutralSha256:string};
  /** Development fixtures only. Normal users retain the finished avatar, not per-frame work folders. */
  keepJobFiles?: boolean;
}
export interface MotionPreparationProgress {
  stage: string; message: string; progress: number;
  clip?: string; frame?: number; total?: number; completed?: number; estimatedRemainingSeconds?: number;
}
export interface MotionPreparationInput {
  png: Uint8Array; landmarks: readonly Readonly<{ x: number; y: number; z: number; visibility?: number }>[];
  sourceId: string; sourceSha256: string;
  onProgress?: (progress: MotionPreparationProgress) => void; signal?: AbortSignal;baseNeutral?:{png:Uint8Array;rgbaSha256:string};baseIdle?:{png:Uint8Array;sha256:string;region:{x:number;y:number;width:number;height:number};columns:number};availableDecodedBytes?:number;baseExpression?:{png:Uint8Array;sha256:string;region:{x:number;y:number;width:number;height:number}};baseLookControl?:{png:Uint8Array;sha256:string;region:{x:number;y:number;width:number;height:number}};
}
export interface MotionPreparation {
  available(): Promise<{ available: boolean; reason?: string }>;
  prepare(input: MotionPreparationInput): Promise<NamedBytes[]>;
  cancel(): Promise<void>;
}
export class MotionPreparationError extends Error {
  constructor(readonly code: 'unavailable' | 'invalid-input' | 'busy' | 'cancelled' | 'timeout' | 'worker-failed' | 'invalid-output',
    message: string, readonly details?: Readonly<{ stderr: string; exitCode?: number;stage?:string;workerCode?:string;workerMessage?:string }>) {
    super(message); this.name = 'MotionPreparationError';
  }
}
const MAX_DURATION = 90 * 60 * 1000, MAX_PNG = 20 * 1024 * 1024, MAX_ZIP = 96 * 1024 * 1024;
const MAX_LINE = 16 * 1024, MAX_STDOUT = 4 * 1024 * 1024, MAX_STDERR = 8 * 1024 * 1024, STDERR_TAIL = 32768;
const MODEL_FILES = [
  'liveportrait/base_models/appearance_feature_extractor.pth', 'liveportrait/base_models/motion_extractor.pth',
  'liveportrait/base_models/warping_module.pth', 'liveportrait/base_models/spade_generator.pth',
  'liveportrait/retargeting_models/stitching_retargeting_module.pth',
] as const;
const clean = (text: string, max = 700): string => text.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, max);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const stageMessages: Readonly<Record<string,string>> = {
  initializing: '正在檢查本機動作備料元件與來源照片…',
  'source-cache': '人物特徵已整理，正在準備中性動作…',
  rendering: '正在準備中性人物動作影像，仍可取消…',
  validating: '正在核對動作圖集、中性銜接與來源…',
};
const inside = (parent: string, child: string): boolean => {
  const part = relative(parent, child); return Boolean(part) && part !== '..' && !part.startsWith('..' + sep) && !isAbsolute(part);
};
function invalidInput(): never { throw new MotionPreparationError('invalid-input', '照片或 478 點五官資料不完整，請重新選擇照片並分析。'); }
function inputSnapshot(input: MotionPreparationInput): { png: Uint8Array; width: number; height: number; landmarks: { x: number; y: number; z: number; visibility?: number }[]; sourceId: string; sourceSha256: string } {
  if (!(input.png instanceof Uint8Array) || input.png.byteLength < 33 || input.png.byteLength > MAX_PNG
    || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(input.sourceId)
    || !/^[a-f0-9]{64}$/.test(input.sourceSha256)) invalidInput();
  const png = input.png.slice(), header = Buffer.from(png.buffer, png.byteOffset, png.byteLength);
  if (!header.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) || header.readUInt32BE(8) !== 13 || header.toString('ascii', 12, 16) !== 'IHDR'
    || createHash('sha256').update(png).digest('hex') !== input.sourceSha256) invalidInput();
  let crc = 0xffffffff;
  for (const byte of png.subarray(12, 29)) { crc ^= byte; for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1; }
  if (((crc ^ 0xffffffff) >>> 0) !== header.readUInt32BE(29)) invalidInput();
  const width = header.readUInt32BE(16), height = header.readUInt32BE(20);
  if (width < 128 || height < 128 || width > 2048 || height > 2048 || width * height > 4 * 1024 * 1024
    || !Array.isArray(input.landmarks) || input.landmarks.length !== 478) invalidInput();
  const landmarks = input.landmarks.map(point => {
    if (!point || !finite(point.x) || point.x < 0 || point.x > 1 || !finite(point.y) || point.y < 0 || point.y > 1
      || !finite(point.z) || Math.abs(point.z) > 8 || (point.visibility !== undefined && (!finite(point.visibility) || point.visibility < 0 || point.visibility > 1))) invalidInput();
    return { x: point.x, y: point.y, z: point.z, ...(point.visibility === undefined ? {} : { visibility: point.visibility }) };
  });
  return { png, width, height, landmarks, sourceId: input.sourceId, sourceSha256: input.sourceSha256 };
}
/** Bound archive metadata without inflating assets. The motion-bundle parser validates actual entries afterwards. */
function inspectWorkerZip(bytes: Uint8Array, nativeCamera=false,withLookControl=false,addon:'look-control'|'look-camera'|'speaking'|'expression'|undefined=undefined,withLookCamera=false): void {
  const count=addon?2:nativeCamera?8+(withLookControl?1:0)+(withLookCamera?1:0):6;
  const expected=addon?new Set([addon+'.json',addon+'.png']):nativeCamera?new Set(['motion.json','source.png','neutral.png','idle.png','nod.png','look-left.png','look-right.png','speaking.png',...(withLookControl?['look-control.png']:[]),...(withLookCamera?['look-camera.png']:[])]):undefined;
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), end = b.length - 22;
  const bad = (): never => { throw new MotionPreparationError('invalid-output', '本機備料結果不完整，請重新製作人物動態。'); };
  if (end < 0 || b.length > MAX_ZIP || b.readUInt32LE(end) !== 0x06054b50 || b.readUInt16LE(end + 20) !== 0
    || b.readUInt16LE(end + 4) !== 0 || b.readUInt16LE(end + 6) !== 0 || b.readUInt16LE(end + 8) !== count || b.readUInt16LE(end + 10) !== count) bad();
  const centralSize = b.readUInt32LE(end + 12), centralOffset = b.readUInt32LE(end + 16);
  if (centralOffset + centralSize !== end) bad();
  let offset = centralOffset, unpacked = 0;
  const names = new Set<string>(), ranges: [number,number][] = [];
  for (let index = 0; index < count; index++) {
    if (offset + 46 > end || b.readUInt32LE(offset) !== 0x02014b50) bad();
    const flags = b.readUInt16LE(offset + 8), method = b.readUInt16LE(offset + 10);
    const packed = b.readUInt32LE(offset + 20), size = b.readUInt32LE(offset + 24), local = b.readUInt32LE(offset + 42);
    const nameSize = b.readUInt16LE(offset + 28), extraSize = b.readUInt16LE(offset + 30), commentSize = b.readUInt16LE(offset + 32);
    if ((flags & 1) !== 0 || ![0,8].includes(method) || size === 0xffffffff || packed === 0xffffffff || local === 0xffffffff
      || b.readUInt16LE(offset + 34) !== 0 || nameSize < 1 || nameSize > 128 || offset + 46 + nameSize + extraSize + commentSize > end) bad();
    if (b.subarray(offset + 46, offset + 46 + nameSize).some(byte => byte > 127)) bad();
    const name = b.toString('ascii', offset + 46, offset + 46 + nameSize);
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) || name.includes('..') || names.has(name.toLowerCase())) bad();
    if(expected&&!expected.has(name))bad();
    names.add(name.toLowerCase()); unpacked += size; if (unpacked > MAX_ZIP || nativeCamera&&size>32*1024*1024) bad();
    if (local + 30 > centralOffset || b.readUInt32LE(local) !== 0x04034b50 || b.readUInt16LE(local + 6) !== flags || b.readUInt16LE(local + 8) !== method) bad();
    const localName = b.readUInt16LE(local + 26), localExtra = b.readUInt16LE(local + 28), dataStart = local + 30 + localName + localExtra;
    if (localName !== nameSize || dataStart + packed > centralOffset
      || !b.subarray(local + 30, local + 30 + localName).equals(b.subarray(offset + 46, offset + 46 + nameSize))) bad();
    ranges.push([local, dataStart + packed]); offset += 46 + nameSize + extraSize + commentSize;
  }
  if (offset !== end) bad();
  ranges.sort((a,b) => a[0] - b[0]); if (ranges.some((range,index) => index > 0 && ranges[index - 1]![1] > range[0])) bad();
}
function inspectProfileBinding(bytes:Uint8Array,profile:NonNullable<MotionPreparationConfig['expressionProfile']>,source:{sourceId:string;sourceSha256:string;width:number;height:number},modelSha:string):void {
 const bad=():never=>{throw new MotionPreparationError('invalid-output','表情人物與原始照片、模型或父人物綁定不符；原人物保留。');};
 const fields=(v:unknown):Record<string,unknown>|undefined=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:undefined;
 let value:unknown;try{const files=extractPreparedZip(bytes),json=files.find(f=>f.name==='motion.json');if(!json||json.bytes.byteLength>256*1024)bad();value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(json!.bytes));}catch{return bad();}
 const m=fields(value),s=fields(m?.source),c=fields(s?.canonical),p=fields(m?.preparation),binding=fields(p?.expression_profile),frame=fields(m?.frame),clips=m?.clips;
 if(m?.kind!=='belka-motion-bundle'||m.schema_version!=='1.0.0'||s?.source_id!==source.sourceId||s.source_sha256!==source.sourceSha256||c?.width!==source.width||c.height!==source.height||frame?.width!==1280||frame.height!==720||p?.engine!=='LivePortrait'||p.source_revision!=='9b294b3d0536135442ea73cb01e6cb3ca7029dd3'||p.model_manifest_sha256!==modelSha||p.recipe_version!=='lp-native-camera-v5'||!binding||Object.keys(binding).sort().join(',')!=='base_bundle_sha256,base_neutral_sha256,level,version'||binding.version!=='lp-expression-profile-v1'||binding.level!==profile.level||binding.base_bundle_sha256!==profile.baseBundleSha256||binding.base_neutral_sha256!==profile.baseNeutralSha256||p.expression_version!==undefined||m.expression!==undefined||!Array.isArray(clips)||clips.length!==7)bad();
 const ids=(clips as unknown[]).map(c=>fields(c)?.id);if(new Set(ids).size!==7||['idle','nod','look-left','look-right','speaking','look-control','look-camera'].some(id=>!ids.includes(id)))bad();
}

async function removeOwnedJob(root:string,folder:string):Promise<void>{
 const base=await realpath(root),actual=await realpath(folder);if(actual!==resolve(folder)||!inside(base,actual)||!basename(actual).startsWith('motion-job-'))throw new Error('Unsafe motion job cleanup path');
 const pending=[actual];let count=0;while(pending.length){const parent=pending.pop()!;const info=await lstat(parent);if(info.isSymbolicLink())throw new Error('Motion cleanup refuses reparse paths');for(const child of await readdir(parent)){const target=join(parent,child);if(!inside(actual,target)||++count>50000)throw new Error('Motion cleanup bounds exceeded');const stat=await lstat(target);if(stat.isSymbolicLink())throw new Error('Motion cleanup refuses reparse paths');if(stat.isDirectory())pending.push(target);else if(!stat.isFile())throw new Error('Unknown motion cleanup entry');}}
 await rm(actual,{recursive:true,force:true,maxRetries:2});
}
interface Job { child?: ChildProcess; failure?: MotionPreparationError; finished: Promise<void>; finish: () => void; killTimer?: ReturnType<typeof setTimeout> }

/** Local-only, one-worker lifecycle. No discovery, fallback runtime, downloads, activation, or camera APIs. */
export function createMotionPreparation(config: MotionPreparationConfig): MotionPreparation {
  const paths = { pythonPath: config.pythonPath, scriptPath: config.scriptPath, sourceRoot: config.sourceRoot, sourceReceipt: config.sourceReceipt,
    modelsRoot: config.modelsRoot, modelsReceipt: config.modelsReceipt ?? join(dirname(config.modelsRoot), 'models-receipt.json'), workRoot: config.workRoot };
  if (Object.values(paths).some(value => typeof value !== 'string' || !isAbsolute(value) || /[\u0000-\u001f]/.test(value)))
    throw new Error('本機備料元件必須使用主程序固定的完整路徑。');
  const coreRoot=config.coreRoot??dirname(paths.scriptPath);
  if(!isAbsolute(coreRoot)||/[\u0000-\u001f]/.test(coreRoot))throw new Error('本機模型核心路徑無效。');
  if(config.nativeCamera&&(!config.coreRoot||!(config.engine==='onnx'?['cpu','directml']:['cpu','cuda']).includes(config.device??'')))throw new Error('720p 動態必須使用已確認的本機運算元件。');
  if(config.withLookCamera&&!config.withLookControl)throw new Error('視線素材需要對應的方向素材。');
  if([config.lookControlAddon,config.lookCameraAddon,config.speakingAddon,config.expressionAddon].filter(Boolean).length>1)throw new Error('一次只能更新一種人物動態。');
  if(config.decodedReserveBytes!==undefined&&![0,3686400].includes(config.decodedReserveBytes))throw new Error('本機動作解碼預留設定無效。');
  const requestedProfile=config.expressionProfile;
  if(requestedProfile!==undefined&&(!requestedProfile||typeof requestedProfile!=='object'||Array.isArray(requestedProfile)))throw new Error('完整表情人物設定無效。');
  if(requestedProfile&&(Object.keys(requestedProfile).sort().join(',')!=='baseBundleSha256,baseNeutralSha256,level'||![1,2,3].includes(requestedProfile.level)||!(/^[a-f0-9]{64}$/).test(requestedProfile.baseBundleSha256)||!(/^[a-f0-9]{64}$/).test(requestedProfile.baseNeutralSha256)||!config.nativeCamera||!config.withLookControl||!config.withLookCamera||config.decodedReserveBytes!==3686400||[config.lookControlAddon,config.lookCameraAddon,config.speakingAddon,config.expressionAddon].some(Boolean)))throw new Error('完整表情人物必須綁定原人物、固定level、七段動作與分層容量。');
  const profile=requestedProfile?Object.freeze({...requestedProfile}):undefined;
  const timeoutMs = config.timeoutMs ?? MAX_DURATION, device = config.device ?? 'auto';
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > MAX_DURATION || !['auto','cpu','cuda','directml'].includes(device)) throw new Error('本機備料設定無效。');
  const required = [paths.pythonPath, paths.scriptPath, paths.sourceReceipt, paths.modelsReceipt,
    ...['bank_math.py','neutral_math.py','proof.py','render_core.py'].map(file => join(coreRoot, file)),
    ...(config.nativeCamera?[join(coreRoot,'bank.py'),join(dirname(paths.scriptPath),'native_math.py'),join(dirname(paths.scriptPath),'speech-motion-v3.json'),join(dirname(paths.scriptPath),'speech-motion-v4.json'),join(dirname(paths.scriptPath),'speech-motion-v4-provenance.json')]:[]),
    join(paths.sourceRoot, 'src', 'live_portrait_wrapper.py'), join(paths.sourceRoot, 'src', 'config', 'models.yaml'),
    ...(config.engine==='onnx'?['appearance','motion','stitch','eye','lip','warping','generator'].map(role=>join(paths.modelsRoot,role+'.onnx')):MODEL_FILES.map(file => join(paths.modelsRoot, file)))];
  let current: Job | undefined;
  const available: MotionPreparation['available'] = async () => {
    try {
      const entries = await Promise.all(required.map(file => stat(file)));
      if (entries.some(entry => !entry.isFile() || entry.size === 0)) throw new Error('missing');
      return { available: true };
    } catch { return { available: false, reason: '本機神經動作備料元件尚未完整提供，請在程式中下載並安裝本機 AI 元件，再繼續製作人物動態。' }; }
  };
  const stop = (job: Job, error: MotionPreparationError): void => {
    job.failure ??= error;
    if (job.child) {
      job.child.kill('SIGTERM');
      job.killTimer ??= setTimeout(() => { job.child?.kill('SIGKILL'); }, 1500);
    }
  };
  const check = (job: Job): void => { if (job.failure) throw job.failure; };
  return {
    available,
    cancel: async () => {
      const job = current; if (!job) return;
      stop(job, new MotionPreparationError('cancelled', '動作備料已取消，原照片與既有素材均已保留。'));
      await job.finished;
    },
    async prepare(input): Promise<NamedBytes[]> {
      if (current) throw new MotionPreparationError('busy', '已有一項動作備料正在進行，請等待或取消後重試。');
      if (input.signal?.aborted) throw new MotionPreparationError('cancelled', '動作備料已取消，原照片與既有素材均已保留。');
      if(profile&&(input.baseNeutral!==undefined||input.baseIdle!==undefined||input.baseLookControl!==undefined||input.baseExpression!==undefined))throw new MotionPreparationError('invalid-input','完整表情人物必須重新生成同偏置中性影格，不接受舊中性PNG。');
      const snapshot = inputSnapshot(input);
      let baseNeutral:{png:Uint8Array;rgbaSha256:string}|undefined;
      if(config.lookControlAddon||config.lookCameraAddon||config.speakingAddon||config.expressionAddon){const b=input.baseNeutral;if(!config.nativeCamera||!b||!(b.png instanceof Uint8Array)||b.png.byteLength<33||b.png.byteLength>8*1024*1024||!(/^[a-f0-9]{64}$/).test(b.rgbaSha256))invalidInput();const header=Buffer.from(b.png);if(!header.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||header.readUInt32BE(16)!==1280||header.readUInt32BE(20)!==720)invalidInput();baseNeutral={png:b.png.slice(),rgbaSha256:b.rgbaSha256};}
      let baseLook:MotionPreparationInput['baseLookControl'];
      if(config.lookCameraAddon){const v=input.baseLookControl,r=v?.region;if(!v||!(v.png instanceof Uint8Array)||v.png.length<33||v.png.length>32*1024*1024||!(/^[a-f0-9]{64}$/).test(v.sha256)||createHash('sha256').update(v.png).digest('hex')!==v.sha256||!r||Object.keys(r).sort().join(',')!=='height,width,x,y'||Object.values(r).some(n=>!Number.isInteger(n))||r.x<0||r.y<0||r.width<1||r.height<1||r.x+r.width>1280||r.y+r.height>720)invalidInput();const h=Buffer.from(v.png);if(!h.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||h.readUInt32BE(16)!==r.width*4||h.readUInt32BE(20)!==r.height*4)invalidInput();baseLook={png:v.png.slice(),sha256:v.sha256,region:{...r}};}
      let baseIdle:MotionPreparationInput['baseIdle'];let availableDecodedBytes:number|undefined;
      if(config.expressionAddon){const v=input.baseIdle,r=v?.region,n=input.availableDecodedBytes;if(!v||!(v.png instanceof Uint8Array)||v.png.length<33||v.png.length>32*1024*1024||!(/^[a-f0-9]{64}$/).test(v.sha256)||createHash('sha256').update(v.png).digest('hex')!==v.sha256||!Number.isInteger(v.columns)||v.columns<1||v.columns>8||!r||Object.keys(r).sort().join(',')!=='height,width,x,y'||Object.values(r).some(n=>!Number.isInteger(n))||r.x<0||r.y<0||r.width<1||r.height<1||r.x+r.width>1280||r.y+r.height>720||!Number.isSafeInteger(n)||n!<=0||n!>96*1024*1024)invalidInput();const h=Buffer.from(v.png);if(!h.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||h.readUInt32BE(16)!==r.width*v.columns||h.readUInt32BE(20)!==r.height*Math.ceil(8/v.columns))invalidInput();baseIdle={png:v.png.slice(),sha256:v.sha256,region:{...r},columns:v.columns};availableDecodedBytes=n!;}
      let baseExpression:MotionPreparationInput['baseExpression'];
      if(input.baseExpression!==undefined){
       const v=input.baseExpression,r=v?.region,h=baseIdle?.region;
       if(!config.expressionAddon||!v||!(v.png instanceof Uint8Array)||v.png.length<33||v.png.length>32*1024*1024||!(/^[a-f0-9]{64}$/).test(v.sha256)||createHash('sha256').update(v.png).digest('hex')!==v.sha256||!r||Object.keys(r).sort().join(',')!=='height,width,x,y'||Object.values(r).some(n=>!Number.isInteger(n))||!h||r.x<h.x||r.y<h.y||r.width<1||r.height<1||r.x+r.width>h.x+h.width||r.y+r.height>h.y+h.height)invalidInput();
       const header=Buffer.from(v.png);if(!header.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||header.readUInt32BE(16)!==r.width*4||header.readUInt32BE(20)!==r.height*3)invalidInput();
       baseExpression={png:v.png.slice(),sha256:v.sha256,region:{...r}};
      }
      if(config.expressionAddon){const r=baseExpression?.region??baseIdle!.region;if(r.width*r.height*16*4>availableDecodedBytes!)throw new MotionPreparationError('invalid-input','待機表情素材超過96MiB剩餘容量，原人物保留。');}
      let finish!: () => void;
      const job: Job = { finished: new Promise<void>(resolve => { finish = resolve; }), finish: () => finish() };
      current = job;
      const abort = (): void => stop(job, new MotionPreparationError('cancelled', '動作備料已取消，原照片與既有素材均已保留。'));
      input.signal?.addEventListener('abort', abort, { once: true });
      if (input.signal?.aborted) abort();
      const deadline = setTimeout(() => stop(job, new MotionPreparationError('timeout', '本機動作備料已超過時間限制，已停止程序；原照片與既有素材均已保留。')), timeoutMs);
      let ownedFolder:string|undefined,ownedRoot:string|undefined,profileModelSha:string|undefined;
      try {
        const presence = await available(); check(job);
        if (!presence.available) throw new MotionPreparationError('unavailable', presence.reason!);
        if(profile){const before=await lstat(paths.modelsReceipt);check(job);if(!before.isFile()||before.isSymbolicLink()||before.size<1||before.size>1024*1024)throw new MotionPreparationError('unavailable','模型收據無效，原人物保留。');const receipt=await readFile(paths.modelsReceipt);check(job);const after=await lstat(paths.modelsReceipt);check(job);if(receipt.byteLength!==before.size||before.dev!==after.dev||before.ino!==after.ino||before.mtimeMs!==after.mtimeMs||before.size!==after.size)throw new MotionPreparationError('unavailable','模型收據已變更，請重新檢查元件。');profileModelSha=createHash('sha256').update(receipt).digest('hex');}
        await mkdir(paths.workRoot, { recursive: true }); check(job);
        const root = await realpath(paths.workRoot), folder = await mkdtemp(join(root, 'motion-job-'));ownedRoot=root;ownedFolder=folder;check(job);
        const inputRoot = join(folder, 'input'), outputRoot = join(folder, 'output');
        await mkdir(inputRoot);
        await writeFile(join(inputRoot, 'source.png'), snapshot.png, { flag: 'wx' });
        if(baseExpression)await writeFile(join(inputRoot,'base-expression.png'),baseExpression.png,{flag:'wx'});
        if(baseIdle)await writeFile(join(inputRoot,'base-idle.png'),baseIdle.png,{flag:'wx'});
        if(baseLook)await writeFile(join(inputRoot,'base-look.png'),baseLook.png,{flag:'wx'});
        if(baseNeutral)await writeFile(join(inputRoot,'base-neutral.png'),baseNeutral.png,{flag:'wx'});
        await writeFile(join(inputRoot, 'landmarks.json'), JSON.stringify({ width: snapshot.width, height: snapshot.height, source_sha256: snapshot.sourceSha256, landmarks: snapshot.landmarks }), { flag: 'wx' });
        check(job);
        const env: NodeJS.ProcessEnv = { ...process.env, PYTHONNOUSERSITE: '1', PYTHONUTF8: '1', PYTHONUNBUFFERED: '1', PYTHONDONTWRITEBYTECODE: '1', MPLBACKEND: 'Agg' };
        for (const key of ['PYTHONPATH','PYTHONHOME','PYTHONSTARTUP','PYTHONINSPECT','PYTHONBREAKPOINT']) delete env[key];
        const child = spawn(paths.pythonPath, [...(config.nativeCamera?['-I','-B','-X','utf8']:[]),'-u', paths.scriptPath,...(profile?['--phase','profile','--expression-profile-level',String(profile.level),'--base-bundle-sha256',profile.baseBundleSha256,'--base-neutral-sha256',profile.baseNeutralSha256,'--with-look-control']:baseNeutral?['--phase',config.expressionAddon?'expression':config.speakingAddon?'speaking':config.lookCameraAddon?'look-camera':'look-control','--base-neutral',join(inputRoot,'base-neutral.png'),'--base-neutral-rgba-sha256',baseNeutral.rgbaSha256]:config.withLookControl?['--with-look-control']:[]), ...(baseIdle?['--base-idle',join(inputRoot,'base-idle.png'),'--base-idle-sha256',baseIdle.sha256,'--base-idle-region',...['x','y','width','height'].map(k=>String(baseIdle!.region[k as keyof typeof baseIdle.region])),'--base-idle-columns',String(baseIdle.columns),'--available-decoded-bytes',String(availableDecodedBytes)]:[]), ...(baseExpression?['--base-expression',join(inputRoot,'base-expression.png'),'--base-expression-sha256',baseExpression.sha256,'--base-expression-region',...['x','y','width','height'].map(k=>String(baseExpression!.region[k as keyof typeof baseExpression.region]))]:[]), ...(baseLook?['--base-look-control',join(inputRoot,'base-look.png'),'--base-look-sha256',baseLook.sha256,'--base-look-region',...['x','y','width','height'].map(k=>String(baseLook!.region[k as keyof typeof baseLook.region]))]:[]),...(config.withLookCamera?['--with-look-camera']:[]), ...(config.nativeCamera?['--core-root',coreRoot,'--decoded-reserve-bytes',String(config.decodedReserveBytes??0)]:[]),...(config.engine==='onnx'?['--engine','onnx','--device-id','auto']:[]), '--source-root', paths.sourceRoot, '--source-receipt', paths.sourceReceipt,
          '--models-root', paths.modelsRoot, '--models-receipt', paths.modelsReceipt, '--input-root', inputRoot, '--image', join(inputRoot, 'source.png'),
          '--landmarks', join(inputRoot, 'landmarks.json'), '--source-id', snapshot.sourceId, '--source-sha256', snapshot.sourceSha256,
          '--output-root', folder, '--output', outputRoot, '--device', device, '--threads', '4'],
          { shell: false, windowsHide: true, cwd: folder, env, stdio: ['ignore','pipe','pipe'] });
        job.child = child;
        let line = '', stdoutBytes = 0, stderrBytes = 0, stderr = '', completed: { packPath: string } | undefined;
        const decoder = new StringDecoder('utf8'),stderrDecoder=new StringDecoder('utf8');
        let lastStage='starting-worker',workerFailure:{code:string;message:string}|undefined;
        const failureDetails=(error:MotionPreparationError,exitCode:number|null):MotionPreparationError=>new MotionPreparationError(error.code,error.message,{...error.details,stderr:clean(stderr,STDERR_TAIL),...(exitCode===null?{}:{exitCode}),stage:lastStage,...(workerFailure?{workerCode:workerFailure.code,workerMessage:workerFailure.message}:{})});
        const receipt = (raw: string): void => {
          if (job.failure || !raw.trim()) return;
          let value: unknown; try { value = JSON.parse(raw); } catch { throw new Error('invalid JSON'); }
          if (!value || typeof value !== 'object') throw new Error('invalid receipt');
          const event = value as Record<string, unknown>;
          if (completed) throw new Error('receipt after completion');
          if (event.event === 'progress') {
            if (typeof event.stage !== 'string' || event.stage.length > 128 || typeof event.message !== 'string' || event.message.length > 1500
              || !finite(event.progress) || event.progress < 0 || event.progress > 1) throw new Error('invalid progress');
            const progress: MotionPreparationProgress = { stage: clean(event.stage,128), message: stageMessages[event.stage] ?? clean(event.message), progress: event.progress };
            if (typeof event.clip === 'string' && event.clip.length <= 128) progress.clip = clean(event.clip,128);
            if (event.estimatedRemainingSeconds !== undefined) {
              if (!finite(event.estimatedRemainingSeconds) || event.estimatedRemainingSeconds < 0 || event.estimatedRemainingSeconds > 604800) throw new Error('invalid estimate');
              progress.estimatedRemainingSeconds = event.estimatedRemainingSeconds;
            }
            for (const key of ['frame','total','completed'] as const) {
              if (event[key] !== undefined) { if (!Number.isSafeInteger(event[key]) || (event[key] as number) < 0 || (event[key] as number) > 1000000) throw new Error('invalid count'); progress[key] = event[key] as number; }
            }
            lastStage=progress.stage;
            try { input.onProgress?.(progress); } catch { /* UI teardown must not interrupt child cleanup. */ }
          } else if (event.event === 'complete') {
            if (event.sourceSha256 !== snapshot.sourceSha256 || event.sourceId !== snapshot.sourceId || typeof event.packPath !== 'string' || event.packPath.length > 32768 || !isAbsolute(event.packPath)) throw new Error('invalid completion');
            completed = { packPath: event.packPath };
          } else if (event.event === 'failed') {
            if(typeof event.code!=='string'||!/^[A-Za-z][A-Za-z0-9._-]{0,127}$/.test(event.code)||typeof event.message!=='string'||event.message.length>12000)throw new Error('invalid failure receipt');
            workerFailure={code:clean(event.code,128),message:clean(event.message,2048)};
            stop(job, new MotionPreparationError('worker-failed', '本機動作備料失敗，請保留診斷資訊後重試。'));
          } else throw new Error('unknown receipt');
        };
        const consume = (text: string): void => {
          line += text;
          let newline: number;
          while ((newline = line.indexOf('\n')) >= 0) { if (newline > MAX_LINE) throw new Error('long receipt'); receipt(line.slice(0,newline)); line = line.slice(newline + 1); }
          if (line.length > MAX_LINE) throw new Error('long receipt');
        };
        await new Promise<void>((yes,no) => {
          child.stdout.on('data', (chunk: Buffer) => {
            try { stdoutBytes += chunk.length; if (stdoutBytes > MAX_STDOUT) throw new Error('stdout limit'); consume(decoder.write(chunk)); }
            catch { stop(job, new MotionPreparationError('invalid-output', '本機備料程序回覆不完整，已停止；請重新準備。')); }
          });
          child.stderr.on('data', (chunk: Buffer) => { stderrBytes += chunk.length; stderr = (stderr + stderrDecoder.write(chunk)).slice(-STDERR_TAIL); if (stderrBytes > MAX_STDERR) stop(job, new MotionPreparationError('worker-failed', '本機備料程序回報過多錯誤，已停止；請檢查診斷資訊。')); });
          child.once('error', error => { workerFailure={code:'SpawnError',message:clean(error.message,2048)};stop(job, new MotionPreparationError('worker-failed', '本機備料程序無法啟動，請檢查完整安裝包後重試。')); });
          child.once('close', code => {
            if (job.killTimer) clearTimeout(job.killTimer);
            stderr=(stderr+stderrDecoder.end()).slice(-STDERR_TAIL);
            try { consume(decoder.end()); if (line.trim()) receipt(line); } catch { job.failure ??= new MotionPreparationError('invalid-output', '本機備料程序回覆不完整，請重新準備。'); }
            if (job.failure) {job.failure=failureDetails(job.failure,code);no(job.failure);}
            else if (code !== 0 || !completed) no(failureDetails(new MotionPreparationError('worker-failed', '本機動作備料未完成，請保留診斷資訊後重試。'),code));
            else yes();
          });
        });
        check(job);
        const outputInfo = await lstat(outputRoot);
        if (!outputInfo.isDirectory() || outputInfo.isSymbolicLink() || (await realpath(outputRoot)) !== resolve(outputRoot) || !inside(folder, outputRoot) || !completed) throw new MotionPreparationError('invalid-output', '本機動作包位置不正確，請重新準備。');
        const packPath = completed.packPath, packInfo = await lstat(packPath), actual = await realpath(packPath);
        if (!inside(outputRoot, actual) || actual !== resolve(packPath) || packInfo.isSymbolicLink() || !packInfo.isFile() || packInfo.size < 22 || packInfo.size > MAX_ZIP) throw new MotionPreparationError('invalid-output', '本機動作包位置或大小不正確，請重新準備。');
        const bytes = new Uint8Array(await readFile(actual)); check(job); inspectWorkerZip(bytes,config.nativeCamera,config.withLookControl,config.expressionAddon?'expression':config.speakingAddon?'speaking':config.lookCameraAddon?'look-camera':config.lookControlAddon?'look-control':undefined,config.withLookCamera);
        if(profile)inspectProfileBinding(bytes,profile,snapshot,profileModelSha!);check(job);
        return [{ name: 'motion.zip', bytes }];
      } catch (error) {
        if (error instanceof MotionPreparationError) throw error;
        throw new MotionPreparationError('worker-failed', '無法完成本機動作備料，請保留診斷資訊並檢查完整安裝包後重試。');
      } finally {
        clearTimeout(deadline); if (job.killTimer) clearTimeout(job.killTimer);
        input.signal?.removeEventListener('abort', abort);
        if(ownedFolder&&ownedRoot&&!config.keepJobFiles){try{await removeOwnedJob(ownedRoot,ownedFolder);}catch{try{await writeFile(join(ownedRoot,'last-cleanup-warning.json'),JSON.stringify({at:new Date().toISOString(),message:'暫存清理未完成，請先關閉程式後重試。',folder:ownedFolder})+'\n');}catch{/* Never hide the original preparation result. */}}}
        if (current === job) current = undefined;
        job.finish();
      }
    },
  };
}
