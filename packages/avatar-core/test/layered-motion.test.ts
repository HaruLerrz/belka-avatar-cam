import {png as alternatePng} from './motion-bundle-fixtures.js';
import {test} from 'node:test';
import {SPEAKING_VERSION,FOREGROUND_TEXTURE_VERSION,EXPRESSION_PROFILE_VERSION,hasExpressionProfile,EXPRESSION_IDLE_FRAMES} from '../src/motion-clips.js';
import {zipSync} from 'fflate';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {lookCameraFixture} from './motion-look-camera-fixtures.js';
import {expressionAddonFixture} from './motion-expression-fixtures.js';
import {decodeRgbaPng,encodeRgbaPng,compositeForegroundRgba} from '../src/rgba-png.js';
import {createLayeredMotionBundle,foregroundTextureGate,createOpaqueMotionReference,convertForegroundAddon} from '../src/layered-motion.js';
import {importMotionBundle,motionBundleFiles,motionBundleDigest,attachSpeakingBundle,attachExpressionBundle,type MotionBundle,type MotionManifest} from '../src/motion-bundle.js';
const hash=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex'),W=1280,H=720;
const codecs={decodePng:decodeRgbaPng,encodePng:encodeRgbaPng};
let fixture:ReturnType<typeof make>|undefined,result:MotionBundle|undefined;
function make(solidAlpha=255){const manifest=structuredClone(lookCameraFixture().fullManifest()) as any,F=new Uint8Array(W*H*4),B=new Uint8Array(F.length);for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=(y*W+x)*4,a=x>=140&&x<1140&&y>=30?(x<148?128:solidAlpha):0;F.set(a?[70+x%80,90+y%70,110,a]:[19,21,23,0],i);B.set([30+x%17,60+y%13,95,255],i);}const source=compositeForegroundRgba(F,B) as Uint8Array,CN=source.slice();for(let i=0;i<CN.length;i+=4){CN[i]=Math.min(255,CN[i]!+2);}
 const images:Record<string,Uint8Array>={'source.png':encodeRgbaPng({width:W,height:H,rgba:source}),'neutral.png':encodeRgbaPng({width:W,height:H,rgba:CN})};manifest.source.source_sha256=hash(images['source.png']!);manifest.source.source_id='layered-authoring-test';manifest.neutral_frame_sha256=hash(CN);manifest.composition.neutral.sha256=hash(images['neutral.png']!);
 for(const c of manifest.clips){if(c.id==='speaking'){c.columns=7;c.rows=7;manifest.preparation.speaking_version=SPEAKING_VERSION;}const r=c.region,anchor=new Uint8Array(r.width*r.height*4);for(let y=0;y<r.height;y++)anchor.set(CN.subarray(((r.y+y)*W+r.x)*4,((r.y+y)*W+r.x+r.width)*4),y*r.width*4);c.neutral_frame_sha256=hash(anchor);const width=c.columns*r.width,height=c.rows*r.height,p=new Uint8Array(width*height*4);for(let cell=0;cell<c.columns*c.rows;cell++){for(let y=0;y<r.height;y++)p.set(anchor.subarray(y*r.width*4,(y+1)*r.width*4),((Math.floor(cell/c.columns)*r.height+y)*width+cell%c.columns*r.width)*4);if(cell>0&&cell<c.frame_count-1&&!(c.id==='speaking'&&[0,12,24,36,48].includes(cell))){let sx=-1,sy=-1;for(let yy=0;yy<r.height&&sx<0;yy++)for(let xx=0;xx<r.width;xx++)if(F[((r.y+yy)*W+r.x+xx)*4+3]!>=250){sx=xx;sy=yy;break;}if(sx<0)throw Error('Noopaque fixture pixel');const at=((Math.floor(cell/c.columns)*r.height+sy)*width+cell%c.columns*r.width+sx)*4;p[at]=p[at]!^((cell%15)+1);}}images[c.file]=encodeRgbaPng({width,height,rgba:p});c.sha256=hash(images[c.file]!);}
 manifest.look_camera.base_look_sha256=manifest.clips.find((c:any)=>c.id==='look-control').sha256;const files=[{name:'motion.json',bytes:new TextEncoder().encode(JSON.stringify(manifest))},...Object.entries(images).map(([name,bytes])=>({name,bytes}))];return {base:importMotionBundle(files,{decodePng:decodeRgbaPng}),layers:{foregroundPng:encodeRgbaPng({width:W,height:H,rgba:F}),backgroundPng:encodeRgbaPng({width:W,height:H,rgba:B})},F,B,source,CN};}
