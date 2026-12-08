(()=>{
 const info=window.__fixtureBridge.info();let current=info.clockSeconds??info.epoch,nextTimer=1,firstFrame,activeRaw;
 const timers=new Map(),draws=[],errors=[],mediaAttempts=[],urlIds={},pending=[],rawByCanvas=new WeakMap();
 const digest=async pixels=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',pixels)),x=>x.toString(16).padStart(2,'0')).join('');
 Object.defineProperty(performance,'now',{value:()=>current*1000,configurable:true});
 window.setInterval=(callback,ms,...args)=>{const id=nextTimer++;timers.set(id,{callback,ms,args});return id;};window.clearInterval=id=>timers.delete(id);
 window.addEventListener('error',event=>errors.push(String(event.error?.stack??event.message)));window.addEventListener('unhandledrejection',event=>errors.push(String(event.reason?.stack??event.reason)));
 const originalGet=HTMLCanvasElement.prototype.getContext;let meshContextAttempts=0;
 HTMLCanvasElement.prototype.getContext=function(type,...args){if(this.classList.contains('runtime-canvas')&&String(type).startsWith('webgl')){meshContextAttempts++;throw new Error('Offline fixture forbids mesh fallback');}return originalGet.call(this,type,...args);};
 const capture=(ctx,raw,operation,stageArgs,sourceSize)=>{const record={time:current,raw,operation,stageArgs,sourceSize};draws.push(record);if(draws.length===1){const pixels=new Uint8Array(ctx.getImageData(0,0,ctx.canvas.width,ctx.canvas.height).data);pending.push(digest(pixels).then(hash=>{firstFrame={record,rgbaSha256:hash};}));}};
 const originalDraw=CanvasRenderingContext2D.prototype.drawImage;
 CanvasRenderingContext2D.prototype.drawImage=function(source,...args){
  const result=originalDraw.call(this,source,...args);
  if(source.src&&args.length===8){const raw={time:current,url:source.src,args:[...args],naturalWidth:source.naturalWidth??source.width,naturalHeight:source.naturalHeight??source.height};const pixels=new Uint8Array(this.getImageData(0,0,this.canvas.width,this.canvas.height).data);pending.push(digest(pixels).then(hash=>{raw.rgbaSha256=hash;}));rawByCanvas.set(this.canvas,raw);activeRaw=raw;if(this.canvas.id==='preview')capture(this,raw,'raw-atlas-draw',args,null);}
  else if(this.canvas.id==='preview'){const raw=rawByCanvas.get(source)??activeRaw;if(raw)capture(this,raw,'filtered-native-upscale',args,{width:source.width,height:source.height});}
  return result;
 };
 const originalPut=CanvasRenderingContext2D.prototype.putImageData;
 CanvasRenderingContext2D.prototype.putImageData=function(pixels,...args){const result=originalPut.call(this,pixels,...args);if(this.canvas.id==='preview'&&activeRaw)capture(this,activeRaw,'filtered-native-put',args,{width:pixels.width,height:pixels.height});return result;};
 const originalURL=URL.createObjectURL.bind(URL);URL.createObjectURL=value=>{const url=originalURL(value);if(value instanceof Blob)pending.push(value.arrayBuffer().then(digest).then(hash=>{urlIds[url]=Object.entries(info.atlasHashes).find(([,sha])=>sha===hash)?.[0]??'other';}));return url;};
 if(navigator.mediaDevices)for(const name of ['getUserMedia','enumerateDevices','getDisplayMedia'])Object.defineProperty(navigator.mediaDevices,name,{value:async()=>{mediaAttempts.push(name);throw new Error('Offline fixture forbids media devices');},configurable:true});
 const setTime=t=>{if(!Number.isFinite(t)||t<current)throw new Error('Fixture time cannot rewind');current=t;window.__fixtureBridge.setTime(t);};
 const describe=record=>record?{time:record.time,url:record.raw.url,args:record.raw.args,naturalWidth:record.raw.naturalWidth,naturalHeight:record.raw.naturalHeight,clipId:urlIds[record.raw.url],rawRgbaSha256:record.raw.rgbaSha256,operation:record.operation,stageArgs:record.stageArgs,sourceSize:record.sourceSize}:null;
 window.__fixture={setTime,tick:async t=>{setTime(t);for(const timer of [...timers.values()])timer.callback(...timer.args);await Promise.all(pending);},epoch:(t,speakingSince=null)=>{setTime(t);window.__fixtureBridge.emitEpoch(t,speakingSince);},
  upscaleHash:async(rgba,width,height)=>{const native=document.createElement('canvas');native.width=320;native.height=180;native.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba),320,180),0,0);const target=document.createElement('canvas');target.width=width;target.height=height;const ctx=target.getContext('2d');ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='low';ctx.drawImage(native,0,0,width,height);return digest(ctx.getImageData(0,0,width,height).data);},
  snapshot:async(includePng=false)=>{await Promise.all(pending);const canvas=document.getElementById('preview'),pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;return{time:current,sourceMode:info.sourceMode,sourceSha256:info.sourceSha256,width:canvas.width,height:canvas.height,rgbaSha256:await digest(pixels),lastDraw:describe(draws.at(-1)),firstDraw:firstFrame?{...describe(firstFrame.record),rgbaSha256:firstFrame.rgbaSha256}:null,timers:[...timers.values()].map(x=>x.ms),drawCount:draws.length,errors:[...errors],mediaAttempts:[...mediaAttempts],meshContextAttempts,...(includePng?{png:canvas.toDataURL('image/png')}:{} )};}
 };
})();
