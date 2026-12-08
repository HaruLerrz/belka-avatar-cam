import {createHash} from 'node:crypto';
import {Ajv2020} from 'ajv/dist/2020.js';
import motionBundleSchema from '../../../schemas/motion-bundle.schema.json' with {type:'json'};
import {BUNDLE_LIMITS,extractPreparedZip,validateWorkflowSource,type NamedBytes} from './prepared-bundle.js';
import type {SourceMetadata} from './asset-plan.js';

export {motionBundleSchema};
import {MOTION_CLIP_IDS,REQUIRED_MOTION_CLIP_IDS,hasCurrentCameraMotion,hasCurrentSpeaking,hasExpression,hasCurrentExpression,hasExpressionProfile,EXPRESSION_PROFILE_VERSION,type ExpressionProfileMetadata,EXPRESSION_VERSION,LEGACY_EXPRESSION_VERSION,EXPRESSION_AMOUNTS,EXPRESSION_IDLE_FRAMES,type ExpressionMetadata,type ExpressionLevel,hasLookControl,hasCameraGaze,hasBodyLean,hasForegroundPatches,hasReliableBodyLean,BODY_LEAN_VERSION,BODY_LAYERS_VERSION,BODY_LEAN_DECODED_BYTES,BODY_LAYERS_ADDITIONAL_DECODED_BYTES,FOREGROUND_OPAQUE_THRESHOLD,FOREGROUND_TEXTURE_VERSION,FOREGROUND_TEXTURE_STATIC_THRESHOLD,foregroundTextureStaticThreshold,needsForegroundTextureUpgrade,LOOK_CONTROL_VERSION,LOOK_CAMERA_VERSION,SPEAKING_VERSION,PREVIOUS_SPEAKING_VERSION,LEGACY_SPEAKING_VERSION,SPEAKING_NEUTRAL_FRAMES,speakingNeutralFrames,type LookControlMetadata,type LookCameraMetadata,type BodyLeanMetadata,type BodyLeanV1Metadata,type BodyLayersMetadata,type MotionClipId,type RequiredMotionClipId} from './motion-clips.js';
export {MOTION_CLIP_IDS,REQUIRED_MOTION_CLIP_IDS,BASE_MOTION_CLIP_IDS,hasSpeaking,hasExpression,hasCurrentExpression,hasExpressionProfile,EXPRESSION_PROFILE_VERSION,type ExpressionProfileMetadata,EXPRESSION_VERSION,LEGACY_EXPRESSION_VERSION,EXPRESSION_AMOUNTS,EXPRESSION_IDLE_FRAMES,type ExpressionLevel,type ExpressionMetadata,hasLookControl,hasCurrentSpeaking,hasCameraGaze,hasBodyLean,hasForegroundPatches,hasReliableBodyLean,BODY_LEAN_VERSION,BODY_LAYERS_VERSION,BODY_LEAN_DECODED_BYTES,BODY_LAYERS_ADDITIONAL_DECODED_BYTES,FOREGROUND_OPAQUE_THRESHOLD,FOREGROUND_TEXTURE_VERSION,FOREGROUND_TEXTURE_STATIC_THRESHOLD,foregroundTextureStaticThreshold,needsForegroundTextureUpgrade,LOOK_CONTROL_VERSION,LOOK_CAMERA_VERSION,SPEAKING_VERSION,PREVIOUS_SPEAKING_VERSION,LEGACY_SPEAKING_VERSION,SPEAKING_NEUTRAL_FRAMES,speakingNeutralFrames,LOOK_CONTROL_GRID,type LookControlMetadata,type LookCameraMetadata,type BodyLeanMetadata,type BodyLeanV1Metadata,type BodyLayersMetadata,type MotionClipId,type RequiredMotionClipId} from './motion-clips.js';
type ClipValues<T>=Record<RequiredMotionClipId,T>&Partial<Record<'speaking'|'look-control'|'look-camera'|'expression',T>>;
export interface MotionRegion {readonly x:number;readonly y:number;readonly width:number;readonly height:number}
export interface MotionNativeComposition {
 readonly mode:'native-patches-v1'|'foreground-patches-v2';readonly neutral:{readonly file:'neutral.png';readonly sha256:string};readonly direction_semantics:'subject-relative';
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
 readonly look_control?:LookControlMetadata;
 readonly look_camera?:LookCameraMetadata;
 readonly expression?:ExpressionMetadata;
 readonly body_lean?:BodyLeanMetadata;
 readonly preparation:{readonly engine:'LivePortrait';readonly source_revision:string;readonly model_manifest_sha256:string;readonly recipe_version:string;readonly look_control_version?:typeof LOOK_CONTROL_VERSION;readonly speaking_version?:typeof SPEAKING_VERSION|typeof PREVIOUS_SPEAKING_VERSION|typeof LEGACY_SPEAKING_VERSION;readonly look_gaze_version?:typeof LOOK_CAMERA_VERSION;readonly expression_version?:typeof EXPRESSION_VERSION|typeof LEGACY_EXPRESSION_VERSION;readonly foreground_texture_version?:typeof FOREGROUND_TEXTURE_VERSION;readonly expression_profile?:ExpressionProfileMetadata};
 readonly clips:readonly MotionClipManifest[];
}
export interface DecodedMotionPng {readonly width:number;readonly height:number;readonly rgba:Uint8Array}
export interface MotionImage {readonly png:Uint8Array;readonly width:number;readonly height:number}
export interface MotionBodyLeanV1 {readonly version:typeof BODY_LEAN_VERSION;readonly background:{readonly png:Uint8Array;readonly width:320;readonly height:180};readonly mask:{readonly png:Uint8Array;readonly width:320;readonly height:180}}
export interface MotionBodyLayersV2 {readonly version:typeof BODY_LAYERS_VERSION;readonly foreground:MotionImage;readonly background:{readonly png:Uint8Array;readonly width:1280;readonly height:720}}
export interface MotionBundle {
 readonly manifest:MotionManifest;readonly sourcePng:Uint8Array;
 readonly neutral?:{readonly png:Uint8Array;readonly width:number;readonly height:number};
 readonly bodyLean?:MotionBodyLeanV1|MotionBodyLayersV2;
 readonly atlases:ClipValues<{readonly png:Uint8Array;readonly width:number;readonly height:number}>;
 readonly stats:{readonly decodedBytes:number;readonly distinctFrames:ClipValues<number>};
 readonly warnings:readonly string[];
}
export interface MotionBundleImportOptions {
 /** Actual decoding, RGBA8 top-down row-major. Convert native BGRA before returning. */
 readonly decodePng:(png:Uint8Array)=>DecodedMotionPng;
 readonly expectedSource?:SourceMetadata;
 /** Trusted original-family identity, checked before image allocation. */
 readonly expectedExpressionParent?:{readonly bundleSha256:string;readonly neutralSha256:string};
}
export const MOTION_BUNDLE_LIMITS={...BUNDLE_LIMITS,files:12,decodedBytes:96*1024*1024,clipFrames:240,clipSeconds:20} as const;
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
 if(!Array.isArray(input)||input.length<1||input.length>MOTION_BUNDLE_LIMITS.files)fail('請提供動態 ZIP 或完整的六至十二個工作包檔案。');
 const first=input[0];
 const files=input.length===1&&first&&typeof first.name==='string'&&first.name.toLowerCase().endsWith('.zip')
  ?extractPreparedZip(first.bytes):input;
 if(files.length>MOTION_BUNDLE_LIMITS.files)fail('動態包最多只能包含十二個平面檔案。');
 const result=new Map<string,Uint8Array>();let expanded=0;
 for(const file of files){
  if(!file||typeof file.name!=='string'||!['motion.json','source.png','neutral.png','body-background.png','body-mask.png',...MOTION_CLIP_IDS.map(id=>id+'.png')].includes(file.name)
   ||!(file.bytes instanceof Uint8Array)||file.bytes.byteLength===0)fail('動態包只能包含 motion.json、source.png、四張必要動作圖集、選用的 speaking.png、look-control.png、look-camera.png 與原生局部動態的 neutral.png；不接受路徑、網址、命令或其他檔案。');
  if(result.has(file.name))fail('動態包包含重複檔名。');
  expanded+=file.bytes.byteLength;
  if(file.bytes.byteLength>BUNDLE_LIMITS.fileBytes||expanded>BUNDLE_LIMITS.expandedBytes)fail('動態包超過每檔 32 MB 或總計 96 MB 上限。');
  result.set(file.name,file.bytes);
 }
 if(result.size!==6&&result.size!==7&&result.size!==8&&result.size!==9&&result.size!==10&&result.size!==11&&result.size!==12)fail('動態包不完整，請提供 motion.json、source.png 與 idle／nod／look-left／look-right PNG；說話包另含 speaking.png。');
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
 if(manifest.preparation.expression_profile!==undefined&&!hasExpressionProfile({manifest}))fail('全動作表情必須完整包含七段原生動態、同一表情版本與新版說話，不能混入待機表情圖集。');
 if(options.expectedExpressionParent){const expected=options.expectedExpressionParent,p=manifest.preparation.expression_profile;if(!/^[a-f0-9]{64}$/.test(expected.bundleSha256)||!/^[a-f0-9]{64}$/.test(expected.neutralSha256)||!p||p.base_bundle_sha256!==expected.bundleSha256||p.base_neutral_sha256!==expected.neutralSha256)fail('全動作表情與原人物來源或中性錨點不符。');}

 const native=manifest.composition,foreground=native?.mode==='foreground-patches-v2',body=manifest.body_lean,staticThreshold=foregroundTextureStaticThreshold(manifest);
 const hasLookMetadata=manifest.look_control!==undefined||manifest.preparation.look_control_version!==undefined||manifest.clips.some(c=>c.id==='look-control');
 if(hasLookMetadata&&!hasLookControl({manifest}))fail('視線控制必須完整包含原生 v5、固定控制格、版本及第六段 16 格圖集。');
 const hasGazeMetadata=manifest.look_camera!==undefined||manifest.preparation.look_gaze_version!==undefined||manifest.clips.some(c=>c.id==='look-camera');
 if(hasGazeMetadata&&!hasCameraGaze({manifest}))fail('看鏡頭眼神必須綁定同一原生 v5 頭部圖集、版本、固定 16 格與小型眼區。');
 if((manifest.preparation.expression_version!==undefined||manifest.expression!==undefined||manifest.clips.some(c=>c.id==='expression'))&&!hasExpression({manifest}))fail('表情必須完整包含原生v5、固定版本、idle來源與對應版本的待機表情圖集。');
 if(manifest.preparation.speaking_version!==undefined&&!hasCurrentCameraMotion({manifest}))fail('新版說話動態必須包含原生 v5 與完整 49 格、12 fps、7×7 圖集。');
 if((body!==undefined&&!hasBodyLean({manifest}))||(foreground&&!hasReliableBodyLean({manifest})))fail('身體微動資料必須完整綁定同一原生 v5 中性影格、對應版本及固定前景／背景素材。');
 if(foreground&&(manifest.source.canonical.width!==1280||manifest.source.canonical.height!==720))fail('真前景來源必須是同畫布的完整 1280×720 不透明合成圖。');
 const expectedFiles=new Set(['motion.json','source.png',...(native?[native.neutral.file]:[]),...(body?[body.background.file,...(body.version===BODY_LEAN_VERSION?[body.mask.file]:[])]:[]),...manifest.clips.map(clip=>clip.file)]);
 if(files.size!==expectedFiles.size||[...expectedFiles].some(name=>!files.has(name)))fail('動態包不完整或圖集檔案與 manifest 不符。');
 if(manifest.frame.width*9!==manifest.frame.height*16)fail('動態影格尺寸須為支援的 16:9 畫質。');
 if(options.expectedSource&&!sameSource(manifest.source,options.expectedSource))fail('動態工作包屬於其他照片或舊的來源。');
 const byId=new Map<MotionClipId,MotionClipManifest>();let decodedBytes=manifest.source.canonical.width*manifest.source.canonical.height*4+(native?manifest.frame.width*manifest.frame.height*4:0)+(body?(body.version===BODY_LEAN_VERSION?BODY_LEAN_DECODED_BYTES:BODY_LAYERS_ADDITIONAL_DECODED_BYTES):0);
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
 const sourcePng=files.get('source.png')!,sourceDecoded=decode(sourcePng,manifest.source);
 if(foreground)for(let i=3;i<sourceDecoded.rgba.length;i+=4)if(sourceDecoded.rgba[i]!==255)fail('真前景的 source.png 必須是完整不透明合成圖。');
 let neutral:MotionBundle['neutral'],neutralDecoded:DecodedMotionPng|undefined;
 if(native){
  const png=files.get(native.neutral.file)!;
  neutralDecoded=decode(png,{source_id:'motion-full-neutral',source_sha256:native.neutral.sha256,canonical:manifest.frame});
  if(foreground){let sum=0,min=255,max=0;for(let i=3;i<neutralDecoded.rgba.length;i+=4){const a=neutralDecoded.rgba[i]!;sum+=a;min=Math.min(min,a);max=Math.max(max,a);if(a===0&&(neutralDecoded.rgba[i-3]!==0||neutralDecoded.rgba[i-2]!==0||neutralDecoded.rgba[i-1]!==0))fail('透明前景的 alpha0 像素必須清除隱藏 RGB，避免邊緣採樣帶入背景。');}const coverage=sum/(1280*720*255);if(min!==0||max/255<FOREGROUND_OPAQUE_THRESHOLD||coverage<.02||coverage>.90)fail('真前景必須包含透明外部、可見且實心的人物區域，不能使用合照或空白圖。');}
  else for(let i=3;i<neutralDecoded.rgba.length;i+=4)if(neutralDecoded.rgba[i]!==255)fail('原生完整中性影格必須是不透明的 1280x720 PNG。');
  if(createHash('sha256').update(neutralDecoded.rgba).digest('hex')!==manifest.neutral_frame_sha256)fail('完整中性影格 RGBA 雜湊與中性錨點不符。');
  neutral={png:png.slice(),width:neutralDecoded.width,height:neutralDecoded.height};
 }
 let bodyLean:MotionBundle['bodyLean'];
 if(body){
  if(body.version===BODY_LAYERS_VERSION){
   if(!neutral||!neutralDecoded||!foreground)fail('真前景身體素材缺少同一 neutral.png 前景。');
   const fg=neutralDecoded!,foregroundAlias=neutral!;
   const png=files.get(body.background.file)!,background=decode(png,{source_id:'motion-body-background',source_sha256:body.background.sha256,canonical:{width:1280,height:720}});
   for(let i=0;i<background.rgba.length;i+=4){
    if(background.rgba[i+3]!==255)fail('獨立房間背景必須是完整不透明的 1280×720 PNG。');
    const alpha=fg.rgba[i+3]!/255;
    if(alpha<=staticThreshold)for(let c=0;c<3;c++){
     const composite=Math.round(fg.rgba[i+c]!*alpha+background.rgba[i+c]!*(1-alpha)),delta=Math.abs(sourceDecoded.rgba[i+c]!-composite);
     if(delta>(alpha===0?0:1))fail('真前景與空房間背景不屬於同一來源合成，或半透明人物外緣已被修改。');
    }
   }
   // The existing neutral object/PNG is the foreground alias: no second decode/copy/accounting.
   bodyLean={version:BODY_LAYERS_VERSION,foreground:foregroundAlias,background:{png:png.slice(),width:1280,height:720}};
  }else{
   const metadata=body,assets={} as {background:DecodedMotionPng;mask:DecodedMotionPng};
   for(const key of ['background','mask']as const){const a=metadata[key],p=files.get(a.file)!;assets[key]=decode(p,{source_id:'motion-body-'+key,source_sha256:a.sha256,canonical:{width:a.width,height:a.height}});for(let i=3;i<assets[key].rgba.length;i+=4)if(assets[key].rgba[i]!==255)fail('身體微動素材必須為不透明的 320×180 PNG。');}
   let sum=0,min=255,max=0;const mask=assets.mask.rgba;for(let i=0;i<mask.length;i+=4){const r=mask[i]!;if(mask[i+1]!==r||mask[i+2]!==r)fail('身體遮罩必須為 RGB 相同的灰階 PNG。');sum+=r;min=Math.min(min,r);max=Math.max(max,r);}
   const coverage=sum/(320*180*255);if(coverage<.02||coverage>.90||max<128||min>12)fail('身體遮罩沒有可用的有限前景與背景區域。');
   bodyLean={version:BODY_LEAN_VERSION,background:{png:files.get(metadata.background.file)!.slice(),width:320,height:180},mask:{png:files.get(metadata.mask.file)!.slice(),width:320,height:180}};
  }
 }
 const atlases={} as MotionBundle['atlases'],distinctFrames={} as ClipValues<number>;let idleDecoded:DecodedMotionPng|undefined;
 for(const id of MOTION_CLIP_IDS){
  const clip=byId.get(id);if(!clip)continue;
  const size=clipFrameSize(manifest,clip),png=files.get(clip.file)!,width=clip.columns*size.width,height=clip.rows*size.height;
  const anchorHash=native?cropHash(neutralDecoded!,clip.region!):manifest.neutral_frame_sha256;
  if(native&&clip.neutral_frame_sha256!==anchorHash)fail(id+' 的中性裁切雜湊與完整中性影格不符。');
  const decoded=decode(png,{source_id:'motion-atlas-'+id,source_sha256:clip.sha256,canonical:{width,height}});
  if(foreground){
   const region=clip.region!;
   for(let index=0;index<clip.columns*clip.rows;index++)for(let y=0;y<region.height;y++)for(let x=0;x<region.width;x++){
    const i=((Math.floor(index/clip.columns)*region.height+y)*width+(index%clip.columns)*region.width+x)*4,j=((region.y+y)*1280+region.x+x)*4,a=neutralDecoded!.rgba[j+3]!;
    if(decoded.rgba[i+3]!==a)fail(id+' 的真前景 alpha 輪廓與中性前景不一致。');
    if(a/255<=staticThreshold&&(decoded.rgba[i]!==neutralDecoded!.rgba[j]||decoded.rgba[i+1]!==neutralDecoded!.rgba[j+1]||decoded.rgba[i+2]!==neutralDecoded!.rgba[j+2]))fail(id+' 修改了半透明髮絲／前景外部；模型只能修改實心人物內部。');
   }
  }else for(let i=3;i<decoded.rgba.length;i+=4)if(decoded.rgba[i]!==255)fail('動態圖集必須是不透明的完整影格，不能有透明缺口。');
  const unique=new Set<string>(),frameDigests:string[]=[],closedFrames=id==='speaking'?speakingNeutralFrames(manifest.preparation.speaking_version):[];
  for(let index=0;index<clip.columns*clip.rows;index++){
   const digest=frameHash(decoded,index,clip.columns,size.width,size.height);
   if(index===0||(id!=='expression'&&index>=clip.frame_count-1)){if(digest!==anchorHash)fail(id+' 的首尾或填充格不是同一中性錨點。');}
   if(closedFrames.includes(index)&&digest!==anchorHash)fail('speaking 的閉嘴段落錨點不是同一中性裁切。');
   if(index<clip.frame_count){unique.add(digest);frameDigests.push(digest);}
  }
  if(id==='idle')idleDecoded=decoded;
  if(id==='expression'){
   const idle=byId.get('idle')!,r=clip.region!,h=idle.region!,rows=clip.rows,open=Array.from({length:rows},(_,row)=>frameDigests[row*4]);
   if(new Set(open).size!==rows)fail('每種表情的張眼格必須有實際不同的神經像素。');
   for(let col=0;col<4;col++){
    const index=EXPRESSION_IDLE_FRAMES[col]!,x=(index%idle.columns)*h.width+r.x-h.x,y=Math.floor(index/idle.columns)*h.height+r.y-h.y;
    if(frameDigests[col]!==cropHash(idleDecoded!,{x,y,width:r.width,height:r.height}))fail('表情原照列必須逐格保留既有idle的同一眨眼像素。');
   }
   for(let row=0;row<clip.rows;row++)if(new Set(frameDigests.slice(row*4,row*4+4)).size<2)fail('每種表情必須保留自己的實際眨眼格。');
  }
  if(unique.size<2)fail(id+' 的所有影格完全相同，沒有實際像素動態。');
  if(id==='speaking'&&manifest.preparation.speaking_version===SPEAKING_VERSION){
   const phrases=new Set<string>();
   for(let phrase=0;phrase<4;phrase++){const hashes=frameDigests.slice(phrase*12,phrase*12+13);if(hashes.length!==13||hashes.every(hash=>hash===anchorHash))fail('說話四段短句都必須包含實際非中性動態。');phrases.add(hashes.join(','));}
   if(phrases.size!==4)fail('說話四段短句不能是相同影格序列的重複。');
  }
  distinctFrames[id]=unique.size;atlases[id]={png:png.slice(),width,height};
 }
 return {manifest:JSON.parse(JSON.stringify(manifest)) as MotionManifest,sourcePng:sourcePng.slice(),...(neutral?{neutral}:{}),...(bodyLean?{bodyLean}:{}),atlases,stats:{decodedBytes,distinctFrames},warnings:[
  '已核對來源、圖集雜湊、實際尺寸與共用中性首尾；仍須確認人物相似度、中性閉嘴、背景及完整動態品質。',
  '播放使用預生成影格，不需 Python 或 CUDA；格式驗證不代表 GUI、目標平台或會議軟體已通過驗收。',
 ]};
}

