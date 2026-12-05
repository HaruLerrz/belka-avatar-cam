/** Browser-safe first-use copy. Registration is never a claim that a consumer received frames. */
export interface MacOBSGuideState {
 schemaVersion:1;platform:'darwin';osVersion:string;supportedOS:boolean;obsDetected:boolean;supportedHost:boolean;hostVersion:string|null;extensionPresent:boolean;
 cameraRegistration:'registered'|'approval-required'|'not-found'|'unknown';runtimeReady:boolean;helperAvailable:boolean;
 installerState:string;installerVerified:boolean;receivedBytes:number;totalBytes:number;busy:boolean;
}
export function isMacOBSGuideState(value:unknown):value is MacOBSGuideState{
 if(!value||typeof value!=='object')return false;const row=value as MacOBSGuideState;
 return row.schemaVersion===1&&row.platform==='darwin'&&typeof row.osVersion==='string'&&typeof row.supportedOS==='boolean'&&typeof row.obsDetected==='boolean'&&typeof row.supportedHost==='boolean'&&(row.hostVersion===null||typeof row.hostVersion==='string')&&typeof row.extensionPresent==='boolean'&&['registered','approval-required','not-found','unknown'].includes(row.cameraRegistration)&&typeof row.runtimeReady==='boolean'&&typeof row.helperAvailable==='boolean'&&typeof row.installerState==='string'&&typeof row.installerVerified==='boolean'&&Number.isSafeInteger(row.receivedBytes)&&row.receivedBytes>=0&&Number.isSafeInteger(row.totalBytes)&&row.totalBytes>=0&&typeof row.busy==='boolean';
}
export function macCameraApprovalLocation(version:string):string{
 const major=Number(/^([0-9]+)/.exec(version)?.[1]);
 if(major>=15)return '系統設定 → 一般 → 登入項目與延伸功能 → 相機延伸功能（Camera Extensions），找到 OBS 並允許。';
 if(major>=13)return '系統設定 → 隱私權與安全性 → 安全性，在 OBS 系統軟體被阻擋的提示按「允許」。';
 return '依 macOS 的 OBS 提示開啟系統設定並允許相機延伸功能；這個版本需要 macOS 13 或更新版本。';
}
export function macOBSPrimaryLabel(state:MacOBSGuideState):string{
 if(state.busy)return state.installerState==='verifying'?'正在核對官方簽章…':'正在處理 OBS 設定…';
 if(state.supportedHost&&state.cameraRegistration==='approval-required')return '開啟系統設定，允許 OBS';
 if(!state.supportedHost)return state.installerVerified?'開啟官方 OBS 安裝映像':(state.obsDetected?'下載新版官方 OBS':'下載官方 OBS')+'（約 '+Math.ceil(state.totalBytes/1e6)+' MB）';
 return '開啟 OBS 完成一次設定';
}
export interface MacCameraEvidence {helperReady:boolean;deviceOpened:boolean;firstFrame:boolean;consumerVerified:false}
export const emptyMacCameraEvidence=():MacCameraEvidence=>({helperReady:false,deviceOpened:false,firstFrame:false,consumerVerified:false});
export function nextMacCameraEvidence(previous:MacCameraEvidence,status:{state:string;details?:unknown}):MacCameraEvidence{
 if(status.state==='stopped')return emptyMacCameraEvidence();
 const value=status.details;if(!value||typeof value!=='object')return previous;
 const event=value as {event?:unknown;backend?:unknown;publicBackend?:unknown;sentFrames?:unknown};
 if(event.publicBackend!=='obs-cmioextension'&&event.backend!=='obs')return previous;
 if(event.event==='helper_started')return emptyMacCameraEvidence();
 if(event.event==='device_opened')return {...previous,helperReady:true,deviceOpened:true,consumerVerified:false};
 if(event.event==='first_frame'&&status.state==='sending'&&typeof event.sentFrames==='number'&&Number.isSafeInteger(event.sentFrames)&&event.sentFrames>=1)return {helperReady:true,deviceOpened:true,firstFrame:true,consumerVerified:false};
 return previous;
}
