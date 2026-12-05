/** Image decoding belongs to Electron; normalization leaves the original file untouched. */
export interface DecodedPhoto {
 isEmpty():boolean;getSize():{width:number;height:number};
 resize(options:{width:number;height:number;quality:'best'}):DecodedPhoto;
 toPNG():Uint8Array;
}
export const MAX_PHOTO_INPUT_BYTES=64*1024*1024;
export function normalizeSelectedPhoto(content:Uint8Array,image:DecodedPhoto):Uint8Array{
 if(!(content instanceof Uint8Array)||!content.length||content.length>MAX_PHOTO_INPUT_BYTES)throw new Error('這張照片超過 64 MB 的讀取上限，請改選一般照片檔。');
 const size=image.getSize();
 if(image.isEmpty()||!Number.isInteger(size.width)||!Number.isInteger(size.height)||size.width<1||size.height<1||size.width*size.height>40000000)throw new Error('無法安全讀取這張照片，請改選四千萬像素以內的圖片。');
 const scale=Math.min(1,2048/Math.max(size.width,size.height));
 // Keep tiny originals so the renderer can show them and offer its guided AI preparation.
 if(scale===1&&content.length<=15*1024*1024)return content.slice();
 const width=Math.max(1,Math.round(size.width*scale)),height=Math.max(1,Math.round(size.height*scale));
 const normalized=image.resize({width,height,quality:'best'}),actual=normalized.getSize(),png=normalized.toPNG();
 if(normalized.isEmpty()||actual.width!==width||actual.height!==height||!(png instanceof Uint8Array)||!png.length||png.length>20*1024*1024)throw new Error('這張照片無法自動整理，請改選另一張圖片；原檔案已保留。');
 return png.slice();
}
