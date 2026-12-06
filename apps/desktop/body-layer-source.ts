import {frameRect,type FrameView} from '../../packages/avatar-core/src/frame-view.js';
import {encodeRgbaPng,compositeForegroundRgba} from '../../packages/avatar-core/src/rgba-png.js';
export interface CanonicalBodyLayers {foregroundPng:Uint8Array;backgroundPng:Uint8Array}
export interface BodyLayerPhoto {canvas:HTMLCanvasElement;layers:CanonicalBodyLayers;warnings:string[]}
const W=1280,H=720;
function boundedPng(bytes:Uint8Array):void{if(!(bytes instanceof Uint8Array)||bytes.length<33||bytes.length>32*1024*1024||[137,80,78,71,13,10,26,10].some((v,i)=>bytes[i]!==v))throw new Error('請提供兩張完整PNG圖片。');const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),w=v.getUint32(16),h=v.getUint32(20);if(w<1||h<1||w*h>96*1024*1024/4||w>16384||h>16384)throw new Error('圖片太大，請AI輸出一般720p或1080p PNG。');}
/** Every imported pair becomes one explicit1280x720 scene. Both full-canvas layers share one normalized camera transform.
 * Different pixel dimensions are allowed when the full-canvas aspect agrees.
 * No face-specific placement, segmentation, inferred chair or hidden background.
 */
export async function canonicalBodyLayerPhoto(foregroundPng:Uint8Array,backgroundPng:Uint8Array,onProgress?:(stage:string)=>void,view?:FrameView):Promise<BodyLayerPhoto>{
 boundedPng(foregroundPng);boundedPng(backgroundPng);onProgress?.('正在讀取人物與固定房間');
 const fg=await createImageBitmap(new Blob([new Uint8Array(foregroundPng)],{type:'image/png'}));let bg:ImageBitmap|undefined;
 try{bg=await createImageBitmap(new Blob([new Uint8Array(backgroundPng)],{type:'image/png'}));const f=document.createElement('canvas'),b=document.createElement('canvas'),canvas=document.createElement('canvas');for(const c of [f,b,canvas]){c.width=W;c.height=H;}
 const fc=f.getContext('2d',{willReadFrequently:true})!,bc=b.getContext('2d',{willReadFrequently:true})!;
 if(Math.abs(fg.width/fg.height-bg.width/bg.height)>.002)throw new Error('兩張圖的完整畫布比例不同，無法可靠對齊。請把修正要求交給原本的 AI：兩張都用相同畫布、同一構圖，不要緊邊裁切人物。');
 const fr=frameRect(fg.width,fg.height,view),br=frameRect(bg.width,bg.height,view);fc.drawImage(fg,fr.x,fr.y,fr.width,fr.height,0,0,W,H);bc.drawImage(bg,br.x,br.y,br.width,br.height,0,0,W,H);
 onProgress?.('正在檢查透明人物與房間邊界');const fp=fc.getImageData(0,0,W,H).data,bp=bc.getImageData(0,0,W,H).data;let total=0,transparent=0,solid=0;
 for(let i=0;i<fp.length;i+=4){const a=fp[i+3]!;total+=a;if(a===0){transparent++;fp[i]=fp[i+1]=fp[i+2]=0;}if(a>=250)solid++;if(bp[i+3]!==255)throw new Error('房間圖片仍有透明區，請AI提供完整不透明的空房間PNG。');}
 if(transparent<W*H*.005||solid<W*H*.01||total/(255*W*H)<.02||total/(255*W*H)>.90)throw new Error('人物圖片需要真正透明的背景，且只保留原畫面可見的人物。請按「複製AI指令」把修正要求交給原本的AI。');
 const foreground=new Uint8Array(fp.buffer,fp.byteOffset,fp.byteLength),background=new Uint8Array(bp.buffer,bp.byteOffset,bp.byteLength),rgba=compositeForegroundRgba(foreground,background);canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(rgba),W,H),0,0);
 return {canvas,layers:{foregroundPng:encodeRgbaPng({width:W,height:H,rgba:foreground}),backgroundPng:encodeRgbaPng({width:W,height:H,rgba:background})},warnings:['人物與房間已放在同一720p畫面。請確認透明人物不包含椅子，且椅子完整留在固定房間。']};
 }finally{fg.close();bg?.close();}
}
