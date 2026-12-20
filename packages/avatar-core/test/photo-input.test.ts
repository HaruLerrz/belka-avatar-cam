import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeSelectedPhoto,type DecodedPhoto} from '../../../apps/desktop/photo-input.js';
function image(width:number,height:number,empty=false):DecodedPhoto&{calls:{width:number;height:number;quality:string}[]}{
 const calls:{width:number;height:number;quality:string}[]=[];
 return {calls,isEmpty:()=>empty,getSize:()=>({width,height}),resize:options=>{calls.push(options);return image(options.width,options.height);},toPNG:()=>new Uint8Array([137,80,78,71])};
}
test('ordinary and small sources remain visible without an early minimum-resolution rejection',()=>{
 const bytes=new Uint8Array([1,2,3]);for(const dimensions of [[1280,720],[48,64]]){const decoded=image(dimensions[0]!,dimensions[1]!);const result=normalizeSelectedPhoto(bytes,decoded);assert.deepEqual(result,bytes);assert.notEqual(result,bytes);assert.equal(decoded.calls.length,0);}
});
test('large dimensions and larger encoded photographs are normalized without asking users to resize',()=>{
 const decoded=image(6000,4000);assert.deepEqual([...normalizeSelectedPhoto(new Uint8Array([1]),decoded)],[137,80,78,71]);assert.deepEqual(decoded.calls,[{width:2048,height:1365,quality:'best'}]);
 const encoded=image(1280,720);normalizeSelectedPhoto(new Uint8Array(16*1024*1024),encoded);assert.deepEqual(encoded.calls,[{width:1280,height:720,quality:'best'}]);
});
test('unsafe decode sizes and failed normalization are rejected with the source bytes intact',()=>{
 const bytes=new Uint8Array([1,2,3]);for(const decoded of [image(8000,8000),image(0,0,true),image(NaN,720)])assert.throws(()=>normalizeSelectedPhoto(bytes,decoded));
 const broken=image(4096,2048);broken.resize=()=>image(1,1);assert.throws(()=>normalizeSelectedPhoto(bytes,broken),/原檔案已保留/);assert.deepEqual([...bytes],[1,2,3]);
});
