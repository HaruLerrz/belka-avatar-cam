/* Extra authored-speech checks for the isolated real renderer; never uses production main or media. */
module.exports=async function({preview,create,js,sample,epoch,snapshot,expected,out,fs,path,check,evidence,setFps,waitFor}){
 const scheck=(name,ok,details={})=>check('Speaking: '+name,ok,{group:'speaking',...details});
 const ssample=(win,t,clip,index,options={})=>sample(win,t,clip,index,{...options,group:'speaking'});
 const click=(win,name)=>js(win,`document.querySelector('[data-action="${name}"]').click()`);
 const key=(win,value,repeat=false)=>js(win,`document.dispatchEvent(new KeyboardEvent('keydown',{key:'${value}',repeat:${repeat},bubbles:true}))`);
 const controls=win=>js(win,`({pressed:document.getElementById('talk-action').getAttribute('aria-pressed'),label:document.getElementById('talk-label').textContent,disabled:document.getElementById('talk-action').disabled,status:document.getElementById('speaking-status').textContent})`);
 await epoch(preview,5000);
 const before=await controls(preview);scheck('authored talk button starts enabled with explicit inactive label',!before.disabled&&before.pressed==='false'&&before.label==='開始說話'&&before.status.includes('沒有聲音同步'),{controls:before});
 await ssample(preview,5000,'idle',0,{save:path.join(out,'speaking-closed.png')});
 await click(preview,'talk');let ui=await controls(preview);
 scheck('DOM button starts manual talk and exposes active aria/label',ui.pressed==='true'&&ui.label==='停止說話',{controls:ui});
 await ssample(preview,5001,'speaking',12,{save:path.join(out,'speaking-open.png'),label:'Speaking: DOM talk selects the real authored mouth atlas'});
 await click(preview,'talk');ui=await controls(preview);scheck('second DOM click requests stop with inactive aria/label',ui.pressed==='false'&&ui.label==='開始說話',{controls:ui});
 await ssample(preview,5001.35,'idle',0,{save:path.join(out,'speaking-stopped.png'),label:'Speaking: DOM stop reaches the exact shared closed-mouth anchor'});
 await epoch(preview,5010);await key(preview,'5');ui=await controls(preview);scheck('numeric five starts talk through the real renderer listener',ui.pressed==='true',{controls:ui});
 await ssample(preview,5010.5,'speaking',6);await key(preview,'5',true);ui=await controls(preview);scheck('held numeric five cannot repeatedly toggle talk',ui.pressed==='true');
 await ssample(preview,5011,'speaking',12);await key(preview,'5');ui=await controls(preview);scheck('numeric five toggles stop',ui.pressed==='false');await ssample(preview,5011.35,'idle',0);
 await epoch(preview,5020);await key(preview,'5');await ssample(preview,5021,'speaking',12);await key(preview,'4');scheck('numeric four clears the talk state',(await controls(preview)).pressed==='false');await ssample(preview,5021.35,'idle',0);
 for(const [i,action]of ['nod','look-left','look-right'].entries()){
  const at=5040+i*20;await epoch(preview,at);await click(preview,'talk');await ssample(preview,at+1,'speaking',12);await click(preview,action);
  scheck(action+' stops the speaking toggle',(await controls(preview)).pressed==='false');
  await ssample(preview,at+1.35,action,0);await ssample(preview,at+1.85,action,6);await ssample(preview,at+8,'idle',Math.floor((8-1.35-(action==='nod'?3:2.5))*12+1e-9)%96);
 }
 const histories={};
 for(const fps of [4,8]){
  const at=6000+fps*100;await epoch(preview,at);await setFps(preview,fps,'speaking');await click(preview,'talk');const rows=[];
  for(let i=0;i<=fps*6;i++){const elapsed=i/fps,index=Math.floor(elapsed*12+1e-9)%48,s=await ssample(preview,at+elapsed,'speaking',index);rows.push({elapsed,index,hash:s.rgbaSha256});}
  histories[fps]=rows;
 }
 scheck('4 and 8 FPS histories choose identical authored mouth pixels at equal elapsed seconds',histories[4].every(a=>histories[8].some(b=>a.elapsed===b.elapsed&&a.index===b.index&&a.hash===b.hash)),{sourceFps:12,loopSeconds:4,elapsedSeconds:6,output4Samples:histories[4].length,output8Samples:histories[8].length});
 const films=[];
 for(const fps of [4,8]){
  const at=9000+fps*1000,folder=path.join(out,'speaking-'+fps+'fps','frames');await fs.mkdir(folder,{recursive:true});await epoch(preview,at);await setFps(preview,fps,'speaking');
  for(let i=0;i<8*fps;i++){
   const elapsed=i/fps;let clip,index;
   if(elapsed===1||elapsed===7){await js(preview,`window.__fixture.setTime(${at+elapsed})`);await click(preview,'talk');}
   if(elapsed<1){clip='idle';index=Math.floor(elapsed*12+1e-9)%96;}
   else if(elapsed<1.35){clip='idle';index=Math.round(12*(1-(elapsed-1)/.35));}
   else if(elapsed<7){clip='speaking';index=Math.floor((elapsed-1.35)*12+1e-9)%48;}
   else if(elapsed<7.35){clip='speaking';index=Math.round(19*(1-(elapsed-7)/.35));}
   else{clip='idle';index=Math.floor((elapsed-7.35)*12+1e-9)%96;}
   await ssample(preview,at+elapsed,clip,index,{save:path.join(folder,'frame-'+String(i).padStart(3,'0')+'.png'),label:`Speaking: actual renderer film ${fps}fps sample ${i}`});
  }
  const item={fps,frames:8*fps,width:320,height:180,durationSeconds:8,source:'actual compiled renderer preview canvas; authored manual speech',clock:'virtual-time correctness fixture; no throughput claim',framesDirectory:path.relative(out,folder),outputDirectory:'speaking-'+fps+'fps',talkStartRequestedAtSeconds:1,talkStartsAtSeconds:1.35,talkStopRequestedAtSeconds:7,exactNeutralAtSeconds:7.35,audio:false};evidence.videos.push(item);films.push(item);
 }
 await epoch(preview,20000,20000);const wanted=await ssample(preview,20001.5,'speaking',18);
 const output=await create('speaking-output','?output=1',{epoch:20000,clockSeconds:20001.5,speakingSince:20000});
 await waitFor(output,'Boolean(window.__fixture)&&window.__fixtureBridge.state().calls.some(c=>c.name==="outputReady")');
 const first=await snapshot(output),want=expected('speaking',18);
 scheck('new output applies speakingSince before its first draw',first.firstDraw?.clipId==='speaking'&&first.firstDraw.rgbaSha256===want.rgbaSha256&&JSON.stringify(first.firstDraw.args)===JSON.stringify(want.rect),{firstDraw:first.firstDraw,expectedRgbaSha256:want.rgbaSha256,expectedSourceRect:want.rect});
 const mounted=await ssample(output,20001.5,'speaking',18);scheck('new output and existing preview have identical speaking pixels at the shared epoch',mounted.rgbaSha256===wanted.rgbaSha256);
 const state=await js(output,'window.__fixtureBridge.state()');scheck('speaking output has no renderer/media/native/model attempts',first.errors.length===0&&first.mediaAttempts.length===0&&first.meshContextAttempts===0&&!state.calls.some(c=>c.forbidden||['startOutput','stopOutput','outputError'].includes(c.name)),{errors:first.errors,mediaAttempts:first.mediaAttempts,callNames:state.calls.map(c=>c.name)});
 const stills=[];for(const name of ['speaking-closed.png','speaking-open.png','speaking-stopped.png'])stills.push({name,bytes:(await fs.stat(path.join(out,name))).size});
 scheck('three mouth-state PNG captures fit within one MB',stills.reduce((sum,row)=>sum+row.bytes,0)<=1000000,{stills});
 evidence.speaking={status:'PASS',manualToggle:true,microphone:false,audioSync:false,originalFourClipsPreserved:true,buttonToggle:true,numericToggle:true,heldKeyIgnored:true,neutralStops:true,otherActionsStop:['nod','look-left','look-right'],sourceFrames:49,sourceFps:12,equalTimeRates:[4,8],initialOutputFirstDraw:true,stills,films,limitations:'Authored mouth motion playback correctness, not speech/audio synchronization or human naturalness acceptance.'};
};
