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
export function hasCurrentCameraMotion(bundle:{readonly manifest:{readonly preparation:{readonly recipe_version:string};readonly clips:readonly {readonly id:string;readonly frame_count:number;readonly fps:number;readonly columns:number;readonly rows:number}[]}}):boolean{
 const idle=bundle.manifest.clips.find(clip=>clip.id==='idle'),speaking=bundle.manifest.clips.find(clip=>clip.id==='speaking');
 return bundle.manifest.preparation.recipe_version===CALM_MOTION_RECIPE&&hasSpeaking(bundle)&&idle?.frame_count===193&&idle.fps===12&&idle.columns===8&&idle.rows===25&&speaking?.frame_count===49&&speaking.fps===12&&speaking.columns===8&&speaking.rows===7;
}
