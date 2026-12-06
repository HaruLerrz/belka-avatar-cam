import { FaceLandmarker, FilesetResolver, ImageSegmenter, type NormalizedLandmark } from '@mediapipe/tasks-vision';
import { parseRig, type Eye, type Point, type Rig } from 'mesh-avatar';
import type { RegionId } from './asset-plan';
import { assessSourceExpression, PhotoExpressionRepairError, type SourceExpressionAssessment } from './source-expression.js';
import { SourcePhotoNeedsPreparationError } from './source-photo-error.js';
import { assessSourceFraming } from './source-framing.js';
import type {SceneContentRect} from './scene-view.js';
export { SourcePhotoNeedsPreparationError, type SourcePhotoPreparationReason } from './source-photo-error.js';
export { assessSourceExpression, PhotoExpressionRepairError, type SourceExpressionAssessment } from './source-expression.js';

export interface PhotoPreparationOptions {
  faceModelUrl: string;
  segmentationModelUrl: string;
  wasmRoot: string;
  /** Check the actual 16:9 neural viewport before costly segmentation or inference. */
  webcamFraming?: boolean;
  /** Trusted full-scene content inside a letterboxed model canvas; pixel coordinates stay on the full canvas. */
  contentRect?: SceneContentRect;
  onProgress?: (stage: string) => void;
}

export interface PhotoRegion {
  readonly region_id: RegionId;
  readonly box: readonly [number, number, number, number];
  readonly polygon: readonly (readonly [number, number])[];
  readonly geometryConfirmed: true;
  readonly confidence: 'sufficient';
  readonly occluded: false;
}

interface SourceFaceDetection {
  readonly faceLandmarks: readonly (readonly NormalizedLandmark[])[];
  readonly faceBlendshapes: readonly { readonly categories: readonly { categoryName: string; score: number }[] }[];
}
function assertLandmarkData(landmarks: readonly NormalizedLandmark[]): void {
  if (!Array.isArray(landmarks) || landmarks.length < 468 || landmarks.length > 1024)
    throw new Error('本機五官定位資料不完整，請檢查模型後重試，不必重新生成照片。');
  if (landmarks.some(point => !point || !Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.z)
    || Math.abs(point.x) > 10 || Math.abs(point.y) > 10 || Math.abs(point.z) > 10))
    throw new Error('本機五官座標不合法，請檢查模型後重試，不必重新生成照片。');
}
/** Classifies a completed detection only; model loading/runtime errors are deliberately not caught. */
export function assessDetectedSourceFace(result: SourceFaceDetection, framing?: { width: number; height: number }): { face: NormalizedLandmark[]; expression: SourceExpressionAssessment } {
  if (!result || !Array.isArray(result.faceLandmarks) || !Array.isArray(result.faceBlendshapes))
    throw new Error('本機人臉分析結果格式不符，請檢查模型後重試，不必重新生成照片。');
  for (const face of result.faceLandmarks) assertLandmarkData(face);
  if (result.faceLandmarks.length === 0) throw new SourcePhotoNeedsPreparationError('no-reliable-face', '這張照片沒有找到足以可靠備料的人臉；可保留原圖，讓自己的 AI 準備同一人物清楚、中性閉嘴、保留房間的普通鏡頭畫面，或改選照片。');
  if (result.faceLandmarks.length !== 1) throw new SourcePhotoNeedsPreparationError('multiple-faces', '照片中有多張人臉，尚不能確認主要人物；可讓自己的 AI 準備只有本人、人物清楚、中性閉嘴、保留房間的普通鏡頭畫面，不需要自行裁切。');
  const expression = assessSourceExpression(result.faceBlendshapes[0]?.categories ?? []);
  if (expression.requiresRepair) throw new PhotoExpressionRepairError(expression);
  if (framing) assertNeuralSourceGeometry(result.faceLandmarks[0]!, framing.width, framing.height);
  if (framing && assessSourceFraming({ ...framing, landmarks: result.faceLandmarks[0]! }).requiresRepair)
    throw new SourcePhotoNeedsPreparationError('framing', '這張照片轉成鏡頭畫面後，人物會太近、偏上或被裁切。請依下方 3 步，讓自己的 AI 一次整理成較遠、人物偏下、保留房間的普通筆電鏡頭畫面；不需要自行裁切或找背景。');
  return { face: result.faceLandmarks[0]!.map((point: NormalizedLandmark) => ({ ...point })), expression };
}
/** Same pixel-distance gates as the pinned neural worker, checked before downloading or running it. */
export function assertNeuralSourceGeometry(landmarks: readonly NormalizedLandmark[], width: number, height: number): void {
  assertLandmarkData(landmarks);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 2 || height < 2) throw new Error('本機照片尺寸無效，請重新分析。');
  const distance = (a: number, b: number) => Math.hypot((landmarks[a]!.x-landmarks[b]!.x)*(width-1),(landmarks[a]!.y-landmarks[b]!.y)*(height-1));
  const mouthWidth=distance(61,291);
  if(mouthWidth<8)throw new SourcePhotoNeedsPreparationError('face-too-small','嘴部細節太小，尚不能可靠製作動態；請依下方 3 步讓 AI 一次整理清楚的普通鏡頭畫面。');
  if(distance(13,14)/mouthWidth>.08)throw new SourcePhotoNeedsPreparationError('expression','照片中的嘴巴仍有開口，不適合直接製作閉嘴待機。請依下方 3 步讓 AI 同時整理中性閉嘴表情、較遠構圖與房間背景。');
  for(const [top,bottom,left,right] of [[159,145,33,133],[386,374,263,362]]){
    const eyeWidth=distance(left!,right!);
    if(eyeWidth<6)throw new SourcePhotoNeedsPreparationError('eyes-too-small','眼睛細節太小，尚不能可靠製作動態；請依下方 3 步讓 AI 一次整理清楚的普通鏡頭畫面。');
    const ratio=distance(top!,bottom!)/eyeWidth;
    if(!(ratio>.04&&ratio<.7))throw new SourcePhotoNeedsPreparationError('eye-geometry','眼睛開合形狀不適合直接製作動態；請依下方 3 步讓 AI 整理自然睜眼的普通鏡頭畫面。');
  }
}
async function detectSourceFace(source: HTMLCanvasElement, vision: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>, faceModelUrl: string, webcamFraming = false): Promise<{ face: NormalizedLandmark[]; expression: SourceExpressionAssessment }> {
  const detector = await FaceLandmarker.createFromOptions(vision, { baseOptions: { modelAssetPath: faceModelUrl, delegate: 'CPU' }, runningMode: 'IMAGE', numFaces: 2, minFaceDetectionConfidence: 0.6, minFacePresenceConfidence: 0.6, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: false });
  try { return assessDetectedSourceFace(detector.detect(source), webcamFraming ? { width: source.width, height: source.height } : undefined); }
  finally { detector.close(); }
}
/** Recheck cached pixels without rebuilding or replacing the saved rig, source, or generated eye patch. */
export async function inspectPhotoExpression(source: HTMLCanvasElement, options: Pick<PhotoPreparationOptions, 'faceModelUrl' | 'wasmRoot' | 'webcamFraming' | 'contentRect'>): Promise<SourceExpressionAssessment> {
  geometryContentWidth(source.width,source.height,options.contentRect);
  const vision = await FilesetResolver.forVisionTasks(options.wasmRoot);
  return (await detectSourceFace(source, vision, options.faceModelUrl, options.webcamFraming)).expression;
}