/** Plain byte copies for persistence/export. Import the returned files again at trust boundaries. */
export function motionBundleFiles(bundle:MotionBundle):NamedBytes[]{
 if(Boolean(bundle.bodyLean)!==Boolean(bundle.manifest.body_lean))fail('身體微動素材與 manifest 不一致。');
 if(Boolean(bundle.neutral)!==Boolean(bundle.manifest.composition))fail('完整中性影格與原生局部動態資訊不一致。');
 const files:NamedBytes[]=[{name:'motion.json',bytes:new TextEncoder().encode(JSON.stringify(bundle.manifest))},{name:'source.png',bytes:bundle.sourcePng.slice()}];
 if(bundle.neutral)files.push({name:'neutral.png',bytes:bundle.neutral.png.slice()});
 if(bundle.bodyLean){
  const body=bundle.bodyLean,metadata=bundle.manifest.body_lean!;
  if(body.version!==metadata.version)fail('身體素材版本與 manifest 不一致。');
  files.push({name:'body-background.png',bytes:body.background.png.slice()});
  if(body.version===BODY_LEAN_VERSION)files.push({name:'body-mask.png',bytes:body.mask.png.slice()});
  else if(body.foreground!==bundle.neutral||metadata.version!==BODY_LAYERS_VERSION||!bundle.neutral)fail('真前景必須直接使用 neutral.png 的同一前景 alias。');
 }
 for(const clip of bundle.manifest.clips){const atlas=bundle.atlases[clip.id]??fail('動態包缺少 '+clip.id+' 圖集。');files.push({name:clip.file,bytes:atlas.png.slice()});}
 if(files.length>MOTION_BUNDLE_LIMITS.files)fail('動態包最多只能包含十二個平面檔案。');
 return files;
}

