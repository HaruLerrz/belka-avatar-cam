export interface EtaSample {phase:string;completed?:number|undefined;total?:number|undefined;estimatedSeconds?:number|undefined;trackRate?:boolean|undefined}
const count=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
export function etaDuration(seconds:number):string {
 const rounded=Math.max(5,Math.ceil(seconds/5)*5),hours=Math.floor(rounded/3600),minutes=Math.floor(rounded%3600/60),remainder=rounded%60;
 return hours?hours+' 小時'+(minutes?' '+minutes+' 分鐘':''):minutes?minutes+' 分'+(remainder?' '+remainder+' 秒':'鐘'):rounded+' 秒';
}
/** A phase estimate, never a fabricated whole-install deadline. */
export class ProgressEta {
 private phase='';private total:number|undefined;private baseline:number|undefined;private baselineAt=0;private previous:number|undefined;private lastUpdate=0;private estimate:{seconds:number;at:number}|undefined;private complete=false;
 reset():void{this.phase='';this.total=undefined;this.baseline=undefined;this.previous=undefined;this.lastUpdate=0;this.estimate=undefined;this.complete=false;}
 update(sample:EtaSample,now:number):void {
  const measurable=count(sample.completed)&&count(sample.total)&&sample.total>0&&sample.completed<=sample.total;
  if(sample.phase!==this.phase||sample.total!==this.total||(measurable&&this.previous!==undefined&&sample.completed! < this.previous)){this.baseline=undefined;this.estimate=undefined;}
  this.phase=sample.phase;this.total=sample.total;this.lastUpdate=now;this.complete=measurable&&sample.completed===sample.total;this.previous=measurable?sample.completed:undefined;
  if(count(sample.estimatedSeconds)){this.estimate={seconds:sample.estimatedSeconds,at:now};return;}
  if(!sample.trackRate||!measurable){this.baseline=undefined;this.estimate=undefined;return;}
  if(this.baseline===undefined){this.baseline=sample.completed!;this.baselineAt=now;this.estimate=undefined;return;}
  const elapsed=(now-this.baselineAt)/1000,delta=sample.completed!-this.baseline;
  if(elapsed>=2&&delta>0)this.estimate={seconds:(sample.total!-sample.completed!)*elapsed/delta,at:now};
 }
 text(now:number):string {
  if(now-this.lastUpdate>=15000)return '正在重新估算剩餘時間，等待新的進度';
  if(this.complete)return '此階段已完成，正在接續處理';
  if(!this.estimate)return '正在估算剩餘時間';
  const seconds=this.estimate.seconds-(now-this.estimate.at)/1000;
  if(seconds<=0)return '正在重新估算剩餘時間';
  return '此階段預估剩餘約 '+etaDuration(seconds);
 }
}