export interface PreparedPhoto {
  readonly expression: SourceExpressionAssessment;
  /** A copy of the same detection in original normalized x/y/z coordinates; no second detector run. */
  readonly landmarks: readonly Readonly<NormalizedLandmark>[];
  readonly rig: Rig;
  readonly assets: Record<string, string>;
  readonly regions: readonly PhotoRegion[];
  readonly warnings: string[];
  readonly composition: { readonly mode: 'original-background-fixed-mask'; readonly sourceUrl: string; readonly motionMaskUrl: string; readonly width: number; readonly height: number };
  readonly sourceSha256: string;
  readonly cacheKey: string;
  readonly capabilities: { readonly blink: boolean; readonly mouthOpen: false; readonly gaze: true; readonly nod: true };
  readonly metrics: { readonly width: number; readonly height: number; readonly personCoverage: number; readonly faceCount: 1 };
  /** Revoke object URLs only after destroying the runtime using this preparation. */
  release(): void;
}

export const PHOTO_PREPARATION_VERSION = 'photo-rig-1';
const EYE_SAMPLES = 24;
const EYE_CONTOURS = [
  [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246],
  [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466],
] as const;
const FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
type Rect = [number, number, number, number];
const clamp = (n: number, lo = 0, hi = 1): number => Math.min(hi, Math.max(lo, n));
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const ellipse = (cx: number, cy: number, rx: number, ry: number) => ({ cx, cy, rx: Math.max(1, rx), ry: Math.max(1, ry) });
const mean = (points: readonly Point[]): Point => [points.reduce((s, p) => s + p[0], 0) / points.length, points.reduce((s, p) => s + p[1], 0) / points.length];

