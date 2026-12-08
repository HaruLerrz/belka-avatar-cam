import { FaceLandmarker, FilesetResolver, type NormalizedLandmark } from '@mediapipe/tasks-vision';

export type AlignmentPoint = readonly [number, number];
export type GeneratedAlignmentErrorCode = 'invalid-input' | 'face-count' | 'alignment-unreliable' | 'closed-eyes-not-closed';
export class GeneratedAlignmentError extends Error {
  constructor(readonly code: GeneratedAlignmentErrorCode, message: string, readonly metrics?: Readonly<Record<string, unknown>>) {
    super(message); this.name = 'GeneratedAlignmentError';
  }
}
export interface SimilarityTransform {
  readonly a: number; readonly b: number; readonly tx: number; readonly ty: number;
  readonly scale: number; readonly rotationRadians: number;
  readonly rmsePx: number; readonly maxErrorPx: number; readonly anchorErrorsPx: readonly number[];
}
export interface SimilarityLimits { minScale?: number; maxScale?: number; maxRotationRadians?: number; maxRmsePx?: number; maxErrorPx?: number }
export interface GeneratedAlignmentOptions { faceModelUrl: string; wasmRoot: string; onProgress?: (stage: string) => void }
export interface GeneratedAlignmentMetrics {
  inputWidth: number; inputHeight: number; referenceWidth: number; referenceHeight: number;
  outputWidth: number; outputHeight: number; anchorIndices: readonly number[];
  scale: number; rotationDegrees: number; translateX: number; translateY: number;
  rmsePx: number; maxErrorPx: number; anchorErrorsPx: readonly number[];
  sourceEyeOpenness: readonly [number, number]; generatedEyeOpenness: readonly [number, number];
  closedEyeThresholds: readonly [number, number]; rmseLimitPx: number; maxErrorLimitPx: number;
  referenceEyeDistancePx: number; nosePoseDelta: number; eyeWidthRatioDelta: number; patchCoverage: number;
}
export interface GeneratedClosedEyesAlignment {
  /** Exact canonical dimensions. Only feathered eye regions are nontransparent. */
  canvas: HTMLCanvasElement; warnings: string[]; metrics: GeneratedAlignmentMetrics;
}
const ANCHORS = [33, 133, 263, 362, 1] as const;
const clamp = (x: number, low = 0, high = 1): number => Math.min(high, Math.max(low, x));
const distance = (a: AlignmentPoint, b: AlignmentPoint): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const average = (points: readonly AlignmentPoint[]): AlignmentPoint => [points.reduce((sum, point) => sum + point[0], 0) / points.length, points.reduce((sum, point) => sum + point[1], 0) / points.length];
export function applySimilarity(point: AlignmentPoint, transform: Pick<SimilarityTransform, 'a' | 'b' | 'tx' | 'ty'>): AlignmentPoint {
  return [transform.a * point[0] - transform.b * point[1] + transform.tx, transform.b * point[0] + transform.a * point[1] + transform.ty];
}

