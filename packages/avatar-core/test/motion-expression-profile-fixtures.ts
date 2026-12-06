import {lookCameraFixture} from './motion-look-camera-fixtures.js';
import {png,hash} from './motion-bundle-fixtures.js';
import {cropPixels} from './motion-native-fixtures.js';
import {importMotionBundle,motionBundleFiles,motionBundleDigest} from '../src/motion-bundle.js';
import {EXPRESSION_PROFILE_VERSION,SPEAKING_VERSION,type ExpressionProfileMetadata} from '../src/motion-clips.js';
/** Synthetic transport pixels; no model, identity or naturalness claim. */
export function expressionProfileFixture(level:1|2|3=3){
 const f=lookCameraFixture(),m=structuredClone(f.fullManifest()),files=f.fullFiles(),clip=m.clips.find(c=>c.id==='speaking')!,r=clip.region!,old=f.decode(files.find(file=>file.name==='speaking.png')!.bytes),neutral=cropPixels(f.decode(files.find(file=>file.name==='neutral.png')!.bytes).rgba,1280,r),width=r.width*7,height=r.height*7,pixels=new Uint8Array(width*height*4);
 for(let cell=0;cell<49;cell++){const crop=[0,12,24,36,48].includes(cell)?neutral:cropPixels(old.rgba,old.width,{x:cell%clip.columns*r.width,y:Math.floor(cell/clip.columns)*r.height,width:r.width,height:r.height});for(let y=0;y<r.height;y++)pixels.set(crop.subarray(y*r.width*4,(y+1)*r.width*4),((Math.floor(cell/7)*r.height+y)*width+cell%7*r.width)*4);}
 const speech=png(width,height,pixels);Object.assign(clip,{columns:7,rows:7,sha256:hash(speech)});Object.assign(m.preparation,{speaking_version:SPEAKING_VERSION});
 const parent=importMotionBundle(files.map(file=>file.name==='motion.json'?{name:file.name,bytes:new TextEncoder().encode(JSON.stringify(m))}:file.name==='speaking.png'?{name:file.name,bytes:speech}:file),{decodePng:f.decode});
 const metadata:ExpressionProfileMetadata={version:EXPRESSION_PROFILE_VERSION,level,base_bundle_sha256:motionBundleDigest(parent),base_neutral_sha256:parent.manifest.neutral_frame_sha256};
 const manifest={...parent.manifest,preparation:{...parent.manifest.preparation,expression_profile:metadata}},profileFiles=motionBundleFiles(parent).map(file=>file.name==='motion.json'?{name:file.name,bytes:new TextEncoder().encode(JSON.stringify(manifest))}:file);
 const expected={bundleSha256:metadata.base_bundle_sha256,neutralSha256:metadata.base_neutral_sha256};
 return {parent,metadata,manifest,files:profileFiles,decode:f.decode,expected,bundle:()=>importMotionBundle(profileFiles,{decodePng:f.decode,expectedExpressionParent:expected})};
}

