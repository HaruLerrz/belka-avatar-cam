import test from 'node:test';
import assert from 'node:assert/strict';
import { assessDetectedSourceFace, assertNeuralSourceGeometry, assertPersonCoverage, landmarksToRig, sampleEyeCurves, SourcePhotoNeedsPreparationError, PhotoExpressionRepairError } from '../src/photo-preparation.js';

const categories = (smile = 0.02) => [
  { categoryName: 'mouthSmileLeft', score: smile }, { categoryName: 'mouthSmileRight', score: smile }, { categoryName: 'jawOpen', score: 0.02 },
];
const oval = [10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109];
const eyes = [[33,7,163,144,145,153,154,155,133,173,157,158,159,160,161,246], [263,249,390,373,374,380,381,382,362,398,384,385,387,388,466]];
function face() {
  const points = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.4, z: 0, visibility: 1 }));
  oval.forEach((index, i) => { const a = -Math.PI / 2 + i / oval.length * 2 * Math.PI; points[index] = { x: 0.5 + 0.25 * Math.cos(a), y: 0.4 + 0.28 * Math.sin(a), z: 0, visibility: 1 }; });
  eyes.forEach((indices, side) => indices.forEach((index, i) => { const a = Math.PI - i / indices.length * 2 * Math.PI; points[index] = { x: (side ? 0.63 : 0.37) + 0.05 * Math.cos(a), y: 0.36 + 0.025 * Math.sin(a), z: 0, visibility: 1 }; }));
  for (const [index, x, y] of [[1,0.5,0.42], [61,0.42,0.53], [291,0.58,0.53], [13,0.5,0.52], [14,0.5,0.525]] as const) points[index] = { x, y, z: 0, visibility: 1 };
  return points;
}
const needs = (reason: string) => (error: unknown): boolean => error instanceof SourcePhotoNeedsPreparationError && error.reason === reason && error.workflowGoal === 'photo-repair';
const technical = (error: unknown): boolean => error instanceof Error && !(error instanceof SourcePhotoNeedsPreparationError);

test('completed no-face and multiple-face detections offer source preparation without mutating reference data', () => {
  const empty = { faceLandmarks: [], faceBlendshapes: [] };
  assert.throws(() => assessDetectedSourceFace(empty), needs('no-reliable-face'));
  const multiple = { faceLandmarks: [face(), face()], faceBlendshapes: [] }, before = structuredClone(multiple);
  assert.throws(() => assessDetectedSourceFace(multiple), needs('multiple-faces'));
  assert.deepEqual(multiple, before);
  const valid = { faceLandmarks: [face()], faceBlendshapes: [{ categories: categories() }] }, saved = structuredClone(valid);
  const accepted = assessDetectedSourceFace(valid);
  assert.equal(accepted.expression.requiresRepair, false); assert.deepEqual(valid, saved);
  assert.notEqual(accepted.face, valid.faceLandmarks[0]); assert.notEqual(accepted.face[0], valid.faceLandmarks[0]![0]);
});

test('malformed and NaN detector data stay technical even when expression has a strong repair signal', () => {
  for (const invalidFace of [face().slice(0, 100), face().map((p, i) => i === 3 ? { ...p, z: NaN } : p), face().map((p, i) => i === 33 ? { ...p, x: Infinity } : p)]) {
    assert.throws(() => assessDetectedSourceFace({ faceLandmarks: [invalidFace], faceBlendshapes: [{ categories: categories(0.9) }] }), technical);
    assert.throws(() => landmarksToRig(invalidFace, 640, 960), technical);
  }
  assert.throws(() => assessDetectedSourceFace({ faceLandmarks: [face()], faceBlendshapes: [{ categories: categories().map(c => ({ ...c, score: NaN })) }] }), technical);
  assert.throws(() => assessDetectedSourceFace({ faceLandmarks: [face()], faceBlendshapes: [] }), technical);
});

test('existing expression errors retain their class and assessment under the new source-error base type', () => {
  assert.throws(() => assessDetectedSourceFace({ faceLandmarks: [face()], faceBlendshapes: [{ categories: categories(0.9) }] }), error => {
    assert.ok(error instanceof PhotoExpressionRepairError); assert.ok(error instanceof SourcePhotoNeedsPreparationError);
    assert.equal(error.name, 'PhotoExpressionRepairError'); assert.equal(error.reason, 'expression'); assert.equal(error.assessment.requiresRepair, true);
    return true;
  });
});

