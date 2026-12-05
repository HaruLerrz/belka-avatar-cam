import {unzlibSync,strToU8} from 'fflate';
import {png,hash,ids} from './motion-bundle-fixtures.js';
import type {DecodedMotionPng,MotionManifest,MotionClipId,MotionRegion} from '../src/motion-bundle.js';
import type {NamedBytes} from '../src/prepared-bundle.js';
/** Actual RGBA PNG decoding for this fixture's unfiltered, 8-bit PNGs, independent of a hash lookup. */
export function decodeNativeFixturePng(bytes:Uint8Array):DecodedMotionPng{
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),width=view.getUint32(16),height=view.getUint32(20),chunks:Uint8Array[]=[];
 for(let offset=8;offset<bytes.length;){const length=view.getUint32(offset),name=String.fromCharCode(...bytes.subarray(offset+4,offset+8));if(name==='IDAT')chunks.push(bytes.subarray(offset+8,offset+8+length));offset+=length+12;}
 const compressed=new Uint8Array(chunks.reduce((n,a)=>n+a.length,0));let offset=0;for(const part of chunks){compressed.set(part,offset);offset+=part.length;}
 const rows=unzlibSync(compressed),stride=width*4+1,rgba=new Uint8Array(width*height*4);
 if(rows.length!==stride*height)throw Error('Truncated fixture PNG');
 for(let y=0;y<height;y++){if(rows[y*stride]!==0)throw Error('Unsupported fixture filter');rgba.set(rows.subarray(y*stride+1,(y+1)*stride),y*width*4);}
 return {width,height,rgba};
}
export function cropPixels(pixels:Uint8Array,width:number,region:MotionRegion):Uint8Array{
 const result=new Uint8Array(region.width*region.height*4);
 for(let y=0;y<region.height;y++)result.set(pixels.subarray(((region.y+y)*width+region.x)*4,((region.y+y)*width+region.x+region.width)*4),y*region.width*4);
 return result;
}
let cached:{sourcePixels:Uint8Array;neutralPixels:Uint8Array;sourcePng:Uint8Array;neutralPng:Uint8Array}|undefined;
function base(){
 if(cached)return cached;
 const sourcePixels=new Uint8Array(1280*720*4);
 for(let y=0;y<720;y++)for(let x=0;x<1280;x++){const i=(y*1280+x)*4;sourcePixels.set([(x+3*y)%256,(2*x+y)%256,(x+7*y)%256,255],i);}
 const neutralPixels=sourcePixels.slice();neutralPixels[(200*1280+200)*4]=neutralPixels[(200*1280+200)*4]!^32;
 return cached={sourcePixels,neutralPixels,sourcePng:png(1280,720,sourcePixels),neutralPng:png(1280,720,neutralPixels)};
}
/** Generated transport pixels, not a person's photo or animation-quality evidence. */
export function nativeFixture(options:{speaking?:boolean}={speaking:true}){
 const shared=base(),sourcePixels=shared.sourcePixels.slice(),neutralPixels=shared.neutralPixels.slice(),sourcePng=shared.sourcePng.slice();
 const source={source_id:'native-patch-fixture',source_sha256:hash(sourcePng),canonical:{width:1280,height:720}};
 const clips=(options.speaking?[...ids,'speaking'] as const:ids).map((id,index)=>({id,file:id+'.png',sha256:'',frame_count:3,fps:12,columns:2,rows:2,region:{x:100+index*97,y:60+index*51,width:64+index*2,height:48+index*2},neutral_frame_sha256:''}));
 const manifest:MotionManifest={schema_version:'1.0.0',kind:'belka-motion-bundle',source,frame:{width:1280,height:720},neutral_frame_sha256:hash(neutralPixels),composition:{mode:'native-patches-v1',direction_semantics:'subject-relative',neutral:{file:'neutral.png',sha256:hash(shared.neutralPng)}},preparation:{engine:'LivePortrait',source_revision:'a'.repeat(40),model_manifest_sha256:'b'.repeat(64),recipe_version:'lp-native-camera-v4'},clips};
 const images:Record<string,Uint8Array>={'source.png':sourcePng,'neutral.png':shared.neutralPng.slice()};
 for(const clip of clips){
  const region=clip.region,neutralCrop=cropPixels(neutralPixels,1280,region),width=region.width*2,height=region.height*2,pixels=new Uint8Array(width*height*4);
  clip.neutral_frame_sha256=hash(neutralCrop);
  for(let index=0;index<4;index++)for(let y=0;y<region.height;y++)pixels.set(neutralCrop.subarray(y*region.width*4,(y+1)*region.width*4),((Math.floor(index/2)*region.height+y)*width+(index%2)*region.width)*4);
  pixels[(3*width+region.width+2)*4]=pixels[(3*width+region.width+2)*4]!^64;
  const bytes=png(width,height,pixels);clip.sha256=hash(bytes);images[clip.file]=bytes;
 }
 const files=():NamedBytes[]=>[{name:'motion.json',bytes:strToU8(JSON.stringify(manifest))},...Object.entries(images).map(([name,bytes])=>({name,bytes}))];
 const replaceAtlas=(id:MotionClipId,edit:(pixels:Uint8Array,region:MotionRegion,width:number)=>void):void=>{
  const clip=clips.find(c=>c.id===id)!,decoded=decodeNativeFixturePng(images[clip.file]!);edit(decoded.rgba,clip.region,decoded.width);
  const bytes=png(decoded.width,decoded.height,decoded.rgba);images[clip.file]=bytes;clip.sha256=hash(bytes);
 };
 const replaceNeutral=(pixels:Uint8Array,width=1280,height=720):void=>{
  const bytes=png(width,height,pixels);images['neutral.png']=bytes;(manifest.composition!.neutral as {sha256:string}).sha256=hash(bytes);(manifest as {neutral_frame_sha256:string}).neutral_frame_sha256=hash(pixels);
 };
 return {manifest,source,sourcePng,sourcePixels,neutralPixels,images,files,decode:decodeNativeFixturePng,replaceAtlas,replaceNeutral};
}
