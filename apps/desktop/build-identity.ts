/** Browser-safe build identity shared by the native window and renderer. */
export interface BuildIdentity {schemaVersion:1;version:string;buildHash:string;sourceFingerprint:string;sourceRevision:string|null;productionFiles?:number}
export function formatBuildTitle(value:{version:string;buildHash:string}):string{
 if(!/^[0-9A-Za-z][0-9A-Za-z.+-]{0,79}$/.test(value.version)||!/^([a-f0-9]{12})$/.test(value.buildHash))throw new Error('Invalid build title identity');
 return 'Belka Avatar Cam '+value.version+' · '+value.buildHash;
}
export function validateBuildIdentity(value:unknown,expectedVersion?:string):BuildIdentity{
 if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Build identity is missing');const info=value as BuildIdentity;
 if(info.schemaVersion!==1||typeof info.version!=='string'||typeof info.buildHash!=='string'||typeof info.sourceFingerprint!=='string'||!/^[a-f0-9]{64}$/.test(info.sourceFingerprint)||info.buildHash!==info.sourceFingerprint.slice(0,12)||info.sourceRevision!==null&&(typeof info.sourceRevision!=='string'||!/^[a-f0-9]{40}$/.test(info.sourceRevision))||expectedVersion!==undefined&&info.version!==expectedVersion)throw new Error('Build identity does not match this application');
 formatBuildTitle(info);return info;
}
export interface BuildTitleWindow {setTitle(title:string):void;on(event:'page-title-updated',listener:(event:{preventDefault():void},title:string)=>void):unknown}
export function lockBuildTitle(window:BuildTitleWindow,identity:{version:string;buildHash:string}):string{
 const title=formatBuildTitle(identity);window.setTitle(title);window.on('page-title-updated',event=>{event.preventDefault();window.setTitle(title);});return title;
}