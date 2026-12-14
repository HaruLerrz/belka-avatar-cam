import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleEyeCurves } from '../src/photo-preparation';

test('source eye polygon retains asymmetry and closes both 24-sample corners', () => {
  const curves = sampleEyeCurves([[10, 20], [15, 16], [22, 17], [30, 21], [23, 24], [16, 23]]);
  assert.equal(curves.top.length, 24); assert.equal(curves.bot.length, 24);
  assert.equal(curves.x0, 10); assert.equal(curves.x1, 30);
  assert.equal(curves.top[0], curves.bot[0]); assert.equal(curves.top[23], curves.bot[23]);
  assert.ok(curves.top.every((y, i) => y <= curves.bot[i]!));
  assert.ok(curves.top[7]! < curves.top[17]!);
  assert.ok(Math.max(...curves.bot.map((y, i) => y - curves.top[i]!)) > 5);
});

test('eye sampling rejects nonfinite data, unusable scale and incomplete contours', () => {
  assert.throws(() => sampleEyeCurves([[1, 1], [2, 3]]), /有效座標/);
  assert.throws(() => sampleEyeCurves([[1, 1], [20, NaN], [10, 3]]), /有效座標/);
  assert.throws(() => sampleEyeCurves([[1, 1], [4, 3], [1, 5]]), /眼睛太小/);
});