/** Exact persistedMotionKey contract: sorted flat names and hashes, not just manifest SHA. */
export function motionBundleDigest(bundle:MotionBundle):string {
 const digest=createHash('sha256');for(const file of motionBundleFiles(bundle).sort((a,b)=>a.name.localeCompare(b.name))){digest.update(file.name).update('\0').update(String(file.bytes.byteLength)).update('\0').update(createHash('sha256').update(file.bytes).digest('hex')).update('\0');}return digest.digest('hex');
}

export interface LookControlAddonManifest {
 readonly schema_version:'1.0.0';readonly kind:'belka-look-control-addon';readonly source:SourceMetadata;
 readonly frame:{readonly width:1280;readonly height:720};readonly neutral_frame_sha256:string;
 readonly preparation:Omit<MotionManifest['preparation'],'foreground_texture_version'|'expression_version'|'expression_profile'>&{readonly recipe_version:'lp-native-camera-v5';readonly look_control_version:typeof LOOK_CONTROL_VERSION};
 readonly clip:MotionClipManifest;readonly look_control:LookControlMetadata;
}
const {foreground_texture_version:_foregroundTextureVersion,expression_version:_expressionVersion,expression_profile:_expressionProfile,...lookAddonPreparationProperties}=motionBundleSchema.properties.preparation.properties;
const validateLookAddon=new Ajv2020({strict:true,allErrors:true,ownProperties:true}).compile<LookControlAddonManifest>({
 $schema:motionBundleSchema.$schema,type:'object',additionalProperties:false,
 required:['schema_version','kind','source','frame','neutral_frame_sha256','preparation','clip','look_control'],
 $defs:motionBundleSchema.$defs,
 properties:{schema_version:{const:'1.0.0'},kind:{const:'belka-look-control-addon'},source:motionBundleSchema.properties.source,
  frame:{type:'object',additionalProperties:false,required:['width','height'],properties:{width:{const:1280},height:{const:720}}},
  neutral_frame_sha256:{$ref:'#/$defs/sha256'},preparation:{...motionBundleSchema.properties.preparation,required:[...motionBundleSchema.properties.preparation.required,'look_control_version'],properties:{...lookAddonPreparationProperties,recipe_version:{const:'lp-native-camera-v5'}}},
  clip:{allOf:[{$ref:'#/$defs/nativeClip'},{type:'object',properties:{id:{const:'look-control'},file:{const:'look-control.png'},frame_count:{const:16},fps:{const:12},columns:{const:4},rows:{const:4}}}]},
  look_control:{$ref:'#/$defs/lookControl'},
 },
});
/** Add exactly one source/neutral-bound authored lookup. The two-file sidecar stays
 * outside portable bundles; every old PNG byte is retained, then strict import runs.
 * Decoded/encoded budgets and endpoint crop hashes are never relaxed for an addon.
 */
