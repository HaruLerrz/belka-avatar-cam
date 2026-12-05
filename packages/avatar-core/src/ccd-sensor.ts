/** Fine digital-camera texture candidate. This is not a calibrated CCD simulation.
 * Operates on the original native-size opaque scene: no resampling, blur, geometric
 * movement, exposure curve, white balance, previous-frame history or device access.
 */
export const CCD_SENSOR_VERSION = 'ccd-fine-grain-candidate-1' as const;
export const CCD_SENSOR_WIDTH = 1280, CCD_SENSOR_HEIGHT = 720;
export const CCD_SENSOR_PRESETS = Object.freeze({
  light: Object.freeze({lumaStd: .72, shadowLumaBoost: .58, chromaStd: .20, shadowChromaBoost: .12}),
  medium: Object.freeze({lumaStd: 1.20, shadowLumaBoost: 1.00, chromaStd: .38, shadowChromaBoost: .30}),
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
}
export interface CcdSensorDiagnostics {
  readonly contentTick: number;
  readonly width: number;
  readonly height: number;
  readonly resampling: 'none';
  readonly temporalHistory: false;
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
 * Content times are resolved to microseconds; callback count/order never affects pixels.
 */
export class CcdSensor {
  readonly width: number;
  readonly height: number;
  readonly options: Readonly<Required<CcdSensorOptions>>;
  private readonly output: Uint8ClampedArray;
  private diagnostics: CcdSensorDiagnostics;
  get lastDiagnostics(): Readonly<CcdSensorDiagnostics> { return this.diagnostics; }
  constructor(options: CcdSensorOptions = {}) {
    const preset = options.preset ?? 'light';
    if (preset !== 'light' && preset !== 'medium') throw new TypeError('Unknown CCD texture preset.');
    const settings = {width: CCD_SENSOR_WIDTH, height: CCD_SENSOR_HEIGHT, seed: 1, preset, ...CCD_SENSOR_PRESETS[preset], ...options};
    const {width, height, seed} = settings;
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 4096 || height > 2160 || width * height > 8_294_400) throw new RangeError('CCD texture dimensions must fit a native scene up to 4K.');
    if (!Number.isSafeInteger(seed)) throw new RangeError('CCD texture seed must be a safe integer.');
    bounded(settings.lumaStd, 'lumaStd', 1.5);
    bounded(settings.shadowLumaBoost, 'shadowLumaBoost', 1.5);
    bounded(settings.chromaStd, 'chromaStd', .6);
    bounded(settings.shadowChromaBoost, 'shadowChromaBoost', .5);
    this.width = width; this.height = height;
    this.options = Object.freeze({...settings, seed: seed >>> 0});
    this.output = new Uint8ClampedArray(width * height * 4);
    this.diagnostics = {contentTick: 0, width, height, resampling: 'none', temporalHistory: false};
  }
  process(input: Uint8Array | Uint8ClampedArray, contentSeconds: number): Uint8ClampedArray {
    if (!(input instanceof Uint8Array || input instanceof Uint8ClampedArray) || input.length !== this.output.length) throw new RangeError('CCD texture input must match its native RGBA dimensions.');
    if (input.buffer === this.output.buffer) throw new Error('Feed the original scene, not the previous CCD texture output.');
    const tick = Math.round(contentSeconds * 1_000_000);
    if (!Number.isFinite(contentSeconds) || contentSeconds < 0 || !Number.isSafeInteger(tick)) throw new RangeError('CCD texture content time must be finite nonnegative seconds in range.');
    for (let i = 3; i < input.length; i += 4) if (input[i] !== 255) throw new Error('CCD texture requires a complete opaque scene.');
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
    this.diagnostics = {contentTick: tick, width: this.width, height: this.height, resampling: 'none', temporalHistory: false};
    return out;
  }
}
