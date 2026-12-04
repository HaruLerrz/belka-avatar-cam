import test from 'node:test';
import assert from 'node:assert/strict';
import { MotionController } from '../src/motion-controller.js';
test('same monotonic timestamp has identical motion after different output FPS histories', () => {
 const low = new MotionController(4), high = new MotionController(4);
 low.trigger('nod', 1); high.trigger('nod', 1);
 for (let i = 0; i < 23; i++) low.sample(i / 10);
 for (let i = 0; i < 55; i++) high.sample(i / 24);
 assert.deepEqual(low.sample(2.3), high.sample(2.3));
});
test('held-key repeat is bounded, actions return to idle, neutral fades rather than snaps', () => {
 const c = new MotionController(9), idle = new MotionController(9);
 assert.equal(c.trigger('look-right', 1), true); assert.equal(c.trigger('look-right', 1.01), false);
 const before = c.sample(1.5).gazeX!; c.trigger('neutral', 1.5);
 assert.equal(c.sample(1.5).gazeX, before);
 assert.deepEqual(c.sample(2), idle.sample(2));
 assert.deepEqual(c.sample(30000), idle.sample(30000));
});
test('idle never opens mouth or shifts whole body and remains bounded over a minute', () => {
 const c = new MotionController(3); let blinked = false;
 for (let i = 0; i < 900; i++) { const p = c.sample(i / 15); assert.equal(p.mouthOpen, 0); assert.equal(p.bodyAngleX, 0); assert.ok(Math.abs(p.angleX!) <= 0.73); blinked ||= p.eyeLOpen! < 0.4; }
 assert.ok(blinked);
 assert.throws(() => c.sample(Infinity), RangeError);
});
