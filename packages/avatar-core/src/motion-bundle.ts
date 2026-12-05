import {createHash} from 'node:crypto';
import {Ajv2020} from 'ajv/dist/2020.js';
import motionBundleSchema from '../../../schemas/motion-bundle.schema.json' with {type:'json'};
import {BUNDLE_LIMITS,extractPreparedZip,validateWorkflowSource,type NamedBytes} from './prepared-bundle.js';
import type {SourceMetadata} from './asset-plan.js';

export {motionBundleSchema};
import {MOTION_CLIP_IDS,REQUIRED_MOTION_CLIP_IDS,type MotionClipId,type RequiredMotionClipId} from './motion-clips.js';
export {MOTION_CLIP_IDS,REQUIRED_MOTION_CLIP_IDS,hasSpeaking,type MotionClipId,type RequiredMotionClipId} from './motion-clips.js';
type ClipValues<T>=Record<RequiredMotionClipId,T>&Partial<Record<'speaking',T>>;
export interface MotionRegion {readonly x:number;readonly y:number;readonly width:number;readonly height:number}
export interface MotionNativeComposition {
 readonly mode:'native-patches-v1';readonly neutral:{readonly file:'neutral.png';readonly sha256:string};readonly direction_semantics:'subject-relative';
}
export interface MotionClipManifest {
 readonly id:MotionClipId;readonly file:string;readonly sha256:string;
 /** Includes an exact duplicate of the shared neutral anchor at both endpoints. */
 readonly frame_count:number;readonly fps:number;readonly columns:number;readonly rows:number;
 /** Native patch bundles bind each cell to this exact crop of the full neutral image. */
 readonly region?:MotionRegion;readonly neutral_frame_sha256?:string;
}
export interface MotionManifest {
 readonly schema_version:'1.0.0';readonly kind:'belka-motion-bundle';readonly source:SourceMetadata;
 readonly frame:{readonly width:number;readonly height:number};readonly neutral_frame_sha256:string;
 readonly composition?:MotionNativeComposition;
 readonly preparation:{readonly engine:'LivePortrait';readonly source_revision:string;readonly model_manifest_sha256:string;readonly recipe_version:string};
 readonly clips:readonly MotionClipManifest[];
}
export interface DecodedMotionPng {readonly width:number;readonly height:number;readonly rgba:Uint8Array}
export interface MotionBundle {
 readonly manifest:MotionManifest;readonly sourcePng:Uint8Array;
 readonly neutral?:{readonly png:Uint8Array;readonly width:number;readonly height:number};
 readonly atlases:ClipValues<{readonly png:Uint8Array;readonly width:number;readonly height:number}>;
 readonly stats:{readonly decodedBytes:number;readonly distinctFrames:ClipValues<number>};
 readonly warnings:readonly string[];
}
export interface MotionBundleImportOptions {
 /** Actual decoding, RGBA8 top-down row-major. Convert native BGRA before returning. */
 readonly decodePng:(png:Uint8Array)=>DecodedMotionPng;
 readonly expectedSource?:SourceMetadata;
}
export const MOTION_BUNDLE_LIMITS={...BUNDLE_LIMITS,files:8,decodedBytes:96*1024*1024,clipFrames:240,clipSeconds:20} as const;
export class MotionBundleError extends Error {constructor(message:string){super(message);this.name='MotionBundleError';}}
const fail=(reason:string):never=>{throw new MotionBundleError(reason);};
const validate=new Ajv2020({strict:true,allErrors:true,ownProperties:true}).compile<MotionManifest>(motionBundleSchema);
const textDecoder=new TextDecoder('utf-8',{fatal:true});
const sameSource=(a:SourceMetadata,b:SourceMetadata):boolean=>a.source_id===b.source_id&&a.source_sha256===b.source_sha256&&a.canonical.width===b.canonical.width&&a.canonical.height===b.canonical.height;