const get=()=>fixture??=make();const merged=()=>result??=createLayeredMotionBundle(get().base,get().layers,codecs);
test('LP neutral delta is applied only in opaque true foreground; no inferred old scene survives outside alpha',()=>{const f=get(),m=merged(),d=decodeRgbaPng(m.neutral!.png);assert.equal(m.manifest.composition?.mode,'foreground-patches-v2');for(let i=0;i<d.rgba.length;i+=4){const a=f.F[i+3]!;assert.equal(d.rgba[i+3],a);if(a===0)assert.deepEqual([...d.rgba.subarray(i,i+4)],[0,0,0,0]);else if(a===128)assert.equal(d.rgba[i],f.F[i]);else assert.equal(d.rgba[i],f.F[i]!+2);}assert.notEqual(hash(d.rgba),hash(f.F));assert.deepEqual(m.sourcePng,f.base.sourcePng);});
test('full seven-clip conversion rebinds all endpoints, gaze base and body alias; strict ZIP roundtrip retains cap',()=>{const m=merged();assert.equal(m.bodyLean?.version,'body-layers-v2');if(m.bodyLean?.version!=='body-layers-v2')throw Error();assert.equal(m.bodyLean.foreground,m.neutral);assert.equal(motionBundleFiles(m).length,11);assert.ok(!motionBundleFiles(m).some(f=>f.name==='body-mask.png'));assert.equal(m.manifest.look_camera!.base_look_sha256,m.manifest.clips.find(c=>c.id==='look-control')!.sha256);assert.ok(m.stats.decodedBytes<=96*1024*1024);const zip=zipSync(Object.fromEntries(motionBundleFiles(m).map(f=>[f.name,f.bytes])));assert.ok(zip.byteLength<32*1024*1024);const again=importMotionBundle([{name:'motion.zip',bytes:zip}],{decodePng:decodeRgbaPng});assert.equal(again.manifest.neutral_frame_sha256,m.manifest.neutral_frame_sha256);assert.equal(again.bodyLean?.version,'body-layers-v2');});
test('original inputs stay byte exact and source model preparation remains bound',()=>{const f=get(),before=hash(f.layers.foregroundPng),m=merged();assert.equal(hash(f.layers.foregroundPng),before);assert.deepEqual(m.manifest.preparation,{...f.base.manifest.preparation,foreground_texture_version:FOREGROUND_TEXTURE_VERSION});assert.deepEqual(m.manifest.source,f.base.manifest.source);assert.notEqual(m.manifest.composition!.neutral.sha256,f.base.manifest.composition!.neutral.sha256);});
test('reject wrong scene/layers, transparent background and lossy alpha encoder',()=>{const f=get(),b=f.B.slice();b[0]=b[0]!^1;assert.throws(()=>createLayeredMotionBundle(f.base,{...f.layers,backgroundPng:encodeRgbaPng({width:W,height:H,rgba:b})},codecs),/同一來源/);b.set(f.B);b[3]=128;assert.throws(()=>createLayeredMotionBundle(f.base,{...f.layers,backgroundPng:encodeRgbaPng({width:W,height:H,rgba:b})},codecs),/不透明/);assert.throws(()=>createLayeredMotionBundle(f.base,f.layers,{...codecs,encodePng:image=>{const rgba=image.rgba.slice();rgba[0]=17;return encodeRgbaPng({...image,rgba});}}),/未保留/);});
test('texture gate preserves soft hair and fully uses the entire accepted opaque range',()=>{for(let a=0;a<=239;a++)assert.equal(foregroundTextureGate(a),0);assert.ok(foregroundTextureGate(240)>0);for(let a=250;a<=255;a++)assert.equal(foregroundTextureGate(a),1);assert.throws(()=>foregroundTextureGate(256));});