/** Least-squares orientation-preserving 2D similarity. Never fits a reflection or affine face warp. */
export function fitSimilarityTransform(source: readonly AlignmentPoint[], target: readonly AlignmentPoint[], limits: SimilarityLimits = {}): SimilarityTransform {
  if (source.length !== target.length || source.length < 3 || [...source, ...target].some(point => point.length !== 2 || point.some(value => !Number.isFinite(value)))) {
    throw new GeneratedAlignmentError('alignment-unreliable', 'AI 素材的定位資料不完整。請複製修正指令，要求保留原照片的臉部角度及五官位置。');
  }
  const s = average(source), t = average(target);
  let denominator = 0, dot = 0, cross = 0, xx = 0, xy = 0, yx = 0, yy = 0;
  let sxx = 0, sxy = 0, syy = 0;
  for (let index = 0; index < source.length; index++) {
    const sx = source[index]![0] - s[0], sy = source[index]![1] - s[1], tx = target[index]![0] - t[0], ty = target[index]![1] - t[1];
    denominator += sx * sx + sy * sy; dot += sx * tx + sy * ty; cross += sx * ty - sy * tx;
    xx += sx * tx; xy += sx * ty; yx += sy * tx; yy += sy * ty;
    sxx += sx * sx; sxy += sx * sy; syy += sy * sy;
  }
  if (denominator < 1e-6 || sxx * syy - sxy * sxy < denominator * denominator * 1e-7) {
    throw new GeneratedAlignmentError('alignment-unreliable', 'AI 素材的五官定位過於集中，無法可靠對齊。請要求保留完整正面人臉。');
  }
  if (xx * yy - xy * yx < -denominator * denominator * 1e-9) {
    throw new GeneratedAlignmentError('alignment-unreliable', 'AI 素材的左右方向與原照片不一致。請複製修正指令，要求保持原照片方向、不鏡像翻轉。');
  }
  const a = dot / denominator, b = cross / denominator, scale = Math.hypot(a, b), rotationRadians = Math.atan2(b, a);
  const tx = t[0] - a * s[0] + b * s[1], ty = t[1] - b * s[0] - a * s[1];
  const transform = { a, b, tx, ty };
  const anchorErrorsPx = source.map((point, index) => distance(applySimilarity(point, transform), target[index]!));
  const rmsePx = Math.sqrt(anchorErrorsPx.reduce((sum, error) => sum + error * error, 0) / source.length), maxErrorPx = Math.max(...anchorErrorsPx);
  const fit: SimilarityTransform = { ...transform, scale, rotationRadians, rmsePx, maxErrorPx, anchorErrorsPx };
  if (scale < (limits.minScale ?? 0.1) || scale > (limits.maxScale ?? 8) || Math.abs(rotationRadians) > (limits.maxRotationRadians ?? Math.PI / 6)
    || rmsePx > (limits.maxRmsePx ?? 3) || maxErrorPx > (limits.maxErrorPx ?? 6)) {
    throw new GeneratedAlignmentError('alignment-unreliable', 'AI 素材的臉部位置或角度改動太大，無法可靠對齊。原預覽保持可用；請複製修正指令，要求只閉合雙眼並保留其餘五官位置。', { ...fit, limits });
  }
  return fit;
}

function canvas(width: number, height: number): HTMLCanvasElement { const value = document.createElement('canvas'); value.width = width; value.height = height; return value; }
function ctx(value: HTMLCanvasElement): CanvasRenderingContext2D { const result = value.getContext('2d', { willReadFrequently: true }); if (!result) throw new GeneratedAlignmentError('invalid-input', '無法建立素材對齊畫布，請重新啟動程式再匯入。'); return result; }
function pixels(landmarks: readonly NormalizedLandmark[], width: number, height: number): AlignmentPoint[] {
  if (landmarks.length < 468) throw new GeneratedAlignmentError('alignment-unreliable', 'AI 素材的五官定位不完整，請要求清楚、完整的正面人臉。');
  return landmarks.map(point => {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) throw new GeneratedAlignmentError('alignment-unreliable', 'AI 素材含有不可靠的五官座標，請複製修正指令重做。');
    return [point.x * width, point.y * height] as const;
  });
}
function eyeWidth(points: readonly AlignmentPoint[], eye: 0 | 1): number { return eye === 0 ? distance(points[33]!, points[133]!) : distance(points[263]!, points[362]!); }
function eyeCenter(points: readonly AlignmentPoint[], eye: 0 | 1): AlignmentPoint { return average(eye === 0 ? [points[33]!, points[133]!] : [points[263]!, points[362]!]); }
export function eyeOpenness(points: readonly AlignmentPoint[]): readonly [number, number] {
  const pairs = [[[159, 145], [158, 153], [160, 144]], [[386, 374], [385, 380], [387, 373]]] as const;
  return pairs.map((eyePairs, eye) => eyePairs.reduce((sum, [top, bottom]) => sum + distance(points[top]!, points[bottom]!), 0) / 3 / Math.max(1e-9, eyeWidth(points, eye as 0 | 1))) as [number, number];
}
function nosePose(points: readonly AlignmentPoint[]): number {
  const left = eyeCenter(points, 0), right = eyeCenter(points, 1), nose = points[1]!;
  const dx = right[0] - left[0], dy = right[1] - left[1], length = Math.hypot(dx, dy);
  return (dx * (nose[1] - left[1]) - dy * (nose[0] - left[0])) / Math.max(1, length * length);
}
function validateCanvas(value: HTMLCanvasElement, label: string): void {
  if (!Number.isInteger(value.width) || !Number.isInteger(value.height) || value.width < 64 || value.height < 64 || value.width > 8192 || value.height > 8192 || value.width * value.height > 40000000) {
    throw new GeneratedAlignmentError('invalid-input', `${label}無法讀取或尺寸過大。請複製生成指令，要求 AI 回傳一般照片大小的 PNG。`);
  }
}

