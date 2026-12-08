export const MOTION_ACTIONS = ['nod', 'look-left', 'look-right', 'neutral', 'talk'] as const;
export type MotionAction = typeof MOTION_ACTIONS[number];
const motionActions = new Set<string>(MOTION_ACTIONS);
const smooth = (x: number): number => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const noise = (seed: number): number => { let x = seed | 0; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; };
type Offset = { angleY: number; gazeX: number };
const zero = (): Offset => ({ angleY: 0, gazeX: 0 });
/** Time-based classroom actions. Zero expression offsets do not neutralize an already-smiling source texture. */
export class MotionController {
 private action: { name: MotionAction; at: number } | undefined;
 private cancel: { at: number; from: Offset } | undefined;
 private lastTrigger = -Infinity;
 constructor(readonly seed = 7391) {}
 trigger(name: MotionAction, nowSeconds: number): boolean {
   if (!motionActions.has(name) || !Number.isFinite(nowSeconds) || nowSeconds < 0) return false;
   // The mesh fallback has no authored speech pixels; never pretend it can speak.
   if (name === 'talk') return false;
   if (name !== 'neutral' && nowSeconds - this.lastTrigger < 0.12) return false;
   if (name === 'neutral') { this.cancel = { at: nowSeconds, from: this.offset(nowSeconds) }; this.action = undefined; }
   else { this.action = { name, at: nowSeconds }; this.cancel = undefined; }
   this.lastTrigger = nowSeconds; return true;
 }
 private offset(t: number): Offset {
   if (this.cancel) { const f = 1 - smooth((t - this.cancel.at) / 0.35); return Object.fromEntries(Object.entries(this.cancel.from).map(([k, v]) => [k, v * f])) as Offset; }
   if (!this.action) return zero();
   const age = Math.max(0, t - this.action.at), duration = this.action.name === 'nod' ? 1.35 : 2.2;
   if (age >= duration) return zero();
   const envelope = smooth(age / 0.3) * (1 - smooth((age - duration + 0.45) / 0.45));
   switch (this.action.name) {
     case 'nod': return { ...zero(), angleY: -3 * Math.sin(age / duration * Math.PI * 2) * envelope };
     case 'look-left': return { ...zero(), gazeX: -0.3 * envelope };
     case 'look-right': return { ...zero(), gazeX: 0.3 * envelope };
     default: return zero();
   }
 }
 sample(nowSeconds: number, blinkEnabled = true): Record<string, number> {
   if (!Number.isFinite(nowSeconds) || nowSeconds < 0) throw new RangeError('Motion time must be finite and nonnegative');
   const t = nowSeconds, phase = noise(this.seed) * Math.PI * 2, manual = this.offset(t);
   const block = Math.floor(t / 6), blinkAt = block * 6 + 2.1 + noise(this.seed ^ (block + 1) * 7919) * 2.9;
   const blinkAge = t - blinkAt;
   const blink = blinkEnabled && blinkAge >= 0 && blinkAge <= 0.23 ? Math.sin(blinkAge / 0.23 * Math.PI) ** 2 : 0;
   return {
     angleX: 0.55 * Math.sin(t * 0.39 + phase) + 0.18 * Math.sin(t * 0.73),
     angleY: 0.28 * Math.sin(t * 0.31 + phase) + manual.angleY,
     angleZ: 0.24 * Math.sin(t * 0.27 + phase),
     bodyAngleX: 0, bodyAngleZ: 0, weightShift: 0, armAngle: 0, handAngle: 0,
     breath: 0.1 + 0.08 * Math.sin(t * 1.5), eyeLOpen: 1 - blink * 0.95, eyeROpen: 1 - blink * 0.95,
     gazeX: 0.06 * Math.sin(t * 0.35 + phase) + manual.gazeX, gazeY: 0.025 * Math.sin(t * 0.52),
     eyeSmile: 0, mouthForm: 0, mouthOpen: 0, browY: 0, browAngle: 0, blush: 0
   };
 }
}
