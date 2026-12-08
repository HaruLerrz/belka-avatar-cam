import {strToU8} from 'fflate';
import {lookControlFixture} from './motion-look-control-fixtures.js';
import {cropPixels} from './motion-native-fixtures.js';
import {png,hash} from './motion-bundle-fixtures.js';
import {LOOK_CAMERA_VERSION} from '../src/motion-clips.js';
import type {LookCameraAddonManifest,MotionManifest,MotionRegion} from '../src/motion-bundle.js';
import type {NamedBytes} from '../src/prepared-bundle.js';
/** Small exact pixels exercise transport/composition only, not eye generation or naturalness. */
export function lookCameraFixture(){
 const head=lookControlFixture(),baseFiles=()=>head.fullFiles(),base=JSON.parse(new TextDecoder().decode(baseFiles()[0]!.bytes)) as MotionManifest;
 const region:MotionRegion={x:176,y:112,width:32,height:12},width=region.width*4,height=region.height*4,anchor=cropPixels(head.decode(head.images['neutral.png']!).rgba,1280,region),pixels=new Uint8Array(width*height*4);
 for(let i=0;i<16;i++)for(let y=0;y<region.height;y++)pixels.set(anchor.subarray(y*region.width*4,(y+1)*region.width*4),((Math.floor(i/4)*region.height+y)*width+i%4*region.width)*4);
 for(let i=1;i<15;i++){const p=(Math.floor(i/4)*region.height*width+i%4*region.width)*4;pixels[p]=pixels[p]!^i;}
 let image=png(width,height,pixels);
 const addon:LookCameraAddonManifest={schema_version:'1.0.0',kind:'belka-look-camera-addon',source:structuredClone(base.source),frame:{width:1280,height:720},neutral_frame_sha256:base.neutral_frame_sha256,
  preparation:{engine:base.preparation.engine,source_revision:base.preparation.source_revision,model_manifest_sha256:base.preparation.model_manifest_sha256,recipe_version:'lp-native-camera-v5',look_gaze_version:LOOK_CAMERA_VERSION},
  base_look_sha256:head.addon.clip.sha256,clip:{id:'look-camera',file:'look-camera.png',sha256:hash(image),frame_count:16,fps:12,columns:4,rows:4,region,neutral_frame_sha256:hash(anchor)}};
 const addonFiles=():NamedBytes[]=>[{name:'look-camera.json',bytes:strToU8(JSON.stringify(addon))},{name:'look-camera.png',bytes:image}];
 const fullManifest=():MotionManifest=>({...base,preparation:{...base.preparation,look_gaze_version:LOOK_CAMERA_VERSION},look_camera:{base_look_sha256:addon.base_look_sha256},clips:[...base.clips,addon.clip]});
 const fullFiles=():NamedBytes[]=>[{name:'motion.json',bytes:strToU8(JSON.stringify(fullManifest()))},...baseFiles().filter(f=>f.name!=='motion.json'),{name:'look-camera.png',bytes:image}];
 const editAtlas=(change:(rgba:Uint8Array,width:number,region:MotionRegion)=>void)=>{const d=head.decode(image);change(d.rgba,d.width,region);image=png(d.width,d.height,d.rgba);(addon.clip as {sha256:string}).sha256=hash(image);};
 return {head,base,region,anchor,addon,baseFiles,addonFiles,fullManifest,fullFiles,editAtlas,decode:head.decode};
}
