import {strToU8} from 'fflate';
import {nativeFixture,cropPixels,decodeNativeFixturePng} from './motion-native-fixtures.js';
import {png,hash} from './motion-bundle-fixtures.js';
import {BASE_MOTION_CLIP_IDS,LOOK_CONTROL_GRID,LOOK_CONTROL_VERSION} from '../src/motion-clips.js';
import type {MotionManifest,MotionClipManifest,LookControlAddonManifest,MotionRegion} from '../src/motion-bundle.js';
import type {NamedBytes} from '../src/prepared-bundle.js';
/** Small authored transport pixels; not generation, gaze direction or naturalness evidence. */
export function lookControlFixture(){
 const original=nativeFixture(),images:Record<string,Uint8Array>={'source.png':original.sourcePng,'neutral.png':original.images['neutral.png']!};
 const atlas=(count:number,columns:number,region:MotionRegion)=>{
  const rows=Math.ceil(count/columns),width=columns*region.width,height=rows*region.height,neutral=cropPixels(original.neutralPixels,1280,region),pixels=new Uint8Array(width*height*4);
  for(let i=0;i<columns*rows;i++)for(let y=0;y<region.height;y++)pixels.set(neutral.subarray(y*region.width*4,(y+1)*region.width*4),((Math.floor(i/columns)*region.height+y)*width+(i%columns)*region.width)*4);
  for(let i=1;i<count-1;i++){const offset=((Math.floor(i/columns)*region.height+2)*width+(i%columns)*region.width+2)*4;pixels[offset]=pixels[offset]!^i;}
  return {bytes:png(width,height,pixels),neutral:hash(neutral)};
 };
 const clips:MotionClipManifest[]=BASE_MOTION_CLIP_IDS.map((id,i)=>{
  const count=id==='idle'?8:id==='speaking'?49:17,region={x:120+i*40,y:80+i*30,width:48+i*2,height:32+i*2},columns=4,a=atlas(count,columns,region);images[id+'.png']=a.bytes;
  return {id,file:id+'.png',sha256:hash(a.bytes),frame_count:count,fps:id==='idle'||id==='speaking'?12:8,columns,rows:Math.ceil(count/columns),region,neutral_frame_sha256:a.neutral};
 });
 const baseManifest:MotionManifest={...original.manifest,preparation:{...original.manifest.preparation,recipe_version:'lp-native-camera-v5'},clips};
 const region={x:160,y:100,width:72,height:48},a=atlas(16,4,region);images['look-control.png']=a.bytes;
 const addon:LookControlAddonManifest={schema_version:'1.0.0',kind:'belka-look-control-addon',source:baseManifest.source,frame:{width:1280,height:720},neutral_frame_sha256:baseManifest.neutral_frame_sha256,preparation:{...baseManifest.preparation,recipe_version:'lp-native-camera-v5',look_control_version:LOOK_CONTROL_VERSION},clip:{id:'look-control',file:'look-control.png',sha256:hash(a.bytes),frame_count:16,fps:12,columns:4,rows:4,region,neutral_frame_sha256:a.neutral},look_control:structuredClone(LOOK_CONTROL_GRID)};
 const baseFiles=():NamedBytes[]=>[{name:'motion.json',bytes:strToU8(JSON.stringify(baseManifest))},...Object.entries(images).filter(([name])=>name!=='look-control.png').map(([name,bytes])=>({name,bytes}))];
 const addonFiles=():NamedBytes[]=>[{name:'look-control.json',bytes:strToU8(JSON.stringify(addon))},{name:'look-control.png',bytes:images['look-control.png']!}];
 const fullFiles=():NamedBytes[]=>[{name:'motion.json',bytes:strToU8(JSON.stringify({...baseManifest,preparation:addon.preparation,look_control:addon.look_control,clips:[...clips,addon.clip]}))},...Object.entries(images).map(([name,bytes])=>({name,bytes}))];
 const editAtlas=(change:(rgba:Uint8Array,width:number,region:MotionRegion)=>void)=>{const d=decodeNativeFixturePng(images['look-control.png']!);change(d.rgba,d.width,region);const bytes=png(d.width,d.height,d.rgba);images['look-control.png']=bytes;(addon.clip as {sha256:string}).sha256=hash(bytes);};
 return {baseManifest,addon,images,baseFiles,addonFiles,fullFiles,editAtlas,decode:decodeNativeFixturePng};
}