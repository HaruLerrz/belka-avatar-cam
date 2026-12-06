/** A crop into retained scene pixels. Does not simulate a new optical viewpoint. */
export interface FrameView {readonly cx:number;readonly cy:number;readonly zoom:number}
export const DEFAULT_FRAME_VIEW:FrameView=Object.freeze({cx:.5,cy:.5,zoom:1});
export interface FrameRect {readonly x:number;readonly y:number;readonly width:number;readonly height:number;readonly view:FrameView}
export function frameRect(width:number,height:number,view:FrameView=DEFAULT_FRAME_VIEW):FrameRect {
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>16384||height>16384||width*height>96*1024*1024/4)throw new RangeError('來源場景尺寸不合適。');
 if(!view||![view.cx,view.cy,view.zoom].every(Number.isFinite)||view.cx<0||view.cx>1||view.cy<0||view.cy>1||view.zoom<1||view.zoom>3)throw new RangeError('取景位置或縮放超出範圍。');
 const w=Math.min(width,height*16/9)/view.zoom,h=w*9/16,cx=Math.max(w/2,Math.min(width-w/2,view.cx*width)),cy=Math.max(h/2,Math.min(height-h/2,view.cy*height));
 return{x:cx-w/2,y:cy-h/2,width:w,height:h,view:{cx:cx/width,cy:cy/height,zoom:view.zoom}};
}
