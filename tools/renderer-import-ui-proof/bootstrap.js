(()=>{
 const errors=[],mediaAttempts=[],draws=[];
 window.addEventListener('error',event=>errors.push(String(event.error?.stack??event.message)));
 window.addEventListener('unhandledrejection',event=>errors.push(String(event.reason?.stack??event.reason)));
 const originalGet=HTMLCanvasElement.prototype.getContext;
 let meshAttempts=0;
 HTMLCanvasElement.prototype.getContext=function(type,...args){if(this.classList.contains('runtime-canvas')&&String(type).startsWith('webgl')){meshAttempts++;throw new Error('Offline import fixture forbids mesh fallback');}return originalGet.call(this,type,...args);};
 const originalDraw=CanvasRenderingContext2D.prototype.drawImage;
 CanvasRenderingContext2D.prototype.drawImage=function(source,...args){if(this.canvas.id==='preview')draws.push({sourceType:source.constructor.name,width:source.naturalWidth??source.width,height:source.naturalHeight??source.height,args:[...args]});return originalDraw.call(this,source,...args);};
 if(navigator.mediaDevices)for(const method of ['getUserMedia','enumerateDevices','getDisplayMedia'])Object.defineProperty(navigator.mediaDevices,method,{value:async()=>{mediaAttempts.push(method);throw new Error('Offline import fixture forbids media devices');},configurable:true});
 const visible=element=>{if(!element)return false;const style=getComputedStyle(element),rect=element.getBoundingClientRect();return!element.hidden&&style.display!=='none'&&style.visibility!=='hidden'&&rect.width>0&&rect.height>0;};
 window.__uiFixture={
  snapshot:async()=>{
   const canvas=document.getElementById('preview'),pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
   let opaque=0,nonblack=0;const colors=new Set();
   for(let i=0;i<pixels.length;i+=4){if(pixels[i+3]>0)opaque++;if(pixels[i+3]>0&&pixels[i]+pixels[i+1]+pixels[i+2]>45)nonblack++;colors.add((pixels[i]>>4)*256+(pixels[i+1]>>4)*16+(pixels[i+2]>>4));}
   const digest=await crypto.subtle.digest('SHA-256',pixels);
   const info=id=>{const element=document.getElementById(id);return element?{text:element.textContent,visible:visible(element),disabled:element.disabled??null,rect:{x:element.getBoundingClientRect().x,y:element.getBoundingClientRect().y,width:element.getBoundingClientRect().width,height:element.getBoundingClientRect().height}}:null;};
   return{canvas:{width:canvas.width,height:canvas.height,opaquePixels:opaque,nonblackPixels:nonblack,pixelCount:pixels.length/4,quantizedColors:colors.size,rgbaSha256:[...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,'0')).join('')},
    preparation:info('preparation'),label:info('preview-label'),repairCard:info('photo-repair-card'),repairButton:info('prepare-repair'),repairStatus:info('repair-status'),assetHelp:info('asset-help'),output:info('output'),
    shortcutInputs:[...document.querySelectorAll('#shortcut-settings input')].map(input=>({id:input.id,value:input.value,readOnly:input.readOnly})),errors:[...errors],mediaAttempts:[...mediaAttempts],meshAttempts,draws:[...draws]};
  },png:()=>document.getElementById('preview').toDataURL('image/png')
 };
})();
