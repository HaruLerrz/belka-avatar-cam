import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {SignalArtifacts, signalArtifactEvent, shouldFreezeFrame} from '../src/signal-artifacts.js';

const hash = (a: Uint8Array | Uint8ClampedArray) => createHash('sha256').update(a).digest('hex');
function input(width = 128, height = 96): Uint8ClampedArray {
  const result = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) result.set([(x * 19 + y * 11) % 256, (x * 3 + y * 7) % 256, (x * 13 + y * 31) % 256, (x + y * 3) % 256], (y * width + x) * 4);
  return result;
}
function firstEvent(seed: number, kind: 'block-corruption' | 'freeze', width = 128, height = 96) {
  for (let ms = 12000; ms < 40000; ms += 10) {
    const event = signalArtifactEvent(ms / 1000, seed, width, height);
    if (event.kind === kind) return event;
  }
  throw new Error('Expected sparse event');
}

test('disabled by default, quiet frames byte exact, fresh result and original input preserved', () => {
  const defaults = new SignalArtifacts(); assert.equal(defaults.width, 1280); assert.equal(defaults.height, 720); assert.equal(defaults.enabled, false);
  const original = input(), copy = original.slice(), activeTime = firstEvent(17, 'block-corruption').startSeconds;
  for (const time of [0, activeTime, 8000]) {
    const result = new SignalArtifacts({width: 128, height: 96, seed: 17}).process(original, time);
    assert.deepEqual(result, copy); assert.notEqual(result.buffer, original.buffer);
  }
  assert.deepEqual(new SignalArtifacts({width: 128, height: 96, enabled: true}).process(original, 1), copy);
  assert.deepEqual(original, copy);
});

test('sparse half-open events start after warm-up and freeze is advice without image history', () => {
  for (let seed = 0; seed < 40; seed++) {
    for (let t = 0; t < 12; t += .125) {assert.equal(signalArtifactEvent(t, seed).kind, 'quiet'); assert.equal(shouldFreezeFrame(t, seed), false);}
    const block = firstEvent(seed, 'block-corruption'), freeze = firstEvent(seed, 'freeze');
    assert.ok(block.startSeconds >= 12); assert.ok(block.endSeconds - block.startSeconds >= .119999); assert.ok(block.endSeconds - block.startSeconds <= .240001);
    assert.ok(freeze.startSeconds >= 18); assert.ok(freeze.endSeconds - freeze.startSeconds >= .149999); assert.ok(freeze.endSeconds - freeze.startSeconds <= .400001);
    assert.equal(signalArtifactEvent(block.startSeconds - .001, seed).kind, 'quiet'); assert.equal(signalArtifactEvent(block.startSeconds, seed).kind, 'block-corruption'); assert.equal(signalArtifactEvent(block.endSeconds, seed).kind, 'quiet');
    assert.equal(shouldFreezeFrame(freeze.startSeconds - .001, seed), false); assert.equal(shouldFreezeFrame(freeze.startSeconds, seed), true); assert.equal(shouldFreezeFrame(freeze.endSeconds, seed), false);
    const original = input(); assert.deepEqual(new SignalArtifacts({width: 128, height: 96, seed, enabled: true}).process(original, freeze.startSeconds), original);
  }
});

test('every sliding 30-second window has at most .64 seconds combined event duty', () => {
  for (let seed = 0; seed < 30; seed++) {
    const intervals: [number, number][] = [];
    for (let cycle = 0; cycle < 8; cycle++) for (const kind of ['block-corruption', 'freeze'] as const) {
      // The helper scans one cycle; use a direct scan at each later cycle to include its independently seeded schedule.
      let found = false;
      for (let ms = 12000; ms < 40000; ms += 20) {
        const current = signalArtifactEvent(cycle * 64 + ms / 1000, seed);
        if (current.kind === kind) {intervals.push([current.startSeconds, current.endSeconds]); found = true; break;}
      }
      assert.ok(found);
    }
    for (const start of intervals.flatMap(([a, b]) => [a, b, a - 30, b - 30])) {
      const duty = intervals.reduce((sum, [a, b]) => sum + Math.max(0, Math.min(b, start + 30) - Math.max(a, start)), 0);
      assert.ok(duty <= .640001, `${seed}: ${duty}`);
    }
  }
});