/** Local IMAGE-mode alignment. The generated image never replaces the photographed background. */
export async function alignGeneratedClosedEyes(reference: HTMLCanvasElement, generated: HTMLCanvasElement, options: GeneratedAlignmentOptions): Promise<GeneratedClosedEyesAlignment> {
  validateCanvas(reference, '原照片'); validateCanvas(generated, 'AI 素材');
  options.onProgress?.('正在核對原照片與閉眼素材的五官位置…');
  const fileset = await FilesetResolver.forVisionTasks(options.wasmRoot);
  const detector = await FaceLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath: options.faceModelUrl, delegate: 'CPU' }, runningMode: 'IMAGE', numFaces: 2, minFaceDetectionConfidence: 0.6, minFacePresenceConfidence: 0.6, outputFaceBlendshapes: false, outputFacialTransformationMatrixes: false });
  let target: AlignmentPoint[], source: AlignmentPoint[];
  try {
    const references = detector.detect(reference).faceLandmarks;
    if (references.length !== 1) throw new GeneratedAlignmentError('face-count', '原照片必須有一張清楚的人臉，請重新選取照片。', { stage: 'reference', faceCount: references.length });
    const candidates = detector.detect(generated).faceLandmarks;
    if (candidates.length !== 1) throw new GeneratedAlignmentError('face-count', 'AI 閉眼素材必須保留一張清楚的人臉。請複製修正指令，要求單人正面照片、雙眼自然閉合。', { stage: 'generated', faceCount: candidates.length });
    target = pixels(references[0]!, reference.width, reference.height); source = pixels(candidates[0]!, generated.width, generated.height);
  } finally { detector.close(); }
  const sourceEyeOpenness = eyeOpenness(target), generatedEyeOpenness = eyeOpenness(source);
  const closedEyeThresholds = sourceEyeOpenness.map(open => Math.max(0.045, Math.min(0.14, open * 0.7))) as [number, number];
  if (generatedEyeOpenness.some((open, eye) => open > closedEyeThresholds[eye]!)) {
    throw new GeneratedAlignmentError('closed-eyes-not-closed', 'AI 素材中的雙眼尚未自然閉合。原預覽保持可用；請複製修正指令，要求兩眼完全放鬆閉合，保留原來眉毛、眼角及臉部角度。', { sourceEyeOpenness, generatedEyeOpenness, closedEyeThresholds });
  }
  const referenceEyeDistancePx = distance(eyeCenter(target, 0), eyeCenter(target, 1));
  if (referenceEyeDistancePx < 18 || Math.min(eyeWidth(source, 0), eyeWidth(source, 1)) < 10) throw new GeneratedAlignmentError('alignment-unreliable', 'AI 素材的人臉細節太小，無法可靠對齊眼皮。請複製修正指令，要求保留清楚的頭肩照片。');
  const rmseLimitPx = Math.max(1.5, referenceEyeDistancePx * 0.05), maxErrorLimitPx = Math.max(3, referenceEyeDistancePx * 0.12);
  const fit = fitSimilarityTransform(ANCHORS.map(index => source[index]!), ANCHORS.map(index => target[index]!), { minScale: 0.15, maxScale: 5, maxRotationRadians: Math.PI / 12, maxRmsePx: rmseLimitPx, maxErrorPx: maxErrorLimitPx });
  const nosePoseDelta = Math.abs(nosePose(source) - nosePose(target));
  const eyeWidthRatioDelta = Math.abs(Math.log((eyeWidth(source, 0) / eyeWidth(source, 1)) / (eyeWidth(target, 0) / eyeWidth(target, 1))));
  if (nosePoseDelta > 0.12 || eyeWidthRatioDelta > 0.24) throw new GeneratedAlignmentError('alignment-unreliable', 'AI 素材的抬頭、低頭或轉臉角度改動較大。請複製修正指令，要求沿用原照片的臉部角度，只修改雙眼。', { nosePoseDelta, eyeWidthRatioDelta });
  options.onProgress?.('正在自動校正尺寸與眼皮位置…');
  const aligned = canvas(reference.width, reference.height), alignedContext = ctx(aligned);
  alignedContext.setTransform(fit.a, fit.b, -fit.b, fit.a, fit.tx, fit.ty); alignedContext.drawImage(generated, 0, 0); alignedContext.resetTransform();
  const mask = canvas(reference.width, reference.height), maskContext = ctx(mask);
  maskContext.fillStyle = '#fff';
  for (const eye of [0, 1] as const) {
    const center = eyeCenter(target, eye), width = eyeWidth(target, eye);
    const first = target[eye === 0 ? 33 : 362]!, second = target[eye === 0 ? 133 : 263]!;
    maskContext.filter = `blur(${Math.max(0.6, width * 0.06)}px)`;
    maskContext.beginPath(); maskContext.ellipse(center[0], center[1], width * 0.72, Math.max(4, width * 0.3), Math.atan2(second[1] - first[1], second[0] - first[0]), 0, Math.PI * 2); maskContext.fill();
  }
  maskContext.filter = 'none';
  alignedContext.globalCompositeOperation = 'destination-in'; alignedContext.drawImage(mask, 0, 0); alignedContext.globalCompositeOperation = 'source-over';
  const masked = alignedContext.getImageData(0, 0, aligned.width, aligned.height).data, expected = maskContext.getImageData(0, 0, mask.width, mask.height).data;
  let actualAlpha = 0, expectedAlpha = 0;
  for (let i = 3; i < masked.length; i += 4) { actualAlpha += masked[i]!; expectedAlpha += expected[i]!; }
  const patchCoverage = actualAlpha / Math.max(1, expectedAlpha);
  if (patchCoverage < 0.96) throw new GeneratedAlignmentError('alignment-unreliable', 'AI 素材的眼區有缺角或透明空洞，無法完整補齊。請複製修正指令，要求完整保留兩眼及眼皮周圍。', { patchCoverage });
  return { canvas: aligned,
    warnings: ['已自動校正 AI 素材的尺寸與五官位置，只保留雙眼附近的羽化補片。', '請預覽眨眼，確認閉眼外觀、皮膚邊緣與人物相似度；五官定位檢查無法保證身份與視覺品質。'],
    metrics: { inputWidth: generated.width, inputHeight: generated.height, referenceWidth: reference.width, referenceHeight: reference.height, outputWidth: aligned.width, outputHeight: aligned.height, anchorIndices: ANCHORS,
      scale: fit.scale, rotationDegrees: fit.rotationRadians * 180 / Math.PI, translateX: fit.tx, translateY: fit.ty, rmsePx: fit.rmsePx, maxErrorPx: fit.maxErrorPx, anchorErrorsPx: fit.anchorErrorsPx,
      sourceEyeOpenness, generatedEyeOpenness, closedEyeThresholds, rmseLimitPx, maxErrorLimitPx, referenceEyeDistancePx, nosePoseDelta, eyeWidthRatioDelta, patchCoverage } };
}
