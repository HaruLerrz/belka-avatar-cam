/** Converts opaque model texture deltas into fixed-silhouette true foreground
 * patches. It does not infer hidden hair, a background plate, or a new contour.
 * Node-only bundle authoring; rgba-png.ts remains browser-safe.
 */
import {createHash} from 'node:crypto';
import {importMotionBundle,motionBundleFiles,attachSpeakingBundle,attachLookControlBundle,attachLookCameraBundle,attachExpressionBundle,type MotionBundle,type DecodedMotionPng,type MotionClipManifest,type MotionManifest,type MotionRegion,MOTION_BUNDLE_LIMITS} from './motion-bundle.js';
import {hasForegroundPatches,hasReliableBodyLean,hasCurrentCameraMotion,FOREGROUND_OPAQUE_THRESHOLD,FOREGROUND_TEXTURE_STATIC_THRESHOLD,FOREGROUND_TEXTURE_VERSION,needsForegroundTextureUpgrade,hasExpressionProfile,EXPRESSION_IDLE_FRAMES,BODY_LAYERS_VERSION} from './motion-clips.js';
import type {NamedBytes} from './prepared-bundle.js';
import {compositeForegroundRgba} from './rgba-png.js';
export interface LayeredMotionSource {readonly foregroundPng:Uint8Array;readonly backgroundPng:Uint8Array}
export interface LayeredMotionCodecs {readonly decodePng:(png:Uint8Array)=>DecodedMotionPng;readonly encodePng:(image:DecodedMotionPng)=>Uint8Array}
export class LayeredMotionError extends Error {constructor(message:string){super(message);this.name='LayeredMotionError';}}
const fail=(s:string):never=>{throw new LayeredMotionError(s);};
const sha=(p:Uint8Array)=>createHash('sha256').update(p).digest('hex');
const W=1280,H=720,N=W*H*4;
// Matte alpha describes coverage, not a request to keep the source face texture.
// The existing solid-foreground acceptance boundary is also the full-texture
// boundary; a narrow smooth ramp below it preserves genuinely soft hair.
export function foregroundTextureGate(alpha:number):number {if(!Number.isInteger(alpha)||alpha<0||alpha>255)throw new RangeError('Alpha must be RGBA8.');const t=Math.max(0,Math.min(1,(alpha/255-FOREGROUND_TEXTURE_STATIC_THRESHOLD)/(FOREGROUND_OPAQUE_THRESHOLD-FOREGROUND_TEXTURE_STATIC_THRESHOLD)));return t*t*(3-2*t);}
function cropHash(image:DecodedMotionPng,r:MotionRegion):string {const hash=createHash('sha256');for(let y=0;y<r.height;y++){const at=((r.y+y)*image.width+r.x)*4;hash.update(image.rgba.subarray(at,at+r.width*4));}return hash.digest('hex');}
function full(image:DecodedMotionPng,label:string):void {if(image.width!==W||image.height!==H||!(image.rgba instanceof Uint8Array)||image.rgba.length!==N)fail(label+' 必須是完整同畫布 1280×720 RGBA。');}
function opaque(image:DecodedMotionPng,label:string):void {for(let i=3;i<image.rgba.length;i+=4)if(image.rgba[i]!==255)fail(label+' 必須完整不透明。');}
function encoded(image:DecodedMotionPng,codecs:LayeredMotionCodecs):Uint8Array {const bytes=codecs.encodePng(image);if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>32*1024*1024)fail('前景 PNG 編碼大小不符。');const back=codecs.decodePng(bytes);if(back.width!==image.width||back.height!==image.height||back.rgba.length!==image.rgba.length||!back.rgba.every((v,i)=>v===image.rgba[i]))fail('前景 PNG 編碼未保留 straight RGBA 像素。');return bytes;}
function deltaPixel(out:Uint8Array,to:number,current:Uint8Array,from:number,foreground:Uint8Array,scene:Uint8Array,global:number):void {const a=foreground[global+3]!,gate=foregroundTextureGate(a),gain=gate===0?0:gate*255/a;out[to+3]=a;for(let c=0;c<3;c++)out[to+c]=a===0?0:Math.max(0,Math.min(255,Math.round(foreground[global+c]!+(current[from+c]!-scene[global+c]!)*gain)));}
export function createLayeredMotionBundle(base:MotionBundle,layers:LayeredMotionSource,codecs:LayeredMotionCodecs):MotionBundle {
 if(typeof codecs?.decodePng!=='function'||typeof codecs?.encodePng!=='function')return fail('缺少保留透明度的本機 PNG 編解碼器。');
 if(!base||base.manifest.composition?.mode!=='native-patches-v1'||!hasCurrentCameraMotion(base)||!base.neutral)return fail('請先製作完整的 720p 原生動作，再建立真前景圖層。');
 // Validate the exact immutable inputs before using their coordinates or hashes.
 const validated=importMotionBundle(motionBundleFiles(base),{decodePng:codecs.decodePng,expectedSource:base.manifest.source});
 if(validated.stats.decodedBytes-(validated.bodyLean?320*180*4*2:0)+N>MOTION_BUNDLE_LIMITS.decodedBytes)fail('真前景完整動作解碼預算超過96MB，請重新製作較小動作區。');
 for(const bytes of [layers.foregroundPng,layers.backgroundPng])if(!(bytes instanceof Uint8Array)||bytes.length<33||bytes.length>32*1024*1024)fail('真前景來源PNG超過安全大小。');
 const f=codecs.decodePng(layers.foregroundPng),b=codecs.decodePng(layers.backgroundPng),source=codecs.decodePng(validated.sourcePng),neutral=codecs.decodePng(validated.neutral!.png);full(f,'透明人物');full(b,'獨立房間');full(source,'合成來源');full(neutral,'模型中性影格');opaque(b,'獨立房間');opaque(source,'合成來源');opaque(neutral,'模型中性影格');
 const foreground=f.rgba.slice();let sum=0,min=255,max=0;for(let i=0;i<N;i+=4){const a=foreground[i+3]!;sum+=a;min=Math.min(min,a);max=Math.max(max,a);if(!a)foreground[i]=foreground[i+1]=foreground[i+2]=0;}
 if(min!==0||max<250||sum/(W*H*255)<.02||sum/(W*H*255)>.90)fail('需要真正透明的人物輪廓與實心人物，不能使用含椅子的合照或空白圖。');
 const scene=compositeForegroundRgba(foreground,b.rgba);for(let i=0;i<N;i++)if(Math.abs(scene[i]!-source.rgba[i]!)>(foreground[(i&~3)+3]===0?0:1))fail('人物與房間不是這次動作的同一來源合成，請重新製作。');
 const neutralRgba=new Uint8Array(N);for(let i=0;i<N;i+=4)deltaPixel(neutralRgba,i,neutral.rgba,i,foreground,source.rgba,i);
 const fgNeutral:DecodedMotionPng={width:W,height:H,rgba:neutralRgba},neutralPng=encoded(fgNeutral,codecs),backgroundPng=layers.backgroundPng.slice(),neutralHash=sha(neutralRgba),clips:MotionClipManifest[]=[],images=new Map<string,Uint8Array>();
 for(const clip of validated.manifest.clips){const atlas=codecs.decodePng(validated.atlases[clip.id]!.png),r=clip.region!,out=new Uint8Array(atlas.rgba.length);opaque(atlas,'模型圖集');for(let cell=0;cell<clip.columns*clip.rows;cell++){const ox=cell%clip.columns*r.width,oy=Math.floor(cell/clip.columns)*r.height;for(let y=0;y<r.height;y++)for(let x=0;x<r.width;x++){const at=((oy+y)*atlas.width+ox+x)*4,global=((r.y+y)*W+r.x+x)*4;deltaPixel(out,at,atlas.rgba,at,foreground,source.rgba,global);}}const png=encoded({width:atlas.width,height:atlas.height,rgba:out},codecs);images.set(clip.file,png);clips.push({...clip,sha256:sha(png),neutral_frame_sha256:cropHash(fgNeutral,r)});}
 const manifest:MotionManifest={...validated.manifest,preparation:{...validated.manifest.preparation,foreground_texture_version:FOREGROUND_TEXTURE_VERSION},neutral_frame_sha256:neutralHash,composition:{mode:'foreground-patches-v2',neutral:{file:'neutral.png',sha256:sha(neutralPng)},direction_semantics:'subject-relative'},body_lean:{version:BODY_LAYERS_VERSION,neutral_frame_sha256:neutralHash,foreground:{file:'neutral.png',sha256:sha(neutralPng),width:W,height:H},background:{file:'body-background.png',sha256:sha(backgroundPng),width:W,height:H}},...(validated.manifest.look_camera?{look_camera:{base_look_sha256:clips.find(c=>c.id==='look-control')!.sha256}}:{}),...(validated.manifest.expression?{expression:{base_idle_sha256:clips.find(c=>c.id==='idle')!.sha256}}:{}),clips};
 const files=[{name:'motion.json',bytes:new TextEncoder().encode(JSON.stringify(manifest))},{name:'source.png',bytes:validated.sourcePng},{name:'neutral.png',bytes:neutralPng},{name:'body-background.png',bytes:backgroundPng},...[...images].map(([name,bytes])=>({name,bytes}))];
 return importMotionBundle(files,{decodePng:codecs.decodePng,expectedSource:validated.manifest.source});
}

