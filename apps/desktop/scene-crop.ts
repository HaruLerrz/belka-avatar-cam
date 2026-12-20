import type {FrameView} from '../../packages/avatar-core/src/frame-view.js';
import {sceneContentRect, sceneOutputRect, SCENE_MODEL_WIDTH as W, SCENE_MODEL_HEIGHT as H} from '../../packages/avatar-core/src/scene-view.js';

/** Sample a composited frame. A crop exactly on a content edge can still pick
 * up adjacent pixels through bilinear interpolation. Make the source bitmap
 * end on that edge, so the filter clamps to the image instead of its padding. */
export function createSceneCrop(width:number, height:number) {
  const content = sceneContentRect(width,height);
  const source = document.createElement('canvas');
  source.width = content.width;
  source.height = content.height;
  const context = source.getContext('2d',{willReadFrequently:true});
  if (!context) throw Error('無法建立取景畫面，請重新啟動程式。');
  let uploaded:object|undefined;
  return (input:ImageData, view:FrameView, target:CanvasRenderingContext2D, composition?:object) => {
    const r = sceneOutputRect(width,height,view);
    if (!r.x && !r.y && r.width===W && r.height===H) return input.data;
    // A given composition owns both the atlas frame and current body pose.
    // An unversioned fallback is mutable and must always be uploaded.
    if (!composition || uploaded!==composition) {
      context.putImageData(input,-content.x,-content.y);
      uploaded=composition;
    }
    target.globalCompositeOperation='copy';
    target.drawImage(source,r.x-content.x,r.y-content.y,r.width,r.height,0,0,W,H);
    return target.getImageData(0,0,W,H).data;
  };
}
