import test from 'node:test';
import assert from 'node:assert/strict';
import { MotionController } from '../src/motion-controller.js';
test('same monotonic timestamp has identical motion after 4 FPS and 24 FPS histories', () => {
 const low = new MotionController(4), high = new MotionController(4);
 low.trigger('nod', 1); high.trigger('nod', 1);
 for (let i = 0; i < 10; i++) low.sample(i / 4);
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

test('removed smile is a runtime no-op that cannot replace an active classroom action', () => {
 const actual = new MotionController(19), expected = new MotionController(19);
 actual.trigger('nod', 1); expected.trigger('nod', 1);
 assert.equal(actual.trigger('smile' as never, 1.2), false);
 assert.deepEqual(actual.sample(1.6), expected.sample(1.6));
});

test('all remaining actions keep mouth and smile offsets zero throughout playback', () => {
 for (const action of ['nod', 'look-left', 'look-right', 'neutral'] as const) {
  const controller = new MotionController(27);
  controller.trigger(action, 1);
  for (let tick = 0; tick <= 96; tick++) {
   const parameters = controller.sample(tick / 24);
   assert.equal(parameters.mouthOpen, 0);
   assert.equal(parameters.mouthForm, 0);
   assert.equal(parameters.eyeSmile, 0);
  }
 }
 // Source-photo expressions remain a separate visual/material requirement.
});


test('mesh fallback never pretends talk has authored speech or opens the mouth',()=>{
 const c=new MotionController(9),idle=new MotionController(9);assert.equal(c.trigger('talk',0),false);
 assert.deepEqual(c.sample(1),idle.sample(1));assert.equal(c.sample(2).mouthOpen,0);
});