export function attachLookControlBundle(base:MotionBundle,input:readonly NamedBytes[],decodePng:MotionBundleImportOptions['decodePng']):MotionBundle {
 if(hasExpressionProfile(base))fail('全動作表情需整套更新，不能混入原照的局部補件。');
 if(!hasCurrentCameraMotion(base)||!base.neutral||!base.manifest.composition||hasLookControl(base)||base.manifest.clips.length!==5)fail('請先準備完整的原生 v5 人物；視線控制只可附加一次。');
 if(!Array.isArray(input)||input.length!==2)fail('視線控制附加包必須恰含 look-control.json 與 look-control.png。');
 const files=new Map<string,Uint8Array>();
 for(const file of input){if(!file||!['look-control.json','look-control.png'].includes(file.name)||files.has(file.name)||!(file.bytes instanceof Uint8Array)||!file.bytes.byteLength||file.bytes.byteLength>(file.name.endsWith('.json')?BUNDLE_LIMITS.jsonBytes:BUNDLE_LIMITS.fileBytes))fail('視線控制附加檔案的名稱、數量或大小不符。');files.set(file.name,file.bytes);}
 let value:unknown;try{value=JSON.parse(textDecoder.decode(files.get('look-control.json')!));}catch{return fail('look-control.json 無法解析。');}
 if(!validateLookAddon(value))fail('視線控制附加 manifest 格式不符：'+(validateLookAddon.errors?.[0]?.instancePath||'/'));
 const addon=value as LookControlAddonManifest,m=base.manifest;
 if(!sameSource(addon.source,m.source)||addon.frame.width!==m.frame.width||addon.frame.height!==m.frame.height||addon.neutral_frame_sha256!==m.neutral_frame_sha256)fail('視線控制附加包屬於其他照片或不同的完整中性錨點。');
 for(const key of ['engine','source_revision','model_manifest_sha256','recipe_version'] as const)if(addon.preparation[key]!==m.preparation[key])fail('視線控制附加包與目前人物的模型、來源或製作版本不符。');
 const atlas=files.get('look-control.png')!;if(createHash('sha256').update(atlas).digest('hex')!==addon.clip.sha256)fail('視線控制圖集的檔案雜湊不符。');
 const manifest:MotionManifest={...m,preparation:{...m.preparation,look_control_version:LOOK_CONTROL_VERSION},look_control:addon.look_control,clips:[...m.clips,addon.clip]};
 const merged=motionBundleFiles(base).filter(file=>file.name!=='motion.json');
 merged.push({name:'motion.json',bytes:new TextEncoder().encode(JSON.stringify(manifest))},{name:'look-control.png',bytes:atlas});
 return importMotionBundle(merged,{decodePng,expectedSource:m.source});
}