function bounds(points: readonly (readonly [number, number])[], width: number, height: number, pad = 0): Rect {
  const x0 = clamp(Math.floor(Math.min(...points.map(p => p[0])) - pad), 0, width - 1);
  const y0 = clamp(Math.floor(Math.min(...points.map(p => p[1])) - pad), 0, height - 1);
  const x1 = clamp(Math.ceil(Math.max(...points.map(p => p[0])) + pad + 1), x0 + 1, width);
  const y1 = clamp(Math.ceil(Math.max(...points.map(p => p[1])) + pad + 1), y0 + 1, height);
  return [x0, y0, x1 - x0, y1 - y0];
}

/** Samples the actual landmark polygon; no hand-authored default eye coordinates. */
export function sampleEyeCurves(opening: readonly Point[]): Pick<Eye, 'x0' | 'x1' | 'top' | 'bot'> {
  if (opening.length < 3 || opening.some(p => p.length !== 2 || p.some(v => !Number.isFinite(v)))) throw new Error('本機眼睛區域沒有有效座標，請檢查模型後重試，不必重新生成照片。');
  const x0 = Math.min(...opening.map(p => p[0]));
  const x1 = Math.max(...opening.map(p => p[0]));
  if (x1 - x0 < 6) throw new SourcePhotoNeedsPreparationError('eyes-too-small', '照片中的眼睛太小，尚不能可靠備料；可讓自己的 AI 準備雙眼清楚、保留房間的正面畫面。');
  if (Math.max(...opening.map(p => p[1])) - Math.min(...opening.map(p => p[1])) < (x1 - x0) * 0.02)
    throw new SourcePhotoNeedsPreparationError('eye-geometry', '眼睛開合或眼區形狀無法確認；可讓自己的 AI 準備雙眼自然睜開、沒有遮擋的中性普通鏡頭畫面。');
  const top: number[] = [], bot: number[] = [];
  for (let i = 0; i < EYE_SAMPLES; i++) {
    const x = mix(x0, x1, clamp(i / (EYE_SAMPLES - 1), 0.0001, 0.9999));
    const ys: number[] = [];
    for (let j = 0; j < opening.length; j++) {
      const a = opening[j]!, b = opening[(j + 1) % opening.length]!;
      if (a[0] !== b[0] && x >= Math.min(a[0], b[0]) && x <= Math.max(a[0], b[0])) ys.push(mix(a[1], b[1], (x - a[0]) / (b[0] - a[0])));
    }
    if (ys.length < 2) throw new SourcePhotoNeedsPreparationError('eye-geometry', '眼區形狀無法確認；可讓自己的 AI 準備雙眼清楚、較正面的中性普通鏡頭畫面。');
    top.push(Math.min(...ys)); bot.push(Math.max(...ys));
  }
  // The corner samples close exactly, as required by the runtime's clipping shader.
  for (const i of [0, EYE_SAMPLES - 1]) top[i] = bot[i] = (top[i]! + bot[i]!) / 2;
  return { x0, x1, top, bot };
}

function curve(values: readonly number[], t: number): number {
  const f = clamp(t) * (EYE_SAMPLES - 1), i = Math.min(EYE_SAMPLES - 2, Math.floor(f));
  return mix(values[i]!, values[i + 1]!, f - i);
}

/** Relative face-size policy excludes known padding; absolute detail gates still use actual pixels. */
function geometryContentWidth(width:number,height:number,rect?:SceneContentRect):number {
  if(rect===undefined)return width;
  if(!rect||typeof rect!=='object'||Array.isArray(rect)||![width,height,rect.x,rect.y,rect.width,rect.height].every(Number.isInteger)||width<1||height<1||rect.x<0||rect.y<0||rect.width<1||rect.height<1||rect.x+rect.width>width||rect.y+rect.height>height)
    throw new Error('完整場景的有效畫布範圍無效，請重新載入來源。');
  return rect.width;
}

