/* Browser half of the hidden controller proof. Input capture and bridge are
 * test doubles. The actual bundled renderer, layout and event handlers run. */
module.exports = async function liveFramingProof({js, check, win, evidence}) {
  evidence.proofMode='live-framing';
  const results=await js('('+browserChecks.toString()+')()');
  for(const result of results)check(result.name,result.ok);
  check('Hidden controller only',!win.isVisible());
  check('No unhandled renderer errors',await js('window.__miniProof.errors.length===0'));
};

async function browserChecks() {
  const {emit}=window.__miniProof;
  const el=id=>document.getElementById(id);
  const map=el('frame-map'), box=el('frame-box'), img=el('frame-image');
  const results=[];
  function expect(name,ok){results.push({name,ok:Boolean(ok)});}
  const tick=()=>new Promise(resolve=>requestAnimationFrame(resolve));
  async function until(test){
    for(let i=0;i<60;i++){if(test())return;await tick();}
    throw Error('Controller timed out: '+el('camera-placeholder').textContent);
  }
  function pointer(type,x,y){
    const r=map.getBoundingClientRect();
    (type==='pointerdown'?box:map).dispatchEvent(new PointerEvent(type,{
      bubbles:true,button:0,buttons:type==='pointerup'?0:1,pointerId:19,
      clientX:r.left+r.width*x, clientY:r.top+r.height*y
    }));
  }
  const key=(id,shiftKey=false)=>el(id).dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:'ArrowRight',shiftKey}));
  const near=(a,b)=>Math.abs(a-b)<.001;
  const calls=[];
  let current, size, pending, delayed=false;
  const base={cx:.5,cy:.5,zoom:1};
  // A colored fixture with the same two asymmetric marks on every canvas.
  window.remote.frameDetails=async(_session,generation)=>{
    const c=document.createElement('canvas');
    c.width=size.width/4;c.height=size.height/4;
    const g=c.getContext('2d');
    g.fillStyle='#1a4350';g.fillRect(0,0,c.width,c.height);
    g.fillStyle='#ffc060';g.fillRect(0,0,c.width/6,c.height);
    g.fillStyle='#b63d44';g.fillRect(c.width*.92,0,c.width*.08,c.height);
    const blob=await new Promise(resolve=>c.toBlob(resolve,'image/jpeg'));
    return {...size,generation,image:new Uint8Array(await blob.arrayBuffer()),slots:[null,null,null],warning:''};
  };
  window.remote.frameCommand=async(session,generation,input)=>{
    if(session!=='fixture-session-1'||current.generation!==generation)throw Error('stale owner');
    calls.push(input);
    const to=input.action==='reset'?base:input.view;
    const reply=current={...current,from:to,to,revision:current.revision+1};
    if(delayed){delayed=false;await new Promise(resolve=>{pending=resolve;});}
    return reply;
  };
  el('mode-camera').click();
  emit({ready:true,visible:true,busy:false,framing:null});
  expect('Legacy motion explains the opt-in upgrade',el('camera-tools').hidden&&el('camera-placeholder').textContent.includes('改用完整人物取景'));
  for(const [generation,width,height,hint] of [[1,960,720,'放大後可左右移動'],[2,1280,720,'放大後可左右、上下移動'],[3,1680,720,'放大後可上下移動']]){
    size={width,height};
    current={generation,revision:0,from:base,to:base,startedAt:0,duration:0};
    emit({framing:current});
    await until(()=>!el('camera-tools').hidden && img.naturalWidth===width/4);
    const prefix=width+'×'+height+' ';
    const start=map.getBoundingClientRect(), rect=box.getBoundingClientRect();
    expect(prefix+'map and camera ratio',near(start.width/start.height,width/height)&&near(rect.width/rect.height,16/9));
    expect(prefix+'flipped map and correct axis hint',getComputedStyle(img).transform.startsWith('matrix(-1,')&&el('axis-help').textContent.includes(hint));
    const wheel=new WheelEvent('wheel',{deltaY:-75,cancelable:true});
    map.dispatchEvent(wheel);
    expect(prefix+'wheel belongs to the map',wheel.defaultPrevented&&near(current.to.zoom,1.1));
    for(let i=0;i<9;i++)el('zoom-in').click();
    await tick();
    expect(prefix+'button zoom',near(current.to.zoom,2));
    delayed=true;
    pointer('pointerdown',.44,.54);
    expect(prefix+'grab is stationary',near(current.to.cx,.5)&&near(current.to.cy,.5));
    pointer('pointermove',.54,.51);
    // Resolve the earlier grab before the next move is flushed.
    pending();await tick();await tick();
    expect(prefix+'acknowledgement cannot swallow a pending pointer sample',
      map.hasPointerCapture(19)&&near(current.to.cx,.4)&&near(current.to.cy,.47));
    pointer('pointerup',1.3,-.3);
    const edge=box.getBoundingClientRect();
    expect(prefix+'release outside clamps corner and ends capture',!map.hasPointerCapture(19)&&
      Math.abs(edge.right-start.right)<.25&&Math.abs(edge.top-start.top)<.25);
    el('return-frame').click();el('zoom-in').click();el('zoom-in').click();await tick();
    for(const reason of ['pointercancel','lostpointercapture','blur','native interrupt']){
      pointer('pointerdown',.5,.5);pointer('pointermove',.49,.52);await tick();
      if(reason==='blur')window.dispatchEvent(new Event('blur'));
      else if(reason==='native interrupt')window.__miniProof.interrupt();
      else pointer(reason,.49,.52);
      const last=current.to;
      pointer('pointermove',.3,.3);
      await tick();
      expect(prefix+reason+' releases without recenter or drift',last===current.to&&!map.hasPointerCapture(19)&&!map.classList.contains('is-dragging'));
    }
    const n=calls.length;key('zoom-out');
    expect(prefix+'non-map arrows stay local',calls.length===n);
    const x=current.to.cx;
    map.focus();key('frame-map');const step=x-current.to.cx;
    key('frame-map',true);
    expect(prefix+'focus and Shift step',step>0&&near(x-current.to.cx,5*step));
    el('shot-1').click();await tick();
    const before=calls.length;key('shot-name');
    expect(prefix+'name entry does not pan',el('shot-dialog').open&&calls.length===before);
    el('shot-cancel').click();await tick();
    expect(prefix+'no horizontal overflow',document.documentElement.scrollWidth<=innerWidth);
  }
  emit({busy:true,framing:current});
  const before=calls.length;
  pointer('pointerdown',.5,.5);
  map.dispatchEvent(new WheelEvent('wheel',{deltaY:12}));
  expect('Busy scene rejects pointer and wheel',calls.length===before&&el('zoom-in').disabled);
  emit({ready:false,busy:false,session:'next',framing:null});
  expect('An invalidated session removes the old picture',!img.hasAttribute('src')&&el('camera-tools').hidden);
  return results;
}