/** A speech update replaces one mouth-region atlas and retains every unrelated PNG byte. */
export interface SpeakingAddonManifest {
 readonly schema_version:'1.0.0';readonly kind:'belka-speaking-addon';readonly source:SourceMetadata;
 readonly frame:{readonly width:1280;readonly height:720};readonly neutral_frame_sha256:string;
 readonly preparation:Pick<MotionManifest['preparation'],'engine'|'source_revision'|'model_manifest_sha256'>&{readonly recipe_version:'lp-native-camera-v5';readonly speaking_version:typeof SPEAKING_VERSION};
 readonly clip:MotionClipManifest;
}
const validateSpeakingAddon=new Ajv2020({strict:true,allErrors:true,ownProperties:true}).compile<SpeakingAddonManifest>({
 $schema:motionBundleSchema.$schema,type:'object',additionalProperties:false,
 required:['schema_version','kind','source','frame','neutral_frame_sha256','preparation','clip'],
 $defs:motionBundleSchema.$defs,
 properties:{schema_version:{const:'1.0.0'},kind:{const:'belka-speaking-addon'},source:motionBundleSchema.properties.source,
  frame:{type:'object',additionalProperties:false,required:['width','height'],properties:{width:{const:1280},height:{const:720}}},
  neutral_frame_sha256:{$ref:'#/$defs/sha256'},
  preparation:{type:'object',additionalProperties:false,required:['engine','source_revision','model_manifest_sha256','recipe_version','speaking_version'],properties:{
   engine:motionBundleSchema.properties.preparation.properties.engine,source_revision:motionBundleSchema.properties.preparation.properties.source_revision,
   model_manifest_sha256:motionBundleSchema.properties.preparation.properties.model_manifest_sha256,recipe_version:{const:'lp-native-camera-v5'},speaking_version:{const:SPEAKING_VERSION},
  }},
  clip:{allOf:[{$ref:'#/$defs/nativeClip'},{type:'object',properties:{id:{const:'speaking'},file:{const:'speaking.png'},frame_count:{const:49},fps:{const:12},columns:{const:7},rows:{const:7}}}]},
 },
});
/** Exactly two source/neutral-bound files. Final strict import keeps all encoded,
 * decoded, opaque-pixel and endpoint limits, including an existing look-control atlas.
 * Existing v5 banks stay playable without this optional speech revision.
 */