export function landmarksToRig(landmarks: readonly NormalizedLandmark[], width: number, height: number, contentRect?:SceneContentRect): Rig {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) throw new Error('本機照片尺寸資料不合法，請重新載入照片。');
  const referenceWidth=geometryContentWidth(width,height,contentRect);
  assertLandmarkData(landmarks);
  const visible = [...EYE_CONTOURS.flat(), ...FACE_OVAL, 61, 291, 13, 14];
  if (visible.some(index => landmarks[index]!.x < -0.03 || landmarks[index]!.x > 1.03 || landmarks[index]!.y < -0.03 || landmarks[index]!.y > 1.03))
    throw new SourcePhotoNeedsPreparationError('cropped-face', '照片中的頭部或五官超出畫面，尚不能可靠備料；可讓自己的 AI 自動整理完整人物與房間構圖，不必自行裁圖。');
  const p = (index: number): Point => {
    const value = landmarks[index]!;
    if (!Number.isFinite(value.x) || !Number.isFinite(value.y)) throw new Error('五官座標不合法，請重試。');
    return [clamp(value.x, 0, 1) * (width - 1), clamp(value.y, 0, 1) * (height - 1)];
  };
  const eyes: Eye[] = EYE_CONTOURS.map(indices => {
    const opening = indices.map(p);
    const center = mean(opening);
    const roi = opening.map(([x, y]): Point => [clamp(center[0] + (x - center[0]) * 1.14, 0, width - 1), clamp(center[1] + (y - center[1]) * 2.2, 0, height - 1)]);
    return { opening, roi, ...sampleEyeCurves(opening) };
  }).sort((a, b) => a.x0 - b.x0);
  const oval = FACE_OVAL.map(p), faceBox = bounds(oval, width, height);
  const [fx, fy, fw, fh] = faceBox, cx = fx + fw / 2, cy = fy + fh / 2;
  if (fw < referenceWidth * 0.12 || fh < 100) throw new SourcePhotoNeedsPreparationError('face-too-small', '照片中的臉部佔比太小；可讓自己的 AI 準備同一人物清楚、中性閉嘴、保留房間的普通鏡頭畫面，由工具處理構圖。');
  const eyeCenters = eyes.map(e => mean(e.opening));
  const roll = Math.abs(Math.atan2(eyeCenters[1]![1] - eyeCenters[0]![1], eyeCenters[1]![0] - eyeCenters[0]![0]));
  if (roll > 0.28) throw new SourcePhotoNeedsPreparationError('head-tilt', '照片頭部傾斜較大；可讓自己的 AI 調整為自然直立、保留房間的正面畫面，不必自行轉正或修圖。');
  const mouthLeft = p(61), mouthRight = p(291), mouthCenter = mean([p(13), p(14)]), nose = p(1);
  const eyeSpan = Math.hypot(eyeCenters[1]![0] - eyeCenters[0]![0], eyeCenters[1]![1] - eyeCenters[0]![1]);
  const eyeWidths = eyes.map(eye => eye.x1 - eye.x0);
  const eyeMidpoint = mean(eyeCenters);
  // Strong finite projection asymmetry is guidance, not a certified pose or occlusion detector.
  if (eyeSpan < 1 || Math.min(...eyeWidths) / Math.max(...eyeWidths) < 0.45 || Math.abs(nose[0] - eyeMidpoint[0]) / eyeSpan > 0.65)
    throw new SourcePhotoNeedsPreparationError('profile-view', '這張照片的側面朝向或五官透視不適合直接備料；可讓自己的 AI 準備同一人物清楚、中性閉嘴、保留房間的普通鏡頭畫面，補齊看不到的細節後仍須本人預覽確認。');
  const eyeArea = (index: number) => { const center = eyeCenters[index]!; return ellipse(center[0], center[1], fw * 0.16, fh * 0.12); };
  const scale = Math.max(0.5, height / 960);
  const chestY = Math.min(height - 2, fy + fh * 1.45), neckY = Math.min(height - 3, fy + fh * 1.1);
  const rig: Rig = {
    version: 1, image: { width, height },
    head: { ...ellipse(cx, cy - fh * 0.12, fw * 0.8, fh * 0.83), shiftX: fw * 0.045, shiftY: fh * 0.035, pivotX: cx, pivotY: neckY, maxRoll: 0.085,
      weightBand: [fy + fh * 0.78, Math.max(fy + fh * 0.79, Math.min(height - 1, fy + fh * 1.24))],
      turnBand: [fy + fh * 0.8, Math.max(fy + fh * 0.81, Math.min(height - 1, fy + fh * 1.3))] },
    body: { pivotX: width / 2, pivotY: height, maxRoll: 0.025,
      breathBand: [Math.min(height - 2, chestY), height], rollBand: [neckY, height],
      chest: ellipse(cx, chestY, fw * 0.8, fh * 0.5), shoulders: [ellipse(cx - fw * 0.7, chestY, fw * 0.35, fh * 0.18), ellipse(cx + fw * 0.7, chestY, fw * 0.35, fh * 0.18)] },
    face: { nose: ellipse(nose[0], nose[1], fw * 0.13, fh * 0.16), mouth: ellipse(mouthCenter[0], mouthCenter[1], fw * 0.2, fh * 0.12),
      eyeA: eyeArea(0), eyeB: eyeArea(1), earL: ellipse(fx, cy, fw * 0.13, fh * 0.18), earR: ellipse(fx + fw, cy, fw * 0.13, fh * 0.18),
      brow: { ...ellipse(cx, (eyeCenters[0]![1] + eyeCenters[1]![1]) / 2 - fh * 0.1, fw * 0.42, fh * 0.1), band: [fy + fh * 0.32, fy + fh * 0.5] },
      jaw: { ...ellipse(cx, fy + fh * 0.86, fw * 0.28, fh * 0.15), band: [mouthCenter[1], Math.max(mouthCenter[1] + 1, fy + fh * 0.92)] } },
    eyes, mouth: { cx: mouthCenter[0], cy: mouthCenter[1], angle: Math.atan2(mouthRight[1] - mouthLeft[1], mouthRight[0] - mouthLeft[0]),
      halfLen: Math.max(2, Math.hypot(mouthRight[0] - mouthLeft[0], mouthRight[1] - mouthLeft[1]) / 2), bow: 0,
      area: { ...ellipse(mouthCenter[0], mouthCenter[1], fw * 0.22, fh * 0.13), angle: 0 } },
    cheeks: [p(50), p(280)], strands: [], accessories: [],
    mesh: { baseCell: Math.max(9, Math.round(16 * scale)), fine: { x0: fx, x1: Math.min(width, fx + fw), y0: fy, y1: Math.min(height, fy + fh), cell: Math.max(4, Math.round(7 * scale)) }, handCell: 10, tasselCell: 8, eyeBallCell: Math.max(2, Math.round(3 * scale)), eyeCell: 2, spriteCell: 4 },
    view: { padTop: 0, padSide: 0, gazeCenter: mean(eyeCenters), irisTravel: Math.max(0.8, Math.min(2.5, fw * 0.008)) },
  };
  return parseRig(rig);
}