/** Trusted temporary worker view: sourceC stays original; neutral/patches are the
 * current true foreground over its fixed B. This is not a second stored bank.
 */
export function createOpaqueMotionReference(base:MotionBundle,codecs:LayeredMotionCodecs):MotionBundle {
 if(!hasForegroundPatches(base)||!hasReliableBodyLean(base)||base.bodyLean?.version!==BODY_LAYERS_VERSION||!base.neutral)fail('缺少可轉換的真前景人物。');
 const verified=importMotionBundle(motionBundleFiles(base),{decodePng:codecs.decodePng,expectedSource:base.manifest.source}),background=codecs.decodePng(verified.bodyLean!.background.png),fg=codecs.decodePng(verified.neutral!.png);full(background,'獨立房間');full(fg,'真前景');opaque(background,'獨立房間');
 const rgba=compositeForegroundRgba(fg.rgba,background.rgba) as Uint8Array,neutral:DecodedMotionPng={width:W,height:H,rgba},neutralPng=encoded(neutral,codecs),clips:MotionClipManifest[]=[],images=new Map<string,Uint8Array>();
 for(const c of verified.manifest.clips){const image=codecs.decodePng(verified.atlases[c.id]!.png),r=c.region!,out=new Uint8Array(image.rgba.length);for(let cell=0;cell<c.columns*c.rows;cell++){const ox=cell%c.columns*r.width,oy=Math.floor(cell/c.columns)*r.height;for(let y=0;y<r.height;y++)for(let x=0;x<r.width;x++){const at=((oy+y)*image.width+ox+x)*4,global=((r.y+y)*W+r.x+x)*4,a=image.rgba[at+3]!;for(let k=0;k<3;k++)out[at+k]=Math.floor((image.rgba[at+k]!*a+background.rgba[global+k]!*(255-a)+127)/255);out[at+3]=255;}}const png=encoded({...image,rgba:out},codecs);images.set(c.file,png);clips.push({...c,sha256:sha(png),neutral_frame_sha256:cropHash(neutral,r)});}
 const {body_lean:discarded,...old}=verified.manifest,{foreground_texture_version:discardedTexture,...preparation}=old.preparation;const manifest:MotionManifest={...old,preparation,composition:{mode:'native-patches-v1',direction_semantics:'subject-relative',neutral:{file:'neutral.png',sha256:sha(neutralPng)}},neutral_frame_sha256:sha(rgba),clips,...(old.look_camera?{look_camera:{base_look_sha256:clips.find(c=>c.id==='look-control')!.sha256}}:{}),...(old.expression?{expression:{base_idle_sha256:clips.find(c=>c.id==='idle')!.sha256}}:{})};
 return importMotionBundle([{name:'motion.json',bytes:new TextEncoder().encode(JSON.stringify(manifest))},{name:'source.png',bytes:verified.sourcePng},{name:'neutral.png',bytes:neutralPng},...[...images].map(([name,bytes])=>({name,bytes}))],{decodePng:codecs.decodePng,expectedSource:verified.manifest.source});
}
/** Addon controls are first checked by the SAME production strict attach parser
 * against the temporary opaque reference. Only then translate texture deltas and
 * bind back to the original FG bank; unrelated original PNG bytes stay intact.
 */
