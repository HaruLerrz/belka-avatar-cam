/** Shared, bounded aim coordinates and physical-time transitions. No UI, timers or device access. */
export interface AimPoint {readonly x:number;readonly y:number}
export interface AimTransition {
 readonly seq:number;readonly from:AimPoint;readonly to:AimPoint;
 readonly atSeconds:number;readonly durationSeconds:number;readonly held:boolean;
}
export interface AimTransitionInput {readonly atSeconds:number;readonly held:boolean;readonly to?:AimPoint;readonly seq?:number;readonly durationSeconds?:number}
const origin=():AimPoint=>Object.freeze({x:0,y:0});
function record(value:unknown,keys:readonly string[],label:string):Record<string,unknown>{
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!==[...keys].sort().join(','))throw new TypeError(label+' has an invalid shape.');
 return value as Record<string,unknown>;
}
function time(value:unknown,label:string):number{if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>Number.MAX_SAFE_INTEGER)throw new RangeError(label+' must be finite nonnegative seconds.');return value;}
export function validateAimPoint(value:unknown):AimPoint {
 const p=record(value,['x','y'],'Aim point');
 for(const key of ['x','y'] as const)if(typeof p[key]!=='number'||!Number.isFinite(p[key])||p[key]<-1||p[key]>1)throw new RangeError('Aim coordinate must be finite within -1..1.');
 return Object.freeze({x:p.x as number,y:p.y as number});
}
/** Copy/freeze before retaining an IPC object. A release always targets the neutral center. */
export function validateAimTransition(value:unknown):AimTransition {
 const t=record(value,['seq','from','to','atSeconds','durationSeconds','held'],'Aim transition');
 if(!Number.isSafeInteger(t.seq)||(t.seq as number)<0)throw new RangeError('Aim sequence must be a nonnegative safe integer.');
 if(typeof t.held!=='boolean')throw new TypeError('Aim held state must be boolean.');
 const from=validateAimPoint(t.from),to=validateAimPoint(t.to),atSeconds=time(t.atSeconds,'Aim event time'),durationSeconds=time(t.durationSeconds,'Aim duration');
 if(durationSeconds>1)throw new RangeError('Aim duration must be within 0–1 seconds.');
 if(!t.held&&(to.x!==0||to.y!==0))throw new RangeError('Released aim must return to the neutral center.');
 return Object.freeze({seq:t.seq as number,from,to,atSeconds,durationSeconds,held:t.held});
}
/** Sampling is analytic and independent of callback order/FPS. Authored pose selection is a separate step. */
export function sampleAim(transition:AimTransition|null,atSeconds:number):AimPoint {
 const at=time(atSeconds,'Aim sample time');if(transition===null)return origin();const t=validateAimTransition(transition);
 if(at<t.atSeconds)return t.from;if(t.durationSeconds===0||at>=t.atSeconds+t.durationSeconds)return t.to;
 const u=Math.max(0,Math.min(1,(at-t.atSeconds)/t.durationSeconds)),gain=u*u*(3-2*u);
 return Object.freeze({x:t.from.x+(t.to.x-t.from.x)*gain,y:t.from.y+(t.to.y-t.from.y)*gain});
}
/** Main redirects from the old trajectory at this exact shared time; views receive the whole result. */
export function createAimTransition(previous:AimTransition|null,input:AimTransitionInput):AimTransition {
 const at=time(input.atSeconds,'Aim event time'),old=previous===null?null:validateAimTransition(previous);
 if(old&&at<old.atSeconds)throw new RangeError('Aim event time must not move backwards.');
 if(typeof input.held!=='boolean')throw new TypeError('Aim held state must be boolean.');
 if(input.held&&input.to===undefined)throw new TypeError('Held aim requires a target.');
 const to=input.to===undefined?origin():validateAimPoint(input.to),seq=input.seq??(old?old.seq+1:0);
 if(old&&seq<=old.seq)throw new RangeError('New aim sequence must advance.');
 return validateAimTransition({seq,from:sampleAim(old,at),to,atSeconds:at,durationSeconds:input.durationSeconds??(input.held ? .18 : .30),held:input.held});
}