function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height; return canvas;
}
function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const value = canvas.getContext('2d', { willReadFrequently: true });
  if (!value) throw new Error('無法建立圖片處理畫布，請重新啟動程式。');
  return value;
}
function pixelCanvas(data: ImageData): HTMLCanvasElement {
  const canvas = makeCanvas(data.width, data.height); context(canvas).putImageData(data, 0, 0); return canvas;
}
function cropImage(data: ImageData, rect: Rect): HTMLCanvasElement {
  const canvas = makeCanvas(rect[2], rect[3]); context(canvas).putImageData(data, -rect[0], -rect[1]); return canvas;
}
function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('圖片備料編碼失敗，請重試。')), 'image/png'));
}
async function sha256(bytes: ArrayBuffer): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(v => v.toString(16).padStart(2, '0')).join('');
}

/** Bilinear lookup uses actual mask dimensions (which differ among SDK/model versions). */
function sampleMask(values: Float32Array, width: number, height: number, x: number, y: number, targetWidth: number, targetHeight: number): number {
  const mx = clamp((x + 0.5) / targetWidth * width - 0.5, 0, width - 1), my = clamp((y + 0.5) / targetHeight * height - 0.5, 0, height - 1);
  const x0 = Math.floor(mx), y0 = Math.floor(my), x1 = Math.min(width - 1, x0 + 1), y1 = Math.min(height - 1, y0 + 1);
  return mix(mix(values[y0 * width + x0]!, values[y0 * width + x1]!, mx - x0), mix(values[y1 * width + x0]!, values[y1 * width + x1]!, mx - x0), my - y0);
}