test('one bounded 16-pixel aligned rectangle changes RGB locally and preserves alpha everywhere', () => {
  for (const [width, height] of [[64,64], [127,91], [128,96], [1280,720], [3840,2160]] as const) {
    for (let seed = 0; seed < 20; seed++) {
      const e = firstEvent(seed, 'block-corruption', width, height); assert.equal(e.kind, 'block-corruption'); if (e.kind !== 'block-corruption') continue;
      const r = e.rectangle; for (const v of [r.x, r.y, r.width, r.height]) assert.equal(v % 16, 0);
      assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.width <= width && r.y + r.height <= height); assert.ok(r.width * r.height <= width * height * .075);
    }
  }
  const width = 1280, height = 720, seed = 17, original = input(width, height), before = hash(original), e = firstEvent(seed, 'block-corruption', width, height);
  if (e.kind !== 'block-corruption') throw new Error('Not block event');
  const output = new SignalArtifacts({width, height, seed, enabled: true}).process(original, e.startSeconds), r = e.rectangle;
  let changed = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4; assert.equal(output[i + 3], original[i + 3]);
    const inRect = x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height;
    for (let c = 0; c < 3; c++) if (output[i + c] !== original[i + c]) {changed++; assert.ok(inRect);}
  }
  assert.ok(changed > 0); assert.equal(hash(original), before); assert.equal(output.length, original.length);
});

test('same seed and shared content time are pixel identical regardless of calls and instance histories', () => {
  const original = input(), seed = 17, time = firstEvent(seed, 'block-corruption').startSeconds;
  const a = new SignalArtifacts({width: 128, height: 96, seed, enabled: true}), b = new SignalArtifacts({width: 128, height: 96, seed, enabled: true});
  const expected = hash(a.process(original, time));
  for (let i = 0; i < 45; i++) {a.process(input(), i / 8); b.process(input(), 200 - i);}
  assert.equal(hash(a.process(original, time)), expected); assert.equal(hash(b.process(original, time)), expected);
  a.process(input(128, 96).fill(0), time); assert.equal(hash(a.process(original, time)), expected);
});

test('session seeds vary event timing, position and pixel pattern instead of synchronizing a class', () => {
  const signatures = new Set<string>();
  for (let seed = 1; seed <= 15; seed++) {const event = firstEvent(seed, 'block-corruption', 1280, 720); signatures.add(JSON.stringify(event));}
  assert.equal(signatures.size, 15);
  const frames = new Set<string>(), original = input();
  for (let seed = 1; seed <= 15; seed++) {const e = firstEvent(seed, 'block-corruption'); frames.add(hash(new SignalArtifacts({width: 128, height: 96, seed, enabled: true}).process(original, e.startSeconds)));}
  assert.equal(frames.size, 15);
});

test('4, 6 and 8 FPS producers retain a large majority of byte-exact scene frames', () => {
  const original = input(), seed = 39, sensor = new SignalArtifacts({width: 128, height: 96, seed, enabled: true});
  for (const fps of [4,6,8]) {
    let quiet = 0, nonQuiet = 0;
    for (let frame = 0; frame < fps * 600; frame++) {
      const time = frame / fps, e = signalArtifactEvent(time, seed, 128, 96);
      if (e.kind === 'quiet') quiet++; else nonQuiet++;
      if (frame % fps === 0 || e.kind !== 'quiet') {
        const out = sensor.process(original, time);
        if (e.kind !== 'block-corruption') assert.deepEqual(out, original);
      }
      assert.equal(shouldFreezeFrame(time, seed), e.kind === 'freeze');
    }
    assert.ok(quiet / (quiet + nonQuiet) > .98);
  }
});

test('flat neutral colour has no artificial global darkening, line pattern or geometry change', () => {
  const original = new Uint8ClampedArray(128 * 96 * 4); for (let i = 0; i < original.length; i += 4) original.set([128,128,128,255], i);
  const seed = 17, time = firstEvent(seed, 'block-corruption').startSeconds;
  assert.deepEqual(new SignalArtifacts({width: 128, height: 96, seed, enabled: true}).process(original, time), original);
});

test('invalid RGBA dimensions, seed and time fail explicitly', () => {
  for (const options of [{width: 63}, {height: 63}, {width: 3841}, {height: 2161}, {width: 64.2}, {seed: Infinity}, {seed: .5}, {enabled: 'yes'}]) assert.throws(() => new SignalArtifacts(options as any));
  const a = new SignalArtifacts({width: 128, height: 96}); assert.throws(() => a.process(new Uint8Array(4), 0), /dimensions/);
  for (const value of [NaN, Infinity, -1, Number.MAX_VALUE]) {assert.throws(() => a.process(input(), value), /time/); assert.throws(() => shouldFreezeFrame(value, 1), /time/);}
  assert.throws(() => shouldFreezeFrame(0, 1.2), /seed/); assert.throws(() => signalArtifactEvent(0, 1, 1, 720), /dimensions/);
});
