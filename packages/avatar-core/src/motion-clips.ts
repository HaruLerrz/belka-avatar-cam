/** Browser-safe authored clip names and capability checks; no decoder or Node imports. */
export const REQUIRED_MOTION_CLIP_IDS=['idle','nod','look-left','look-right'] as const;
export const BASE_MOTION_CLIP_IDS=[...REQUIRED_MOTION_CLIP_IDS,'speaking'] as const;
export const MOTION_CLIP_IDS=[...BASE_MOTION_CLIP_IDS,'look-control','look-camera','expression'] as const;
export type RequiredMotionClipId=typeof REQUIRED_MOTION_CLIP_IDS[number];
export type MotionClipId=typeof MOTION_CLIP_IDS[number];
export function hasSpeaking(bundle:{readonly manifest:{readonly clips:readonly {readonly id:string}[]}}):boolean{return bundle.manifest.clips.some(clip=>clip.id==='speaking');}
export const LEGACY_SPEAKING_VERSION='lp-speaking-shapes-v2' as const;
export const PREVIOUS_SPEAKING_VERSION='lp-speaking-motion-v3' as const;
export const SPEAKING_VERSION='lp-speaking-phrases-v4' as const;
export const SPEAKING_NEUTRAL_FRAMES=Object.freeze([0,12,24,36,48] as const);
export const PREVIOUS_SPEAKING_NEUTRAL_FRAMES=Object.freeze([0,20,21,22,23,24,44,45,46,47,48] as const);
/** Revision-specific authored closed anchors; legacy v2 retains its original endpoint contract. */
export function speakingNeutralFrames(version:string|undefined):readonly number[]{return version===SPEAKING_VERSION?SPEAKING_NEUTRAL_FRAMES:version===PREVIOUS_SPEAKING_VERSION?PREVIOUS_SPEAKING_NEUTRAL_FRAMES:[];}
export const LOOK_CONTROL_VERSION='lp-look-control-v1' as const;
export const LOOK_CAMERA_VERSION='lp-look-camera-v1' as const;
export const LEGACY_EXPRESSION_VERSION='lp-expression-v1' as const;
export const EXPRESSION_VERSION='lp-expression-v2' as const;
export const EXPRESSION_AMOUNTS=Object.freeze([0,.25,.60,-.30] as const);
export type ExpressionLevel=0|1|2|3;
export const EXPRESSION_PROFILE_VERSION='lp-expression-profile-v1' as const;
export interface ExpressionProfileMetadata {readonly version:typeof EXPRESSION_PROFILE_VERSION;readonly level:1|2|3;readonly base_bundle_sha256:string;readonly base_neutral_sha256:string}
export function isExpressionProfileMetadata(value:unknown):value is ExpressionProfileMetadata {
 if(!value||typeof value!=='object'||Array.isArray(value))return false;const p=value as Record<string,unknown>;
 return Object.keys(p).sort().join(',')==='base_bundle_sha256,base_neutral_sha256,level,version'&&p.version===EXPRESSION_PROFILE_VERSION&&[1,2,3].includes(p.level as number)&&typeof p.base_bundle_sha256==='string'&&/^[a-f0-9]{64}$/.test(p.base_bundle_sha256)&&typeof p.base_neutral_sha256==='string'&&/^[a-f0-9]{64}$/.test(p.base_neutral_sha256);
}