test('foreground addon worker reference and speech delta roundtrip preserve source, hair, background and unrelated PNG bytes',()=>{const m=merged(),ref=createOpaqueMotionReference(m,codecs),c=ref.manifest.clips.find(c=>c.id==='speaking')!,p=ref.manifest.preparation,addon={schema_version:'1.0.0',kind:'belka-speaking-addon',source:ref.manifest.source,frame:ref.manifest.frame,neutral_frame_sha256:ref.manifest.neutral_frame_sha256,preparation:{engine:p.engine,source_revision:p.source_revision,model_manifest_sha256:p.model_manifest_sha256,recipe_version:p.recipe_version,speaking_version:SPEAKING_VERSION},clip:c},raw=[{name:'speaking.json',bytes:new TextEncoder().encode(JSON.stringify(addon))},{name:'speaking.png',bytes:ref.atlases.speaking!.png}];assert.equal(ref.manifest.composition!.mode,'native-patches-v1');assert.equal(ref.bodyLean,undefined);assert.equal(ref.manifest.preparation.foreground_texture_version,undefined);assert.deepEqual(ref.sourcePng,m.sourcePng);const converted=convertForegroundAddon(m,raw,codecs),next=attachSpeakingBundle(m,converted,decodeRgbaPng);for(const id of ['idle','nod','look-left','look-right','look-control','look-camera']as const)assert.deepEqual(next.atlases[id]!.png,m.atlases[id]!.png);assert.deepEqual(next.neutral!.png,m.neutral!.png);assert.deepEqual(next.bodyLean!.background.png,m.bodyLean!.background.png);const hostile=raw.map(f=>({...f,bytes:f.bytes.slice()}));hostile[1]!.bytes[60]=hostile[1]!.bytes[60]!^1;assert.throws(()=>convertForegroundAddon(m,hostile,codecs));});

/** A synthetic translated high-contrast face is a transport regression, not a
 * person's photo, model-quality score, or inference substitute. Representative alpha bands
 * share the same geometry/background so coverage and texture policy stay separate. */
