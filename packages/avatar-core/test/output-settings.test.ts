import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_OUTPUT_SETTINGS, PRESETS, previewConfiguration, validateOutputSettings, type OutputSettings,
} from '../../../apps/desktop/shared.js';

test('default output preserves 1280x720 detail with an independently selectable 4–8 FPS range', () => {
  assert.equal(DEFAULT_OUTPUT_SETTINGS.quality, 'clear');
  assert.equal(DEFAULT_OUTPUT_SETTINGS.fpsMin, 4);
  assert.equal(DEFAULT_OUTPUT_SETTINGS.fpsMax, 8);
  const preview = previewConfiguration({ ...DEFAULT_OUTPUT_SETTINGS });
  assert.deepEqual([preview.width, preview.height], [1280, 720]);
  assert(preview.fps >= 4 && preview.fps <= 8);
  assert.notEqual(DEFAULT_OUTPUT_SETTINGS.fpsMin, DEFAULT_OUTPUT_SETTINGS.fpsMax);
});

test('all presets have preview rates inside their low-FPS range', () => {
  for (const quality of ['economy', 'standard', 'clear'] as const) {
    const preset = PRESETS[quality];
    const preview = previewConfiguration({ quality, bufferMs: 0, fpsMin: preset.min, fpsMax: preset.max });
    assert.deepEqual([preview.width, preview.height], [preset.width, preset.height]);
    assert(preview.fps >= preset.min && preview.fps <= preset.max);
  }
  assert.deepEqual([PRESETS.economy.min, PRESETS.economy.max], [4, 8]);
  assert.deepEqual([PRESETS.standard.min, PRESETS.standard.max], [6, 11]);
  assert.deepEqual([PRESETS.clear.min, PRESETS.clear.max], [4, 8]);
});

test('advanced range accepts 4–24 and clamps preview without changing dimensions', () => {
  const low: OutputSettings = { quality: 'clear', bufferMs: 200, fpsMin: 4, fpsMax: 4 };
  const high: OutputSettings = { quality: 'economy', bufferMs: 100, fpsMin: 24, fpsMax: 24 };
  assert.equal(validateOutputSettings(low).fpsMin, 4);
  assert.equal(validateOutputSettings(high).fpsMax, 24);
  assert.deepEqual(previewConfiguration(low), { width: 1280, height: 720, fps: 4 });
  assert.deepEqual(previewConfiguration(high), { width: 320, height: 180, fps: 24 });
  for (const change of [
    { fpsMin: 3 }, { fpsMax: 25 }, { fpsMin: 9, fpsMax: 8 },
    { fpsMin: 4.5 }, { fpsMax: Infinity }, { fpsMin: NaN },
    { quality: 'invalid' }, { bufferMs: 50 },
  ]) {
    assert.throws(() => validateOutputSettings({ ...DEFAULT_OUTPUT_SETTINGS, ...change } as OutputSettings));
  }
});


test('camera texture and blinking have explicit defaults and reject unsupported settings',()=>{
 const defaults=validateOutputSettings({quality:'clear',bufferMs:0,fpsMin:4,fpsMax:8});assert.equal(defaults.cameraTexture,'webcam');assert.equal(defaults.blinkEnabled,true);
 for(const cameraTexture of ['off','standard','strong','webcam'] as const)assert.equal(validateOutputSettings({...defaults,cameraTexture,blinkEnabled:false}).cameraTexture,cameraTexture);
 assert.throws(()=>validateOutputSettings({...defaults,cameraTexture:'vhs'} as unknown as OutputSettings));
 assert.throws(()=>validateOutputSettings({...defaults,blinkEnabled:'yes'} as unknown as OutputSettings));
});


test('optional signal simulation is disabled by default and accepts only boolean',()=>{const normalized=validateOutputSettings({quality:'clear',bufferMs:0,fpsMin:4,fpsMax:8});assert.equal(normalized.signalArtifacts,false);assert.equal(validateOutputSettings({...normalized,signalArtifacts:true}).signalArtifacts,true);assert.throws(()=>validateOutputSettings({...normalized,signalArtifacts:'true'} as unknown as OutputSettings));});
