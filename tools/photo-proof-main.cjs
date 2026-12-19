const { app, BrowserWindow } = require('electron');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const folder = path.join(root, 'artifacts/local/photo-proof');
const prefix = process.argv.includes('--fast') ? 'fast-' : '';
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.whenReady().then(async () => {
  const server = http.createServer(async (req, res) => {
    try {
      const pathname = new URL(req.url, 'http://localhost').pathname;
      if (pathname === '/') { res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' blob:; img-src 'self' blob: data:; media-src 'self' blob:; worker-src 'self' blob:;"); res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><title>Real photo proof</title><script type="module" src="/runner.js"></script>'); return; }
      let file;
      if (pathname === '/runner.js') file = path.join(folder, 'runner.js');
      else if (pathname === '/recording.webm') file = path.join(folder, 'idle-and-actions-60s.webm');
      else if (pathname === '/photo.jpg') file = path.join(folder, 'nasa-KSC-99pp0310.jpg');
      else if (pathname === '/face.task') file = path.join(root, 'local-data/models/face_landmarker.task');
      else if (pathname === '/segment.tflite') file = path.join(root, 'local-data/models/selfie_multiclass_256x256.tflite');
      else if (pathname.startsWith('/wasm/') && /^\/wasm\/[\w.-]+$/.test(pathname)) file = path.join(root, 'node_modules/@mediapipe/tasks-vision/wasm', path.basename(pathname));
      else { res.writeHead(404); res.end(); return; }
      res.setHeader('Content-Type', file.endsWith('.wasm') ? 'application/wasm' : file.endsWith('.js') ? 'text/javascript' : file.endsWith('.webm') ? 'video/webm' : 'application/octet-stream');
      res.end(await fs.readFile(file));
    } catch (error) { res.writeHead(500); res.end(String(error)); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const win = new BrowserWindow({ show: false, width: 1024, height: 768, webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  win.webContents.on('console-message', (_, level, message) => console.log('[renderer]', message));
  try {
    await win.loadURL('http://127.0.0.1:' + server.address().port + '/' + (prefix ? '?fast' : ''));
    for (let tries = 0; tries < 100; tries++) {
      if (await win.webContents.executeJavaScript('typeof window.runPhotoProof === "function"')) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    if (process.argv.includes('--review-video')) {
      const recordingInfo = JSON.parse(await fs.readFile(path.join(folder, 'diagnostics.json'), 'utf8')).recording;
      const random = n => { let x = n | 0; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; };
      const blinkPeaks = Array.from({ length: 10 }, (_, block) => Math.round((block * 6 + 2.1 + random(recordingInfo.seed ^ (block + 1) * 7919) * 2.9 + 0.115) * 1000) / 1000);
      const reviewTimes = [...new Set([0.25, 12.6, 24, 34, 44.2, 56, ...blinkPeaks.flatMap(t => [Math.max(0.1, t - 0.08), t, t + 0.08].map(n => Math.round(n * 1000) / 1000))])].sort((a, b) => a - b);
      const reviewed = await win.webContents.executeJavaScript(`(async () => {
        const video = document.createElement('video'); video.muted = true; video.preload = 'auto'; video.src = '/recording.webm';
        await new Promise((resolve, reject) => { video.onloadedmetadata = resolve; video.onerror = () => reject(new Error('Video decode failed')); });
        const canvas = document.createElement('canvas'); canvas.width = video.videoWidth; canvas.height = video.videoHeight;
        const frames = {}, actualMediaTimes = {};
        for (const t of ${JSON.stringify(reviewTimes)}) {
          const presented = new Promise(resolve => video.requestVideoFrameCallback((_, metadata) => resolve(metadata.mediaTime)));
          video.currentTime = t; await new Promise(resolve => { video.onseeked = resolve; });
          actualMediaTimes[String(t)] = await presented;
          canvas.getContext('2d').drawImage(video, 0, 0); frames[String(t)] = canvas.toDataURL('image/png');
        }
        return JSON.stringify({ frames, actualMediaTimes, width: canvas.width, height: canvas.height, duration: Number.isFinite(video.duration) ? video.duration : null, durationMetadata: Number.isFinite(video.duration) ? 'finite' : 'streaming-webm-unbounded' });
      })()`);
      const data = JSON.parse(reviewed);
      for (const [name, dataUrl] of Object.entries(data.frames)) await fs.writeFile(path.join(folder, 'video-' + name + 's.png'), Buffer.from(dataUrl.split(',')[1], 'base64'));
      await fs.writeFile(path.join(folder, 'video-decode.json'), JSON.stringify({ width: data.width, height: data.height, duration: data.duration, durationMetadata: data.durationMetadata, sampledSeconds: Object.keys(data.frames), scheduledBlinkPeaks: blinkPeaks, actualMediaTimes: data.actualMediaTimes }, null, 2) + '\n');
      console.log(JSON.stringify({ videoDecoded: true, width: data.width, height: data.height, duration: data.duration })); return;
    }
    const serialized = await win.webContents.executeJavaScript('window.runPhotoProof().then(result => JSON.stringify(result)).catch(error => JSON.stringify({proofError: String(error), stack: error.stack}))');
    const result = JSON.parse(serialized);
    if (result.proofError) throw new Error(result.proofError + '\n' + result.stack);
    for (const [name, dataUrl] of Object.entries(result.frames)) await fs.writeFile(path.join(folder, prefix + name + '.png'), Buffer.from(dataUrl.split(',')[1], 'base64'));
    await fs.writeFile(path.join(folder, prefix + 'idle-and-actions-60s.webm'), Buffer.from(result.recording.split(',')[1], 'base64'));
    await fs.writeFile(path.join(folder, prefix + 'diagnostics.json'), JSON.stringify(result.diagnostics, null, 2) + '\n');
    console.log(JSON.stringify({ ok: true, folder, changedInMask: result.diagnostics.changedInMask, changedOutsideMask: result.diagnostics.changedOutsideMask, metrics: result.diagnostics.prepared.metrics, recording: result.diagnostics.recording }));
    if (result.diagnostics.changedOutsideMask !== 0 || result.diagnostics.changedInMask === 0) process.exitCode = 1;
  } catch (error) { console.error(String(error), error?.stack); process.exitCode = 1; }
  finally { win.destroy(); server.close(); app.exit(process.exitCode || 0); }
}).catch(error => { console.error(error); app.exit(1); });