function movingEyeFixture(face=180,line=25){
 const original=get(),manifest=structuredClone(original.base.manifest) as any,F=original.F.slice(),B=original.B.slice(),alphas=[0,128,200,239,240,245,249,250,251,252,253,254,255],head={x:160,y:100,width:72,height:78};
 manifest.clips=manifest.clips.filter((c:MotionManifest['clips'][number])=>c.id!=='look-camera').map((c:MotionManifest['clips'][number])=>c.id==='look-control'?{...c,region:head}:c);delete manifest.look_camera;delete manifest.preparation.look_gaze_version;
 const paint=(target:Uint8Array,shift:number)=>{for(let y=0;y<head.height;y++)for(let x=0;x<head.width;x++){const a=alphas[Math.floor(y/6)]!,at=((head.y+y)*W+head.x+x)*4,eye=(x>=18+shift&&x<20+shift)||(x>=46+shift&&x<48+shift),rgb=eye?line:face;target.set(a?[rgb,rgb,rgb,a]:[0,0,0,0],at);}};
 for(let y=0;y<head.height;y++)for(let x=0;x<head.width;x++){const colors=[[0,0,0],[255,255,255],[15,200,80],[30,60,95]][Math.floor(y/6)%4]!;B.set([...colors,255],((head.y+y)*W+head.x+x)*4);}
 paint(F,0);const moved=F.slice();paint(moved,5);const source=compositeForegroundRgba(F,B) as Uint8Array,target=compositeForegroundRgba(moved,B) as Uint8Array;
 const images:Record<string,Uint8Array>={'source.png':encodeRgbaPng({width:W,height:H,rgba:source}),'neutral.png':encodeRgbaPng({width:W,height:H,rgba:source})};manifest.source={...manifest.source,source_id:'synthetic-moving-eye-lines',source_sha256:hash(images['source.png']!)};manifest.neutral_frame_sha256=hash(source);manifest.composition!.neutral.sha256=hash(images['neutral.png']!);
 for(const c of manifest.clips){const r=c.region!,width=r.width*c.columns,height=r.height*c.rows,pixels=new Uint8Array(width*height*4),anchor=new Uint8Array(r.width*r.height*4);for(let y=0;y<r.height;y++)anchor.set(source.subarray(((r.y+y)*W+r.x)*4,((r.y+y)*W+r.x+r.width)*4),y*r.width*4);c.neutral_frame_sha256=hash(anchor);
  for(let cell=0;cell<c.columns*c.rows;cell++){const neutral=cell===0||cell>=c.frame_count-1||c.id==='speaking'&&[12,24,36].includes(cell),scene=!neutral&&(c.id==='look-control'||c.id==='look-camera')?target:source;
   for(let y=0;y<r.height;y++)pixels.set(scene.subarray(((r.y+y)*W+r.x)*4,((r.y+y)*W+r.x+r.width)*4),((Math.floor(cell/c.columns)*r.height+y)*width+cell%c.columns*r.width)*4);
   // Other clips need their own nonempty authored transport cells, including four distinct phrases.
   if(!neutral&&c.id!=='look-control'&&c.id!=='look-camera'){let at=-1;for(let y=0;y<r.height&&at<0;y++)for(let x=0;x<r.width;x++)if(F[((r.y+y)*W+r.x+x)*4+3]!>=250){at=((Math.floor(cell/c.columns)*r.height+y)*width+cell%c.columns*r.width+x)*4;break;}assert.ok(at>=0);pixels[at]=pixels[at]!^((cell%15)+1);}
  }
  images[c.file]=encodeRgbaPng({width,height,rgba:pixels});c.sha256=hash(images[c.file]!);
 }
 const base=importMotionBundle([{name:'motion.json',bytes:new TextEncoder().encode(JSON.stringify(manifest))},...Object.entries(images).map(([name,bytes])=>({name,bytes}))],{decodePng:decodeRgbaPng});
 return {base,F,B,target,alphas,head,layers:{foregroundPng:encodeRgbaPng({width:W,height:H,rgba:F}),backgroundPng:encodeRgbaPng({width:W,height:H,rgba:B})}};
}
test('near-opaque moving eye lines replace the old position while hair alpha and fixed background stay exact',()=>{
 for(const [face,line]of [[180,25],[255,0]]){const f=movingEyeFixture(face,line),bundle=createLayeredMotionBundle(f.base,f.layers,codecs),clip=bundle.manifest.clips.find(c=>c.id==='look-control')!,image=decodeRgbaPng(bundle.atlases['look-control']!.png),r=clip.region!,cell=1;
 for(let band=0;band<f.alphas.length;band++){const alpha=f.alphas[band]!,y=f.head.y+band*6+3;for(const x of [f.head.x+18,f.head.x+23,f.head.x+46,f.head.x+51]){const global=(y*W+x)*4,at=((Math.floor(cell/clip.columns)*r.height+y-r.y)*image.width+cell%clip.columns*r.width+x-r.x)*4;
  assert.equal(image.rgba[at+3],alpha,'coverage cannot change with a head pose');
  if(alpha<=239){assert.deepEqual(image.rgba.subarray(at,at+4),f.F.subarray(global,global+4),'soft source edges are preserved');continue;}
  if(alpha>=250){for(let c=0;c<3;c++){const composite=Math.floor((image.rgba[at+c]!*alpha+f.B[global+c]!*(255-alpha)+127)/255);assert.ok(Math.abs(composite-f.target[global+c]!)<=1,'a near-opaque moving texture must not retain a stationary second eye line');}}
 }}
 assert.deepEqual(bundle.bodyLean!.background.png,f.layers.backgroundPng);assert.deepEqual(bundle.sourcePng,f.base.sourcePng);
 const restored=importMotionBundle(motionBundleFiles(bundle),{decodePng:decodeRgbaPng});assert.deepEqual(restored.atlases['look-control']!.png,bundle.atlases['look-control']!.png);}
});
test('RGBA8 gate is bounded and monotonic, preserves soft pixels and fully replaces near-opaque texture',()=>{
 let last=0;for(let alpha=0;alpha<=255;alpha++){const gate=foregroundTextureGate(alpha);assert.ok(gate>=last&&gate>=0&&gate<=1);last=gate;}
 for(const alpha of [0,128,200,239])assert.equal(foregroundTextureGate(alpha),0);
 for(let alpha=240;alpha<250;alpha++)assert.ok(foregroundTextureGate(alpha)>foregroundTextureGate(alpha-1)&&foregroundTextureGate(alpha)<1);
 for(const alpha of [250,251,252,253,254,255])assert.equal(foregroundTextureGate(alpha),1);
 for(const alpha of [-1,.5,256,NaN,Infinity])assert.throws(()=>foregroundTextureGate(alpha));
});

