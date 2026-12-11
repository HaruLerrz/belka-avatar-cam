;(() => {
  'use strict';
  // Prepend identically to both STAGED renderer.js files; never the installed renderer.
  if (location.protocol !== 'belka:' || location.hostname !== 'app' || !['/','/index.html'].includes(location.pathname) || new URLSearchParams(location.search).has('output')) return;
  const prefix = '__BELKA_STARTUP_OBSERVER_V1__';
  const nativeLog = console.log.bind(console);
  const emitted = new Set(), bindings = new Set();
  let active = true, queued = false, pingPending = false, pingAttempts = 0, uiComplete = false;
  let writes = 0, readyWriteBaseline = null, firstWrite = false, previewComplete = false, outputComplete = false;
  let mutations, timeout;
  function emit(code, ...values) {
    if (!active || emitted.has(code)) return;
    emitted.add(code);
    nativeLog(prefix + JSON.stringify([code,performance.now(),...values]));
  }
  emit(1);
  const originalAdd = EventTarget.prototype.addEventListener;
  function trackedAdd(type, listener, options) {
    const result = Reflect.apply(originalAdd, this, [type,listener,options]);
    if (type === 'click' && listener && (this.id === 'select-photo' || this.id === 'output')) {
      bindings.add(this.id);
      if (bindings.size === 2) {emit(3);if (EventTarget.prototype.addEventListener === trackedAdd) EventTarget.prototype.addEventListener = originalAdd;}
      queueCheck();
    }
    return result;
  }
  EventTarget.prototype.addEventListener = trackedAdd;
  const canvasProto = globalThis.CanvasRenderingContext2D?.prototype;
  const originalDraw = canvasProto?.drawImage, originalPut = canvasProto?.putImageData;
  function afterWrite(context) {
    if (!active || context.canvas?.id !== 'preview') return;
    writes++;
    if (!firstWrite) {firstWrite = true;emit(5,context.canvas.width,context.canvas.height,writes);}
    queueCheck();
  }
  function trackedDraw(...args) {const result = Reflect.apply(originalDraw,this,args);afterWrite(this);return result;}
  function trackedPut(...args) {const result = Reflect.apply(originalPut,this,args);afterWrite(this);return result;}
  if (canvasProto && originalDraw && originalPut) {canvasProto.drawImage = trackedDraw;canvasProto.putImageData = trackedPut;}
  else emit(9,1);
  function laidOutEnabled(element) {
    if (!element || element.disabled || element.hidden || element.getAttribute('aria-disabled') === 'true') return false;
    const rect = element.getBoundingClientRect(), style = getComputedStyle(element);
    return rect.width > 0 && rect.height > 0 && element.getClientRects().length > 0 && style.display !== 'none' && style.visibility !== 'hidden' && style.visibility !== 'collapse';
  }
  function queueCheck() {if (!active || queued) return;queued = true;queueMicrotask(() => {queued = false;check();});}
  function check() {
    if (!active) return;
    const select = document.getElementById('select-photo'), output = document.getElementById('output');
    const pause = document.getElementById('pause-preview'), stage = document.getElementById('preview'), empty = document.getElementById('empty-state');
    if (!uiComplete && !pingPending && pingAttempts < 3 && bindings.size === 2 && laidOutEnabled(select) && typeof window.belka?.clock === 'function') {
      pingPending = true;pingAttempts++;const sent = performance.now();
      // Existing read-only bridge, no artificial click, no file picker, no output/device call.
      Promise.resolve().then(() => window.belka.clock()).then(value => {
        if (!active) return;
        if (typeof value === 'number' && Number.isFinite(value) && bindings.size === 2 && laidOutEnabled(select)) {uiComplete = true;emit(4,performance.now()-sent);}
        else emit(9,2);
      }, () => {if (active) emit(9,3);}).finally(() => {pingPending = false;if (uiComplete) queueCheck();else if (active && pingAttempts < 3) setTimeout(queueCheck,100);});
    }
    const ready = laidOutEnabled(pause) && stage && (empty?.hidden === true || !empty);
    if (ready && readyWriteBaseline === null) readyWriteBaseline = writes;
    if (!ready) readyWriteBaseline = null;
    // Require ANOTHER successful stage content write after the prepared-preview control is enabled.
    if (!previewComplete && ready && writes > readyWriteBaseline) {previewComplete = true;emit(6,stage.width,stage.height,writes);}
    if (!outputComplete && previewComplete && bindings.has('output') && laidOutEnabled(output)) {outputComplete = true;emit(7,writes);}
    if (uiComplete && previewComplete && outputComplete) stop();
  }
  function stop() {
    active = false;mutations?.disconnect();clearTimeout(timeout);
    if (EventTarget.prototype.addEventListener === trackedAdd) EventTarget.prototype.addEventListener = originalAdd;
    if (canvasProto?.drawImage === trackedDraw) canvasProto.drawImage = originalDraw;
    if (canvasProto?.putImageData === trackedPut) canvasProto.putImageData = originalPut;
  }
  function domReady() {
    if (!active) return;emit(2);
    mutations = new MutationObserver(queueCheck);
    mutations.observe(document.documentElement,{subtree:true,attributes:true,attributeFilter:['disabled','hidden','class','style','width','height']});
    queueCheck();
  }
  if (document.readyState === 'loading') Reflect.apply(originalAdd,document,['DOMContentLoaded',domReady,{once:true}]);else domReady();
  Reflect.apply(originalAdd,window,['beforeunload',stop,{once:true}]);
  timeout = setTimeout(() => {emit(8,uiComplete?1:0,previewComplete?1:0,outputComplete?1:0,writes);stop();},45000);
  queueCheck();
})();