export function attachSpeakingBundle(base:MotionBundle,input:readonly NamedBytes[],decodePng:MotionBundleImportOptions['decodePng']):MotionBundle {
 if(hasExpressionProfile(base))fail('全動作表情需整套更新，不能混入原照的局部補件。');
 if(!hasCurrentCameraMotion(base)||!base.neutral||!base.manifest.composition)fail('請先準備完整的原生 v5 人物，再更新說話動態。');
 if(!Array.isArray(input)||input.length!==2)fail('說話附加包必須恰含 speaking.json 與 speaking.png。');
 const files=new Map<string,Uint8Array>();let total=0;
 for(const file of input){if(!file||!['speaking.json','speaking.png'].includes(file.name)||files.has(file.name)||!(file.bytes instanceof Uint8Array)||!file.bytes.byteLength||file.bytes.byteLength>(file.name.endsWith('.json')?BUNDLE_LIMITS.jsonBytes:BUNDLE_LIMITS.fileBytes))fail('說話附加檔案的名稱、數量或大小不符。');total+=file.bytes.byteLength;files.set(file.name,file.bytes);}
 if(total>BUNDLE_LIMITS.compressedBytes)fail('說話附加包超過 32 MB 上限。');
 let value:unknown;try{value=JSON.parse(textDecoder.decode(files.get('speaking.json')!));}catch{return fail('speaking.json 無法解析。');}
 if(!validateSpeakingAddon(value))fail('說話附加 manifest 格式不符：'+(validateSpeakingAddon.errors?.[0]?.instancePath||'/'));
 const addon=value as SpeakingAddonManifest,m=base.manifest;
 if(!sameSource(addon.source,m.source)||addon.frame.width!==m.frame.width||addon.frame.height!==m.frame.height||addon.neutral_frame_sha256!==m.neutral_frame_sha256)fail('說話附加包屬於其他照片或不同的完整中性錨點。');
 for(const key of ['engine','source_revision','model_manifest_sha256','recipe_version'] as const)if(addon.preparation[key]!==m.preparation[key])fail('說話附加包與目前人物的模型、來源或製作版本不符。');
 const atlas=files.get('speaking.png')!;if(createHash('sha256').update(atlas).digest('hex')!==addon.clip.sha256)fail('說話圖集的檔案雜湊不符。');
 const manifest:MotionManifest={...m,preparation:{...m.preparation,speaking_version:SPEAKING_VERSION},clips:m.clips.map(clip=>clip.id==='speaking'?addon.clip:clip)};
 const merged=motionBundleFiles(base).filter(file=>file.name!=='motion.json'&&file.name!=='speaking.png');
 merged.push({name:'motion.json',bytes:new TextEncoder().encode(JSON.stringify(manifest))},{name:'speaking.png',bytes:atlas});
 return importMotionBundle(merged,{decodePng,expectedSource:m.source});
}
/** The camera-facing eye patch belongs to one exact authored head lookup. */
export interface LookCameraAddonManifest {
 readonly schema_version:'1.0.0';readonly kind:'belka-look-camera-addon';readonly source:SourceMetadata;
 readonly frame:{readonly width:1280;readonly height:720};readonly neutral_frame_sha256:string;
 readonly preparation:Pick<MotionManifest['preparation'],'engine'|'source_revision'|'model_manifest_sha256'>&{readonly recipe_version:'lp-native-camera-v5';readonly look_gaze_version:typeof LOOK_CAMERA_VERSION};
 readonly base_look_sha256:string;readonly clip:MotionClipManifest;
}
const validateLookCameraAddon=new Ajv2020({strict:true,allErrors:true,ownProperties:true}).compile<LookCameraAddonManifest>({
 $schema:motionBundleSchema.$schema,type:'object',additionalProperties:false,
 required:['schema_version','kind','source','frame','neutral_frame_sha256','preparation','base_look_sha256','clip'],
 $defs:motionBundleSchema.$defs,
 properties:{schema_version:{const:'1.0.0'},kind:{const:'belka-look-camera-addon'},source:motionBundleSchema.properties.source,
  frame:{type:'object',additionalProperties:false,required:['width','height'],properties:{width:{const:1280},height:{const:720}}},
  neutral_frame_sha256:{$ref:'#/$defs/sha256'},base_look_sha256:{$ref:'#/$defs/sha256'},
  preparation:{type:'object',additionalProperties:false,required:['engine','source_revision','model_manifest_sha256','recipe_version','look_gaze_version'],properties:{
   engine:motionBundleSchema.properties.preparation.properties.engine,source_revision:motionBundleSchema.properties.preparation.properties.source_revision,
   model_manifest_sha256:motionBundleSchema.properties.preparation.properties.model_manifest_sha256,recipe_version:{const:'lp-native-camera-v5'},look_gaze_version:{const:LOOK_CAMERA_VERSION},
  }},
  clip:{allOf:[{$ref:'#/$defs/nativeClip'},{type:'object',properties:{id:{const:'look-camera'},file:{const:'look-camera.png'},frame_count:{const:16},fps:{const:12},columns:{const:4},rows:{const:4}}}]},
 },
});
/** Add two strict flat files, retain every existing PNG, then re-run full import.
 * This does not generate eye pixels, retarget a face, or imply naturalness acceptance.
 */
