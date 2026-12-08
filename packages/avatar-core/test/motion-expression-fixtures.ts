import {strToU8} from 'fflate';
import {lookControlFixture} from './motion-look-control-fixtures.js';
import {png,hash} from './motion-bundle-fixtures.js';
import {cropPixels} from './motion-native-fixtures.js';
import {importMotionBundle,motionBundleFiles,type MotionBundle,type ExpressionAddonManifest,type MotionBundleImportOptions} from '../src/motion-bundle.js';
import {EXPRESSION_VERSION,LEGACY_EXPRESSION_VERSION,EXPRESSION_IDLE_FRAMES} from '../src/motion-clips.js';
/** Synthetic pixels only. Shared row0 copies trusted idle cells, not fake neural quality evidence. */
export function expressionAddonFixture(input?:{base:MotionBundle;decode:MotionBundleImportOptions['decodePng']}){
 const f=lookControlFixture(),decode=input?.decode??f.decode,base=input?.base??importMotionBundle(f.baseFiles(),{decodePng:decode}),idle=base.manifest.clips.find(c=>c.id==='idle')!,region={...idle.region!},d=decode(base.atlases.idle.png),width=region.width*4,height=region.height*4,pixels=new Uint8Array(width*height*4);
 const neutral=cropPixels(decode(base.neutral!.png).rgba,1280,region);let solid=0;for(let i=3;i<neutral.length;i+=4)if(neutral[i]!>=250){solid=i-3;break;}
 for(let row=0;row<4;row++)for(let col=0;col<4;col++){
  const cell=EXPRESSION_IDLE_FRAMES[col]!,crop=cropPixels(d.rgba,d.width,{x:cell%idle.columns*region.width,y:Math.floor(cell/idle.columns)*region.height,width:region.width,height:region.height});
  if(row)crop[solid]=crop[solid]!^(row*37);
  for(let y=0;y<region.height;y++)pixels.set(crop.subarray(y*region.width*4,(y+1)*region.width*4),((row*region.height+y)*width+col*region.width)*4);
 }
 let image=png(width,height,pixels);const m=base.manifest;
 const addon:ExpressionAddonManifest={schema_version:'1.0.0',kind:'belka-expression-addon',source:structuredClone(m.source),frame:{width:1280,height:720},neutral_frame_sha256:m.neutral_frame_sha256,preparation:{engine:m.preparation.engine,source_revision:m.preparation.source_revision,model_manifest_sha256:m.preparation.model_manifest_sha256,recipe_version:'lp-native-camera-v5',expression_version:EXPRESSION_VERSION},base_idle_sha256:idle.sha256,clip:{id:'expression',file:'expression.png',sha256:hash(image),frame_count:16,fps:12,columns:4,rows:4,region,neutral_frame_sha256:hash(neutral)}};
 const files=()=>[{name:'expression.json',bytes:strToU8(JSON.stringify(addon))},{name:'expression.png',bytes:image}];
 const edit=(change:(rgba:Uint8Array,width:number)=>void)=>{const d=decode(image);change(d.rgba,width);image=png(width,height,d.rgba);(addon.clip as {sha256:string}).sha256=hash(image);};
 return {base,addon,files,edit,decode};
}

/** Legacy full bundle, not a legacy sidecar accepted as a current worker result. */
export function legacyExpressionFixture(){
 const f=expressionAddonFixture(),image=f.decode(f.files()[1]!.bytes),height=image.height/4*3,bytes=png(image.width,height,image.rgba.slice(0,image.width*height*4)),clip={...f.addon.clip,sha256:hash(bytes),frame_count:12,rows:3};
 const manifest={...f.base.manifest,expression:{base_idle_sha256:f.addon.base_idle_sha256},preparation:{...f.base.manifest.preparation,expression_version:LEGACY_EXPRESSION_VERSION},clips:[...f.base.manifest.clips,clip]};
 const files=motionBundleFiles(f.base).filter(v=>v.name!=='motion.json');files.push({name:'motion.json',bytes:strToU8(JSON.stringify(manifest))},{name:'expression.png',bytes});
 return{...f,bundle:importMotionBundle(files,{decodePng:f.decode})};
}