function prepareEyeLayers(original: ImageData, base: ImageData, eye: Eye): Record<'ball' | 'lash' | 'low' | 'crease', ImageData> {
  const { width, height } = original;
  const output = { ball: new ImageData(width, height), lash: new ImageData(width, height), low: new ImageData(width, height), crease: new ImageData(width, height) };
  const eyeWidth = eye.x1 - eye.x0;
  const lidWidth = Math.max(1.1, eyeWidth * 0.045);
  const x0 = Math.max(0, Math.floor(eye.x0)), x1 = Math.min(width - 1, Math.ceil(eye.x1));
  const y0 = Math.max(0, Math.floor(Math.min(...eye.top) - lidWidth * 2)), y1 = Math.min(height - 1, Math.ceil(Math.max(...eye.bot) + lidWidth * 2));
  const copy = (to: ImageData, index: number, alpha: number): void => {
    to.data[index] = original.data[index]!; to.data[index + 1] = original.data[index + 1]!; to.data[index + 2] = original.data[index + 2]!;
    to.data[index + 3] = Math.round(original.data[index + 3]! * alpha);
  };
  // Clone real nearby skin above/below the aperture. It is an explicitly approximate
  // closing surface, not a generated eyelid photograph or a completed asset receipt.
  for (let x = x0; x <= x1; x++) {
    const t = (x - eye.x0) / eyeWidth, top = curve(eye.top, t), bot = curve(eye.bot, t);
    const aY = clamp(Math.floor(top - lidWidth * 2.3), 0, height - 1), bY = clamp(Math.ceil(bot + lidWidth * 2.3), 0, height - 1);
    for (let y = y0; y <= y1; y++) {
      const index = (y * width + x) * 4;
      const cornerFade = clamp(Math.min(t, 1 - t) * 16);
      const ballAlpha = clamp(Math.min(y - top + 1, bot - y + 1)) * cornerFade;
      const upperAlpha = clamp(1.35 - Math.abs(y - top) / lidWidth) * cornerFade;
      const lowerAlpha = clamp(1.2 - Math.abs(y - bot) / (lidWidth * 0.65)) * cornerFade;
      if (ballAlpha > 0) copy(output.ball, index, ballAlpha);
      if (upperAlpha > 0) copy(output.lash, index, upperAlpha);
      if (lowerAlpha > 0) copy(output.low, index, lowerAlpha);
      const removed = Math.max(ballAlpha, upperAlpha, lowerAlpha);
      if (removed <= 0) continue;
      const skinT = clamp((y - aY) / Math.max(1, bY - aY));
      for (let channel = 0; channel < 3; channel++) {
        const upper = original.data[(aY * width + x) * 4 + channel]!, lower = original.data[(bY * width + x) * 4 + channel]!;
        base.data[index + channel] = Math.round(mix(base.data[index + channel]!, mix(upper, lower, skinT), removed));
      }
    }
  }
  return output;
}

function checkedConfidenceMask(mask: { width: number; height: number; getAsFloat32Array(): Float32Array }): Float32Array {
  if (!Number.isInteger(mask.width) || !Number.isInteger(mask.height) || mask.width < 1 || mask.height < 1 || mask.width * mask.height > 16 * 1024 * 1024)
    throw new Error('本機人物分離資料尺寸不合法，請檢查模型後重試，不必重新生成照片。');
  const values = mask.getAsFloat32Array();
  if (values.length !== mask.width * mask.height || values.some(value => !Number.isFinite(value) || value < 0 || value > 1))
    throw new Error('本機人物分離資料不合法，請檢查模型後重試，不必重新生成照片。');
  return values;
}
/** Invalid model numbers remain technical errors; only finite unsuitable coverage asks for another source. */
export function assertPersonCoverage(coverage: number): void {
  if (!Number.isFinite(coverage) || coverage < 0 || coverage > 1)
    throw new Error('本機人物分離資料不合法，請檢查模型後重試，不必重新生成照片。');
  if (coverage < 0.05 || coverage > 0.99)
    throw new SourcePhotoNeedsPreparationError('subject-separation', '這張照片的人物與背景分離不可靠；可讓自己的 AI 準備頭肩完整、背景自然且清楚的主要人像。');
}

