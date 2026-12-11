'use strict';
// Diagnostic entry for an OWNED staged benchmark only. Never launch the installed app with this entry.
const firstJsMs = process.uptime() * 1000;
const electron = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {app, ipcMain} = electron;
const once = new Set();
const scenario = process.env.BELKA_BENCH_SCENARIO;
const autoExit = process.env.BELKA_BENCH_EXIT === '1';
let quitScheduled = false;
function maybeQuit() {
  if (!autoExit || quitScheduled || !once.has('ui-interactive')) return;
  if (scenario === 'complete' && (!once.has('avatar-preview') || !once.has('start-output-enabled'))) return;
  quitScheduled = true;
  const settleMs = scenario === 'empty' ? 3000 : 0;
  emit('bench-exit-scheduled', {scenarioCode:scenario === 'empty' ? 0 : 1, settleMs, quitDelayMs:300, startupSettled:0});
  setTimeout(() => {mark('probe-complete',{scenarioCode:scenario === 'empty' ? 0 : 1,uiObserved:once.has('ui-interactive')?1:0,previewObserved:once.has('avatar-preview')?1:0,outputEligibleObserved:once.has('start-output-enabled')?1:0,startupSettled:0});emit('bench-auto-quit');app.quit();}, settleMs + 300);
}
function emit(event, values = {}, measuredMs = process.uptime() * 1000) {
  const record = {kind:'belka-startup-observer-v1', event, ms:Number(measuredMs.toFixed(3))};
  for (const [key, value] of Object.entries(values)) {
    if (/^[a-zA-Z][a-zA-Z0-9]*$/.test(key) && typeof value === 'number' && Number.isFinite(value)) record[key] = Number(value.toFixed(3));
  }
  process.stdout.write('BELKA_BENCH ' + JSON.stringify(record) + '\n');
}
function mark(event, values, measuredMs) {
  if (!once.has(event)) {once.add(event);emit(event, values, measuredMs);}
}
emit('first-js', {}, firstJsMs);
emit('electron-module-bound');
const mainPath = process.env.BELKA_OBSERVER_MAIN;
const mainSha = process.env.BELKA_OBSERVER_MAIN_SHA256;
if (!['empty','complete'].includes(scenario) || !mainPath || !path.isAbsolute(mainPath) || path.basename(mainPath) !== 'main.cjs' || !/^[a-f0-9]{64}$/.test(mainSha || '')) {
  emit('observer-error', {code:1});app.exit(2);
} else {
  const actual = crypto.createHash('sha256').update(fs.readFileSync(mainPath)).digest('hex');
  if (actual !== mainSha) {emit('observer-error', {code:2});app.exit(2);}
  else installAndRun();
}
function installAndRun() {
  const required = new Set(['environment','clock','avatar:restore','photo:select','output:start','output:stop']);
  const bound = new Set();
  const calls = new Set();
  const observed = new Map([
    ['environment',['environment-request','environment-returned']],
    ['avatar:restore',['avatar-restore-request','avatar-restore-returned']]
  ]);
  const originalHandle = ipcMain.handle;
  ipcMain.handle = function(channel, listener) {
    let wrapped = listener;
    const names = observed.get(channel);
    if (names) wrapped = function(event, ...args) {
      const first = !calls.has(channel);calls.add(channel);
      if (first) mark(names[0]);
      const completed = value => {
        if (first) {
          const fields = channel === 'avatar:restore' ? {resultCode:value == null ? 0 : value.kind === 'clips' ? 1 : 2} : {};
          mark(names[1], fields);
        }
        return value;
      };
      const failed = error => {if (first) mark('observed-ipc-rejected', {code:channel === 'environment' ? 1 : 2});throw error;};
      try {
        const value = Reflect.apply(listener, this, [event, ...args]);
        return value && typeof value.then === 'function' ? value.then(completed, failed) : completed(value);
      } catch (error) {return failed(error);}
    };
    const result = Reflect.apply(originalHandle, this, [channel, wrapped]);
    if (required.has(channel)) {
      bound.add(channel);
      if (bound.size === required.size) mark('main-handlers-bound', {count:bound.size});
    }
    return result;
  };
  app.once('ready', () => mark('electron-ready'));
  if (app.isReady()) mark('electron-ready-already-passed', {code:1});
  app.once('before-quit', () => mark('before-quit'));
  app.once('quit', () => mark('quit'));
  let windowCount = 0;
  const rendererEvents = new Map([
    [1,'renderer-prefix-start'],[2,'renderer-dom-ready'],[3,'ui-listeners-bound'],
    [4,'ui-interactive'],[5,'preview-content-written'],[6,'avatar-preview'],
    [7,'start-output-enabled'],[8,'renderer-observer-timeout'],[9,'renderer-observer-error']
  ]);
  app.on('browser-window-created', (_event, window) => {
    const index = ++windowCount, wc = window.webContents;
    emit('window-created', {window:index, visible:window.isVisible() ? 1 : 0});
    const local = new Set();
    const windowMark = name => {
      if (!local.has(name)) {local.add(name);emit(name, {window:index, visible:window.isVisible() ? 1 : 0});}
    };
    const visibleMark=()=>{if(index===1 && window.isVisible())mark('first-window-visible',{window:index,visible:1});};
    window.once('show', () => {windowMark('window-show');visibleMark();});
    window.once('ready-to-show', () => {windowMark('window-ready-to-show');visibleMark();});
    wc.once('dom-ready', () => windowMark('webcontents-dom-ready'));
    wc.once('did-finish-load', () => {windowMark('webcontents-finish-load');visibleMark();});
    wc.once('did-first-visually-non-empty-paint', () => windowMark('webcontents-first-nonempty-paint'));
    wc.once('render-process-gone', () => emit('renderer-process-gone', {window:index}));
    wc.on('console-message', (...args) => {
      // Electron supports both legacy arguments and the newer details object.
      const message = typeof args[1]?.message === 'string' ? args[1].message : typeof args[2] === 'string' ? args[2] : typeof args[0]?.message === 'string' ? args[0].message : '';
      const prefix = '__BELKA_STARTUP_OBSERVER_V1__';
      if (!message.startsWith(prefix)) return;
      let url;
      try {url = new URL(wc.getURL());} catch {return;}
      if (url.protocol !== 'belka:' || url.hostname !== 'app' || !['/','/index.html'].includes(url.pathname) || url.searchParams.has('output')) return;
      let values;
      try {values = JSON.parse(message.slice(prefix.length));} catch {return;}
      if (!Array.isArray(values) || values.length < 2 || values.length > 7 || !values.every(v => typeof v === 'number' && Number.isFinite(v)) || !rendererEvents.has(values[0]) || values[1] < 0 || values[1] > 3600000) return;
      const event = rendererEvents.get(values[0]);
      if (local.has(event)) return;
      local.add(event);
      const fields = {window:index, rendererMs:values[1]};
      for (let i = 2; i < values.length; i++) fields['n' + (i - 1)] = values[i];
      // ms is MAIN RECEIPT uptime; rendererMs is local performance.now(), not falsely synchronized.
      emit(event, fields);once.add(event);maybeQuit();
    });
  });
  emit('observer-main-validated', {scenarioCode:scenario === 'empty' ? 0 : 1, autoExit:autoExit ? 1 : 0});
  require(mainPath);
  emit('product-main-required');
}