test('finite unusable eyes offer photo preparation while malformed coordinates remain technical', () => {
  assert.throws(() => sampleEyeCurves([[1,1], [4,3], [1,5]]), needs('eyes-too-small'));
  assert.throws(() => sampleEyeCurves([[1,1], [20,1], [10,1]]), needs('eye-geometry'));
  assert.throws(() => sampleEyeCurves([[1,1], [20,NaN], [10,3]]), technical);
  assert.throws(() => sampleEyeCurves([[1,1], [20,3]]), technical);
});

test('strong finite profile, head tilt and cropped geometry preserve the original and offer one source workflow', () => {
  const neutral = face(), saved = structuredClone(neutral);
  assert.deepEqual(landmarksToRig(neutral, 640, 960).image, { width: 640, height: 960 });
  assert.deepEqual(neutral, saved);
  const profile = face(); profile[1] = { x: 0.72, y: 0.42, z: 0, visibility: 1 };
  assert.throws(() => landmarksToRig(profile, 640, 960), needs('profile-view'));
  const tilted = face().map(p => { const x = (p.x - 0.5) * 640, y = (p.y - 0.4) * 960, a = 0.4; return { x: 0.5 + (x * Math.cos(a) - y * Math.sin(a)) / 640, y: 0.4 + (x * Math.sin(a) + y * Math.cos(a)) / 960, z: 0, visibility: 1 }; });
  assert.throws(() => landmarksToRig(tilted, 640, 960), needs('head-tilt'));
  const cropped = face(); cropped[10] = { x: 0.5, y: -0.1, z: 0, visibility: 1 };
  assert.throws(() => landmarksToRig(cropped, 640, 960), needs('cropped-face'));
  assert.throws(() => landmarksToRig(face(), NaN, 960), technical);
});

test('finite unsuitable subject coverage offers source preparation and corrupt model numbers do not', () => {
  assert.doesNotThrow(() => assertPersonCoverage(0.5));
  for (const value of [0.01, 0.995]) assert.throws(() => assertPersonCoverage(value), needs('subject-separation'));
  for (const value of [NaN, Infinity, -0.1, 1.1]) assert.throws(() => assertPersonCoverage(value), technical);
});


function neuralFace(){
 const points=face();
 for(const [i,x,y] of [[33,.32,.36],[133,.42,.36],[159,.37,.35],[145,.37,.37],[263,.58,.36],[362,.68,.36],[386,.63,.35],[374,.63,.37]] as const)points[i]={x,y,z:0,visibility:1};
 return points;
}

test('camera flow rejects a source that only appears distant before portrait crop; generic rig geometry stays usable', () => {
  const input = {faceLandmarks:[neuralFace()],faceBlendshapes:[{categories:categories()}]}, before = structuredClone(input);
  assert.doesNotThrow(() => assessDetectedSourceFace(input));
  assert.throws(() => assessDetectedSourceFace(input, {width:640,height:960}), needs('framing'));
  assert.deepEqual(input,before);
  const farther = neuralFace().map(p => ({...p,x:.52+(p.x-.5)*.43,y:.59+(p.y-.4)*.65}));
  assert.doesNotThrow(() => assessDetectedSourceFace({faceLandmarks:[farther],faceBlendshapes:[{categories:categories()}]}, {width:1280,height:720}));
});


test('a low jaw score cannot bypass the neural worker pixel mouth gate',()=>{
 const open=neuralFace();open[14]={...open[14]!,y:.57};
 assert.doesNotThrow(()=>assessDetectedSourceFace({faceLandmarks:[open],faceBlendshapes:[{categories:categories()}]}));
 assert.throws(()=>assertNeuralSourceGeometry(open,640,360),needs('expression'));
 assert.doesNotThrow(()=>assertNeuralSourceGeometry(neuralFace(),640,360));
 const closed=neuralFace();closed[159]={...closed[145]!};assert.throws(()=>assertNeuralSourceGeometry(closed,640,360),needs('eye-geometry'));
 const malformed=neuralFace();malformed[14]={...malformed[14]!,x:NaN};assert.throws(()=>assertNeuralSourceGeometry(malformed,640,360),technical);
});