export function attachLookCameraBundle(base:MotionBundle,input:readonly NamedBytes[],decodePng:MotionBundleImportOptions['decodePng']):MotionBundle {
 if(hasExpressionProfile(base))fail('全動作表情需整套更新，不能混入原照的局部補件。');
 if(!hasCurrentCameraMotion(base)||!hasLookControl(base)||!base.neutral||!base.manifest.composition||hasCameraGaze(base))fail('請先準備完整原生 v5 方向圖集；看鏡頭眼神只可附加一次。');
 if(!Array.isArray(input)||input.length!==2)fail('看鏡頭眼神附加包必須恰含 look-camera.json 與 look-camera.png。');
 const files=new Map<string,Uint8Array>();let total=0;
 for(const file of input){if(!file||!['look-camera.json','look-camera.png'].includes(file.name)||files.has(file.name)||!(file.bytes instanceof Uint8Array)||!file.bytes.byteLength||file.bytes.byteLength>(file.name.endsWith('.json')?BUNDLE_LIMITS.jsonBytes:BUNDLE_LIMITS.fileBytes))fail('看鏡頭眼神附加檔案的名稱、數量或大小不符。');total+=file.bytes.byteLength;files.set(file.name,file.bytes);}
 if(total>BUNDLE_LIMITS.compressedBytes)fail('看鏡頭眼神附加包超過 32 MB 上限。');
 let value:unknown;try{value=JSON.parse(textDecoder.decode(files.get('look-camera.json')!));}catch{return fail('look-camera.json 無法解析。');}
 if(!validateLookCameraAddon(value))fail('看鏡頭眼神附加 manifest 格式不符：'+(validateLookCameraAddon.errors?.[0]?.instancePath||'/'));
 const addon=value as LookCameraAddonManifest,m=base.manifest,head=m.clips.find(c=>c.id==='look-control')!,headPng=base.atlases['look-control']?.png;
 if(!sameSource(addon.source,m.source)||addon.frame.width!==m.frame.width||addon.frame.height!==m.frame.height||addon.neutral_frame_sha256!==m.neutral_frame_sha256)fail('看鏡頭眼神附加包屬於其他照片或不同的完整中性錨點。');
 for(const key of ['engine','source_revision','model_manifest_sha256','recipe_version'] as const)if(addon.preparation[key]!==m.preparation[key])fail('看鏡頭眼神附加包與目前人物的模型、來源或製作版本不符。');
 if(!headPng||addon.base_look_sha256!==head.sha256||createHash('sha256').update(headPng).digest('hex')!==addon.base_look_sha256)fail('看鏡頭眼神附加包與目前頭部方向圖集不符。');
 const atlas=files.get('look-camera.png')!;if(createHash('sha256').update(atlas).digest('hex')!==addon.clip.sha256)fail('看鏡頭眼神圖集的檔案雜湊不符。');
 const manifest:MotionManifest={...m,preparation:{...m.preparation,look_gaze_version:LOOK_CAMERA_VERSION},look_camera:{base_look_sha256:addon.base_look_sha256},clips:[...m.clips,addon.clip]};
 const merged=motionBundleFiles(base).filter(file=>file.name!=='motion.json');merged.push({name:'motion.json',bytes:new TextEncoder().encode(JSON.stringify(manifest))},{name:'look-camera.png',bytes:atlas});
 return importMotionBundle(merged,{decodePng,expectedSource:m.source});
}
/** Local person-mask/background assets are bound to the same full neutral frame. */
export interface BodyLeanAddonManifest {
 readonly schema_version:'1.0.0';readonly kind:'belka-body-lean-addon';readonly source:SourceMetadata;
 readonly frame:{readonly width:1280;readonly height:720};readonly neutral_frame_sha256:string;readonly body_lean:BodyLeanV1Metadata;
}
const validateBodyLeanAddon=new Ajv2020({strict:true,allErrors:true,ownProperties:true}).compile<BodyLeanAddonManifest>({
 $schema:motionBundleSchema.$schema,type:'object',additionalProperties:false,$defs:motionBundleSchema.$defs,
 required:['schema_version','kind','source','frame','neutral_frame_sha256','body_lean'],properties:{schema_version:{const:'1.0.0'},kind:{const:'belka-body-lean-addon'},source:motionBundleSchema.properties.source,
  frame:{type:'object',additionalProperties:false,required:['width','height'],properties:{width:{const:1280},height:{const:720}}},neutral_frame_sha256:{$ref:'#/$defs/sha256'},body_lean:{$ref:'#/$defs/bodyLeanV1'},
 },
});
/** Retains every motion PNG and uses the full importer for source, masks and budgets.
 * The low-resolution background may only approximate newly uncovered scene pixels.
 */
export function attachBodyLeanBundle(base:MotionBundle,input:readonly NamedBytes[],decodePng:MotionBundleImportOptions['decodePng']):MotionBundle {
 if(!hasCurrentCameraMotion(base)||!base.neutral||!base.manifest.composition||hasForegroundPatches(base))fail('請先準備完整舊版原生 v5 人物；真前景人物不能附加估計遮罩。');
 if(!Array.isArray(input)||input.length!==3)fail('身體微動附加包必須恰含 body-lean.json、body-background.png 與 body-mask.png。');
 const files=new Map<string,Uint8Array>();let total=0;
 for(const file of input){if(!file||!['body-lean.json','body-background.png','body-mask.png'].includes(file.name)||files.has(file.name)||!(file.bytes instanceof Uint8Array)||!file.bytes.byteLength||file.bytes.byteLength>(file.name.endsWith('.json')?BUNDLE_LIMITS.jsonBytes:BUNDLE_LIMITS.fileBytes))fail('身體微動附加檔案的名稱、數量或大小不符。');total+=file.bytes.byteLength;files.set(file.name,file.bytes);}
 if(total>BUNDLE_LIMITS.compressedBytes)fail('身體微動附加包超過 32 MB 上限。');
 let value:unknown;try{value=JSON.parse(textDecoder.decode(files.get('body-lean.json')!));}catch{return fail('body-lean.json 無法解析。');}
 if(!validateBodyLeanAddon(value))fail('身體微動附加 manifest 格式不符：'+(validateBodyLeanAddon.errors?.[0]?.instancePath||'/'));
 const addon=value as BodyLeanAddonManifest,m=base.manifest;if(!sameSource(addon.source,m.source)||addon.frame.width!==m.frame.width||addon.frame.height!==m.frame.height||addon.neutral_frame_sha256!==m.neutral_frame_sha256||addon.body_lean.neutral_frame_sha256!==m.neutral_frame_sha256)fail('身體微動素材屬於其他照片或不同的完整中性錨點。');
 const manifest:MotionManifest={...m,body_lean:addon.body_lean};
 const merged=motionBundleFiles(base).filter(file=>!['motion.json','body-background.png','body-mask.png'].includes(file.name));
 merged.push({name:'motion.json',bytes:new TextEncoder().encode(JSON.stringify(manifest))},{name:'body-background.png',bytes:files.get('body-background.png')!},{name:'body-mask.png',bytes:files.get('body-mask.png')!});
 return importMotionBundle(merged,{decodePng,expectedSource:m.source});
}


