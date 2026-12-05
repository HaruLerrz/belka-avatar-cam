import {assessBodyLeanAssets,validateBodyLeanPose,type BodyLeanAssets,type BodyLeanPose,type BodyLeanAssessment} from './body-lean.js';
export interface BodyLeanGpuTiming {readonly uploadMs:number;readonly drawReadbackMs:number;readonly rowFlipMs:number;readonly totalMs:number;readonly sourceUploaded:boolean;readonly neutralBypass:boolean}
export interface BodyLeanWebGLOptions {readonly canvas?:HTMLCanvasElement|OffscreenCanvas;readonly onUnavailable?:(reason:string)=>void}
/** Positive match only: unknown/hidden vendor strings are not evidence of software rendering. */
export function isKnownSoftwareBodyRenderer(renderer:string):boolean{return /swiftshader|llvmpipe|softpipe|microsoft\s+basic\s+(?:render|display)\s+(?:driver|adapter)|\bmsbasic\b|software\s+rasterizer/i.test(renderer);}
export class BodyLeanWebGLError extends Error {constructor(message:string){super(message);this.name='BodyLeanWebGLError';}}
const VERTEX=`#version 300 es
precision highp float;
void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));gl_Position=vec4(p*2.0-1.0,0.0,1.0);}`;
const FRAGMENT=`#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D uSource;
uniform highp sampler2D uBackground;
uniform highp sampler2D uMask;
uniform ivec2 uSize;
uniform vec2 uPivot;
uniform vec2 uRotation;
uniform float uScale;
uniform float uPerspective;
uniform float uShift;
uniform vec4 uCropEdges;
out vec4 result;
vec4 bilinear(highp sampler2D image,vec2 p){ivec2 size=textureSize(image,0);vec2 q=clamp(p,vec2(0.0),vec2(size-1));ivec2 a=ivec2(floor(q)),b=min(a+1,size-1);vec2 f=q-vec2(a);return mix(mix(texelFetch(image,a,0),texelFetch(image,ivec2(b.x,a.y),0),f.x),mix(texelFetch(image,ivec2(a.x,b.y),0),texelFetch(image,b,0),f.x),f.y);}
float alphaAt(vec2 p){vec2 m=(p+0.5)/vec2(uSize)*vec2(textureSize(uMask,0))-0.5;return bilinear(uMask,m).r;}
float cropAnchor(vec2 p){vec2 band=vec2(uSize)*0.10;vec4 distances=vec4(p.x,p.y,float(uSize.x-1)-p.x,float(uSize.y-1)-p.y);vec4 weights=smoothstep(vec4(0.0),vec4(band,band),distances);weights=mix(vec4(1.0),weights,uCropEdges);return weights.x*weights.y*weights.z*weights.w;}
vec3 backgroundAt(vec2 p){return bilinear(uBackground,(p+0.5)/vec2(uSize)*vec2(textureSize(uBackground,0))-0.5).rgb;}
void main(){ivec2 pixel=ivec2(int(gl_FragCoord.x),uSize.y-1-int(gl_FragCoord.y));vec2 p=vec2(pixel);vec4 original=texelFetch(uSource,pixel,0);vec2 d=p-uPivot-vec2(uShift,0.0);vec2 unrotated=vec2(uRotation.x*d.x+uRotation.y*d.y,-uRotation.y*d.x+uRotation.x*d.y)/uScale;vec2 q=mix(p,uPivot+unrotated/(1.0-uPerspective*unrotated.y/float(uSize.y)),cropAnchor(p));float oldAlpha=alphaAt(p),newAlpha=alphaAt(q);if(oldAlpha<=1.0/255.0&&newAlpha<=1.0/255.0){result=original;return;}float removal=max(0.0,oldAlpha-newAlpha);vec3 sampled=bilinear(uSource,q).rgb;result=vec4(original.rgb*(1.0-newAlpha-removal)+backgroundAt(p)*removal+sampled*newAlpha,original.a);}`;
type Pixels=Uint8Array|Uint8ClampedArray;
/** One auxiliary raw WebGL2 context. Source bytes remain top-down sRGB-encoded
 * RGBA8; no color transfer, blending, scene transform or background resampling.
 * Readback is flipped in caller memory with only one scanline of scratch.
 */
