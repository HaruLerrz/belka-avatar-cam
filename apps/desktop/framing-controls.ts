import {checkedView, dragFrame, mirroredFrame, newerFrame, sampleFrame, stepFrame, zoomFrame,
  type FrameDirection, type FrameMotion} from '../../packages/avatar-core/src/live-framing.js';
import type {FrameView} from '../../packages/avatar-core/src/frame-view.js';
import {shotName, type FrameCommand, type FrameDetails, type FrameEdit, type Slot} from './framing-contract.js';
import type {ControllerBridge, ControllerState} from './shared.js';

const get = <T extends HTMLElement=HTMLElement>(id:string) => document.getElementById(id) as T;
const button = (id:string) => get<HTMLButtonElement>(id);
const slots = [0,1,2] as const;
const directions:Record<string,FrameDirection> = {ArrowLeft:'left',ArrowRight:'right',ArrowUp:'up',ArrowDown:'down'};

export function installFraming(api:ControllerBridge, now:()=>number) {
  const map = get('frame-map'), box = get('frame-box'), image = get<HTMLImageElement>('frame-image');
  const dialog = get<HTMLDialogElement>('shot-dialog'), name = get<HTMLInputElement>('shot-name');
  const placeholder = get('camera-placeholder'), tools = get('camera-tools');
  const feedback = get('frame-feedback'), zoomIn = button('zoom-in'), zoomOut = button('zoom-out');
  let session = '', active = false, enabled = false, loading = false, token = 0;
  let details:FrameDetails|undefined, motion:FrameMotion|undefined, painted:FrameView|undefined;
  let nextGrab = 0;
  let drag:{id:number; x:number; y:number; anchor:FrameView; bounds:DOMRect;
    grab:number; accepted?:number; lastSwitch:number}|undefined;
  let edit:{slot:Slot; clear:boolean}|undefined, saving = false;
  let direct:FrameView|undefined, serial = 0, animation = 0, pendingMove = 0;

  function message(error:unknown) {
    return error instanceof Error ? error.message.replace(/^.*Error: /,'') : '請重新開啟小控制窗。';
  }

  // The image is a single, local reference. The crop and its guide marks are
  // DOM controls, never painted into either of the two video canvases.
  function paint(view:FrameView) {
    if (!details || !active) return;
    painted = checkedView(details, view);
    const r = mirroredFrame(details, painted);
    Object.assign(box.style, {left:r.left*100+'%', top:r.top*100+'%', width:r.width*100+'%', height:r.height*100+'%'});
    get('frame-zoom').textContent = painted.zoom.toFixed(2)+'×';
    get('axis-help').textContent = !r.horizontal && !r.vertical ? '放大後可左右、上下移動。' :
      !r.horizontal ? '放大後可左右移動。' : !r.vertical ? '放大後可上下移動。' : '方向鍵微調，按住 Shift 加快。';
    zoomIn.disabled = !enabled || painted.zoom >= 3;
    zoomOut.disabled = !enabled || painted.zoom <= 1;
    for (const i of slots) {
      const view = details.slots[i]?.view;
      const matches = view && Math.abs(view.cx-painted.cx)+Math.abs(view.cy-painted.cy)+Math.abs(view.zoom-painted.zoom)<1e-6;
      go[i]!.setAttribute('aria-current', String(Boolean(matches)));
    }
  }

  function follow() {
    cancelAnimationFrame(animation);
    if (!active || !motion || !details) return;
    const at = now();
    paint(direct ?? sampleFrame(motion, at));
    if (!direct && motion.duration && at < motion.startedAt + motion.duration) animation = requestAnimationFrame(follow);
  }
  function receive(next:FrameMotion, started?:number) {
    if (!motion || next.generation !== motion.generation) return;
    // Only the reply to this press establishes its place in the main
    // process timeline. A switch notice may arrive before that reply.
    const advanced = newerFrame(next,motion);
    if (drag && drag.grab === started) drag.accepted = next.revision;
    else if (!advanced) return;
    if (advanced) {
      motion = next;
      if (drag && next.duration > 0) drag.lastSwitch = next.revision;
    }
    if (drag?.accepted !== undefined && drag.lastSwitch > drag.accepted) stop(false);
    if (!direct) follow();
  }
  api.onFrameMove?.(receive);

  function send(input:FrameCommand) {
    if (!enabled || !details) return;
    const request = ++serial;
    if (input.action === 'set') {
      direct = input.view;
      paint(direct);
    } else direct = undefined;
    feedback.textContent = '';
    const started = input.action === 'set' && input.grab?.phase === 'start' ? input.grab.id : undefined;
    void api.frameCommand(session,details.generation,input).then(next=>receive(next,started),error=>{
      if (request === serial) feedback.textContent = message(error);
      if (drag && drag.grab === started) {stop(false); follow();}
    }).finally(()=>{
      // A newer pointer sample can already be waiting for its animation frame
      // when this older request is acknowledged. Keep that sample for flush().
      if (request !== serial || pendingMove) return;
      direct = undefined;
      follow();
    });
  }

  function flush(phase:'move'|'end') {
    cancelAnimationFrame(pendingMove);
    pendingMove = 0;
    if (direct && drag) send({action:'set', view:direct, grab:{id:drag.grab,phase}});
  }
  function stop(commit=true) {
    const captured = drag;
    if (pendingMove && commit) flush('end');
    drag = undefined;
    if (!commit) {direct=undefined; ++serial;}
    cancelAnimationFrame(pendingMove);
    pendingMove = 0;
    map.classList.remove('is-dragging');
    if (captured && map.hasPointerCapture(captured.id)) map.releasePointerCapture(captured.id);
  }
  function move(event:PointerEvent) {
    if (!drag || drag.id !== event.pointerId || !details || !enabled) return;
    const {anchor,x,y,bounds} = drag;
    const current = map.getBoundingClientRect();
    if (!current.width || !current.height) { stop(); return; }
    const dx = (event.clientX-current.left)/current.width - (x-bounds.left)/bounds.width;
    const dy = (event.clientY-current.top)/current.height - (y-bounds.top)/bounds.height;
    direct = dragFrame(details,anchor,dx,dy);
    paint(direct);
    if (!pendingMove) pendingMove = requestAnimationFrame(()=>flush('move'));
  }
  map.addEventListener('pointerdown',event=>{
    if (!enabled || !painted || drag || event.button !== 0 || event.target !== box) return;
    event.preventDefault();
    map.focus({preventScroll:true});
    map.setPointerCapture(event.pointerId);
    drag = {id:event.pointerId, x:event.clientX, y:event.clientY, anchor:painted,
      bounds:map.getBoundingClientRect(), grab:++nextGrab, lastSwitch:0};
    map.classList.add('is-dragging');
    // Grab the *visible* crop, not a new center and not the end of a running shot.
    send({action:'set', view:painted, grab:{id:drag.grab,phase:'start'}});
  });
  map.addEventListener('pointermove',event=>{
    if (drag?.id !== event.pointerId) return;
    if ((event.buttons & 1) === 0) stop();
    else move(event);
  });
  map.addEventListener('pointerup',event=>{
    if (drag?.id === event.pointerId) { move(event); stop(); }
  });
  for (const type of ['lostpointercapture','pointercancel'] as const) {
    map.addEventListener(type,event=>{ if (drag?.id === event.pointerId) stop(); });
  }
  map.addEventListener('blur',()=>stop());
  window.addEventListener('blur',()=>stop());
  api.onFrameInterrupted?.(()=>{
    if (!drag && !pendingMove) return;
    stop(false);
    follow();
  });
  window.addEventListener('pagehide',()=>stop(false));
  document.addEventListener('visibilitychange',()=>{ if (document.hidden) stop(); });
  function zoom(delta:number) {
    if (!details || !painted || !enabled) return;
    stop();
    send({action:'set',view:zoomFrame(details,painted,delta)});
  }
  map.addEventListener('wheel',event=>{
    if (!enabled || !event.deltaY || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    zoom(event.deltaY<0 ? .1 : -.1);
  },{passive:false});
  zoomIn.addEventListener('click',()=>zoom(.1));
  zoomOut.addEventListener('click',()=>zoom(-.1));
  button('return-frame').addEventListener('click',()=>{ stop(); send({action:'reset'}); });
  map.addEventListener('keydown',event=>{
    if (!enabled || !details || !painted || drag || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    const direction = directions[event.key];
    if (!direction) return;
    event.preventDefault();
    event.stopPropagation();
    send({action:'set',view:stepFrame(details,painted,direction,event.shiftKey)});
  });

  function openEditor(slot:Slot) {
    if (!enabled || !details || !painted || details.warning || saving) return;
    const saved = details.slots[slot];
    edit = {slot,clear:false};
    name.value = saved?.name ?? '機位 '+(slot+1);
    name.disabled = false;
    get('shot-fields').hidden = false;
    get('shot-title').textContent = (saved?'管理機位 ':'儲存機位 ')+(slot+1);
    get('shot-description').textContent = saved?'改名會保留取景。按「用目前取景更新」才會換成現在的位置和倍率。':'儲存目前的位置和倍率。下次開啟程式後可再切換到這個機位。';
    get('shot-error').textContent = '';
    button('shot-save').textContent = saved?'儲存名稱':'儲存機位';
    button('shot-clear').hidden = button('shot-update').hidden = !saved;
    dialog.showModal();
    name.select();
  }

  const go = slots.map(i=>{
    const cell = document.createElement('div'), use = document.createElement('button'), manage = document.createElement('button');
    cell.className='shot';
    use.className='go';
    use.id='shot-'+(i+1);
    manage.id=use.id+'-manage';
    manage.className='manage';
    manage.innerHTML='<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="m4 16 12-12 4 4-12 12H4zm9-9 4 4"/></svg>';
    use.addEventListener('click',()=>{
      if (details?.slots[i]) send({action:'recall',slot:i});
      else openEditor(i);
    });
    manage.addEventListener('click',()=>openEditor(i));
    cell.append(use,manage);
    get('shots').append(cell);
    return use;
  });

  function refresh() {
    map.setAttribute('aria-disabled',String(!enabled));
    button('return-frame').disabled = !enabled;
    if (!details) return;
    get('shot-warning').textContent = details.warning;
    for (const i of slots) {
      const shot = details.slots[i], use = go[i]!, manage = button(use.id+'-manage');
      use.textContent = shot?.name ?? '+ 儲存 '+(i+1);
      use.classList.toggle('saved',!!shot);
      use.title = shot ? '切換機位 '+(i+1)+'，'+shot.name : '儲存機位 '+(i+1);
      use.setAttribute('aria-label',use.title);
      manage.title = '管理機位 '+(i+1)+(shot?'，'+shot.name:'');
      manage.setAttribute('aria-label',manage.title);
      manage.hidden = !shot;
      manage.disabled = use.disabled = !enabled || saving || !!details.warning;
    }
    follow();
  }

  get('shot-suggestions').addEventListener('click',event=>{
    if (event.target instanceof HTMLButtonElement) name.value = event.target.textContent ?? '';
  });
  button('shot-cancel').addEventListener('click',()=>dialog.close());
  button('shot-clear').addEventListener('click',()=>{
    if (!edit) return;
    edit.clear=true;
    get('shot-fields').hidden = button('shot-clear').hidden = button('shot-update').hidden = true;
    get('shot-title').textContent = '清除機位 '+(edit.slot+1)+'？';
    get('shot-description').textContent = '將移除「'+details?.slots[edit.slot]?.name+'」，當前畫面和原構圖會保留。';
    get('shot-error').textContent = '';
    button('shot-save').textContent = '確認清除';
    button('shot-cancel').focus();
  });
  dialog.addEventListener('cancel',event=>{ if (saving) event.preventDefault(); });
  dialog.addEventListener('close',()=>{ edit=undefined; });
  async function commit(update:boolean) {
    if (!edit || !details || !painted || !enabled || saving) return;
    // A transition may have continued while the name dialog was open.
    const {slot,clear} = edit, owner = details, view = painted;
    let input:FrameEdit;
    try {
      input = clear ? {action:'clear',slot} :
        update || !owner.slots[slot] ? {action:update?'update':'save',slot,view,name:shotName(name.value)} :
        {action:'rename',slot,name:shotName(name.value)};
    } catch (error) { get('shot-error').textContent = message(error); name.focus(); return; }
    const lock = (value:boolean)=>{
      saving=value;
      for (const field of dialog.querySelectorAll<HTMLInputElement|HTMLButtonElement>('button,input')) field.disabled=value;
    };
    lock(true);
    try {
      const saved = await api.editShot(session,owner.generation,input);
      if (owner !== details) return;
      owner.slots=saved;
      feedback.textContent=clear?'已清除機位 '+(slot+1)+'。':'已儲存「'+saved[slot]!.name+'」。';
      dialog.close();
      go[slot]!.focus({preventScroll:true});
    } catch (error) {
      if (owner === details) get('shot-error').textContent=message(error);
    } finally {
      lock(false);
      // Hiding the controller rotates its session. The returning window
      // needs a fresh copy, not the result addressed to the old session.
      if (enabled && motion && !details && !loading) void load(motion.generation);
      refresh();
    }
  }
  button('shot-update').addEventListener('click',()=>void commit(true));
  get('shot-form').addEventListener('submit',event=>{event.preventDefault();void commit(false);});

  async function load(generation:number) {
    const attempt=++token;
    loading=true;
    placeholder.hidden=false;
    placeholder.textContent='正在載入完整場景…';
    try {
      const result = await api.frameDetails(session,generation);
      if (attempt !== token || result.generation !== generation) return;
      const url = URL.createObjectURL(new Blob([new Uint8Array(result.image)],{type:'image/jpeg'}));
      try {image.src=url;await image.decode();} finally {URL.revokeObjectURL(url);}
      if (attempt !== token) return;
      details=result;
      map.style.setProperty('--map-ratio',result.width+' / '+result.height);
      map.style.setProperty('--map-width',(Math.max(1,result.width/result.height*244))+'px');
      placeholder.hidden=true;
      tools.hidden=false;
      refresh();
    } catch {
      if (attempt === token) placeholder.textContent='無法載入全景。請在主視窗確認三張素材，再重新開啟小窗。';
    } finally { if (attempt === token) loading=false; }
  }
  function accept(state:ControllerState, selected:boolean) {
    const changed = session !== (state.session ?? '') || state.framing?.generation !== motion?.generation;
    if (changed) {
      ++token; ++serial;
      session=state.session ?? '';
      stop(false);
      details=undefined; direct=undefined; painted=undefined; motion=state.framing??undefined;
      loading=false;
      tools.hidden=true; placeholder.hidden=false;
      feedback.textContent='';
      image.removeAttribute('src');
      dialog.close();
    } else if (state.framing) receive(state.framing);
    const wasActive=active, wasEnabled=enabled;
    active=selected;
    enabled=Boolean(active && motion && session && state.ready && !state.busy && state.visible && state.output!=='stopping');
    if (!enabled) stop(false);
    if (!active) {cancelAnimationFrame(animation);return;}
    if (!motion || !session || !state.ready) {
      placeholder.textContent=state.ready?'這份人物已先裁切。請停止輸出，到主視窗選「改用完整人物取景（需重做一次）」。':'請先在主視窗完成三張素材並製作人物。';
      return;
    }
    if (enabled && !details && !loading && (changed || !wasActive || !wasEnabled)) {
      if (saving) placeholder.textContent='正在儲存機位…';
      else void load(motion.generation);
    }
    if (changed || wasActive !== active || wasEnabled !== enabled) refresh();
  }
  return {accept};
}