test('legacy foreground stays importable but cannot be partially upgraded through one addon',()=>{
 const current=merged(),{foreground_texture_version:discarded,...preparation}=current.manifest.preparation,manifest={...current.manifest,preparation};
 const legacy=importMotionBundle(motionBundleFiles(current).map(file=>file.name==='motion.json'?{name:file.name,bytes:new TextEncoder().encode(JSON.stringify(manifest))}:file),{decodePng:decodeRgbaPng});
 assert.equal(legacy.manifest.composition!.mode,'foreground-patches-v2');assert.throws(()=>convertForegroundAddon(legacy,[],codecs),/先更新完整動態/);
});

test('expression addon preserves four authoritative FG idle cells and rebinds both opaque and FG idle hashes',()=>{
 const f=make(253),base=createLayeredMotionBundle(f.base,f.layers,codecs),reference=createOpaqueMotionReference(base,codecs),fixture=expressionAddonFixture({base:reference,decode:decodeRgbaPng});
 // The generic opaque fixture can animate a background pixel. Put its expression
 // change inside the actual FG, while the idle blink varies a separate channel.
 fixture.edit((pixels,width)=>{const r=fixture.addon.clip.region!;let local=-1;for(let y=0;y<r.height&&local<0;y++)for(let x=0;x<r.width;x++)if(f.F[((r.y+y)*W+r.x+x)*4+3]!>=250){local=y*r.width+x;break;}assert.ok(local>=0);const x=local%r.width,y=Math.floor(local/r.width);for(let row=1;row<fixture.addon.clip.rows;row++)for(let col=0;col<4;col++){const at=((row*r.height+y)*width+col*r.width+x)*4;pixels[at+1]=pixels[at+1]!^(row*37);}});
 const converted=convertForegroundAddon(base,fixture.files(),codecs),updated=attachExpressionBundle(base,converted,decodeRgbaPng);
 assert.equal(updated.manifest.expression!.base_idle_sha256,base.manifest.clips.find(c=>c.id==='idle')!.sha256);
 for(const c of base.manifest.clips)assert.deepEqual(updated.atlases[c.id]!.png,base.atlases[c.id]!.png);
 assert.deepEqual(updated.neutral!.png,base.neutral!.png);assert.deepEqual(updated.sourcePng,base.sourcePng);assert.deepEqual(updated.bodyLean!.background.png,base.bodyLean!.background.png);
 const expression=updated.manifest.clips.find(c=>c.id==='expression')!,r=expression.region!,atlas=decodeRgbaPng(updated.atlases.expression!.png),idle=base.manifest.clips.find(c=>c.id==='idle')!,h=idle.region!,pixels=decodeRgbaPng(base.atlases.idle.png);
 for(let col=0;col<4;col++){const index=EXPRESSION_IDLE_FRAMES[col]!;for(let y=0;y<r.height;y++){const from=((Math.floor(index/idle.columns)*h.height+r.y-h.y+y)*pixels.width+index%idle.columns*h.width+r.x-h.x)*4,to=(y*atlas.width+col*r.width)*4;assert.deepEqual(atlas.rgba.subarray(to,to+r.width*4),pixels.rgba.subarray(from,from+r.width*4));}}
 const opaque=createOpaqueMotionReference(updated,codecs);assert.equal(opaque.manifest.expression!.base_idle_sha256,opaque.manifest.clips.find(c=>c.id==='idle')!.sha256);assert.notEqual(opaque.manifest.expression!.base_idle_sha256,updated.manifest.expression!.base_idle_sha256);
 const layeredAgain=createLayeredMotionBundle(opaque,f.layers,codecs);assert.equal(layeredAgain.manifest.expression!.base_idle_sha256,layeredAgain.manifest.clips.find(c=>c.id==='idle')!.sha256);assert.ok(layeredAgain.stats.decodedBytes<=96*1024*1024);
});
test('expression converter validates raw idle binding before restoring trusted FG row0',()=>{
 const base=merged(),reference=createOpaqueMotionReference(base,codecs),f=expressionAddonFixture({base:reference,decode:decodeRgbaPng}),files=f.files(),manifest=JSON.parse(new TextDecoder().decode(files[0]!.bytes));manifest.base_idle_sha256='0'.repeat(64);
 assert.throws(()=>convertForegroundAddon(base,[{...files[0]!,bytes:new TextEncoder().encode(JSON.stringify(manifest))},files[1]!],codecs),/idle/);
 f.edit(pixels=>{pixels[0]=pixels[0]!^1;});assert.throws(()=>convertForegroundAddon(base,f.files(),codecs),/中性|idle|錨點/);
});


