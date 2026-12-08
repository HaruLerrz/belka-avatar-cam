import {createHash} from 'node:crypto';
import {strToU8,zlibSync} from 'fflate';
import type {DecodedMotionPng,MotionManifest,MotionClipId} from '../src/motion-bundle.js';
import type {NamedBytes} from '../src/prepared-bundle.js';
export const hash=(bytes:Uint8Array):string=>createHash('sha256').update(bytes).digest('hex');
export const ids=['idle','nod','look-left','look-right'] as const;
function crc32(bytes:Uint8Array):number{let crc=0xffffffff;for(const value of bytes){crc^=value;for(let i=0;i<8;i++)crc=crc&1?0xedb88320^(crc>>>1):crc>>>1;}return (crc^0xffffffff)>>>0;}
export function png(width:number,height:number,rgba:Uint8Array):Uint8Array{
 const chunk=(name:string,data:Uint8Array):Uint8Array=>{const value=new Uint8Array(data.length+12),view=new DataView(value.buffer);view.setUint32(0,data.length);value.set(strToU8(name),4);value.set(data,8);view.setUint32(data.length+8,crc32(value.subarray(4,data.length+8)));return value;};
 const ihdr=new Uint8Array(13),view=new DataView(ihdr.buffer);view.setUint32(0,width);view.setUint32(4,height);ihdr[8]=8;ihdr[9]=6;
 const scanlines=new Uint8Array((width*4+1)*height);for(let y=0;y<height;y++)scanlines.set(rgba.subarray(y*width*4,(y+1)*width*4),y*(width*4+1)+1);
 const chunks=[new Uint8Array([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',zlibSync(scanlines)),chunk('IEND',new Uint8Array())];
 const result=new Uint8Array(chunks.reduce((n,v)=>n+v.length,0));let offset=0;for(const value of chunks){result.set(value,offset);offset+=value.length;}return result;
}
export function opaque(width:number,height:number):Uint8Array{const rgba=new Uint8Array(width*height*4);for(let i=0;i<rgba.length;i+=4)rgba.set([90,110,130,255],i);return rgba;}
/** Tiny photographic-format transport fixtures, not natural motion or generation evidence. */
export function fixture(options:{speaking?:boolean}={}){
 const decoded=new Map<string,DecodedMotionPng>(),neutral=opaque(320,180),sourcePixels=opaque(2,2),sourcePng=png(2,2,sourcePixels);
 decoded.set(hash(sourcePng),{width:2,height:2,rgba:sourcePixels});
 const source={source_id:'motion-fixture',source_sha256:hash(sourcePng),canonical:{width:2,height:2}};
 const manifest:MotionManifest={schema_version:'1.0.0',kind:'belka-motion-bundle',source,frame:{width:320,height:180},neutral_frame_sha256:hash(neutral),
  preparation:{engine:'LivePortrait',source_revision:'a'.repeat(40),model_manifest_sha256:'b'.repeat(64),recipe_version:'fixture-v1'},
  clips:(options.speaking?[...ids,'speaking'] as const:ids).map(id=>({id,file:id+'.png',sha256:'',frame_count:3,fps:12,columns:2,rows:2}))};
 const images:Record<string,Uint8Array>={'source.png':sourcePng};
 for(const [index,clip]of manifest.clips.entries()){
  const pixels=opaque(640,360);pixels[(320+2)*4]=150+index; // Only cell 1 differs; endpoints/padding remain byte-identical.
  const bytes=png(640,360,pixels);(clip as {sha256:string}).sha256=hash(bytes);images[clip.file]=bytes;decoded.set(hash(bytes),{width:640,height:360,rgba:pixels});
 }
 const decode=(bytes:Uint8Array):DecodedMotionPng=>{const image=decoded.get(hash(bytes));if(!image)throw new Error('Fixture decoder refused corrupt PNG');return {width:image.width,height:image.height,rgba:image.rgba.slice()};};
 const files=():NamedBytes[]=>[{name:'motion.json',bytes:strToU8(JSON.stringify(manifest))},...Object.entries(images).map(([name,bytes])=>({name,bytes}))];
 const replaceImage=(id:MotionClipId,edit:(pixels:Uint8Array)=>void):void=>{
  const clip=manifest.clips.find(clip=>clip.id===id)!,old=decoded.get(hash(images[clip.file]!))!,pixels=old.rgba.slice();edit(pixels);
  const bytes=png(old.width,old.height,pixels);images[clip.file]=bytes;(clip as {sha256:string}).sha256=hash(bytes);decoded.set(hash(bytes),{...old,rgba:pixels});
 };
 return {manifest,source,sourcePng,images,decoded,decode,files,replaceImage};
}
