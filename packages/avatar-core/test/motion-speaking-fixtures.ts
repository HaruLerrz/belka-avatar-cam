import {strToU8} from 'fflate';
import {lookControlFixture} from './motion-look-control-fixtures.js';
import {cropPixels} from './motion-native-fixtures.js';
import {png,hash} from './motion-bundle-fixtures.js';
import {importMotionBundle,attachLookControlBundle,type SpeakingAddonManifest,type MotionRegion} from '../src/motion-bundle.js';
import {SPEAKING_VERSION,SPEAKING_NEUTRAL_FRAMES} from '../src/motion-clips.js';
/** Generated transport pixels only: no person, model inference or animation-quality claim. */
export function speakingAddonFixture(withLook=false){
 const look=lookControlFixture(),original=importMotionBundle(look.baseFiles(),{decodePng:look.decode}),base=withLook?attachLookControlBundle(original,look.addonFiles(),look.decode):original;
 const region:MotionRegion={x:240,y:180,width:64,height:32},neutral=cropPixels(look.decode(base.neutral!.png).rgba,1280,region),width=region.width*7,height=region.height*7,pixels=new Uint8Array(width*height*4);
 for(let i=0;i<49;i++)for(let y=0;y<region.height;y++)pixels.set(neutral.subarray(y*region.width*4,(y+1)*region.width*4),((Math.floor(i/7)*region.height+y)*width+(i%7)*region.width)*4);
 for(let i=1;i<48;i++){if((SPEAKING_NEUTRAL_FRAMES as readonly number[]).includes(i))continue;const offset=((Math.floor(i/7)*region.height+2)*width+(i%7)*region.width+2)*4;pixels[offset]=pixels[offset]!^i;}
 let image=png(width,height,pixels);const m=base.manifest;
 const addon:SpeakingAddonManifest={schema_version:'1.0.0',kind:'belka-speaking-addon',source:structuredClone(m.source),frame:{width:1280,height:720},neutral_frame_sha256:m.neutral_frame_sha256,preparation:{engine:m.preparation.engine,source_revision:m.preparation.source_revision,model_manifest_sha256:m.preparation.model_manifest_sha256,recipe_version:'lp-native-camera-v5',speaking_version:SPEAKING_VERSION},clip:{id:'speaking',file:'speaking.png',sha256:hash(image),frame_count:49,fps:12,columns:7,rows:7,region,neutral_frame_sha256:hash(neutral)}};
 const files=()=>[{name:'speaking.json',bytes:strToU8(JSON.stringify(addon))},{name:'speaking.png',bytes:image}];
 const edit=(change:(pixels:Uint8Array,width:number,region:MotionRegion)=>void)=>{const decoded=look.decode(image);change(decoded.rgba,width,region);image=png(width,height,decoded.rgba);(addon.clip as {sha256:string}).sha256=hash(image);};
 return {look,base,addon,files,edit,decode:look.decode};
}