export class BodyLeanWebGL {
 readonly width:number;readonly height:number;readonly assessment:BodyLeanAssessment;
 readonly canvas:HTMLCanvasElement|OffscreenCanvas;
 readonly memory:{readonly retainedCpuAssetsBytes:number;readonly rowScratchBytes:number;readonly sourceTextureBytes:number;readonly smallTexturesBytes:number;readonly minimumFramebufferBytes:number;readonly callerOutputBytes:number;readonly driverOverhead:'not-measured'};
 private readonly gl:WebGL2RenderingContext;private readonly assets:BodyLeanAssets;private readonly row:Uint8Array;private readonly notify?:BodyLeanWebGLOptions['onUnavailable'];
 private program:WebGLProgram|null=null;private vao:WebGLVertexArrayObject|null=null;private textures:WebGLTexture[]=[];private uniforms=new Map<string,WebGLUniformLocation>();
 private lastFrameKey:string|undefined;private destroyed=false;private reason:string|undefined;
 private readonly lost=(event:Event)=>{event.preventDefault();if(this.destroyed)return;this.reason='顯示卡畫面處理已中斷，身體姿勢暫停；頭部控制仍可使用。';this.lastFrameKey=undefined;this.tell();};
 private readonly restored=()=>{if(this.destroyed)return;try{this.program=null;this.vao=null;this.textures=[];this.initialize();this.reason=undefined;}catch{this.reason='顯示卡畫面處理未能恢復，身體姿勢暫停；請重新準備或重開程式。';this.tell();}};
 constructor(assets:BodyLeanAssets,options:BodyLeanWebGLOptions={}){
  this.assessment=assessBodyLeanAssets(assets);this.width=assets.width;this.height=assets.height;this.notify=options.onUnavailable;
  this.assets={width:assets.width,height:assets.height,mask:{...assets.mask,alpha:assets.mask.alpha.slice()},background:{...assets.background,rgba:assets.background.rgba.slice()}};this.row=new Uint8Array(this.width*4);
  const provided=options.canvas??(typeof OffscreenCanvas!=='undefined'?new OffscreenCanvas(this.width,this.height):typeof document!=='undefined'?document.createElement('canvas'):undefined);
  if(!provided)throw new BodyLeanWebGLError('此環境無法啟用顯示卡身體姿勢；頭部控制仍可使用。');this.canvas=provided;provided.width=this.width;provided.height=this.height;
  const gl=provided.getContext('webgl2',{alpha:true,antialias:false,depth:false,stencil:false,premultipliedAlpha:false,preserveDrawingBuffer:false,powerPreference:'high-performance'})as WebGL2RenderingContext|null;
  if(!gl)throw new BodyLeanWebGLError('這台電腦無法啟用 WebGL2，身體姿勢未開啟；頭部控制仍可使用。');this.gl=gl;
  if(isKnownSoftwareBodyRenderer(this.environment.renderer)){gl.getExtension('WEBGL_lose_context')?.loseContext();throw new BodyLeanWebGLError('目前 WebGL 使用軟體模式，身體姿勢未開啟；頭部控制仍可使用。啟用硬體加速後可重試。');}
  this.memory={retainedCpuAssetsBytes:this.assets.mask.alpha.byteLength+this.assets.background.rgba.byteLength,rowScratchBytes:this.row.byteLength,sourceTextureBytes:this.width*this.height*4,smallTexturesBytes:this.assets.mask.alpha.byteLength+this.assets.background.rgba.byteLength,minimumFramebufferBytes:this.width*this.height*4,callerOutputBytes:this.width*this.height*4,driverOverhead:'not-measured'};
  provided.addEventListener('webglcontextlost',this.lost);provided.addEventListener('webglcontextrestored',this.restored);
  try{this.initialize();}catch(error){this.destroy();throw error;}
 }
 get available():boolean{return !this.destroyed&&!this.reason&&!this.gl.isContextLost();}
 get unavailableReason():string|undefined{return this.destroyed?'身體畫面處理已關閉。':this.reason;}
 get environment():{version:string;renderer:string}{const gl=this.gl,ext=gl.getExtension('WEBGL_debug_renderer_info');return {version:String(gl.getParameter(gl.VERSION)),renderer:String(gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER))};}
 private tell():void{try{this.notify?.(this.reason!);}catch{/* UI teardown cannot restart or interrupt rendering. */}}
 private shader(type:number,source:string):WebGLShader {const gl=this.gl,shader=gl.createShader(type);if(!shader)throw new BodyLeanWebGLError('顯示卡資源不足，身體姿勢未開啟。');gl.shaderSource(shader,source);gl.compileShader(shader);if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){const details=String(gl.getShaderInfoLog(shader)??'').slice(0,1500);gl.deleteShader(shader);throw new BodyLeanWebGLError('身體姿勢著色器無法啟動：'+details);}return shader;}
 private initialize():void {
  const gl=this.gl;gl.disable(gl.BLEND);gl.disable(gl.DEPTH_TEST);gl.disable(gl.STENCIL_TEST);gl.disable(gl.CULL_FACE);gl.disable(gl.SCISSOR_TEST);gl.disable(gl.DITHER);gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);gl.pixelStorei(gl.PACK_ALIGNMENT,1);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
  const vertex=this.shader(gl.VERTEX_SHADER,VERTEX);let fragment:WebGLShader|undefined;try{fragment=this.shader(gl.FRAGMENT_SHADER,FRAGMENT);const program=gl.createProgram();if(!program)throw new BodyLeanWebGLError('顯示卡資源不足，身體姿勢未開啟。');this.program=program;gl.attachShader(program,vertex);gl.attachShader(program,fragment);gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new BodyLeanWebGLError('身體姿勢程式無法連結：'+String(gl.getProgramInfoLog(program)??'').slice(0,1500));}finally{gl.deleteShader(vertex);if(fragment)gl.deleteShader(fragment);}
  gl.useProgram(this.program);this.vao=gl.createVertexArray();gl.bindVertexArray(this.vao);this.uniforms.clear();for(const name of ['uSource','uBackground','uMask','uSize','uPivot','uRotation','uScale','uPerspective','uShift','uCropEdges']){const location=gl.getUniformLocation(this.program!,name);if(location===null)throw new BodyLeanWebGLError('身體姿勢參數不完整。');this.uniforms.set(name,location);}
  const definitions=[{width:this.width,height:this.height,internal:gl.RGBA8,format:gl.RGBA,bytes:null},{width:this.assets.background.width,height:this.assets.background.height,internal:gl.RGBA8,format:gl.RGBA,bytes:this.assets.background.rgba},{width:this.assets.mask.width,height:this.assets.mask.height,internal:gl.R8,format:gl.RED,bytes:this.assets.mask.alpha}];
  for(let unit=0;unit<definitions.length;unit++){const d=definitions[unit]!,texture=gl.createTexture();if(!texture)throw new BodyLeanWebGLError('顯示卡材質記憶體不足。');this.textures.push(texture);gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,texture);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.texImage2D(gl.TEXTURE_2D,0,d.internal,d.width,d.height,0,d.format,gl.UNSIGNED_BYTE,d.bytes);}
  gl.uniform1i(this.uniforms.get('uSource')!,0);gl.uniform1i(this.uniforms.get('uBackground')!,1);gl.uniform1i(this.uniforms.get('uMask')!,2);gl.uniform2i(this.uniforms.get('uSize')!,this.width,this.height);gl.uniform2f(this.uniforms.get('uPivot')!,this.assessment.pivot.x,this.assessment.pivot.y);const bounds=this.assessment.bounds;gl.uniform4f(this.uniforms.get('uCropEdges')!,bounds.x<=2*this.width/this.assets.mask.width?1:0,this.assessment.touchesTop?1:0,bounds.x+bounds.width>=this.width-2*this.width/this.assets.mask.width?1:0,this.assessment.touchesBottom?1:0);this.lastFrameKey=undefined;this.check();
 }
 private check():void{if(this.gl.isContextLost()||this.gl.getError()!==this.gl.NO_ERROR)throw new BodyLeanWebGLError('顯示卡畫面處理失敗，身體姿勢已停用；頭部控制仍可使用。');}
 /** Same frameKey means identical input pixels. Omit it for mutable/dynamic frames.
  * No automatic CPU fallback. Zero is a byte-exact copy and never resamples pixels.
  */
 composeInto(input:Pixels,pose:BodyLeanPose,output:Pixels,frameKey?:string):BodyLeanGpuTiming {
  const started=performance.now(),p=validateBodyLeanPose(pose),bytes=this.width*this.height*4;
  if(this.destroyed)throw new BodyLeanWebGLError('身體畫面處理已關閉。');if(!(input instanceof Uint8Array||input instanceof Uint8ClampedArray)||!(output instanceof Uint8Array||output instanceof Uint8ClampedArray)||input.byteLength!==bytes||output.byteLength!==bytes)throw new RangeError('Body GPU arrays must match native RGBA size.');if(input.buffer===output.buffer&&input.byteOffset<output.byteOffset+bytes&&output.byteOffset<input.byteOffset+bytes)throw new RangeError('Body GPU output must not overlap input.');if(frameKey!==undefined&&(typeof frameKey!=='string'||!frameKey.length||frameKey.length>512))throw new RangeError('Body source frame key is invalid.');
  if(p.sideways===0&&p.forward===0){output.set(input);this.lastFrameKey=undefined;return {uploadMs:0,drawReadbackMs:0,rowFlipMs:0,totalMs:performance.now()-started,sourceUploaded:false,neutralBypass:true};}
  if(!this.available)throw new BodyLeanWebGLError(this.unavailableReason??'身體顯示卡畫面已中斷。');const gl=this.gl,uploadStart=performance.now(),upload=frameKey===undefined||frameKey!==this.lastFrameKey;
  gl.useProgram(this.program);gl.bindVertexArray(this.vao);for(let unit=0;unit<3;unit++){gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,this.textures[unit]!);}
  if(upload){gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.textures[0]!);gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,this.width,this.height,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(input.buffer,input.byteOffset,input.byteLength));this.lastFrameKey=frameKey;}const uploadMs=performance.now()-uploadStart;
  const drawStart=performance.now(),angle=p.sideways*.0122;gl.uniform2f(this.uniforms.get('uRotation')!,Math.cos(angle),Math.sin(angle));gl.uniform1f(this.uniforms.get('uScale')!,1+p.forward*.008);gl.uniform1f(this.uniforms.get('uPerspective')!,p.forward*.018);gl.uniform1f(this.uniforms.get('uShift')!,p.sideways*this.width*.001);gl.viewport(0,0,this.width,this.height);gl.drawArrays(gl.TRIANGLES,0,3);gl.readPixels(0,0,this.width,this.height,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(output.buffer,output.byteOffset,output.byteLength));this.check();const drawReadbackMs=performance.now()-drawStart;
  const flipStart=performance.now(),stride=this.width*4;for(let y=0;y<Math.floor(this.height/2);y++){const top=y*stride,bottom=(this.height-1-y)*stride;this.row.set(output.subarray(top,top+stride));output.copyWithin(top,bottom,bottom+stride);output.set(this.row,bottom);}return {uploadMs,drawReadbackMs,rowFlipMs:performance.now()-flipStart,totalMs:performance.now()-started,sourceUploaded:upload,neutralBypass:false};
 }
 destroy():void {if(this.destroyed)return;this.destroyed=true;this.canvas.removeEventListener('webglcontextlost',this.lost);this.canvas.removeEventListener('webglcontextrestored',this.restored);for(const texture of this.textures)this.gl.deleteTexture(texture);if(this.vao)this.gl.deleteVertexArray(this.vao);if(this.program)this.gl.deleteProgram(this.program);this.textures=[];this.vao=null;this.program=null;this.uniforms.clear();this.lastFrameKey=undefined;this.gl.getExtension('WEBGL_lose_context')?.loseContext();}
}