/** Real on-device inference: does not open a webcam, microphone, or cloud service. */
export async function preparePhoto(source: HTMLCanvasElement, options: PhotoPreparationOptions): Promise<PreparedPhoto> {
  const width = source.width, height = source.height;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 2048 || height > 2048) throw new Error('本機照片整理尺寸不合法，請重新載入照片，不必自行縮放或生成圖片。');
  if (width < 128 || height < 128) throw new SourcePhotoNeedsPreparationError('source-resolution', '這張照片解析度不足以直接備料；可讓自己的 AI 準備清楚、同一人物、中性閉嘴、保留房間的普通鏡頭畫面，或改選較清楚的照片。');
  geometryContentWidth(width,height,options.contentRect);
  const original = context(source).getImageData(0, 0, width, height);
  options.onProgress?.('正在定位照片中的五官…');
  const vision = await FilesetResolver.forVisionTasks(options.wasmRoot);
  const detected = await detectSourceFace(source, vision, options.faceModelUrl, options.webcamFraming);
  const rig = landmarksToRig(detected.face, width, height,options.contentRect);
  options.onProgress?.('正在分離人物與背景…');
  const segmenter = await ImageSegmenter.createFromOptions(vision, { baseOptions: { modelAssetPath: options.segmentationModelUrl, delegate: 'CPU' }, runningMode: 'IMAGE', outputCategoryMask: false, outputConfidenceMasks: true });
  const base = new ImageData(new Uint8ClampedArray(original.data), width, height);
  const hair = new ImageData(width, height);
  const movement = new ImageData(width, height);
  const personAlpha = new Float32Array(width * height);
  const clothesConfidence = new Float32Array(width * height);
  let coverage = 0;
  try {
    const result = segmenter.segment(source);
    try {
      const background = result.confidenceMasks?.[0], hairMask = result.confidenceMasks?.[1], clothesMask = result.confidenceMasks?.[4];
      if (!background || !hairMask || !clothesMask || result.confidenceMasks?.length !== 6) throw new Error('人物分離模型格式不符，請重新下載本機模型。');
      const bg = checkedConfidenceMask(background), hairs = checkedConfidenceMask(hairMask), clothes = checkedConfidenceMask(clothesMask);
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const index = (y * width + x) * 4;
        const person = clamp((1 - sampleMask(bg, background.width, background.height, x, y, width, height) - 0.12) / 0.76);
        base.data[index + 3] = Math.round(original.data[index + 3]! * person);
        const hairValue = Math.round(clamp(sampleMask(hairs, hairMask.width, hairMask.height, x, y, width, height)) * 255 * person);
        hair.data[index] = hair.data[index + 1] = hair.data[index + 2] = hairValue; hair.data[index + 3] = 255;
        personAlpha[y * width + x] = person;
        clothesConfidence[y * width + x] = sampleMask(clothes, clothesMask.width, clothesMask.height, x, y, width, height);
        coverage += person;
      }
    } finally { result.close(); }
  } finally { segmenter.close(); }
  coverage /= width * height;
  assertPersonCoverage(coverage);
  // A stationary source-coordinate movement mask leaves the photographed background
  // and the subject silhouette untouched. Two-pass distance erosion excludes uncertain
  // foreground edges; only feathered interior face/clothing patches can change.
  const distance = new Float32Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    distance[i] = personAlpha[i]! < 0.98 || x === 0 || y === 0 || x === width - 1 || y === height - 1 ? 0 : 10000;
  }
  for (let y = 1; y < height; y++) for (let x = 1; x < width; x++) { const i = y * width + x; distance[i] = Math.min(distance[i]!, distance[i - 1]! + 1, distance[i - width]! + 1); }
  for (let y = height - 2; y >= 0; y--) for (let x = width - 2; x >= 0; x--) { const i = y * width + x; distance[i] = Math.min(distance[i]!, distance[i + 1]! + 1, distance[i + width]! + 1); }
  const faceX = rig.head.cx, faceY = rig.head.cy + rig.head.ry * 0.14, faceRX = rig.head.rx * 0.56, faceRY = rig.head.ry * 0.53;
  const chest = rig.body.chest;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x, index = i * 4;
    const faceRadius = Math.hypot((x - faceX) / faceRX, (y - faceY) / faceRY);
    const chestRadius = Math.hypot((x - chest.cx) / chest.rx, (y - chest.cy) / chest.ry);
    const faceWeight = clamp((1.05 - faceRadius) / 0.24);
    const chestWeight = clamp((1 - chestRadius) / 0.35) * clamp((clothesConfidence[i]! - 0.7) / 0.25);
    const edgeWeight = clamp((distance[i]! - Math.max(3, width * 0.008)) / Math.max(4, width * 0.015));
    movement.data[index] = movement.data[index + 1] = movement.data[index + 2] = 255;
    movement.data[index + 3] = Math.round(255 * Math.max(faceWeight, chestWeight) * edgeWeight);
  }
  // Eye layers inherit the same subject alpha; background never enters a moving layer.
  const subject = new ImageData(new Uint8ClampedArray(original.data), width, height);
  for (let i = 3; i < subject.data.length; i += 4) subject.data[i] = base.data[i]!;
  const warnings = ['保留原照片背景與人物外緣；動態限於固定羽化的臉部及衣服內側，點頭幅度受限。', '眨眼由原照片眼區與鄰近皮膚補片組成，請檢查閉眼邊緣與自然程度。', '缺少另外拍攝或生成的口腔素材，張嘴與語音嘴型保持停用。'];
  const blink = rig.eyes.every(eye => Math.max(...eye.bot.map((y, i) => y - eye.top[i]!)) / (eye.x1 - eye.x0) >= 0.07);
  if (!blink) warnings.push('照片的眼睛開合較小，自動眨眼已停用；可換一張雙眼張開的照片。');
  const images: Record<string, HTMLCanvasElement> = {};
  const rectangles: Record<string, Rect> = {};
  rig.eyes.forEach((eye, index) => {
    const layers = prepareEyeLayers(subject, base, eye);
    const rect = bounds(eye.roi, width, height, 4);
    for (const name of ['ball', 'lash', 'low', 'crease'] as const) { const key = `eye${index}_${name}`; rectangles[key] = rect; images[key + '.png'] = cropImage(layers[name], rect); }
  });
  images['base.png'] = pixelCanvas(base); images['hairmask.png'] = pixelCanvas(hair);
  images['source-background.png'] = source; images['stationary-motion-mask.png'] = pixelCanvas(movement);
  const sourceBlob = await canvasBlob(source), sourceSha256 = await sha256(await sourceBlob.arrayBuffer());
  const cacheKey = await sha256(new TextEncoder().encode(`${PHOTO_PREPARATION_VERSION}:${sourceSha256}:face-float16-v1:selfie-multiclass-float32-v1`).buffer);
  const regions: PhotoRegion[] = rig.eyes.map((eye, index) => ({ region_id: index === 0 ? 'eye_image_left' : 'eye_image_right', box: bounds(eye.roi, width, height), polygon: eye.roi.map(p => [...p] as Point), geometryConfirmed: true, confidence: 'sufficient', occluded: false }));
  const mouth = rig.mouth.area;
  const mouthPolygon: Point[] = [[mouth.cx - mouth.rx, mouth.cy - mouth.ry], [mouth.cx + mouth.rx, mouth.cy - mouth.ry], [mouth.cx + mouth.rx, mouth.cy + mouth.ry], [mouth.cx - mouth.rx, mouth.cy + mouth.ry]];
  regions.push({ region_id: 'mouth', box: bounds(mouthPolygon, width, height), polygon: mouthPolygon, geometryConfirmed: true, confidence: 'sufficient', occluded: false });
  options.onProgress?.('正在建立本機可動素材…');
  const assets: Record<string, string> = {};
  try {
    for (const [name, canvas] of Object.entries(images)) assets[name] = URL.createObjectURL(await canvasBlob(canvas));
    assets['layers.json'] = URL.createObjectURL(new Blob([JSON.stringify({ version: 1, size: [width, height], build: cacheKey, layers: rectangles, eyes: rig.eyes.map(({ x0, x1, top, bot }) => ({ x0, x1, top, bot })) })], { type: 'application/json' }));
    let released = false;
    return { expression: detected.expression, landmarks: detected.face.map(landmark => ({ ...landmark })), rig, assets, regions, warnings, composition: { mode: 'original-background-fixed-mask', sourceUrl: assets['source-background.png']!, motionMaskUrl: assets['stationary-motion-mask.png']!, width, height }, sourceSha256, cacheKey, capabilities: { blink, mouthOpen: false, gaze: true, nod: true }, metrics: { width, height, personCoverage: coverage, faceCount: 1 }, release() { if (released) return; released = true; for (const url of Object.values(assets)) URL.revokeObjectURL(url); } };
  } catch (error) { for (const url of Object.values(assets)) URL.revokeObjectURL(url); throw error; }
}


