import {frameRect,DEFAULT_FRAME_VIEW,type FrameView,type FrameRect} from './frame-view.js';
/** Full retained scene fitted into the fixed neural canvas. This is not a new camera viewpoint. */
export const SCENE_MODEL_SPACE='full-scene-v1' as const;
export const SCENE_MODEL_WIDTH=1280,SCENE_MODEL_HEIGHT=720;
export interface SceneContentRect {readonly x:number;readonly y:number;readonly width:number;readonly height:number}
/** Integer destination geometry shared by both canonical layers and runtime crop mapping.
 * Nearest-pixel fit rounding can differ from exact aspect by less than one destination pixel.
 */
export function sceneContentRect(rawWidth:number,rawHeight:number):SceneContentRect {
 frameRect(rawWidth,rawHeight); // Reuse the same raw-dimension and decoded-pixel bounds.
 const scale=Math.min(SCENE_MODEL_WIDTH/rawWidth,SCENE_MODEL_HEIGHT/rawHeight);
 const width=Math.max(1,Math.min(SCENE_MODEL_WIDTH,Math.round(rawWidth*scale)));
 const height=Math.max(1,Math.min(SCENE_MODEL_HEIGHT,Math.round(rawHeight*scale)));
 return{x:Math.floor((SCENE_MODEL_WIDTH-width)/2),y:Math.floor((SCENE_MODEL_HEIGHT-height)/2),width,height};
}
/** Crop the already-composited model canvas using the original scene's normalized view.
 * The output destination remains1280x720; rounding compensation is shared with canonical fitting.
 * No padding is selected, including edge/clamped views and fractional crop rectangles.
 */
export function sceneOutputRect(rawWidth:number,rawHeight:number,view:FrameView=DEFAULT_FRAME_VIEW):FrameRect {
 const content=sceneContentRect(rawWidth,rawHeight),raw=frameRect(rawWidth,rawHeight,view);
 const width=Math.min(content.width,raw.width/rawWidth*content.width),height=Math.min(content.height,raw.height/rawHeight*content.height);
 const x=Math.max(content.x,Math.min(content.x+content.width-width,content.x+raw.x/rawWidth*content.width));
 const y=Math.max(content.y,Math.min(content.y+content.height-height,content.y+raw.y/rawHeight*content.height));
 return{x,y,width,height,view:raw.view};
}
