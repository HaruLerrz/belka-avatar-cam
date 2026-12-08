/** Native-scene camera texture; not a physical CCD calibration.
 * Legacy presets add noise only. The additive webcam preset also limits effective
 * detail/chroma and gently compresses tonal extremes. No geometry, white-balance,
 * previous-frame history, face analysis or device access.
 */
export const CCD_SENSOR_VERSION = 'ccd-webcam-isp-3' as const;
export const CCD_SENSOR_WIDTH = 1280, CCD_SENSOR_HEIGHT = 720;
export const CCD_SENSOR_PRESETS = Object.freeze({
  light: Object.freeze({lumaStd: .72, shadowLumaBoost: .58, chromaStd: .20, shadowChromaBoost: .12}),
  medium: Object.freeze({lumaStd: 1.20, shadowLumaBoost: 1.00, chromaStd: .38, shadowChromaBoost: .30}),
  camera: Object.freeze({lumaStd: 2.25, shadowLumaBoost: 2.0, chromaStd: .60, shadowChromaBoost: .60, spatialGrain: true, fixedPatternFraction: .16, saturation: .96}),
  webcam: Object.freeze({lumaStd: 1.15, shadowLumaBoost: 1.8, chromaStd: .35, shadowChromaBoost: .85, saturation: .96}),
  'camera-strong': Object.freeze({lumaStd: 3.20, shadowLumaBoost: 2.70, chromaStd: .85, shadowChromaBoost: .85, spatialGrain: true, fixedPatternFraction: .16, saturation: .94}),
});
export type CcdSensorPreset = keyof typeof CCD_SENSOR_PRESETS;
export interface CcdSensorOptions {
  readonly width?: number;
  readonly height?: number;
  readonly seed?: number;
  readonly preset?: CcdSensorPreset;
  /** Standard deviations are in display-referred 8-bit code values, not sensor electrons. */
  readonly lumaStd?: number;
  readonly shadowLumaBoost?: number;
  readonly chromaStd?: number;
  readonly shadowChromaBoost?: number;
  /** Correlate a noise field at about two source pixels; never smooth the input scene. */
  readonly spatialGrain?: boolean;
  readonly fixedPatternFraction?: number;
  /** Small chroma-only response change; luma/exposure is left alone. */
  readonly saturation?: number;
}
export interface CcdSensorDiagnostics {
  readonly contentTick: number;
  readonly width: number;
  readonly height: number;
  readonly resampling: 'none' | 'effective-half';
  readonly effectiveWidth?: number;
  readonly effectiveHeight?: number;
  readonly chromaWidth?: number;
  readonly chromaHeight?: number;
  readonly toneCurve?: 'mild-toe-shoulder';
  readonly quantization?: Readonly<{lumaStep: 2; chromaStep: 4}>;
  readonly temporalHistory: false;
  readonly spatialGrain: boolean;
  readonly grainScalePixels: 1 | 2;
}
const SQRT_SIX = Math.sqrt(6);
function mix32(value: number): number {
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
  return (value ^ (value >>> 16)) >>> 0;
}
function bounded(value: number, name: string, max: number): number {
  if (!Number.isFinite(value) || value < 0 || value > max) throw new RangeError(`${name} is outside the fine-grain range.`);
  return value;
}
/** The owned result buffer is reused. Copy it if it must outlive the next call.
 * Use the same original frame, seed and contentSeconds for preview/output equality.
 * Legacy content times resolve to microseconds; webcam noise resolves to 8Hz.
 * Callback count/order never affects pixels.
 */
