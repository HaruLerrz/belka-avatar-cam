/** Window-first startup work. Results are published only by the current owned run. */
export type StartupTaskState='waiting'|'loading'|'ready'|'empty'|'error'|'cancelled';
export type StartupPhase='waiting'|'restoring-avatar'|'checking-expression-family'|'checking-components'|'ready'|'empty'|'error'|'cancelled';
export interface StartupTaskSnapshot {run:number;state:StartupTaskState;phase:StartupPhase;canRetry:boolean}
export interface StartupSnapshot {avatar:StartupTaskSnapshot;components:StartupTaskSnapshot}
export interface StartupContext {run:number;signal:AbortSignal;current():void;phase(value:StartupPhase):void}
export function createStartupTask<T>(config:{load(context:StartupContext):Promise<T>;empty(value:T):boolean;failureMessage:string;changed?():void}){
 let snapshot:StartupTaskSnapshot={run:0,state:'waiting',phase:'waiting',canRetry:false},owned:AbortController|undefined,inFlight:Promise<T>|undefined,result:T,hasResult=false,closed=false;
 const pending=new Set<Promise<T>>();
 const notify=()=>config.changed?.();
 const cancelled=()=>new Error('啟動載入已取消，已保存的檔案仍保留。');
 function start():Promise<T>{
  if(closed)return Promise.reject(cancelled());if(inFlight)return inFlight;if(hasResult)return Promise.resolve(result);if(snapshot.state==='error')return Promise.reject(new Error(config.failureMessage));
  const run=snapshot.run+1,controller=new AbortController();owned=controller;snapshot={run,state:'loading',phase:'waiting',canRetry:false};notify();
  const current=()=>{if(closed||controller.signal.aborted||snapshot.run!==run)throw cancelled();};
  const context:StartupContext={run,signal:controller.signal,current,phase:phase=>{current();snapshot={...snapshot,phase};notify();}};
  const work=Promise.resolve().then(()=>config.load(context)).then(value=>{current();result=value;hasResult=true;const state=config.empty(value)?'empty':'ready';snapshot={run,state,phase:state,canRetry:false};notify();return value;},error=>{if(!closed&&!controller.signal.aborted&&snapshot.run===run){snapshot={run,state:'error',phase:'error',canRetry:true};notify();throw new Error(config.failureMessage,{cause:error});}throw cancelled();});
  inFlight=work;pending.add(work);void work.then(()=>finish(),()=>finish());function finish(){pending.delete(work);if(inFlight===work)inFlight=undefined;if(owned===controller)owned=undefined;}
  return work;
 }
 return {start,snapshot:()=>({...snapshot}),retry(){if(inFlight)return inFlight;hasResult=false;snapshot={...snapshot,state:'waiting',phase:'waiting',canRetry:false};return start();},replace(value:T){owned?.abort();owned=undefined;inFlight=undefined;result=value;hasResult=true;const state=config.empty(value)?'empty':'ready';snapshot={run:snapshot.run+1,state,phase:state,canRetry:false};notify();},cancel(){closed=true;owned?.abort();snapshot={...snapshot,state:'cancelled',phase:'cancelled',canRetry:false};notify();},async drain(){await Promise.allSettled([...pending]);}};
}
/** Both an actual window paint and renderer-installed handlers precede any heavy work. */
export function createWindowFirstStartup<A,C>(config:{avatar:ReturnType<typeof createStartupTask<A>>;components:ReturnType<typeof createStartupTask<C>>}){
 let painted=false,interactive=false,closed=false,started=false,expose!:()=>void;const exposed=new Promise<void>(resolve=>expose=resolve);
 function begin(){if(!closed&&painted&&interactive&&!started){started=true;expose();void config.avatar.start().catch(()=>{});void config.components.start().catch(()=>{});}}
 const wait=async()=>{await exposed;if(closed)throw new Error('程式正在關閉，啟動載入已取消。');};
 return {whenInteractive:wait,windowPainted(){painted=true;begin();},uiInteractive(){interactive=true;begin();},async avatar(){await wait();return config.avatar.start();},async components(){await wait();return config.components.start();},async retryAvatar(){await wait();return config.avatar.retry();},async retryComponents(){await wait();return config.components.retry();},cancel(){closed=true;expose();config.avatar.cancel();config.components.cancel();},async drain(){await Promise.all([config.avatar.drain(),config.components.drain()]);}};
}
