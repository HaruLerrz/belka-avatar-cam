(()=>{
 const info=window.__fixtureBridge.info();let current=info.clockSeconds??info.epoch,nextTimer=1;let firstFrame;
 const timers=new Map(),draws=[],errors=[],mediaAttempts=[],urlIds={},pending=[];
 Object.defineProperty(performance,'now',{value:()=>current*1000,configurable:true});
 window.setInterval=(callback,ms,...args)=>{const id=nextTimer++;timers.set(id,{callback,ms,args});return id;};
 window.clearInterval=id=>timers.delete(id);
 window.addEventListener('error',event=>errors.push(String(event.error?.stack??event.message)));
 window.addEventListener('unhandledrejection',event=>errors.push(String(event.reason?.stack??event.reason)));
 const originalGet=HTMLCanvasElement.prototype.getContext;
 let meshContextAttempts=0;
 HTMLCanvasElement.prototype.getContext=function(type,...args){
  if(this.classList.contains('runtime-canvas')&&String(type).startsWith('webgl')){meshContextAttempts++;throw new Error('Offline fixture forbids mesh fallback');}
  return originalGet.call(this,type,...args);
 };
 const originalDraw=CanvasRenderingContext2D.prototype.drawImage;
 CanvasRenderingContext2D.prototype.drawImage=function(source,...args){
  if(this.canvas.id==='preview')draws.push({time:current,url:source.src??null,args:[...args],naturalWidth:source.naturalWidth??source.width,naturalHeight:source.naturalHeight??source.height});
  const result=originalDraw.call(this,source,...args);
  if(this.canvas.id==='preview'&&draws.length===1){const draw={...draws[0]},pixels=new Uint8Array(this.getImageData(0,0,this.canvas.width,this.canvas.height).data);pending.push(crypto.subtle.digest('SHA-256',pixels).then(bytes=>{firstFrame={...draw,rgbaSha256:Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('')};}));}
  return result;
 };
 const originalURL=URL.createObjectURL.bind(URL);
 URL.createObjectURL=value=>{
  const url=originalURL(value);
  if(value instanceof Blob)pending.push(value.arrayBuffer().then(bytes=>crypto.subtle.digest('SHA-256',bytes)).then(hash=>{const hex=Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');urlIds[url]=Object.entries(info.atlasHashes).find(([,sha])=>sha===hex)?.[0]??'other';}));
  return url;
 };
 if(navigator.mediaDevices){for(const name of ['getUserMedia','enumerateDevices','getDisplayMedia'])Object.defineProperty(navigator.mediaDevices,name,{value:async()=>{mediaAttempts.push(name);throw new Error('Offline fixture forbids media devices');},configurable:true});}
 const setTime=t=>{if(!Number.isFinite(t)||t<current)throw new Error('Fixture time cannot rewind');current=t;window.__fixtureBridge.setTime(t);};
 window.__fixture={
  setTime,tick:async t=>{setTime(t);for(const timer of [...timers.values()])timer.callback(...timer.args);await Promise.all(pending);},
  epoch:(t,speakingSince=null)=>{setTime(t);window.__fixtureBridge.emitEpoch(t,speakingSince);},
  snapshot:async(includePng=false)=>{
   await Promise.all(pending);const canvas=document.getElementById('preview'),pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
   const digest=await crypto.subtle.digest('SHA-256',pixels),last=draws.at(-1);
   return{time:current,width:canvas.width,height:canvas.height,rgbaSha256:Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join(''),lastDraw:last?{...last,clipId:urlIds[last.url]}:null,firstDraw:firstFrame?{...firstFrame,clipId:urlIds[firstFrame.url]}:null,timers:[...timers.values()].map(x=>x.ms),drawCount:draws.length,errors:[...errors],mediaAttempts:[...mediaAttempts],meshContextAttempts,...(includePng?{png:canvas.toDataURL('image/png')}:{} )};
  }
 };
})();