export class CcdSensor {
  readonly width: number;
  readonly height: number;
  readonly options: Readonly<Required<CcdSensorOptions>>;
  private readonly output: Uint8ClampedArray;
  private diagnostics: CcdSensorDiagnostics;
  private readonly grainGrid: Float32Array | undefined;
  private readonly fixedGrid: Float32Array | undefined;
  private readonly gridWidth: number;
  private readonly isp?: {
    width: number; height: number; chromaWidth: number; chromaHeight: number;
    y: Float32Array; cb: Float32Array; cr: Float32Array;
    x: Int32Array; xf: Float32Array; py: Int32Array; yf: Float32Array;
    cx: Int32Array; cxf: Float32Array; cy: Int32Array; cyf: Float32Array;
    blocks: Float32Array; blockWidth: number;
  };
  get lastDiagnostics(): Readonly<CcdSensorDiagnostics> { return this.diagnostics; }
  constructor(options: CcdSensorOptions = {}) {
    const preset = options.preset ?? 'light';
    if (!Object.hasOwn(CCD_SENSOR_PRESETS, preset)) throw new TypeError('Unknown CCD texture preset.');
    const settings = {width: CCD_SENSOR_WIDTH, height: CCD_SENSOR_HEIGHT, seed: 1, spatialGrain: false, fixedPatternFraction: 0, saturation: 1, preset, ...CCD_SENSOR_PRESETS[preset], ...options};
    const {width, height, seed} = settings;
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 4096 || height > 2160 || width * height > 8_294_400) throw new RangeError('CCD texture dimensions must fit a native scene up to 4K.');
    if (!Number.isSafeInteger(seed)) throw new RangeError('CCD texture seed must be a safe integer.');
    const camera = preset === 'camera' || preset === 'camera-strong' || preset === 'webcam';
    bounded(settings.lumaStd, 'lumaStd', camera ? 3.5 : 1.5);
    bounded(settings.shadowLumaBoost, 'shadowLumaBoost', camera ? 3 : 1.5);
    bounded(settings.chromaStd, 'chromaStd', camera ? 1 : .6);
    bounded(settings.shadowChromaBoost, 'shadowChromaBoost', camera ? 1 : .5);
    if (typeof settings.spatialGrain !== 'boolean') throw new TypeError('Invalid spatial grain flag.');
    bounded(settings.fixedPatternFraction, 'fixedPatternFraction', .25);
    if (!Number.isFinite(settings.saturation) || settings.saturation < .9 || settings.saturation > 1) throw new RangeError('Camera saturation must remain in .9-1.');
    this.width = width; this.height = height;
    this.options = Object.freeze({...settings, seed: seed >>> 0});
    this.output = new Uint8ClampedArray(width * height * 4);
    if (preset === 'webcam') {
      const ew = Math.ceil(width / 2), eh = Math.ceil(height / 2), cw = Math.ceil(ew / 2), ch = Math.ceil(eh / 2);
      // Pixel-center maps keep alignment/framing. Clamp before splitting the edge tap.
      const map = (source: number, target: number): [Int32Array, Float32Array] => {
        const indices = new Int32Array(target), fractions = new Float32Array(target);
        for (let i = 0; i < target; i++) {const v = Math.max(0, Math.min(source - 1, (i + .5) * source / target - .5)); indices[i] = Math.floor(v); fractions[i] = v - indices[i]!;}
        return [indices, fractions];
      };
      const [x, xf] = map(ew, width), [py, yf] = map(eh, height), [cx, cxf] = map(cw, width), [cy, cyf] = map(ch, height);
      const blockWidth = Math.ceil(ew / 8);
      this.isp = {width: ew, height: eh, chromaWidth: cw, chromaHeight: ch, y: new Float32Array(ew * eh), cb: new Float32Array(cw * ch), cr: new Float32Array(cw * ch), x, xf, py, yf, cx, cxf, cy, cyf, blocks: new Float32Array(blockWidth * Math.ceil(eh / 8)), blockWidth};
    }
    this.gridWidth = settings.spatialGrain ? Math.ceil(width / 2) + 1 : 0;
    if (settings.spatialGrain) {
      this.grainGrid = new Float32Array(this.gridWidth * (Math.ceil(height / 2) + 1) * 3);
      this.fixedGrid = new Float32Array(this.grainGrid.length);
      let state = mix32((seed >>> 0) ^ 0x39d091a7) || 1;
      for (let i = 0; i < this.fixedGrid.length; i++) {state ^= state << 13; state ^= state >>> 17; state ^= state << 5; this.fixedGrid[i] = (((state & 65535) + (state >>> 16)) / 65535 - 1) * SQRT_SIX;}
    }
    this.diagnostics = {contentTick: 0, width, height, resampling: 'none', temporalHistory: false, spatialGrain: settings.spatialGrain, grainScalePixels: settings.spatialGrain ? 2 : 1};
  }
  process(input: Uint8Array | Uint8ClampedArray, contentSeconds: number): Uint8ClampedArray {
    if (!(input instanceof Uint8Array || input instanceof Uint8ClampedArray) || input.length !== this.output.length) throw new RangeError('CCD texture input must match its native RGBA dimensions.');
    if (input.buffer === this.output.buffer) throw new Error('Feed the original scene, not the previous CCD texture output.');
    const tick = Math.round(contentSeconds * 1_000_000);
    if (!Number.isFinite(contentSeconds) || contentSeconds < 0 || !Number.isSafeInteger(tick)) throw new RangeError('CCD texture content time must be finite nonnegative seconds in range.');
    for (let i = 3; i < input.length; i += 4) if (input[i] !== 255) throw new Error('CCD texture requires a complete opaque scene.');
    if (this.options.preset === 'webcam') {
      // Eight content ticks/second, independent of render callback rate/history.
      const ispTick = Math.floor(tick / 125_000) * 125_000;
      this.processWebcam(input, ispTick);
      this.diagnostics = {contentTick: ispTick, width: this.width, height: this.height, resampling: 'effective-half', effectiveWidth: this.isp!.width, effectiveHeight: this.isp!.height, chromaWidth: this.isp!.chromaWidth, chromaHeight: this.isp!.chromaHeight, toneCurve: 'mild-toe-shoulder', quantization: {lumaStep: 2, chromaStep: 4}, temporalHistory: false, spatialGrain: true, grainScalePixels: 2};
      return this.output;
    }
    if (this.options.spatialGrain) {this.processSpatial(input, tick); this.diagnostics = {contentTick: tick, width: this.width, height: this.height, resampling: 'none', temporalHistory: false, spatialGrain: true, grainScalePixels: 2}; return this.output;}
    const out = this.output, {lumaStd, shadowLumaBoost, chromaStd, shadowChromaBoost} = this.options;
    let state = mix32(this.options.seed ^ mix32(tick >>> 0) ^ mix32(Math.floor(tick / 4_294_967_296))) || 0x9e3779b9;
    for (let i = 0; i < input.length; i += 4) {
      const r = input[i]!, g = input[i + 1]!, b = input[i + 2]!;
      const y = .2126 * r + .7152 * g + .0722 * b;
      const darkness = 1 - y / 255, shadow = darkness * darkness;
      const chromaScale = chromaStd + shadowChromaBoost * shadow;
      // Each word provides two uniforms for a centered triangular sample (unit std).
      state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
      const ny = (((state & 65535) + (state >>> 16)) / 65535 - 1) * SQRT_SIX * (lumaStd + shadowLumaBoost * shadow);
      state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
      const cb = (((state & 65535) + (state >>> 16)) / 65535 - 1) * SQRT_SIX * chromaScale;
      state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
      const cr = (((state & 65535) + (state >>> 16)) / 65535 - 1) * SQRT_SIX * chromaScale;
      // Rec.709-derived chroma deltas preserve luma before unavoidable 8-bit rounding/clipping.
      out[i] = r + ny + 1.5748 * cr;
      out[i + 1] = g + ny - .1873242729 * cb - .4681242729 * cr;
      out[i + 2] = b + ny + 1.8556 * cb;
      out[i + 3] = 255;
    }
    this.diagnostics = {contentTick: tick, width: this.width, height: this.height, resampling: 'none', temporalHistory: false, spatialGrain: false, grainScalePixels: 1};
    return out;
  }
  /** Independent implementation informed by grain-size/luma response controls in
   * mattdesl/glsl-film-grain (MIT); no shader or third-party runtime is embedded.
   * Only noise is interpolated, not the photograph. Corner weights have constant
   * squared sum .390625 at this two-pixel grid, hence the 1.6 unit-variance scale.
   */
  private processSpatial(input: Uint8Array | Uint8ClampedArray, tick: number): void {
    const grid = this.grainGrid!, fixed = this.fixedGrid!, o = this.options, out = this.output;
    let state = mix32(o.seed ^ mix32(tick >>> 0) ^ mix32(Math.floor(tick / 4_294_967_296)) ^ 0x73a623f1) || 1;
    const fixedMix = o.fixedPatternFraction, temporalMix = Math.sqrt(1 - fixedMix * fixedMix);
    for (let i = 0; i < grid.length; i++) {
      state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
      grid[i] = ((((state & 65535) + (state >>> 16)) / 65535 - 1) * SQRT_SIX) * temporalMix + fixed[i]! * fixedMix;
    }
    const stride = this.gridWidth * 3, saturationDelta = o.saturation - 1;
    for (let py = 0, i = 0; py < this.height; py++) {
      const row = (py >>> 1) * stride, fy = (py & 1) ? .75 : .25;
      for (let px = 0; px < this.width; px++, i += 4) {
        const cell = row + (px >>> 1) * 3, fx = (px & 1) ? .75 : .25;
        const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
        const yNoise = (grid[cell]! * w00 + grid[cell + 3]! * w10 + grid[cell + stride]! * w01 + grid[cell + stride + 3]! * w11) * 1.6;
        const cbNoise = (grid[cell + 1]! * w00 + grid[cell + 4]! * w10 + grid[cell + stride + 1]! * w01 + grid[cell + stride + 4]! * w11) * 1.6;
        const crNoise = (grid[cell + 2]! * w00 + grid[cell + 5]! * w10 + grid[cell + stride + 2]! * w01 + grid[cell + stride + 5]! * w11) * 1.6;
        const r = input[i]!, g = input[i + 1]!, b = input[i + 2]!, y = .2126 * r + .7152 * g + .0722 * b;
        const darkness = 1 - y / 255, shadow = darkness * darkness;
        state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
        const fine = (((state & 65535) + (state >>> 16)) / 65535 - 1) * SQRT_SIX;
        const ny = (.94 * yNoise + .341174442 * fine) * (o.lumaStd + o.shadowLumaBoost * shadow);
        const cs = o.chromaStd + o.shadowChromaBoost * shadow;
        const cb = cbNoise * cs + (b - y) / 1.8556 * saturationDelta;
        const cr = crNoise * cs + (r - y) / 1.5748 * saturationDelta;
        out[i] = r + ny + 1.5748 * cr;
        out[i + 1] = g + ny - .1873242729 * cb - .4681242729 * cr;
        out[i + 2] = b + ny + 1.8556 * cb;
        out[i + 3] = 255;
      }
    }
  }

  /** Cheap ISP approximation, not JPEG encoding or a specific camera model.
   * Native720 -> 640x360 box-filtered luma -> center-aligned bilinear720;
   * chroma is another factor two lower. Quantization/noise occur in these sampled
   * planes, so fine detail is actually limited rather than hidden under grain.
   * Reused buffers are overwritten on every call; no cumulative filtering.
   */
  private processWebcam(input: Uint8Array | Uint8ClampedArray, tick: number): void {
    const a = this.isp!, o = this.options, ew = a.width, eh = a.height, cw = a.chromaWidth, ch = a.chromaHeight;
    const yy = a.y, cb = a.cb, cr = a.cr, out = this.output;
    cb.fill(0); cr.fill(0);
    let state = mix32(o.seed ^ mix32(tick >>> 0) ^ mix32(Math.floor(tick / 4_294_967_296)) ^ 0xb04c1a39) || 1;
    const random = (): number => {state ^= state << 13; state ^= state >>> 17; state ^= state << 5; return (((state & 65535) + (state >>> 16)) / 65535 - 1) * SQRT_SIX;};
    for (let i = 0; i < a.blocks.length; i++) a.blocks[i] = random() * .40;
    for (let y = 0; y < eh; y++) for (let x = 0; x < ew; x++) {
      const i = (y * 2 * this.width + x * 2) * 4, j = (Math.min(this.height - 1, y * 2 + 1) * this.width + x * 2) * 4, dx = x * 2 + 1 < this.width ? 4 : 0;
      // Replicated edge taps also cover odd and one-pixel inputs without a hot inner loop.
      const r = (input[i]! + input[i + dx]! + input[j]! + input[j + dx]!) * .25;
      const g = (input[i + 1]! + input[i + dx + 1]! + input[j + 1]! + input[j + dx + 1]!) * .25;
      const b = (input[i + 2]! + input[i + dx + 2]! + input[j + 2]! + input[j + dx + 2]!) * .25;
      const luma = .2126 * r + .7152 * g + .0722 * b, darkness = 1 - luma / 255, shadow = darkness * darkness;
      // A gentle pedestal and highlight shoulder do not darken ordinary midtones.
      const tone = luma < 20 ? 2 + .9 * luma : luma > 208 ? 208 + .70 * (luma - 208) : luma;
      const block = a.blocks[(y >>> 3) * a.blockWidth + (x >>> 3)]!;
      yy[y * ew + x] = Math.round((tone + random() * (o.lumaStd + o.shadowLumaBoost * shadow) + block + random() * .30) / 2) * 2;
      const c = (y >>> 1) * cw + (x >>> 1);
      cb[c] = cb[c]! + (b - luma) / 1.8556; cr[c] = cr[c]! + (r - luma) / 1.5748;
    }
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const i = y * cw + x, n = Math.min(2, ew - x * 2) * Math.min(2, eh - y * 2);
      const luma = yy[Math.min(eh - 1, y * 2) * ew + Math.min(ew - 1, x * 2)]!, shadow = (1 - Math.max(0, Math.min(255, luma)) / 255) ** 2;
      const noise = o.chromaStd + o.shadowChromaBoost * shadow;
      cb[i] = Math.round((cb[i]! / n * o.saturation + random() * noise + random() * .60) / 4) * 4;
      cr[i] = Math.round((cr[i]! / n * o.saturation + random() * noise + random() * .60) / 4) * 4;
    }
    for (let y = 0, i = 0; y < this.height; y++) {
      const y0 = a.py[y]!, y1 = Math.min(eh - 1, y0 + 1), fy = a.yf[y]!;
      const cy0 = a.cy[y]!, cy1 = Math.min(ch - 1, cy0 + 1), cf = a.cyf[y]!;
      for (let x = 0; x < this.width; x++, i += 4) {
        const x0 = a.x[x]!, x1 = Math.min(ew - 1, x0 + 1), fx = a.xf[x]!;
        const top = yy[y0 * ew + x0]! * (1 - fx) + yy[y0 * ew + x1]! * fx, bottom = yy[y1 * ew + x0]! * (1 - fx) + yy[y1 * ew + x1]! * fx;
        const luma = top * (1 - fy) + bottom * fy;
        const cx0 = a.cx[x]!, cx1 = Math.min(cw - 1, cx0 + 1), cfx = a.cxf[x]!;
        const ca = cy0 * cw + cx0, cbp = cy0 * cw + cx1, cc = cy1 * cw + cx0, cd = cy1 * cw + cx1;
        const blue = (cb[ca]! * (1 - cfx) + cb[cbp]! * cfx) * (1 - cf) + (cb[cc]! * (1 - cfx) + cb[cd]! * cfx) * cf;
        const red = (cr[ca]! * (1 - cfx) + cr[cbp]! * cfx) * (1 - cf) + (cr[cc]! * (1 - cfx) + cr[cd]! * cfx) * cf;
        out[i] = luma + 1.5748 * red; out[i + 1] = luma - .1873242729 * blue - .4681242729 * red; out[i + 2] = luma + 1.8556 * blue; out[i + 3] = 255;
      }
    }
  }

}