test('v1 expression upgrade preserves all twelve trusted FG cells and converts only the new relaxed row',()=>{
 const f=make(253),rawFixture=expressionAddonFixture({base:f.base,decode:decodeRgbaPng});
 // Give every expression row a textured FG pixel, independent of the blink's red channel.
 const region=rawFixture.addon.clip.region!;let local=-1;
 for(let y=0;y<region.height&&local<0;y++)for(let x=0;x<region.width;x++)if(f.F[((region.y+y)*W+region.x+x)*4+3]!>=250){local=y*region.width+x;break;}
 assert.ok(local>=0);const x=local%region.width,y=Math.floor(local/region.width);
 rawFixture.edit((pixels,width)=>{for(let row=1;row<rawFixture.addon.clip.rows;row++)for(let col=0;col<4;col++){const at=((row*region.height+y)*width+col*region.width+x)*4;pixels[at+1]=pixels[at+1]!^(row*37);}});
 const rawFiles=rawFixture.files(),raw=decodeRgbaPng(rawFiles[1]!.bytes),legacyPng=encodeRgbaPng({width:raw.width,height:region.height*3,rgba:raw.rgba.slice(0,raw.width*region.height*3*4)});
 const legacyManifest={...f.base.manifest,preparation:{...f.base.manifest.preparation,expression_version:'lp-expression-v1'},expression:{base_idle_sha256:f.base.manifest.clips.find(c=>c.id==='idle')!.sha256},clips:[...f.base.manifest.clips,{...rawFixture.addon.clip,sha256:hash(legacyPng),frame_count:12,rows:3}]};
 const opaqueLegacy=importMotionBundle([...motionBundleFiles(f.base).filter(file=>file.name!=='motion.json'),{name:'motion.json',bytes:new TextEncoder().encode(JSON.stringify(legacyManifest))},{name:'expression.png',bytes:legacyPng}],{decodePng:decodeRgbaPng});
 const base=createLayeredMotionBundle(opaqueLegacy,f.layers,codecs),reference=createOpaqueMotionReference(base,codecs),nextFixture=expressionAddonFixture({base:reference,decode:decodeRgbaPng}),trustedOpaque=decodeRgbaPng(reference.atlases.expression!.png),trustedFg=decodeRgbaPng(base.atlases.expression!.png);
 assert.equal(nextFixture.addon.clip.frame_count,16);
 nextFixture.edit((pixels,width)=>{pixels.set(trustedOpaque.rgba);for(let col=0;col<4;col++){const at=((3*region.height+y)*width+col*region.width+x)*4;pixels[at+1]=pixels[at+1]!^111;}});
 const before=hash(base.atlases.expression!.png),converted=convertForegroundAddon(base,nextFixture.files(),codecs),updated=attachExpressionBundle(base,converted,decodeRgbaPng),result=decodeRgbaPng(updated.atlases.expression!.png);
 assert.deepEqual(result.rgba.subarray(0,trustedFg.rgba.length),trustedFg.rgba);
 assert.equal(hash(base.atlases.expression!.png),before,'upgrade does not mutate its input');
 for(const c of base.manifest.clips.filter(c=>c.id!=='expression'))assert.deepEqual(updated.atlases[c.id]!.png,base.atlases[c.id]!.png);
 assert.deepEqual(updated.neutral!.png,base.neutral!.png);assert.deepEqual(updated.sourcePng,base.sourcePng);assert.deepEqual(updated.bodyLean!.background.png,base.bodyLean!.background.png);
 assert.equal(updated.manifest.preparation.expression_version,'lp-expression-v2');
 assert.equal(updated.stats.decodedBytes-base.stats.decodedBytes,region.width*region.height*4*4);
 assert.ok(updated.stats.decodedBytes<=96*1024*1024);
 const last=(3*region.height+y)*result.width*4+x*4;
 assert.notDeepEqual(result.rgba.subarray(last,last+4),trustedFg.rgba.subarray(y*trustedFg.width*4+x*4,y*trustedFg.width*4+x*4+4));
 const roundtrip=createLayeredMotionBundle(createOpaqueMotionReference(updated,codecs),f.layers,codecs);
 assert.equal(roundtrip.manifest.preparation.expression_version,'lp-expression-v2');
 assert.equal(roundtrip.manifest.clips.find(c=>c.id==='expression')!.frame_count,16);
 // Reusing old pixels cannot hide a mismatched worker result: reject before copying.
 nextFixture.edit((pixels,width)=>{const at=((region.height+y)*width+x)*4;pixels[at+1]=pixels[at+1]!^1;});
 assert.throws(()=>convertForegroundAddon(base,nextFixture.files(),codecs));
});