export const EXPRESSION_IDLE_FRAMES=Object.freeze([0,5,2,6] as const);
export interface ExpressionMetadata {readonly base_idle_sha256:string}
export const BODY_LEAN_VERSION='body-lean-v1' as const;
export const BODY_LAYERS_VERSION='body-layers-v2' as const;
export const FOREGROUND_OPAQUE_THRESHOLD=.98;
/** Static RGB belongs to soft edges; accepted solid pixels keep their separate.98 validity gate. */
export const FOREGROUND_TEXTURE_STATIC_THRESHOLD=.94;
export const FOREGROUND_TEXTURE_VERSION='fg-texture-delta-v2' as const;
export function foregroundTextureStaticThreshold(manifest:{readonly preparation:{readonly foreground_texture_version?:string}}):number {
 const version=manifest.preparation.foreground_texture_version;if(version===undefined)return FOREGROUND_OPAQUE_THRESHOLD;if(version===FOREGROUND_TEXTURE_VERSION)return FOREGROUND_TEXTURE_STATIC_THRESHOLD;throw new Error('不支援的前景紋理版本。');
}
export interface BodyLeanV1Metadata {readonly version:typeof BODY_LEAN_VERSION;readonly neutral_frame_sha256:string;readonly background:{readonly file:'body-background.png';readonly sha256:string;readonly width:320;readonly height:180};readonly mask:{readonly file:'body-mask.png';readonly sha256:string;readonly width:320;readonly height:180}}
export interface BodyLayersMetadata {readonly version:typeof BODY_LAYERS_VERSION;readonly neutral_frame_sha256:string;readonly foreground:{readonly file:'neutral.png';readonly sha256:string;readonly width:1280;readonly height:720};readonly background:{readonly file:'body-background.png';readonly sha256:string;readonly width:1280;readonly height:720}}
export type BodyLeanMetadata=BodyLeanV1Metadata|BodyLayersMetadata;
/** The foreground is the existing neutral alias; only the full background is additional. */
export const BODY_LAYERS_ADDITIONAL_DECODED_BYTES=1280*720*4;
export const BODY_LEAN_DECODED_BYTES=320*180*4*2;
export const CAMERA_GAZE_LIMITS=Object.freeze({width:384,height:160,decodedBytes:4*1024*1024,headAreaFraction:.4,headHeightFraction:.5});
export interface LookControlMetadata {
 readonly x:readonly [-1,-.5,0,.5,1];readonly y:readonly [-1,0,1];
 readonly frame_indices:readonly [readonly [1,2,3,4,5],readonly [6,7,0,8,9],readonly [10,11,12,13,14]];
}
export interface LookCameraMetadata {readonly base_look_sha256:string}
/** Subject-relative x, down-positive y. Center is exact neutral frame 0; frame15 is padding anchor. */
export const LOOK_CONTROL_GRID:LookControlMetadata=Object.freeze({x:Object.freeze([-1,-.5,0,.5,1] as const),y:Object.freeze([-1,0,1] as const),frame_indices:Object.freeze([Object.freeze([1,2,3,4,5] as const),Object.freeze([6,7,0,8,9] as const),Object.freeze([10,11,12,13,14] as const)] as const)});
export function isLookControlMetadata(value:unknown):value is LookControlMetadata {
 if(!value||typeof value!=='object'||Array.isArray(value))return false;const v=value as Record<string,unknown>;
 return Object.keys(v).sort().join(',')==='frame_indices,x,y'&&JSON.stringify(v.x)===JSON.stringify(LOOK_CONTROL_GRID.x)&&JSON.stringify(v.y)===JSON.stringify(LOOK_CONTROL_GRID.y)&&JSON.stringify(v.frame_indices)===JSON.stringify(LOOK_CONTROL_GRID.frame_indices);
}
interface Region {readonly x:number;readonly y:number;readonly width:number;readonly height:number}
interface CameraMotionLike {
 readonly manifest:{readonly frame?:{readonly width:number;readonly height:number};readonly composition?:{readonly mode:string;readonly direction_semantics:string;readonly neutral?:{readonly file:string;readonly sha256:string}};readonly preparation:{readonly recipe_version:string;readonly look_control_version?:string;readonly speaking_version?:string;readonly look_gaze_version?:string;readonly foreground_texture_version?:string;readonly expression_version?:string;readonly expression_profile?:unknown};readonly look_control?:unknown;readonly look_camera?:unknown;readonly expression?:unknown;readonly neutral_frame_sha256?:string;readonly body_lean?:unknown;readonly clips:readonly {readonly id:string;readonly sha256?:string;readonly frame_count:number;readonly fps:number;readonly columns:number;readonly rows:number;readonly region?:Region;readonly neutral_frame_sha256?:string}[]};
}
/** Identifies the app's quiet-idle generation recipe, not human acceptance of realism. */
export const CALM_MOTION_RECIPE='lp-neutral-speaking-v3' as const;
export const NATIVE_CAMERA_MOTION_RECIPE='lp-native-camera-v5' as const;
function nativeV5(m:CameraMotionLike['manifest']):boolean{return m.preparation.recipe_version===NATIVE_CAMERA_MOTION_RECIPE&&m.frame?.width===1280&&m.frame.height===720&&(m.composition?.mode==='native-patches-v1'||m.composition?.mode==='foreground-patches-v2')&&m.composition.direction_semantics==='subject-relative';}
function regionHash(c:CameraMotionLike['manifest']['clips'][number]):boolean{return Boolean(c.region&&Object.values(c.region).every(Number.isInteger)&&c.region.x>=0&&c.region.y>=0&&c.region.width>0&&c.region.height>0&&c.region.x+c.region.width<=1280&&c.region.y+c.region.height<=720&&/^[0-9a-f]{64}$/.test(c.neutral_frame_sha256??''));}
/** A bounded eye-only rectangle, not another whole-head patch. Its 16 cells stay below4MiB. */
export function isCameraGazeRegion(eyes:Region,head:Region):boolean {
 return Object.values(eyes).every(Number.isInteger)&&eyes.x>=head.x&&eyes.y>=head.y&&eyes.width>0&&eyes.height>0&&eyes.x+eyes.width<=head.x+head.width&&eyes.y+eyes.height<=head.y+head.height
  &&eyes.width<=CAMERA_GAZE_LIMITS.width&&eyes.height<=CAMERA_GAZE_LIMITS.height&&eyes.width*eyes.height*16*4<=CAMERA_GAZE_LIMITS.decodedBytes
  &&eyes.height<=head.height*CAMERA_GAZE_LIMITS.headHeightFraction&&eyes.width*eyes.height<=head.width*head.height*CAMERA_GAZE_LIMITS.headAreaFraction;
}
/** An optional authored 2D control lookup, never a looping clip or a camera tracker. */
export function hasLookControl(bundle:CameraMotionLike):boolean {
 const m=bundle.manifest,c=m.clips.find(c=>c.id==='look-control'),clips=m.clips.filter(c=>c.id!=='expression');
 return nativeV5(m)&&[6,7].includes(clips.length)&&BASE_MOTION_CLIP_IDS.every(id=>m.clips.filter(c=>c.id===id).length===1)
  &&m.clips.filter(c=>c.id==='look-control').length===1&&(clips.length===6||m.clips.filter(c=>c.id==='look-camera').length===1)
  &&m.preparation.look_control_version===LOOK_CONTROL_VERSION&&isLookControlMetadata(m.look_control)&&Boolean(c&&c.frame_count===16&&c.fps===12&&c.columns===4&&c.rows===4&&regionHash(c));
}
/** Camera-facing eye cells bind to the exact head atlas; absence never implies fake eye separation. */
export function hasCameraGaze(bundle:CameraMotionLike):boolean {
 const m=bundle.manifest,eyes=m.clips.find(c=>c.id==='look-camera'),head=m.clips.find(c=>c.id==='look-control'),metadata=m.look_camera;
 if(!hasLookControl(bundle)||m.clips.filter(c=>c.id!=='expression').length!==7||m.preparation.look_gaze_version!==LOOK_CAMERA_VERSION||!metadata||typeof metadata!=='object'||Array.isArray(metadata))return false;
 const binding=metadata as Record<string,unknown>;
 return Object.keys(binding).join(',')==='base_look_sha256'&&typeof binding.base_look_sha256==='string'&&/^[0-9a-f]{64}$/.test(binding.base_look_sha256)&&binding.base_look_sha256===head?.sha256
  &&Boolean(eyes&&head?.region&&eyes.region&&eyes.frame_count===16&&eyes.fps===12&&eyes.columns===4&&eyes.rows===4&&regionHash(eyes)&&isCameraGazeRegion(eyes.region,head.region));
}
function bodyMetadata(m:CameraMotionLike['manifest']):boolean {
 const b=m.body_lean;if(!b||typeof b!=='object'||Array.isArray(b))return false;const v=b as Record<string,unknown>,layered=m.composition?.mode==='foreground-patches-v2';
 const keys=layered?'background,foreground,neutral_frame_sha256,version':'background,mask,neutral_frame_sha256,version';
 if(Object.keys(v).sort().join(',')!==keys||v.version!==(layered?BODY_LAYERS_VERSION:BODY_LEAN_VERSION)||v.neutral_frame_sha256!==m.neutral_frame_sha256||typeof v.neutral_frame_sha256!=='string'||!/^[a-f0-9]{64}$/.test(v.neutral_frame_sha256))return false;
 for(const key of (layered?['background','foreground']:['background','mask'])){const asset=v[key];if(!asset||typeof asset!=='object'||Array.isArray(asset))return false;const a=asset as Record<string,unknown>,file=key==='foreground'?'neutral.png':key==='mask'?'body-mask.png':'body-background.png';if(Object.keys(a).sort().join(',')!=='file,height,sha256,width'||a.file!==file||a.width!==(layered?1280:320)||a.height!==(layered?720:180)||typeof a.sha256!=='string'||!/^[a-f0-9]{64}$/.test(a.sha256))return false;if(key==='foreground'&&(m.composition?.neutral?.file!==file||m.composition.neutral.sha256!==a.sha256))return false;}
 return true;
}
/** Identifies the declared foreground representation; import still validates every pixel/hash. */
export function hasForegroundPatches(bundle:CameraMotionLike):boolean{return nativeV5(bundle.manifest)&&bundle.manifest.composition?.mode==='foreground-patches-v2';}
/** Legacy foreground remains playable, but needs explicit full-source reconstruction for the new texture contract. */
export function needsForegroundTextureUpgrade(bundle:CameraMotionLike):boolean{return hasForegroundPatches(bundle)&&bundle.manifest.preparation.foreground_texture_version!==FOREGROUND_TEXTURE_VERSION;}
/** Legacy estimated masks remain readable, without being called known foreground layers. */
export function hasBodyLean(bundle:CameraMotionLike):boolean{return hasCurrentCameraMotion(bundle)&&bodyMetadata(bundle.manifest);}
export function hasReliableBodyLean(bundle:CameraMotionLike):boolean{return hasForegroundPatches(bundle)&&hasBodyLean(bundle);}
function speakingShape(m:CameraMotionLike['manifest'],currentOnly=false):boolean {const clips=m.clips.filter(c=>c.id==='speaking'),c=clips[0];return (m.preparation.speaking_version===SPEAKING_VERSION||!currentOnly&&(m.preparation.speaking_version===PREVIOUS_SPEAKING_VERSION||m.preparation.speaking_version===LEGACY_SPEAKING_VERSION))&&clips.length===1&&Boolean(c&&c.frame_count===49&&c.fps===12&&c.columns===7&&c.rows===7&&regionHash(c));}
/** Only identifies the current multi-phrase speech format; never claims lip sync or realism. */
export function hasCurrentSpeaking(bundle:CameraMotionLike):boolean{return hasCurrentCameraMotion(bundle)&&speakingShape(bundle.manifest,true);}
function expressionShape(m:CameraMotionLike['manifest'],currentOnly=false):boolean {
 const clips=m.clips.filter(c=>c.id==='expression'),c=clips[0],idle=m.clips.find(c=>c.id==='idle'),binding=m.expression;
 const current=m.preparation.expression_version===EXPRESSION_VERSION;if((!current&&(currentOnly||m.preparation.expression_version!==LEGACY_EXPRESSION_VERSION))||clips.length!==1||!c||!idle?.region||!c.region||!binding||typeof binding!=='object'||Array.isArray(binding))return false;
 const b=binding as Record<string,unknown>,a=c.region,h=idle.region;
 return Object.keys(b).join(',')==='base_idle_sha256'&&b.base_idle_sha256===idle.sha256&&typeof b.base_idle_sha256==='string'&&/^[a-f0-9]{64}$/.test(b.base_idle_sha256)
  &&c.frame_count===(current?16:12)&&c.fps===12&&c.columns===4&&c.rows===(current?4:3)&&regionHash(c)&&a.x>=h.x&&a.y>=h.y&&a.x+a.width<=h.x+h.width&&a.y+a.height<=h.y+h.height;
}
/** Legacy three or current four expression rows; never an emotion detector. */
export function hasExpression(bundle:CameraMotionLike):boolean{return hasCurrentCameraMotion(bundle)&&expressionShape(bundle.manifest);}
/** The current table includes a separate relaxed-mouth row. */
export function hasCurrentExpression(bundle:CameraMotionLike):boolean{return hasCurrentCameraMotion(bundle)&&expressionShape(bundle.manifest,true);}
/** A whole-motion bias, never a lookup table or a second overlaid face. */
export function hasExpressionProfile(bundle:CameraMotionLike,level?:1|2|3):boolean {const p=bundle.manifest.preparation.expression_profile;return isExpressionProfileMetadata(p)&&(level===undefined||p.level===level)&&hasCurrentCameraMotion(bundle);}
export function hasCurrentCameraMotion(bundle:CameraMotionLike):boolean {
 const m=bundle.manifest,profile=m.preparation.expression_profile,clips=m.clips.filter(c=>c.id!=='expression');
 if(profile!==undefined&&(!isExpressionProfileMetadata(profile)||m.clips.length!==7||m.clips.some(c=>c.id==='expression')||m.expression!==undefined||m.preparation.expression_version!==undefined||m.preparation.speaking_version!==SPEAKING_VERSION||m.preparation.look_gaze_version!==LOOK_CAMERA_VERSION))return false;if(!nativeV5(m)||![5,6,7].includes(clips.length)||m.clips.length>8)return false;
 const expression=m.preparation.expression_version!==undefined||m.expression!==undefined||clips.length!==m.clips.length;if(expression&&!expressionShape(m))return false;
 if(m.clips.some(c=>!(MOTION_CLIP_IDS as readonly string[]).includes(c.id)))return false;
 if(m.preparation.foreground_texture_version!==undefined&&(m.preparation.foreground_texture_version!==FOREGROUND_TEXTURE_VERSION||m.composition?.mode!=='foreground-patches-v2'))return false;
 if((m.body_lean!==undefined&&!bodyMetadata(m))||(m.composition?.mode==='foreground-patches-v2'&&!bodyMetadata(m)))return false;
 if(m.preparation.speaking_version!==undefined&&!speakingShape(m))return false;
 if(clips.length>=6?!hasLookControl(bundle):m.preparation.look_control_version!==undefined||m.look_control!==undefined)return false;
 const gaze=m.preparation.look_gaze_version!==undefined||m.look_camera!==undefined||m.clips.some(c=>c.id==='look-camera');
 if(gaze?!hasCameraGaze(bundle):clips.length===7)return false;
 return BASE_MOTION_CLIP_IDS.every(id=>{const c=m.clips.find(c=>c.id===id),count=id==='idle'?8:id==='speaking'?49:17,fps=id==='idle'||id==='speaking'?12:8;
  return Boolean(c&&m.clips.filter(c=>c.id===id).length===1&&c.frame_count===count&&c.fps===fps&&Number.isInteger(c.columns)&&c.columns>0&&c.rows===Math.ceil(count/c.columns)&&regionHash(c));});
}
