/** Straight RGBA8 PNG transport. No Canvas/native bitmap premultiplication.
 * Browser-safe fixed dependency; bounded DEFLATE preflight precedes allocation.
 * Color management belongs to the canonical source step, not this byte codec.
 */
import {unzlibSync,zlibSync} from 'fflate';
export interface RgbaPng {readonly width:number;readonly height:number;readonly rgba:Uint8Array}
export const RGBA_PNG_LIMITS=Object.freeze({fileBytes:32*1024*1024,imagePixels:16*1024*1024,dimension:16384,chunks:4096,deflateBlocks:65536});
export class RgbaPngError extends Error {constructor(message:string){super(message);this.name='RgbaPngError';}}
const fail=(message:string):never=>{throw new RgbaPngError(message);};
const CRC_TABLE=Uint32Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
export function pngCrc32(bytes:Uint8Array):number{let c=0xffffffff;for(const v of bytes)c=CRC_TABLE[(c^v)&255]!^(c>>>8);return(c^0xffffffff)>>>0;}
function dimensions(width:number,height:number):void {if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>RGBA_PNG_LIMITS.dimension||height>RGBA_PNG_LIMITS.dimension||width*height>RGBA_PNG_LIMITS.imagePixels)fail('PNG 尺寸超過安全上限。');}
function adler32(bytes:Uint8Array):number{let a=1,b=0;for(let start=0;start<bytes.length;start+=5552){const end=Math.min(start+5552,bytes.length);for(let i=start;i<end;i++){a+=bytes[i]!;b+=a;}a%=65521;b%=65521;}return((b<<16)|a)>>>0;}
class Bits {
 position=16;readonly end:number;constructor(readonly bytes:Uint8Array){this.end=(bytes.length-4)*8;}
 read(n:number):number{if(n<0||this.position+n>this.end)fail('PNG 壓縮資料不完整。');const v=this.peek(n);this.position+=n;return v;}
 peek(n:number):number{let v=0;const available=Math.min(n,this.end-this.position);for(let k=0;k<available;k++)v|=((this.bytes[(this.position+k)>>>3]!>>>((this.position+k)&7))&1)<<k;return v;}
}
class Huffman {
 readonly max:number;readonly table:Uint16Array;
 constructor(lengths:readonly number[]){let max=0;const counts=new Uint16Array(16);for(const n of lengths){if(!Number.isInteger(n)||n<0||n>15)fail('PNG Huffman 表無效。');if(n){counts[n]=counts[n]!+1;max=Math.max(max,n);}}this.max=max;this.table=new Uint16Array(1<<max);if(!max)return;let remaining=1;for(let n=1;n<=15;n++){remaining=(remaining<<1)-counts[n]!;if(remaining<0)fail('PNG Huffman 表過度指定。');}const next=new Uint16Array(16);let code=0;for(let n=1;n<=15;n++){code=(code+counts[n-1]!)<<1;next[n]=code;}for(let symbol=0;symbol<lengths.length;symbol++){const n=lengths[symbol]!;if(!n)continue;let value=next[n]!,reversed=0;next[n]=value+1;for(let k=0;k<n;k++){reversed=(reversed<<1)|(value&1);value>>>=1;}const entry=((symbol+1)<<4)|n;for(let at=reversed;at<this.table.length;at+=1<<n)this.table[at]=entry;}}
 decode(bits:Bits):number{if(!this.max)fail('PNG 距離表為空。');const entry=this.table[bits.peek(this.max)]!,n=entry&15;if(!n||bits.position+n>bits.end)fail('PNG Huffman 代碼無效。');bits.position+=n;return(entry>>>4)-1;}
}
const FIXED_LITERAL=new Huffman(Array.from({length:288},(_,i)=>i<144?8:i<256?9:i<280?7:8));
const FIXED_DISTANCE=new Huffman(Array(32).fill(5));
const LENGTH_BASE=[3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258];
const LENGTH_EXTRA=[0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0];
const DIST_BASE=[1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577];
const DIST_EXTRA=[0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];
/** Count literals/backreferences without expanding them; a bomb stops at expected+1. */
function checkDeflate(bytes:Uint8Array,expected:number):void {
 if(bytes.length<6||(bytes[0]!&15)!==8||(bytes[0]!>>>4)>7||((bytes[0]!<<8)|bytes[1]!)%31||(bytes[1]!&32))fail('PNG zlib 標頭無效或含字典。');
 const bits=new Bits(bytes),window=1<<((bytes[0]!>>>4)+8);let output=0,final=0,blocks=0;
 while(!final){if(++blocks>RGBA_PNG_LIMITS.deflateBlocks)fail('PNG 壓縮區塊數超過上限。');final=bits.read(1);const type=bits.read(2);if(type===0){bits.position=(bits.position+7)&~7;const n=bits.read(16),inverse=bits.read(16);if((n^inverse)!==65535)fail('PNG 儲存區塊長度不符。');if(output+n>expected||bits.position+n*8>bits.end)fail('PNG 解壓大小超過尺寸或資料不完整。');output+=n;bits.position+=n*8;continue;}if(type===3)fail('PNG 壓縮區塊類型無效。');
 let literal=FIXED_LITERAL,distance=FIXED_DISTANCE;
 if(type===2){const literals=bits.read(5)+257,distances=bits.read(5)+1,count=bits.read(4)+4;if(literals>286)fail('PNG literal 表過長。');const order=[16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15],lengths=Array(19).fill(0);for(let i=0;i<count;i++)lengths[order[i]!]=bits.read(3);const codes=new Huffman(lengths),all:number[]=[];while(all.length<literals+distances){const code=codes.decode(bits);if(code<=15)all.push(code);else{let value=0,repeats=0;if(code===16){if(!all.length)fail('PNG 重複代碼缺少前值。');value=all[all.length-1]!;repeats=bits.read(2)+3;}else if(code===17)repeats=bits.read(3)+3;else if(code===18)repeats=bits.read(7)+11;else fail('PNG 長度代碼無效。');if(all.length+repeats>literals+distances)fail('PNG Huffman 長度溢出。');for(let k=0;k<repeats;k++)all.push(value);}}if(!all[256])fail('PNG 缺少壓縮結束代碼。');literal=new Huffman(all.slice(0,literals));distance=new Huffman(all.slice(literals));}
 for(;;){const code=literal.decode(bits);if(code<256){if(++output>expected)fail('PNG 解壓大小超過宣告尺寸。');}else if(code===256)break;else{if(code<257||code>285)fail('PNG 長度代碼超出範圍。');const i=code-257,n=LENGTH_BASE[i]!+bits.read(LENGTH_EXTRA[i]!);const d=distance.decode(bits);if(d>29)fail('PNG 距離代碼超出範圍。');const back=DIST_BASE[d]!+bits.read(DIST_EXTRA[d]!);if(back>output||back>window)fail('PNG 回溯距離無效。');if(output+n>expected)fail('PNG 解壓大小超過宣告尺寸。');output+=n;}}
 }
 if(output!==expected||Math.ceil(bits.position/8)!==bytes.length-4)fail('PNG 解壓長度或尾端資料不符。');
}
const paeth=(a:number,b:number,c:number)=>{const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);return pa<=pb&&pa<=pc?a:pb<=pc?b:c;};
export function decodeRgbaPng(bytes:Uint8Array):RgbaPng {
 if(!(bytes instanceof Uint8Array)||bytes.length<45||bytes.length>RGBA_PNG_LIMITS.fileBytes||![137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v))fail('請提供安全大小的完整 PNG。');
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),parts:Uint8Array[]=[];let width=0,height=0,channels=0,offset=8,chunks=0,idat=false,idatEnded=false,ended=false,trns:readonly number[]|undefined,palette=false;
 while(offset<bytes.length){if(++chunks>RGBA_PNG_LIMITS.chunks||offset+12>bytes.length)fail('PNG 區塊數或長度不符。');const n=view.getUint32(offset);if(n>bytes.length-offset-12)fail('PNG 區塊不完整。');const type=String.fromCharCode(...bytes.subarray(offset+4,offset+8)),end=offset+12+n;if(!/^[A-Za-z]{4}$/.test(type)||type[2]!==type[2]!.toUpperCase()||pngCrc32(bytes.subarray(offset+4,offset+8+n))!==view.getUint32(offset+8+n))fail('PNG 區塊 CRC 或類型無效。');const data=bytes.subarray(offset+8,offset+8+n);if(chunks===1&&type!=='IHDR')fail('PNG IHDR 必須在最前。');if(idat&&type!=='IDAT')idatEnded=true;
 if(type==='IHDR'){if(chunks!==1||n!==13)fail('PNG IHDR 重複或長度不符。');width=view.getUint32(offset+8);height=view.getUint32(offset+12);dimensions(width,height);if(data[8]!==8||![2,6].includes(data[9]!)||data[10]!==0||data[11]!==0||data[12]!==0)fail('只支援非交錯的 RGB8／RGBA8 PNG。');channels=data[9]===6?4:3;}
 else if(type==='IDAT'){if(idatEnded)fail('PNG IDAT 必須連續。');idat=true;parts.push(data);}
 else if(type==='IEND'){if(n||!idat||end!==bytes.length)fail('PNG IEND 或尾端資料無效。');ended=true;offset=end;break;}
 else if(type==='tRNS'){if(idat||trns||channels!==3||n!==6)fail('PNG 透明色資料無效。');trns=[view.getUint16(offset+8),view.getUint16(offset+10),view.getUint16(offset+12)];if(trns.some(v=>v>255))fail('PNG RGB8 透明色超出範圍。');}
 else if(type==='PLTE'){if(idat||palette||n<3||n>768||n%3)fail('PNG 色盤資料無效。');palette=true;}
 else if(['acTL','fcTL','fdAT'].includes(type)||type[0]===type[0]!.toUpperCase())fail('不接受動畫 PNG 或未知必要區塊。');
 offset=end;}
 if(!ended||!width||!height||!channels)fail('PNG 資料不完整。');const compressedSize=parts.reduce((n,p)=>n+p.length,0);if(!compressedSize)fail('PNG 沒有影像資料。');const compressed=new Uint8Array(compressedSize);let at=0;for(const p of parts){compressed.set(p,at);at+=p.length;}const stride=width*channels,expected=(stride+1)*height;checkDeflate(compressed,expected);const raw=unzlibSync(compressed,{out:new Uint8Array(expected+1)});if(raw.length!==expected||adler32(raw)!==new DataView(compressed.buffer).getUint32(compressed.length-4))fail('PNG 解壓內容檢查不符。');
 const rgba=new Uint8Array(width*height*4),previous=new Uint8Array(stride),row=new Uint8Array(stride);for(let y=0;y<height;y++){const start=y*(stride+1),filter=raw[start]!;if(filter>4)fail('PNG 濾波模式無效。');for(let x=0;x<stride;x++){const left=x>=channels?row[x-channels]!:0,above=previous[x]!,corner=x>=channels?previous[x-channels]!:0;row[x]=(raw[start+1+x]!+(filter===0?0:filter===1?left:filter===2?above:filter===3?Math.floor((left+above)/2):paeth(left,above,corner)))&255;}for(let x=0;x<width;x++){const from=x*channels,to=(y*width+x)*4;rgba[to]=row[from]!;rgba[to+1]=row[from+1]!;rgba[to+2]=row[from+2]!;rgba[to+3]=channels===4?row[from+3]!:trns&&trns.every((v,k)=>row[from+k]===v)?0:255;}previous.set(row);}
 return{width,height,rgba};
}
function chunk(type:string,data:Uint8Array):Uint8Array{const out=new Uint8Array(data.length+12),v=new DataView(out.buffer);v.setUint32(0,data.length);for(let i=0;i<4;i++)out[i+4]=type.charCodeAt(i);out.set(data,8);v.setUint32(data.length+8,pngCrc32(out.subarray(4,data.length+8)));return out;}
export function encodeRgbaPng(image:RgbaPng):Uint8Array {
 dimensions(image.width,image.height);if(!(image.rgba instanceof Uint8Array)||image.rgba.length!==image.width*image.height*4)fail('PNG 編碼需完整 straight RGBA8 像素。');const stride=image.width*4,raw=new Uint8Array((stride+1)*image.height);for(let y=0;y<image.height;y++){const row=y*(stride+1);raw[row]=1;for(let x=0;x<stride;x++){const from=y*stride+x;raw[row+1+x]=(image.rgba[from]!-(x>=4?image.rgba[from-4]!:0))&255;}}const header=new Uint8Array(13),h=new DataView(header.buffer);h.setUint32(0,image.width);h.setUint32(4,image.height);header[8]=8;header[9]=6;const chunks=[new Uint8Array([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',zlibSync(raw,{level:6})),chunk('IEND',new Uint8Array())],bytes=chunks.reduce((n,p)=>n+p.length,0);if(bytes>RGBA_PNG_LIMITS.fileBytes)fail('PNG 編碼大小超過32MB。');const result=new Uint8Array(bytes);let offset=0;for(const part of chunks){result.set(part,offset);offset+=part.length;}return result;
}
/** Canonical integer straight-alpha over. Background must be opaque. Hidden FG
 * RGB never contributes; caller arrays remain untouched. Used by source import
 * and the zero-body-pose path so source binding does not depend on Canvas math.
 */
export function compositeForegroundRgba(foreground:Uint8Array|Uint8ClampedArray,background:Uint8Array|Uint8ClampedArray,output?:Uint8Array|Uint8ClampedArray):Uint8Array|Uint8ClampedArray {
 if(!foreground||!background||foreground.length!==background.length||foreground.length%4)throw new RangeError('Foreground/background RGBA lengths must match.');
 const result=output??new Uint8Array(foreground.length);if(result.length!==foreground.length)throw new RangeError('Composite output length must match.');
 for(let i=0;i<foreground.length;i+=4){if(background[i+3]!==255)throw new RangeError('Independent background must be opaque.');const a=foreground[i+3]!;for(let c=0;c<3;c++)result[i+c]=Math.floor((foreground[i+c]!*a+background[i+c]!*(255-a)+127)/255);result[i+3]=255;}return result;
}