export function convertForegroundAddon(base:MotionBundle,input:readonly NamedBytes[],codecs:LayeredMotionCodecs):NamedBytes[] {
 if(hasExpressionProfile(base))fail('全動作表情需由同一原人物更新完整動作，不能混用原照的局部補件。');
 if(needsForegroundTextureUpgrade(base))fail('這份舊前景人物需先更新完整動態，才能補製新動作；原照片與分層仍保留。');
 if(!Array.isArray(input)||input.length!==2)fail('補製動作必須恰含一份 JSON 與一張 PNG。');
 const id=input.some(f=>f.name==='speaking.json')?'speaking':input.some(f=>f.name==='look-control.json')?'look-control':input.some(f=>f.name==='look-camera.json')?'look-camera':input.some(f=>f.name==='expression.json')?'expression':fail('不支援這份補製動作。');
 const reference=createOpaqueMotionReference(base,codecs),attach=id==='speaking'?attachSpeakingBundle:id==='look-control'?attachLookControlBundle:id==='look-camera'?attachLookCameraBundle:attachExpressionBundle;attach(reference,input,codecs.decodePng);
 const json=input.find(f=>f.name===id+'.json')!,png=input.find(f=>f.name===id+'.png')!,addon=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(json.bytes)) as {neutral_frame_sha256:string;clip:MotionClipManifest;base_look_sha256?:string;base_idle_sha256?:string},image=codecs.decodePng(png.bytes),r=addon.clip.region!,f=codecs.decodePng(base.neutral!.png),scene=codecs.decodePng(reference.neutral!.png),out=new Uint8Array(image.rgba.length);
 for(let cell=0;cell<addon.clip.columns*addon.clip.rows;cell++){const ox=cell%addon.clip.columns*r.width,oy=Math.floor(cell/addon.clip.columns)*r.height;for(let y=0;y<r.height;y++)for(let x=0;x<r.width;x++){const at=((oy+y)*image.width+ox+x)*4,global=((r.y+y)*W+r.x+x)*4;deltaPixel(out,at,image.rgba,at,f.rgba,scene.rgba,global);}}
 // Row0 was verified against the opaque idle before conversion. Preserve the
 // authoritative FG idle bytes, avoiding premultiply/unpremultiply rounding.
 if(id==='expression'){
  const previous=base.manifest.clips.find(c=>c.id==='expression');
  if(previous?.frame_count===12&&addon.clip.frame_count===16){
   // Strict attach above checked the complete opaque v1 prefix and matching ROI.
   // Reuse its authoritative FG bytes rather than round-tripping existing faces.
   const pixels=codecs.decodePng(base.atlases.expression!.png);
   out.set(pixels.rgba);
  }else{
   const idle=base.manifest.clips.find(c=>c.id==='idle')!,head=idle.region!,pixels=codecs.decodePng(base.atlases.idle.png);
   for(let col=0;col<4;col++){const index=EXPRESSION_IDLE_FRAMES[col]!,sx=index%idle.columns*head.width+r.x-head.x,sy=Math.floor(index/idle.columns)*head.height+r.y-head.y;for(let y=0;y<r.height;y++){const from=((sy+y)*pixels.width+sx)*4,to=(y*image.width+col*r.width)*4;out.set(pixels.rgba.subarray(from,from+r.width*4),to);}}
  }
 }
 const foregroundPng=encoded({...image,rgba:out},codecs),converted={...addon,neutral_frame_sha256:base.manifest.neutral_frame_sha256,clip:{...addon.clip,sha256:sha(foregroundPng),neutral_frame_sha256:cropHash(f,r)},...(id==='look-camera'?{base_look_sha256:base.manifest.clips.find(c=>c.id==='look-control')!.sha256}:{}),...(id==='expression'?{base_idle_sha256:base.manifest.clips.find(c=>c.id==='idle')!.sha256}:{})},files=[{name:id+'.json',bytes:new TextEncoder().encode(JSON.stringify(converted))},{name:id+'.png',bytes:foregroundPng}];
 attach(base,files,codecs.decodePng);return files;
}