/** Segmentation only, in the final native frame's coordinates. No camera or face analysis. */
export async function prepareBodyLeanMask(source:HTMLCanvasElement,options:Pick<PhotoPreparationOptions,'segmentationModelUrl'|'wasmRoot'|'onProgress'>):Promise<Uint8Array>{
 if(source.width!==1280||source.height!==720)throw new Error('身體姿勢需要完整720p人物畫面。');
 options.onProgress?.('正在讀取本機人物分離元件');const vision=await FilesetResolver.forVisionTasks(options.wasmRoot);
 const segmenter=await ImageSegmenter.createFromOptions(vision,{baseOptions:{modelAssetPath:options.segmentationModelUrl,delegate:'CPU'},runningMode:'IMAGE',outputCategoryMask:false,outputConfidenceMasks:true});
 try{options.onProgress?.('正在準備人物輪廓');const result=segmenter.segment(source);try{const background=result.confidenceMasks?.[0];if(!background||result.confidenceMasks?.length!==6)throw new Error('人物輪廓尚未正確取得，請重試或換一張有完整上半身的照片。');const values=checkedConfidenceMask(background),alpha=new Uint8Array(320*180);for(let y=0;y<180;y++)for(let x=0;x<320;x++)alpha[y*320+x]=Math.round(255*clamp((1-sampleMask(values,background.width,background.height,x,y,320,180)-.12)/.76));return alpha;}finally{result.close();}}finally{segmenter.close();}
}
