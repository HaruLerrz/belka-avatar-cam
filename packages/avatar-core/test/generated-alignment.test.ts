import assert from 'node:assert/strict';
import test from 'node:test';
import { applySimilarity, fitSimilarityTransform, GeneratedAlignmentError, type AlignmentPoint } from '../src/generated-alignment';
const points: readonly AlignmentPoint[] = [[-24, -3], [-8, 0], [12, 1], [31, -2], [3, 24]];
const transformed = (a: number, b: number, tx: number, ty: number) => points.map(point => applySimilarity(point, { a, b, tx, ty }));

test('similarity alignment recovers scale, rotation and translation without an affine face warp', () => {
  const angle = 0.13, scale = 0.684;
  const target = transformed(Math.cos(angle) * scale, Math.sin(angle) * scale, 17, -9);
  const fit = fitSimilarityTransform(points, target);
  assert.ok(Math.abs(fit.scale - scale) < 1e-12); assert.ok(Math.abs(fit.rotationRadians - angle) < 1e-12);
  assert.ok(Math.abs(fit.tx - 17) < 1e-12); assert.ok(Math.abs(fit.ty + 9) < 1e-12);
  assert.ok(fit.rmsePx < 1e-12); assert.ok(fit.maxErrorPx < 1e-12);
});

test('bounded fit rejects an outlier instead of dragging an eye patch to a changed face', () => {
  const target = transformed(1, 0, 0, 0); target[4] = [target[4]![0] + 25, target[4]![1] - 18];
  assert.throws(() => fitSimilarityTransform(points, target), (error: unknown) => error instanceof GeneratedAlignmentError && error.code === 'alignment-unreliable');
});

test('reflection, degenerate geometry, nonfinite coordinates and unequal anchor counts are refused', () => {
  assert.throws(() => fitSimilarityTransform(points, points.map(([x, y]) => [-x, y])), /不鏡像翻轉/);
  assert.throws(() => fitSimilarityTransform([[0, 0], [1, 0], [2, 0]], [[0, 0], [1, 0], [2, 0]]), /過於集中/);
  assert.throws(() => fitSimilarityTransform(points, points.slice(1)), /定位資料不完整/);
  assert.throws(() => fitSimilarityTransform([[0, 0], [1, NaN], [2, 3]], [[0, 0], [1, 2], [2, 3]]), /定位資料不完整/);
});

test('safety bounds reject large rotation and scale while retaining measurable residuals', () => {
  assert.throws(() => fitSimilarityTransform(points, transformed(0, 1, 0, 0)), /角度改動太大/);
  assert.throws(() => fitSimilarityTransform(points, transformed(9, 0, 0, 0)), /角度改動太大/);
  const noisy = transformed(1, 0, 4, 7); noisy[1] = [noisy[1]![0] + 0.4, noisy[1]![1] - 0.3];
  const fit = fitSimilarityTransform(points, noisy);
  assert.ok(fit.rmsePx > 0); assert.ok(fit.maxErrorPx > fit.rmsePx); assert.equal(fit.anchorErrorsPx.length, points.length);
});
