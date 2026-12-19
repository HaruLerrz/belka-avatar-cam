/** Independent hidden-window/GPU/DPI probe. Synthetic pixels only; no camera, app state or security flags. */
const { app, BrowserWindow, screen } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomBytes } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const mode = process.argv.find(value => value.startsWith('--probe-mode='))?.slice('--probe-mode='.length) || 'default';
const run = path.join(root, 'artifacts', 'local', 'offscreen-probe', mode + '-run-' + new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-'));
fs.mkdirSync(run, { recursive: true });
app.setPath('userData', path.join(run, 'profile'));
const result = {
  probeSha256: createHash('sha256').update(fs.readFileSync(__filename)).digest('hex'),
  startedAt: new Date().toISOString(), platform: process.platform, architecture: process.arch,
  versions: process.versions, expected: { width: 640, height: 360, bgraBytes: 640 * 360 * 4 },
  mode, settings: { show: false, offscreen: true, hardwareAcceleration: 'default-enabled', backgroundThrottling: false, sandbox: true, contextIsolation: true },
  paintCount: 0, paints: [], actions: [], samples: [], rendererMessages: [], errors: [],
};
let win, finished = false;
const began = performance.now();
const ms = () => Math.round((performance.now() - began) * 100) / 100;
function recordAction(action, extra = {}) {
  result.actions.push({ atMs: ms(), action, paintCount: result.paintCount, ...extra });
}
function snapshot(action) {
  recordAction(action, { isPainting: win.webContents.isPainting(), isOffscreen: win.webContents.isOffscreen(), frameRate: win.webContents.getFrameRate(), contentSize: win.getContentSize(), visible: win.isVisible(), zoomFactor: win.webContents.getZoomFactor() });
}
function done(error) {
  if (finished) return;
  finished = true;
  if (error) result.errors.push(String(error.stack || error));
  result.finishedAt = new Date().toISOString();
  result.elapsedMs = ms();
  fs.writeFileSync(path.join(run, 'evidence.json'), JSON.stringify(result, null, 2) + '\n');
  console.log('OFFSCREEN_PROBE ' + JSON.stringify({ run, paintCount: result.paintCount, firstPaint: result.paints[0], lastPaint: result.paints.at(-1), rendererState: result.rendererState, errors: result.errors }));
  if (win && !win.isDestroyed()) win.destroy();
  app.quit();
}
app.whenReady().then(async () => {
  result.displays = screen.getAllDisplays().map(display => ({ id: display.id, scaleFactor: display.scaleFactor, bounds: display.bounds }));
  result.gpuFeatureStatus = app.getGPUFeatureStatus();
  win = new BrowserWindow({
    show: false, width: 640, height: 360, useContentSize: true, frame: false, backgroundColor: '#112233',
    ...(mode === 'fixed' ? { resizable: false } : {}),
    ...(mode === 'thick-frame-false' ? { thickFrame: false } : {}),
    webPreferences: { offscreen: true, backgroundThrottling: false, contextIsolation: true, nodeIntegration: false, sandbox: true, devTools: false },
  });
  const contents = win.webContents;
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  contents.setFrameRate(15);
  contents.on('render-process-gone', (_event, details) => result.errors.push(JSON.stringify(details)));
  contents.on('console-message', (_event, ...args) => {
    result.rendererMessages.push(args.map(value => typeof value === 'object' ? { message: value?.message, level: value?.level } : value));
  });
  contents.on('paint', (_event, dirty, image) => {
    result.paintCount++;
    try {
      if (result.paints.length < 25) {
        const normal = image.toBitmap(), one = image.toBitmap({ scaleFactor: 1 });
        const resized = image.resize({ width: 640, height: 360, quality: 'good' });
        result.paints.push({
          atMs: ms(), count: result.paintCount, dirty, isPainting: contents.isPainting(),
          defaultSize: image.getSize(), scaleOneSize: image.getSize(1), scaleFactors: image.getScaleFactors(),
          defaultBytes: normal.length, scaleOneBytes: one.length,
          representations: image.getScaleFactors().map(scaleFactor => ({ scaleFactor, size: image.getSize(scaleFactor), bytes: image.toBitmap({ scaleFactor }).length })),
          resizedSize: resized.getSize(), resizedBytes: resized.toBitmap({ scaleFactor: 1 }).length,
          defaultSha256: createHash('sha256').update(normal).digest('hex'), firstBgra: [...normal.subarray(0, 16)],
        });
      }
      if (result.paintCount === 4) {
        const sample = path.join(run, 'sample.png'); fs.writeFileSync(sample, image.toPNG({ scaleFactor: 1 })); result.samples.push(sample);
        const resizedSample = path.join(run, 'sample-resized-640x360.png'); fs.writeFileSync(resizedSample, image.resize({ width: 640, height: 360, quality: 'good' }).toPNG({ scaleFactor: 1 })); result.samples.push(resizedSample);
      }
    } catch (error) { result.errors.push(String(error.stack || error)); }
  });
  snapshot('created-default-painting');
  if (mode === 'set-content') { win.setContentSize(640, 360); snapshot('setContentSize-after-constructor'); }
  const nonce = randomBytes(18).toString('base64');
  const html = `<!doctype html><html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'"><meta name="viewport" content="width=device-width,initial-scale=1"><style nonce="${nonce}">html,body{margin:0;width:100%;height:100%;overflow:hidden}canvas{display:block;width:640px;height:360px}</style><canvas id="canvas" width="640" height="360"></canvas><script nonce="${nonce}">
const canvas=document.getElementById('canvas'),ctx=canvas.getContext('2d');window.__probe={frames:0,started:performance.now()};
function draw(){const t=++window.__probe.frames;ctx.fillStyle='rgb('+(t*7%255)+',32,60)';ctx.fillRect(0,0,320,180);ctx.fillStyle='#00ff00';ctx.fillRect(320,0,320,180);ctx.fillStyle='#0000ff';ctx.fillRect(0,180,320,180);ctx.fillStyle='#ffffff';ctx.fillRect(320,180,320,180);ctx.fillStyle='#000000';ctx.font='24px sans-serif';ctx.fillText('FRAME '+t,340,240);requestAnimationFrame(draw)}draw();console.log('PROBE_RENDERER '+JSON.stringify({dpr:devicePixelRatio,width:innerWidth,height:innerHeight,canvasWidth:canvas.width,canvasHeight:canvas.height}));
</script></html>`;
  await contents.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  snapshot('did-finish-load');
  if (mode === 'set-content') { win.setContentSize(640, 360); snapshot('setContentSize-after-load'); }
  setTimeout(() => {
    snapshot('750ms');
    if (result.paintCount === 0) { contents.startPainting(); contents.invalidate(); snapshot('explicit-startPainting-and-invalidate'); }
  }, 750);
  setTimeout(() => {
    snapshot('1500ms');
    if (result.paintCount === 0) { contents.stopPainting(); contents.startPainting(); contents.invalidate(); snapshot('stop-start-invalidate'); }
  }, 1500);
  setTimeout(async () => {
    try {
      snapshot('2500ms');
      result.gpuFeatureStatusAfterRendering = app.getGPUFeatureStatus();
      result.hardwareAccelerationEnabled = typeof app.isHardwareAccelerationEnabled === 'function' ? app.isHardwareAccelerationEnabled() : 'API unavailable';
      result.rendererState = await contents.executeJavaScript('({width:innerWidth,height:innerHeight,dpr:devicePixelRatio,visibility:document.visibilityState,frames:window.__probe.frames,canvas:document.getElementById("canvas").getBoundingClientRect().toJSON()})');
    } catch (error) { result.errors.push(String(error)); }
  }, 2500);
  setTimeout(() => done(), 3000);
}).catch(done);
process.on('uncaughtException', done);
