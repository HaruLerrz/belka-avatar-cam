// Pair the hidden production controller with the real scene service.
// Only the clock, transport, shortcut source and test image are simulated.
const fs=require('node:fs');
const path=require('node:path');

module.exports=async function orderProof({js,check,evidence}){
  const root=require('electron').app.getPath('userData');
  if(fs.readFileSync(path.join(root,'PROOF-GUARD'),'utf8')!=='hidden-controller-mock-only-v1')throw Error('Expected a proof profile');
  const outfile=path.join(root,'framing-order.cjs');
  await require('esbuild').build({entryPoints:[path.join(__dirname,'../apps/desktop/live-framing.ts')],
    outfile,bundle:true,platform:'node',format:'cjs'});
  const {createLiveFraming}=require(outfile);
  const base={cx:.5,cy:.5,zoom:1},start={...base,zoom:2},shot={...base,cx:.65,zoom:2.5};
  const doc={kind:'clips',source:{source_sha256:'a'.repeat(64)},scene:{
    id:'b'.repeat(64),approvedSceneId:'c'.repeat(64),modelSpace:'full-scene-v1',view:base}};
  let clock=0,notify;
  const service=createLiveFraming({root,now:()=>clock/1000,send:motion=>notify?.(motion),
    thumbnail:async()=>({width:1280,height:720,image:Uint8Array.of(1)})});
  const g=service.snapshot(doc).generation;
  await service.details(g);
  const slots=await service.edit(g,{action:'save',slot:0,name:'近景',view:shot});
  const results=evidence.framingOrder=[];
  const near=(a,b)=>Math.abs(a-b)<.001;
  const matches=(a,b)=>near(a.cx,b.cx)&&near(a.zoom,b.zoom);
  const dispatch=event=>js('window.orderEvent('+JSON.stringify(event)+')');

  async function run(name,delay,actions,expected,replyLag=0){
    const origin=clock+1000;
    clock=origin;
    const initial=service.command(g,{action:'set',view:start});
    await dispatch({type:'setup',clock,initial,slots,session:'order-'+results.length});
    const queue=actions.map(([t,type,dx])=>({t,type,dx}));
    queue.push({t:1200,type:'settled'});
    // Stable sort keeps each channel FIFO, including simultaneous notices and replies.
    notify=motion=>queue.push({t:clock-origin+delay,type:'notice',motion});
    let down,ui,held,noticeAt,capturedAtRelease,staleMove=false,overwrites=0;
    while(queue.length){
      const e=queue.sort((a,b)=>a.t-b.t).shift();
      clock=origin+e.t;
      if(e.type==='command'){
        const motion=service.command(g,e.input);
        if(held){
          if(e.t===65 && near(e.input.view.cx,.375))staleMove=true;
          if(motion!==held)overwrites++;
        }
        queue.push({t:e.t+delay+replyLag,type:'reply',id:e.id,motion});
      }else if(e.type==='shot1'||e.type==='reset'){
        if(!near(service.snapshot(doc).to.cx,.4))throw Error('Missing held position');
        held=await service.shortcut(e.type,()=>true);
        noticeAt=e.t+delay;
      }else{
        if(e.type==='pointerup')capturedAtRelease=ui.captured;
        ui=await dispatch({...e,clock});
        if(e.type==='pointerdown')down=ui;
        for(const p of ui.sent)queue.push({t:e.t+delay,type:'command',...p});
      }
    }
    notify=undefined;
    const target=expected??{cx:down.cx-.1,zoom:down.zoom},actual=service.snapshot(doc).to;
    const releaseAt=actions.find(([,type])=>type==='pointerup')[0];
    const expectCapture=held ? releaseAt<noticeAt : !actions.some(([,type])=>type==='move-and-blur');
    const ok=down.captured&&capturedAtRelease===expectCapture&&!ui.captured&&!ui.pending&&
      matches(actual,target)&&matches(ui,target)&&(!held||(staleMove&&overwrites===0));
    results.push({name,ok,target,actual,visible:{cx:ui.cx,zoom:ui.zoom},capturedAtRelease,overwrites});
  }

  await js('('+installBridge.toString()+')()');
  try{
    for(const [button,key,target] of [['shot-1','shot1',shot],['return-frame','reset',base]]){
      for(const t of [150,250]){
        await run(button+' then grab at '+t+' ms',80,[
          [0,button],[t,'pointerdown'],[t+30,'pointermove',.1],[t+35,'pointerup',.1]
        ]);
      }
      // Also deliver the switch before the press reply. Even an older
      // reply must be reconciled with the newest switch already observed.
      for(const [release,lag] of [[662,0],[64,0],[662,80]]){
        await run(key+' interrupts drag, release at '+release+' ms, extra reply lag '+lag+' ms',5,[
          [0,'pointerdown'],[30,'pointermove',.1],[60,'pointermove',.125],[62,key],[release,'pointerup',.125]
        ],target,lag);
      }
    }
    await run('Release without a preceding move',80,[[0,'pointerdown'],[15,'pointerup',.1]]);
    await run('Blur commits the last sample and drops later release',5,[
      [0,'pointerdown'],[30,'move-and-blur',.1],[60,'pointerup',.2]
    ]);
  }finally{await dispatch({type:'restore'});}
  for(const result of results)check(result.name,result.ok);
};

