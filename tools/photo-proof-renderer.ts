import { preparePhoto } from '../packages/avatar-core/src/photo-preparation';
import { createMeshAvatar } from 'mesh-avatar';
import { MotionController } from '../packages/avatar-core/src/motion-controller';

declare global { interface Window { runPhotoProof: () => Promise<unknown>; } }
const image = (url: string): Promise<HTMLImageElement> => new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error('Image load failed: ' + url)); i.src = url; });
window.runPhotoProof = async () => {
  const photo = await image('/photo.jpg');
  const source = document.createElement('canvas');
  const scale = Math.min(1, 960 / photo.naturalHeight, 1280 / photo.naturalWidth);
  source.width = Math.round(photo.naturalWidth * scale); source.height = Math.round(photo.naturalHeight * scale);
  source.getContext('2d')!.drawImage(photo, 0, 0, source.width, source.height);
  const prepared = await preparePhoto(source, { faceModelUrl: '/face.task', segmentationModelUrl: '/segment.tflite', wasmRoot: '/wasm', onProgress: stage => console.log(stage) });
  const canvas = document.createElement('canvas'); canvas.width = source.width; canvas.height = source.height; canvas.style.cssText = `position:absolute;left:-10000px;top:0;width:${source.width}px;height:${source.height}px`; document.body.append(canvas);
  const avatar = await createMeshAvatar(canvas, { rig: prepared.rig, assets: prepared.assets, manual: true, fit: 'contain', padTop: 0, padSide: 0, preserveMouthForm: true });
  avatar.setAutoIdle(false); avatar.setAutoMotion(false); avatar.setSwayGain(0);
  const mask = await image(prepared.composition.motionMaskUrl);
  const output = document.createElement('canvas'); output.width = source.width; output.height = source.height;
  const cutout = document.createElement('canvas'); cutout.width = source.width; cutout.height = source.height;
  const ctx = output.getContext('2d')!, cut = cutout.getContext('2d')!;
  const frames: Record<string, string> = {};
  const snapshots: { name: string; params: Record<string, number> }[] = [
    { name: 'controller-blink', params: new MotionController(237310883).sample(3.280885674254969, true) },
    { name: 'neutral', params: { angleX: 0, angleY: 0, angleZ: 0, breath: 0, bodyAngleX: 0, bodyAngleZ: 0, eyeLOpen: 1, eyeROpen: 1, eyeOpen: 1, gazeX: 0, gazeY: 0, mouthOpen: 0 } },
    { name: 'blink', params: { angleX: 0, angleY: 0, angleZ: 0, breath: 0, bodyAngleX: 0, bodyAngleZ: 0, eyeLOpen: 0.04, eyeROpen: 0.04, eyeOpen: 0.04, gazeX: 0, gazeY: 0, mouthOpen: 0 } },
    { name: 'nod', params: { angleX: 0, angleY: -7, angleZ: 1, breath: 0.15, bodyAngleX: 0, bodyAngleZ: 0, eyeLOpen: 1, eyeROpen: 1, eyeOpen: 1, gazeX: 0, gazeY: 0, mouthOpen: 0 } },
    { name: 'gaze', params: { angleX: 2, angleY: 0, angleZ: 0, breath: 0.1, bodyAngleX: 0, bodyAngleZ: 0, eyeLOpen: 1, eyeROpen: 1, eyeOpen: 1, gazeX: 0.6, gazeY: 0, mouthOpen: 0 } },
  ];
  let changedInMask = 0, changedOutsideMask = 0;
  const reference = source.getContext('2d')!.getImageData(0, 0, source.width, source.height).data;
  const maskCanvas = document.createElement('canvas'); maskCanvas.width = source.width; maskCanvas.height = source.height; maskCanvas.getContext('2d')!.drawImage(mask, 0, 0);
  const maskPixels = maskCanvas.getContext('2d')!.getImageData(0, 0, source.width, source.height).data;
  for (const snapshot of snapshots) {
    avatar.setParameters(snapshot.params, 1); avatar.advance(1 / 15, 60);
    ctx.globalCompositeOperation = 'source-over'; ctx.drawImage(source, 0, 0);
    cut.globalCompositeOperation = 'source-over'; cut.clearRect(0, 0, source.width, source.height); cut.drawImage(canvas, 0, 0, source.width, source.height);
    cut.globalCompositeOperation = 'destination-in'; cut.drawImage(mask, 0, 0); cut.globalCompositeOperation = 'source-over';
    ctx.drawImage(cutout, 0, 0);
    frames[snapshot.name] = output.toDataURL('image/png');
    if (snapshot.name === 'nod') {
      const actual = ctx.getImageData(0, 0, source.width, source.height).data;
      for (let i = 0; i < actual.length; i += 4) {
        if (Math.abs(actual[i]! - reference[i]!) + Math.abs(actual[i + 1]! - reference[i + 1]!) + Math.abs(actual[i + 2]! - reference[i + 2]!) > 4) {
          if (maskPixels[i + 3] === 0) changedOutsideMask++; else changedInMask++;
        }
      }
    }
  }
  frames['source'] = source.toDataURL('image/png'); frames['mask'] = maskCanvas.toDataURL('image/png'); frames['runtime'] = canvas.toDataURL('image/png');
  const recordingSeconds = new URLSearchParams(location.search).has('fast') ? 1 : 60;
  const sessionRandom = crypto.getRandomValues(new Uint32Array(2));
  const recordingFps = 7 + sessionRandom[0]! % 18, seed = sessionRandom[1]!;
  const controller = new MotionController(seed);
  const stream = output.captureStream(0);
  const recordingTrack = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack;
  const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm;codecs=vp8';
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 1500000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
  const stopped = new Promise<void>((resolve, reject) => { recorder.onstop = () => resolve(); recorder.onerror = () => reject(new Error('Recording failed')); });
  const started = performance.now();
  let renderedFrames = 0, lastTime = 0, action = -1;
  const phases = [{ at: 12, name: 'nod' }, { at: 23, name: 'look-left' }, { at: 33, name: 'look-right' }, { at: 43, name: 'neutral' }] as const;
  recorder.start(1000);
  await new Promise<void>(resolve => {
    const timer = setInterval(() => {
      const t = (performance.now() - started) / 1000;
      if (t >= recordingSeconds) { clearInterval(timer); resolve(); return; }
      if (action + 1 < phases.length && t >= phases[action + 1]!.at) { action++; controller.trigger(phases[action]!.name, t); }
      avatar.setParameters(controller.sample(t, prepared.capabilities.blink), 1);
      // Continuous monotonic controller time controls motion; fixed physics substeps
      // are independent of the randomly selected output frame rate.
      avatar.advance(Math.max(1 / 120, t - lastTime), 120); lastTime = t;
      ctx.globalCompositeOperation = 'source-over'; ctx.drawImage(source, 0, 0);
      cut.globalCompositeOperation = 'source-over'; cut.clearRect(0, 0, source.width, source.height); cut.drawImage(canvas, 0, 0, source.width, source.height);
      cut.globalCompositeOperation = 'destination-in'; cut.drawImage(mask, 0, 0); cut.globalCompositeOperation = 'source-over'; ctx.drawImage(cutout, 0, 0);
      recordingTrack.requestFrame(); renderedFrames++;
    }, 1000 / recordingFps);
  });
  recorder.stop(); await stopped; stream.getTracks().forEach(track => track.stop());
  const recording = new Blob(chunks, { type: mimeType });
  const recordingDataUrl = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error); reader.readAsDataURL(recording); });
  const result = { frames, recording: recordingDataUrl, diagnostics: { prepared: { rig: prepared.rig, regions: prepared.regions, warnings: prepared.warnings, capabilities: prepared.capabilities, metrics: prepared.metrics, sourceSha256: prepared.sourceSha256, cacheKey: prepared.cacheKey }, changedInMask, changedOutsideMask, controllerBlinkInput: snapshots[0]!.params, recording: { seconds: (performance.now() - started) / 1000, recordingFps, seed, renderedFrames, capture: 'explicit-requestFrame', mimeType, bytes: recording.size, actions: phases }, userAgent: navigator.userAgent, evidence: 'real-photo software rendering only; no physical virtual camera or meeting receiver claim' } };
  avatar.destroy(); prepared.release(); return result;
};