test('whole-motion profile FG conversion keeps immutable source layers and parent identity while rebinding all anchors',()=>{
 const original=merged(),raw=get().base,profile={version:EXPRESSION_PROFILE_VERSION,level:3 as const,base_bundle_sha256:motionBundleDigest(original),base_neutral_sha256:original.manifest.neutral_frame_sha256},manifest={...raw.manifest,preparation:{...raw.manifest.preparation,expression_profile:profile}},tagged=importMotionBundle(motionBundleFiles(raw).map(file=>file.name==='motion.json'?{name:file.name,bytes:new TextEncoder().encode(JSON.stringify(manifest))}:file),{decodePng:decodeRgbaPng}),next=createLayeredMotionBundle(tagged,get().layers,codecs);
 assert(hasExpressionProfile(next,3));assert.deepEqual(next.manifest.preparation.expression_profile,profile);assert.deepEqual(next.sourcePng,original.sourcePng);assert.deepEqual(next.bodyLean!.background.png,original.bodyLean!.background.png);assert.equal(next.bodyLean!.version,'body-layers-v2');assert.equal(next.manifest.look_camera!.base_look_sha256,next.manifest.clips.find(c=>c.id==='look-control')!.sha256);
 const reference=createOpaqueMotionReference(next,codecs);assert.deepEqual(reference.manifest.preparation.expression_profile,profile);assert.equal(reference.manifest.preparation.foreground_texture_version,undefined);assert.deepEqual(importMotionBundle(motionBundleFiles(next),{decodePng:decodeRgbaPng,expectedExpressionParent:{bundleSha256:profile.base_bundle_sha256,neutralSha256:profile.base_neutral_sha256}}).neutral!.png,next.neutral!.png);assert.throws(()=>convertForegroundAddon(next,[],codecs),/完整動作/);assert.ok(next.stats.decodedBytes<=96*1024*1024);
});

test('full profile conversion preserves the verified background PNG bytes, including a different lossless encoding',()=>{
 const f=get(),backgroundPng=alternatePng(W,H,f.B);assert.notEqual(hash(backgroundPng),hash(f.layers.backgroundPng));const converted=createLayeredMotionBundle(f.base,{...f.layers,backgroundPng},codecs);assert.deepEqual(converted.bodyLean!.background.png,backgroundPng);assert.deepEqual(decodeRgbaPng(converted.bodyLean!.background.png).rgba,f.B);
});