function installBridge(){
  const el=id=>document.getElementById(id),map=el('frame-map'),box=el('frame-box');
  const {frameDetails,frameCommand}=window.remote;
  const raf=window.requestAnimationFrame,cancel=window.cancelAnimationFrame;
  const frames=new Map(),pending=new Map(),sent=[];
  let clock=0,counter=0,center;
  Object.defineProperty(performance,'now',{configurable:true,value:()=>clock});
  window.requestAnimationFrame=f=>{frames.set(++counter,f);return counter;};
  window.cancelAnimationFrame=id=>frames.delete(id);
  function tick(){
    for(const [id,f] of [...frames])if(frames.delete(id))f(clock);
  }
  window.remote.frameCommand=(_session,_generation,input)=>new Promise(resolve=>{
    const id=++counter;
    pending.set(id,resolve);
    sent.push({id,input});
  });
  window.orderEvent=async e=>{
    if(e.type==='restore'){
      delete performance.now;
      window.requestAnimationFrame=raf;
      window.cancelAnimationFrame=cancel;
      Object.assign(window.remote,{frameDetails,frameCommand});
      delete window.orderEvent;
      return;
    }
    clock=e.clock;
    tick();
    if(e.type==='setup'){
      window.remote.frameDetails=async(...args)=>({...await frameDetails(...args),slots:e.slots});
      window.__miniProof.emit({session:e.session,framing:e.initial,ready:true,busy:false,visible:true,shortcutAvailable:false});
      for(let i=0;el('camera-tools').hidden||el('shot-1').disabled;i++){
        if(i>=60)throw Error('Test scene did not load');
        await new Promise(resolve=>raf.call(window,resolve));
      }
    }else if(e.type==='reply'){
      pending.get(e.id)(e.motion);
      pending.delete(e.id);
      await Promise.resolve();
    }else if(e.type==='notice')window.__miniProof.move(e.motion);
    else if(e.type==='shot-1'||e.type==='return-frame')el(e.type).click();
    else if(e.type!=='settled'){
      const down=e.type==='pointerdown',blur=e.type==='move-and-blur';
      if(down){
        const r=box.getBoundingClientRect();
        center={x:r.left+r.width/2,y:r.top+r.height/2};
      }
      (down?box:map).dispatchEvent(new PointerEvent(blur?'pointermove':e.type,{
        bubbles:true,button:0,buttons:e.type==='pointerup'?0:1,pointerId:19,
        clientX:center.x+(e.dx??0)*map.getBoundingClientRect().width,clientY:center.y
      }));
      if(blur)window.dispatchEvent(new Event('blur'));
      tick();
    }
    const width=parseFloat(box.style.width);
    return {sent:sent.splice(0),pending:pending.size,captured:map.hasPointerCapture(19),
      cx:1-parseFloat(box.style.left)/100-width/200,zoom:100/width};
  };
}
