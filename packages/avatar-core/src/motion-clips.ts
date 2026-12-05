/** Browser-safe authored clip names and capability checks; no decoder or Node imports. */
export const REQUIRED_MOTION_CLIP_IDS=['idle','nod','look-left','look-right'] as const;
export const MOTION_CLIP_IDS=[...REQUIRED_MOTION_CLIP_IDS,'speaking'] as const;
export type RequiredMotionClipId=typeof REQUIRED_MOTION_CLIP_IDS[number];
export type MotionClipId=typeof MOTION_CLIP_IDS[number];
export function hasSpeaking(bundle:{readonly manifest:{readonly clips:readonly {readonly id:string}[]}}):boolean{
 return bundle.manifest.clips.some(clip=>clip.id==='speaking');
}
