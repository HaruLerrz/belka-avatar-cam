import {strToU8} from 'fflate';
import {lookCameraFixture} from './motion-look-camera-fixtures.js';
import {cropPixels,decodeNativeFixturePng} from './motion-native-fixtures.js';
import {png,hash} from './motion-bundle-fixtures.js';
import {BODY_LAYERS_VERSION,SPEAKING_VERSION,SPEAKING_NEUTRAL_FRAMES} from '../src/motion-clips.js';
import type {MotionManifest,MotionClipId} from '../src/motion-bundle.js';
/** Synthetic exactRGBA foreground/room pair; transport tests, not photo-quality evidence. */
export function foregroundFixture(editForeground?:(foreground:Uint8Array,background:Uint8Array,source:Uint8Array,manifest:MotionManifest)=>void){
 const camera=lookCameraFixture(),manifest=structuredClone(camera.fullManifest()),foreground=new Uint8Array(1280*720*4),background=new Uint8Array(foreground.length),source=new Uint8Array(foreground.length);
 for(let y=0;y<720;y++)for(let x=0;x<1280;x++){
  const i=(y*1280+x)*4,a=x>=140&&x<1140&&y>=30&&y<700?(x<148?128:255):0,f=[70+x%80,90+y%70,110],b=[30+x%17,60+y%13,95];
  foreground.set(a?[...f,a]:[0,0,0,0],i);background.set([...b,255],i);source.set(f.map((c,k)=>Math.round(c*a/255+b[k]!*(1-a/255))).concat(255),i);
  if(a===255)foreground[i]=foreground[i]!+2; // Allowed LP neutral texture change, with fixedtruealpha.
 }
 editForeground?.(foreground,background,source,manifest);
 const images:Record<string,Uint8Array>={'source.png':png(1280,720,source),'neutral.png':png(1280,720,foreground),'body-background.png':png(1280,720,background)};
 (manifest.source as any).source_sha256=hash(images['source.png']!);(manifest.source as any).source_id='foreground-source';
 (manifest as any).neutral_frame_sha256=hash(foreground);(manifest as any).composition={mode:'foreground-patches-v2',neutral:{file:'neutral.png',sha256:hash(images['neutral.png']!)},direction_semantics:'subject-relative'};
 (manifest as any).body_lean={version:BODY_LAYERS_VERSION,neutral_frame_sha256:manifest.neutral_frame_sha256,foreground:{file:'neutral.png',sha256:hash(images['neutral.png']!),width:1280,height:720},background:{file:'body-background.png',sha256:hash(images['body-background.png']!),width:1280,height:720}};
 (manifest.preparation as any).speaking_version=SPEAKING_VERSION;
 for(const clip of manifest.clips){
  const c=clip as any,r=c.region;c.columns=c.id==='speaking'?7:c.id==='idle'?3:c.id==='look-control'||c.id==='look-camera'?4:5;c.rows=Math.ceil(c.frame_count/c.columns);
  const anchor=cropPixels(foreground,1280,r),width=c.columns*r.width,height=c.rows*r.height,pixels=new Uint8Array(width*height*4);c.neutral_frame_sha256=hash(anchor);
  let opaque=-1;for(let i=3;i<anchor.length;i+=4)if(anchor[i]===255){opaque=i-3;break;}if(opaque<0)throw Error('Fixtureclip needs anopaque testpixel');
  for(let index=0;index<c.columns*c.rows;index++){
   const ox=index%c.columns*r.width,oy=Math.floor(index/c.columns)*r.height;
   for(let y=0;y<r.height;y++)pixels.set(anchor.subarray(y*r.width*4,(y+1)*r.width*4),((oy+y)*width+ox)*4);
   if(index>0&&index<c.frame_count-1&&!(c.id==='speaking'&&(SPEAKING_NEUTRAL_FRAMES as readonly number[]).includes(index))){const px=opaque/4%r.width,py=Math.floor(opaque/4/r.width),at=((oy+py)*width+ox+px)*4;pixels[at]=pixels[at]!^(index%31+1);}
  }
  images[c.file]=png(width,height,pixels);c.sha256=hash(images[c.file]!);
 }
 (manifest.look_camera as any).base_look_sha256=manifest.clips.find(c=>c.id==='look-control')!.sha256;
 const files=()=>[{name:'motion.json',bytes:strToU8(JSON.stringify(manifest))},...Object.entries(images).map(([name,bytes])=>({name,bytes}))];
 const replace=(name:string,rgba:Uint8Array,width=1280,height=720)=>{
  images[name]=png(width,height,rgba);
  if(name==='source.png')(manifest.source as any).source_sha256=hash(images[name]!);
  else if(name==='neutral.png'){(manifest as any).neutral_frame_sha256=hash(rgba);(manifest.composition!.neutral as any).sha256=hash(images[name]!);const body=manifest.body_lean as any;body.neutral_frame_sha256=manifest.neutral_frame_sha256;body.foreground.sha256=hash(images[name]!);}
  else if(name==='body-background.png')(manifest.body_lean as any).background.sha256=hash(images[name]!);
 };
 const editAtlas=(id:MotionClipId,edit:(p:Uint8Array,width:number)=>void)=>{const c=manifest.clips.find(c=>c.id===id)!,d=decodeNativeFixturePng(images[c.file]!);edit(d.rgba,d.width);images[c.file]=png(d.width,d.height,d.rgba);(c as any).sha256=hash(images[c.file]!);if(id==='look-control')(manifest.look_camera as any).base_look_sha256=c.sha256;};
 return {manifest,images,foreground,background,source,files,replace,editAtlas,decode:decodeNativeFixturePng};
}