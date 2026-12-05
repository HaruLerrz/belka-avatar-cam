/** Browser-safe authored clip names and capability checks; no decoder or Node imports. */
export const REQUIRED_MOTION_CLIP_IDS=['idle','nod','look-left','look-right'] as const;
export const MOTION_CLIP_IDS=[...REQUIRED_MOTION_CLIP_IDS,'speaking'] as const;
export type RequiredMotionClipId=typeof REQUIRED_MOTION_CLIP_IDS[number];
export type MotionClipId=typeof MOTION_CLIP_IDS[number];
export function hasSpeaking(bundle:{readonly manifest:{readonly clips:readonly {readonly id:string}[]}}):boolean{
 return bundle.manifest.clips.some(clip=>clip.id==='speaking');
}

/** Identifies the app's quiet-idle generation recipe, not human acceptance of realism. */
export const CALM_MOTION_RECIPE='lp-neutral-speaking-v3' as const;
export const NATIVE_CAMERA_MOTION_RECIPE='lp-native-camera-v5' as const;
export function hasCurrentCameraMotion(bundle:{readonly manifest:{readonly frame?:{readonly width:number;readonly height:number};readonly composition?:{readonly mode:string;readonly direction_semantics:string};readonly preparation:{readonly recipe_version:string};readonly clips:readonly {readonly id:string;readonly frame_count:number;readonly fps:number;readonly columns:number;readonly rows:number;readonly region?:{readonly x:number;readonly y:number;readonly width:number;readonly height:number};readonly neutral_frame_sha256?:string}[]}}):boolean{
 const m=bundle.manifest;
 if(m.preparation.recipe_version!==NATIVE_CAMERA_MOTION_RECIPE||m.frame?.width!==1280||m.frame.height!==720||m.composition?.mode!=='native-patches-v1'||m.composition.direction_semantics!=='subject-relative'||m.clips.length!==5)return false;
 return MOTION_CLIP_IDS.every(id=>{
  const c=m.clips.find(c=>c.id===id),count=id==='idle'?8:id==='speaking'?49:17,fps=id==='idle'||id==='speaking'?12:8;
  return Boolean(c&&c.frame_count===count&&c.fps===fps&&Number.isInteger(c.columns)&&c.columns>0&&c.rows===Math.ceil(count/c.columns)&&c.region&&/^[0-9a-f]{64}$/.test(c.neutral_frame_sha256??''));
 });
}
