(()=>{
 const errors=[],mediaAttempts=[];let drawCount=0,meshAttempts=0;
 window.addEventListener('error',event=>{if(errors.length<15)errors.push(String(event.error?.stack??event.message).slice(0,1500));});
 window.addEventListener('unhandledrejection',event=>{if(errors.length<15)errors.push(String(event.reason?.stack??event.reason).slice(0,1500));});
 const originalGet=HTMLCanvasElement.prototype.getContext;
 HTMLCanvasElement.prototype.getContext=function(type,...args){if(this.classList.contains('runtime-canvas')&&String(type).startsWith('webgl')){meshAttempts++;throw new Error('Offline photo workflow fixture forbids mesh fallback');}return originalGet.call(this,type,...args);};
 const originalDraw=CanvasRenderingContext2D.prototype.drawImage;
 CanvasRenderingContext2D.prototype.drawImage=function(source,...args){if(this.canvas.id==='preview')drawCount++;return originalDraw.call(this,source,...args);};
 if(navigator.mediaDevices)for(const method of ['getUserMedia','enumerateDevices','getDisplayMedia'])Object.defineProperty(navigator.mediaDevices,method,{value:async()=>{mediaAttempts.push(method);throw new Error('Offline photo workflow fixture forbids media devices');},configurable:true});
 const visible=element=>{if(!element)return false;for(let current=element;current;current=current.parentElement){const style=getComputedStyle(current);if(current.hidden||style.display==='none'||style.visibility==='hidden')return false;if(current!==element&&current.tagName==='DETAILS'&&!current.open&&!current.querySelector(':scope > summary')?.contains(element))return false;}const rect=element.getBoundingClientRect();return rect.width>0&&rect.height>0;};
 window.__uiFixture={
  snapshot:async()=>{
   const canvas=document.getElementById('preview'),pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
   let opaque=0,nonblack=0;const colors=new Set();
   for(let i=0;i<pixels.length;i+=4){if(pixels[i+3]>0)opaque++;if(pixels[i+3]>0&&pixels[i]+pixels[i+1]+pixels[i+2]>45)nonblack++;colors.add((pixels[i]>>4)*256+(pixels[i+1]>>4)*16+(pixels[i+2]>>4));}
   const digest=await crypto.subtle.digest('SHA-256',pixels);
   const info=id=>{const element=document.getElementById(id);return element?{text:element.textContent?.slice(0,2000),value:typeof element.value==='string'?element.value.slice(0,4000):undefined,visible:visible(element),disabled:element.disabled??null,readOnly:element.readOnly??null,reason:element.dataset.preparationReason??null,rect:{x:element.getBoundingClientRect().x,y:element.getBoundingClientRect().y,width:element.getBoundingClientRect().width,height:element.getBoundingClientRect().height}}:null;};
   const panel=document.getElementById('preparation-progress'),title=document.getElementById('progress-title')?.textContent?.trim()??'';
   const texts=[];const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let textNode;
   while((textNode=walker.nextNode())){const parent=textNode.parentElement,text=textNode.textContent.trim();if(text&&parent)texts.push({text,visible:visible(parent),diagnostic:Boolean(parent.closest('#diagnostics'))});}
   const rawPattern=/torch[^\s]*\.whl/i;
   return{
    documentTitle:document.title,buildBadge:info('build-version'),speaking:{button:info('talk-action'),label:info('talk-label'),status:info('speaking-status'),pressed:document.getElementById('talk-action')?.getAttribute('aria-pressed'),active:document.getElementById('talk-action')?.classList.contains('is-active'),shortcut:info('shortcut-talk'),shortcutCount:document.querySelectorAll('#shortcut-settings input').length},
    acceleration:{mode:info('acceleration-mode'),status:info('acceleration-status'),note:info('motion-device-note'),changeMode:info('change-acceleration'),options:[...document.querySelectorAll('#acceleration-mode option')].map(option=>({value:option.value,text:option.textContent,disabled:option.disabled,selected:option.selected}))},
    diagnostic:info('diagnostics'),rawTechnicalOutsideDiagnostics:texts.filter(row=>!row.diagnostic&&rawPattern.test(row.text)).slice(0,5),visibleRawTechnical:texts.filter(row=>row.visible&&rawPattern.test(row.text)).slice(0,5),
    canvas:{width:canvas.width,height:canvas.height,opaquePixels:opaque,nonblackPixels:nonblack,pixelCount:pixels.length/4,quantizedColors:colors.size,rgbaSha256:[...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,'0')).join('')},
    preparation:info('preparation'),label:info('preview-label'),workflow:info('photo-workflow-step'),repairCard:info('photo-repair-card'),repairReason:info('repair-reason'),
    instructions:info('ai-instructions'),copy:info('copy-instructions'),attachments:info('export-package'),importAI:info('import-package'),assetStatus:info('asset-status'),output:info('output'),
    localPreparation:info('local-preparation'),motionInstallStatus:info('motion-install-status'),prepareMotion:info('prepare-motion'),cancelMotion:info('cancel-preparation'),componentPlan:info('component-plan'),componentStatus:info('component-status'),installComponents:info('install-components'),cancelComponents:info('cancel-components'),
    progress:{visible:visible(panel),panel:info('preparation-progress'),parentId:panel?.parentElement?.id??null,panelCount:document.querySelectorAll('#preparation-progress').length,titleOccurrences:texts.filter(row=>row.visible&&row.text===title).length,title:info('progress-title'),eta:info('progress-eta'),detail:info('progress-detail'),emphasis:{etaFontPx:parseFloat(getComputedStyle(document.getElementById('progress-eta')).fontSize),etaWeight:Number(getComputedStyle(document.getElementById('progress-eta')).fontWeight),detailFontPx:parseFloat(getComputedStyle(document.getElementById('progress-detail')).fontSize),meterPrecedesEta:Boolean(document.getElementById('preparation-meter').compareDocumentPosition(document.getElementById('progress-eta'))&Node.DOCUMENT_POSITION_FOLLOWING),etaPrecedesDetail:Boolean(document.getElementById('progress-eta').compareDocumentPosition(document.getElementById('progress-detail'))&Node.DOCUMENT_POSITION_FOLLOWING)},hasValue:document.getElementById('preparation-meter')?.hasAttribute('value')??false,value:document.getElementById('preparation-meter')?.value??null,max:document.getElementById('preparation-meter')?.max??null},
    promptOpen:document.querySelector('.ai-prompt-details')?.open??null,viewport:{width:innerWidth,height:innerHeight,scrollY},enabledPrimaryButtons:[...document.querySelectorAll('button.primary')].filter(button=>visible(button)&&!button.disabled).map(button=>button.id),
    backup:{open:document.getElementById('backup-restore')?.open??null,import:info('import-motion'),export:info('export-motion')},
    photoRowContainsBackup:!!document.querySelector('.photo-row #import-motion,.photo-row #export-motion'),
    sidebarVisible:[...document.querySelectorAll('aside,.sidebar,[role="complementary"]')].some(visible),
    errors:[...errors],mediaAttempts:[...mediaAttempts],meshAttempts,drawCount
   };
  }
 };
})();