/** Hash one grid cell in canonical top-down RGBA8 order; atlas padding/row stride never enter it. */
function frameHash(image:DecodedMotionPng,index:number,columns:number,width:number,height:number):string{
 const digest=createHash('sha256'),x=(index%columns)*width,y=Math.floor(index/columns)*height;
 for(let row=0;row<height;row++){const offset=((y+row)*image.width+x)*4;digest.update(image.rgba.subarray(offset,offset+width*4));}
 return digest.digest('hex');
}
function cropHash(image:DecodedMotionPng,region:MotionRegion):string{
 const digest=createHash('sha256');
 for(let row=0;row<region.height;row++){const offset=((region.y+row)*image.width+region.x)*4;digest.update(image.rgba.subarray(offset,offset+region.width*4));}
 return digest.digest('hex');
}
function clipFrameSize(manifest:MotionManifest,clip:MotionClipManifest):{width:number;height:number}{return manifest.composition?clip.region!:manifest.frame;}
function flatFiles(input:readonly NamedBytes[]):Map<string,Uint8Array>{
 if(!Array.isArray(input)||input.length<1||input.length>MOTION_BUNDLE_LIMITS.files)fail('請提供動態 ZIP 或完整的六至八個工作包檔案。');
 const first=input[0];
 const files=input.length===1&&first&&typeof first.name==='string'&&first.name.toLowerCase().endsWith('.zip')
  ?extractPreparedZip(first.bytes):input;
 if(files.length>MOTION_BUNDLE_LIMITS.files)fail('動態包最多只能包含八個平面檔案。');
 const result=new Map<string,Uint8Array>();let expanded=0;
 for(const file of files){
  if(!file||typeof file.name!=='string'||!['motion.json','source.png','neutral.png',...MOTION_CLIP_IDS.map(id=>id+'.png')].includes(file.name)
   ||!(file.bytes instanceof Uint8Array)||file.bytes.byteLength===0)fail('動態包只能包含 motion.json、source.png、四張必要動作圖集、選用的 speaking.png 與原生局部動態的 neutral.png；不接受路徑、網址、命令或其他檔案。');
  if(result.has(file.name))fail('動態包包含重複檔名。');
  expanded+=file.bytes.byteLength;
  if(file.bytes.byteLength>BUNDLE_LIMITS.fileBytes||expanded>BUNDLE_LIMITS.expandedBytes)fail('動態包超過每檔 32 MB 或總計 96 MB 上限。');
  result.set(file.name,file.bytes);
 }
 if(result.size!==6&&result.size!==7&&result.size!==8)fail('動態包不完整，請提供 motion.json、source.png 與 idle／nod／look-left／look-right PNG；說話包另含 speaking.png。');
 return result;
}
/** Strict import only. Passing proves bytes/layout/anchors, never neutral appearance or animation quality. */
export function importMotionBundle(input:readonly NamedBytes[],options:MotionBundleImportOptions):MotionBundle{
 if(typeof options?.decodePng!=='function')fail('缺少本機 PNG 解碼器。');
 let files:Map<string,Uint8Array>;
 try{files=flatFiles(input);}catch(error){if(error instanceof MotionBundleError)throw error;return fail(error instanceof Error?error.message:'ZIP 無法完整解開。');}
 const json=files.get('motion.json')??fail('動態包不完整，缺少 motion.json。');
 if(json.byteLength>BUNDLE_LIMITS.jsonBytes)fail('動態 manifest 超過 256 KB。');
 let value:unknown;try{value=JSON.parse(textDecoder.decode(json));}catch{return fail('motion.json 無法解析。');}
 if(!validate(value))fail('動態 manifest 格式不符：'+(validate.errors?.[0]?.instancePath||'/')+' '+(validate.errors?.[0]?.message||''));
 const manifest=value as MotionManifest;
 const native=manifest.composition;
 const expectedFiles=new Set(['motion.json','source.png',...(native?[native.neutral.file]:[]),...manifest.clips.map(clip=>clip.file)]);
 if(files.size!==expectedFiles.size||[...expectedFiles].some(name=>!files.has(name)))fail('動態包不完整或圖集檔案與 manifest 不符。');
 if(manifest.frame.width*9!==manifest.frame.height*16)fail('動態影格尺寸須為支援的 16:9 畫質。');
 if(options.expectedSource&&!sameSource(manifest.source,options.expectedSource))fail('動態工作包屬於其他照片或舊的來源。');
 const byId=new Map<MotionClipId,MotionClipManifest>();let decodedBytes=manifest.source.canonical.width*manifest.source.canonical.height*4+(native?manifest.frame.width*manifest.frame.height*4:0);
 for(const clip of manifest.clips){
  if(byId.has(clip.id)||clip.file!==clip.id+'.png')fail('動態 clip ID 重複或圖集檔名與動作不符。');
  if(clip.frame_count>clip.columns*clip.rows||clip.rows!==Math.ceil(clip.frame_count/clip.columns))fail('圖集格數與實際影格數不一致。');
  if((clip.frame_count-1)/clip.fps>MOTION_BUNDLE_LIMITS.clipSeconds)fail('單段動態超過 20 秒。');
  if(native){
   const region=clip.region!;
   if(region.x+region.width>manifest.frame.width||region.y+region.height>manifest.frame.height)fail('原生動態 region 超出完整中性影格範圍。');
  }
  const size=clipFrameSize(manifest,clip),width=clip.columns*size.width,height=clip.rows*size.height;
  if(width>16384||height>16384||width*height>BUNDLE_LIMITS.imagePixels)fail('動態圖集解碼尺寸超過安全上限。');
  decodedBytes+=width*height*4;byId.set(clip.id,clip);
 }
 if(REQUIRED_MOTION_CLIP_IDS.some(id=>!byId.has(id)))fail('動態包缺少必要動作。');
 if(decodedBytes>MOTION_BUNDLE_LIMITS.decodedBytes)fail('動態包實際解碼預算超過 96 MB。');
 const decode=(png:Uint8Array,metadata:SourceMetadata):DecodedMotionPng=>{
  let decoded:DecodedMotionPng|undefined;
  try{validateWorkflowSource({png,metadata},bytes=>{
   decoded=options.decodePng(bytes);
   if(!decoded||!(decoded.rgba instanceof Uint8Array)||decoded.rgba.byteLength!==decoded.width*decoded.height*4)fail('PNG 解碼器未提供完整 RGBA8 像素。');
   let transparent=false,visible=false;for(let i=3;i<decoded.rgba.length;i+=4){if(decoded.rgba[i]!==255)transparent=true;if(decoded.rgba[i]!==0)visible=true;}
   return {width:decoded.width,height:decoded.height,hasTransparentPixel:transparent,hasVisiblePixel:visible};
  });}catch(error){return fail(error instanceof Error?error.message:'PNG 無法完整解碼。');}
  return decoded!;
 };
 const sourcePng=files.get('source.png')!;decode(sourcePng,manifest.source);
 let neutral:MotionBundle['neutral'],neutralDecoded:DecodedMotionPng|undefined;
 if(native){
  const png=files.get(native.neutral.file)!;
  neutralDecoded=decode(png,{source_id:'motion-full-neutral',source_sha256:native.neutral.sha256,canonical:manifest.frame});
  for(let i=3;i<neutralDecoded.rgba.length;i+=4)if(neutralDecoded.rgba[i]!==255)fail('原生完整中性影格必須是不透明的 1280x720 PNG。');
  if(createHash('sha256').update(neutralDecoded.rgba).digest('hex')!==manifest.neutral_frame_sha256)fail('完整中性影格 RGBA 雜湊與中性錨點不符。');
  neutral={png:png.slice(),width:neutralDecoded.width,height:neutralDecoded.height};
 }
 const atlases={} as MotionBundle['atlases'],distinctFrames={} as ClipValues<number>;
 for(const id of MOTION_CLIP_IDS){
  const clip=byId.get(id);if(!clip)continue;
  const size=clipFrameSize(manifest,clip),png=files.get(clip.file)!,width=clip.columns*size.width,height=clip.rows*size.height;
  const anchorHash=native?cropHash(neutralDecoded!,clip.region!):manifest.neutral_frame_sha256;
  if(native&&clip.neutral_frame_sha256!==anchorHash)fail(id+' 的中性裁切雜湊與完整中性影格不符。');
  const decoded=decode(png,{source_id:'motion-atlas-'+id,source_sha256:clip.sha256,canonical:{width,height}});
  for(let i=3;i<decoded.rgba.length;i+=4)if(decoded.rgba[i]!==255)fail('動態圖集必須是不透明的完整影格，不能有透明缺口。');
  const unique=new Set<string>();
  for(let index=0;index<clip.columns*clip.rows;index++){
   const digest=frameHash(decoded,index,clip.columns,size.width,size.height);
   if(index===0||index>=clip.frame_count-1){if(digest!==anchorHash)fail(id+' 的首尾或填充格不是同一中性錨點。');}
   if(index<clip.frame_count)unique.add(digest);
  }
  if(unique.size<2)fail(id+' 的所有影格完全相同，沒有實際像素動態。');
  distinctFrames[id]=unique.size;atlases[id]={png:png.slice(),width,height};
 }
 return {manifest:JSON.parse(JSON.stringify(manifest)) as MotionManifest,sourcePng:sourcePng.slice(),...(neutral?{neutral}:{}),atlases,stats:{decodedBytes,distinctFrames},warnings:[
  '已核對來源、圖集雜湊、實際尺寸與共用中性首尾；仍須確認人物相似度、中性閉嘴、背景及完整動態品質。',
  '播放使用預生成影格，不需 Python 或 CUDA；格式驗證不代表 GUI、目標平台或會議軟體已通過驗收。',
 ]};
}

/** Plain byte copies for persistence/export. Import the returned files again at trust boundaries. */
export function motionBundleFiles(bundle:MotionBundle):NamedBytes[]{
 if(Boolean(bundle.neutral)!==Boolean(bundle.manifest.composition))fail('完整中性影格與原生局部動態資訊不一致。');
 const files:NamedBytes[]=[{name:'motion.json',bytes:new TextEncoder().encode(JSON.stringify(bundle.manifest))},{name:'source.png',bytes:bundle.sourcePng.slice()}];
 if(bundle.neutral)files.push({name:'neutral.png',bytes:bundle.neutral.png.slice()});
 for(const clip of bundle.manifest.clips){const atlas=bundle.atlases[clip.id]??fail('動態包缺少 '+clip.id+' 圖集。');files.push({name:clip.file,bytes:atlas.png.slice()});}
 if(files.length>MOTION_BUNDLE_LIMITS.files)fail('動態包最多只能包含八個平面檔案。');
 return files;
}
