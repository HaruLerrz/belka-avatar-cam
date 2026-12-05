/** Browser-safe authored clip names and capability checks; no decoder or Node imports. */
export const REQUIRED_MOTION_CLIP_IDS=['idle','nod','look-left','look-right'] as const;
export const BASE_MOTION_CLIP_IDS=[...REQUIRED_MOTION_CLIP_IDS,'speaking'] as const;
export const MOTION_CLIP_IDS=[...BASE_MOTION_CLIP_IDS,'look-control'] as const;
export type RequiredMotionClipId=typeof REQUIRED_MOTION_CLIP_IDS[number];
export type MotionClipId=typeof MOTION_CLIP_IDS[number];
export function hasSpeaking(bundle:{readonly manifest:{readonly clips:readonly {readonly id:string}[]}}):boolean{
 return bundle.manifest.clips.some(clip=>clip.id==='speaking');
}
export const SPEAKING_VERSION='lp-speaking-shapes-v2' as const;
export const LOOK_CONTROL_VERSION='lp-look-control-v1' as const;
export interface LookControlMetadata {
 readonly x:readonly [-1,-.5,0,.5,1];readonly y:readonly [-1,0,1];
 readonly frame_indices:readonly [readonly [1,2,3,4,5],readonly [6,7,0,8,9],readonly [10,11,12,13,14]];
}
/** Subject-relative x, down-positive y. Center is exact neutral frame 0; frame15 is padding anchor. */
export const LOOK_CONTROL_GRID:LookControlMetadata=Object.freeze({x:Object.freeze([-1,-.5,0,.5,1] as const),y:Object.freeze([-1,0,1] as const),frame_indices:Object.freeze([Object.freeze([1,2,3,4,5] as const),Object.freeze([6,7,0,8,9] as const),Object.freeze([10,11,12,13,14] as const)] as const)});
export function isLookControlMetadata(value:unknown):value is LookControlMetadata {
 if(!value||typeof value!=='object'||Array.isArray(value))return false;const v=value as Record<string,unknown>;
 return Object.keys(v).sort().join(',')==='frame_indices,x,y'&&JSON.stringify(v.x)===JSON.stringify(LOOK_CONTROL_GRID.x)&&JSON.stringify(v.y)===JSON.stringify(LOOK_CONTROL_GRID.y)&&JSON.stringify(v.frame_indices)===JSON.stringify(LOOK_CONTROL_GRID.frame_indices);
}
interface CameraMotionLike {
 readonly manifest:{readonly frame?:{readonly width:number;readonly height:number};readonly composition?:{readonly mode:string;readonly direction_semantics:string};readonly preparation:{readonly recipe_version:string;readonly look_control_version?:string;readonly speaking_version?:string};readonly look_control?:unknown;readonly clips:readonly {readonly id:string;readonly frame_count:number;readonly fps:number;readonly columns:number;readonly rows:number;readonly region?:{readonly x:number;readonly y:number;readonly width:number;readonly height:number};readonly neutral_frame_sha256?:string}[]};
}
/** Identifies the app's quiet-idle generation recipe, not human acceptance of realism. */
export const CALM_MOTION_RECIPE='lp-neutral-speaking-v3' as const;
export const NATIVE_CAMERA_MOTION_RECIPE='lp-native-camera-v5' as const;
function nativeV5(m:CameraMotionLike['manifest']):boolean{return m.preparation.recipe_version===NATIVE_CAMERA_MOTION_RECIPE&&m.frame?.width===1280&&m.frame.height===720&&m.composition?.mode==='native-patches-v1'&&m.composition.direction_semantics==='subject-relative';}
function regionHash(c:CameraMotionLike['manifest']['clips'][number]):boolean{return Boolean(c.region&&Object.values(c.region).every(Number.isInteger)&&c.region.x>=0&&c.region.y>=0&&c.region.width>0&&c.region.height>0&&c.region.x+c.region.width<=1280&&c.region.y+c.region.height<=720&&/^[0-9a-f]{64}$/.test(c.neutral_frame_sha256??''));}
/** An optional authored 2D control lookup, never a looping clip or a camera tracker. */
export function hasLookControl(bundle:CameraMotionLike):boolean {
 const m=bundle.manifest,c=m.clips.find(c=>c.id==='look-control');
 return nativeV5(m)&&m.clips.length===6&&BASE_MOTION_CLIP_IDS.every(id=>m.clips.filter(c=>c.id===id).length===1)&&m.preparation.look_control_version===LOOK_CONTROL_VERSION&&isLookControlMetadata(m.look_control)&&Boolean(c&&c.frame_count===16&&c.fps===12&&c.columns===4&&c.rows===4&&regionHash(c));
}
function currentSpeakingShape(m:CameraMotionLike['manifest']):boolean {const clips=m.clips.filter(c=>c.id==='speaking'),c=clips[0];return m.preparation.speaking_version===SPEAKING_VERSION&&clips.length===1&&Boolean(c&&c.frame_count===49&&c.fps===12&&c.columns===7&&c.rows===7&&regionHash(c));}
/** Only identifies the optional photo-relative speech shape revision; never claims lip sync or realism. */
export function hasCurrentSpeaking(bundle:CameraMotionLike):boolean{return hasCurrentCameraMotion(bundle)&&currentSpeakingShape(bundle.manifest);}
export function hasCurrentCameraMotion(bundle:CameraMotionLike):boolean{
 const m=bundle.manifest;if(!nativeV5(m)||![5,6].includes(m.clips.length))return false;
 if(m.preparation.speaking_version!==undefined&&!currentSpeakingShape(m))return false;
 if(m.clips.length===6?!hasLookControl(bundle):m.preparation.look_control_version!==undefined||m.look_control!==undefined)return false;
 return BASE_MOTION_CLIP_IDS.every(id=>{
  const c=m.clips.find(c=>c.id===id),count=id==='idle'?8:id==='speaking'?49:17,fps=id==='idle'||id==='speaking'?12:8;
  return Boolean(c&&m.clips.filter(c=>c.id===id).length===1&&c.frame_count===count&&c.fps===fps&&Number.isInteger(c.columns)&&c.columns>0&&c.rows===Math.ceil(count/c.columns)&&regionHash(c));
 });
}