/** Adds or upgrades four expression rows with four blink states each; every unrelated PNG is revalidated. */
export interface ExpressionAddonManifest {
 readonly schema_version:'1.0.0';readonly kind:'belka-expression-addon';readonly source:SourceMetadata;
 readonly frame:{readonly width:1280;readonly height:720};readonly neutral_frame_sha256:string;
 readonly preparation:Pick<MotionManifest['preparation'],'engine'|'source_revision'|'model_manifest_sha256'>&{readonly recipe_version:'lp-native-camera-v5';readonly expression_version:typeof EXPRESSION_VERSION};
 readonly base_idle_sha256:string;readonly clip:MotionClipManifest;
}
const validateExpressionAddon=new Ajv2020({strict:true,allErrors:true,ownProperties:true}).compile<ExpressionAddonManifest>({
 $schema:motionBundleSchema.$schema,type:'object',additionalProperties:false,
 required:['schema_version','kind','source','frame','neutral_frame_sha256','preparation','base_idle_sha256','clip'],
 $defs:motionBundleSchema.$defs,
 properties:{schema_version:{const:'1.0.0'},kind:{const:'belka-expression-addon'},source:motionBundleSchema.properties.source,
  frame:{type:'object',additionalProperties:false,required:['width','height'],properties:{width:{const:1280},height:{const:720}}},
  neutral_frame_sha256:{$ref:'#/$defs/sha256'},base_idle_sha256:{$ref:'#/$defs/sha256'},
  preparation:{type:'object',additionalProperties:false,required:['engine','source_revision','model_manifest_sha256','recipe_version','expression_version'],properties:{
   engine:motionBundleSchema.properties.preparation.properties.engine,source_revision:motionBundleSchema.properties.preparation.properties.source_revision,
   model_manifest_sha256:motionBundleSchema.properties.preparation.properties.model_manifest_sha256,recipe_version:{const:'lp-native-camera-v5'},expression_version:{const:EXPRESSION_VERSION},
  }},
  clip:{allOf:[{$ref:'#/$defs/nativeClip'},{type:'object',properties:{id:{const:'expression'},file:{const:'expression.png'},frame_count:{const:16},fps:{const:12},columns:{const:4},rows:{const:4}}}]},
 },
});
/** Exactly two source/neutral-bound files. Final strict import keeps all encoded,
 * decoded, opaque-pixel and endpoint limits, including an existing look-control atlas.
 * Existing v5 banks stay playable without this optional expression lookup.
 */
export function attachExpressionBundle(base:MotionBundle,input:readonly NamedBytes[],decodePng:MotionBundleImportOptions['decodePng']):MotionBundle {
 if(hasExpressionProfile(base))fail('全動作表情需整套更新，不能混入原照的局部補件。');
 if(!hasCurrentCameraMotion(base)||!base.neutral||!base.manifest.composition)fail('請先準備完整的原生 v5 人物，再更新待機表情動態。');
 if(!Array.isArray(input)||input.length!==2)fail('待機表情附加包必須恰含 expression.json 與 expression.png。');
 const files=new Map<string,Uint8Array>();let total=0;
 for(const file of input){if(!file||!['expression.json','expression.png'].includes(file.name)||files.has(file.name)||!(file.bytes instanceof Uint8Array)||!file.bytes.byteLength||file.bytes.byteLength>(file.name.endsWith('.json')?BUNDLE_LIMITS.jsonBytes:BUNDLE_LIMITS.fileBytes))fail('待機表情附加檔案的名稱、數量或大小不符。');total+=file.bytes.byteLength;files.set(file.name,file.bytes);}
 if(total>BUNDLE_LIMITS.compressedBytes)fail('待機表情附加包超過 32 MB 上限。');
 let value:unknown;try{value=JSON.parse(textDecoder.decode(files.get('expression.json')!));}catch{return fail('expression.json 無法解析。');}
 if(!validateExpressionAddon(value))fail('待機表情附加 manifest 格式不符：'+(validateExpressionAddon.errors?.[0]?.instancePath||'/'));
 const addon=value as ExpressionAddonManifest,m=base.manifest;
 if(!sameSource(addon.source,m.source)||addon.frame.width!==m.frame.width||addon.frame.height!==m.frame.height||addon.neutral_frame_sha256!==m.neutral_frame_sha256)fail('待機表情附加包屬於其他照片或不同的完整中性錨點。');
 for(const key of ['engine','source_revision','model_manifest_sha256','recipe_version'] as const)if(addon.preparation[key]!==m.preparation[key])fail('待機表情附加包與目前人物的模型、來源或製作版本不符。');
 if(addon.base_idle_sha256!==m.clips.find(c=>c.id==='idle')!.sha256)fail('表情附加包與目前idle來源不符。');
 const atlas=files.get('expression.png')!;if(createHash('sha256').update(atlas).digest('hex')!==addon.clip.sha256)fail('待機表情圖集的檔案雜湊不符。');
 const manifest:MotionManifest={...m,expression:{base_idle_sha256:addon.base_idle_sha256},preparation:{...m.preparation,expression_version:EXPRESSION_VERSION},clips:[...m.clips.filter(clip=>clip.id!=='expression'),addon.clip]};
 const merged=motionBundleFiles(base).filter(file=>file.name!=='motion.json'&&file.name!=='expression.png');
 merged.push({name:'motion.json',bytes:new TextEncoder().encode(JSON.stringify(manifest))},{name:'expression.png',bytes:atlas});
 const result=importMotionBundle(merged,{decodePng,expectedSource:m.source});
 // A legacy-table upgrade reuses all12 validated cells, never silently changes
 // existing expressions. The merged importer checks budgets before any decode.
 if(hasExpression(base)&&!hasCurrentExpression(base)){
  const old=m.clips.find(c=>c.id==='expression')!,a=old.region!,b=addon.clip.region!;
  if(a.x!==b.x||a.y!==b.y||a.width!==b.width||a.height!==b.height)fail('更新表情必須保留舊表情的同一範圍。');
  const previous=decodePng(base.atlases.expression!.png),next=decodePng(result.atlases.expression!.png);
  const length=previous.width*previous.height*4;if(previous.width!==next.width||previous.height!==b.height*3)fail('舊表情圖集尺寸不符。');
  for(let i=0;i<length;i++)if(previous.rgba[i]!==next.rgba[i])fail('更新表情必須逐像素保留既有前三列。');
 }
 return result;
}
