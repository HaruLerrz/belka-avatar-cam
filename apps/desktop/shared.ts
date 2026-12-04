import type { Rig } from 'mesh-avatar';
import type { PhotoRegion } from '../../packages/avatar-core/src/photo-preparation.js';
export const ACTIONS=['nod','smile','look-left','look-right','neutral'] as const;
export type Action=typeof ACTIONS[number];
export type Quality='economy'|'standard'|'clear';
export const PRESETS={economy:{width:320,height:180,fps:10,min:7,max:12},standard:{width:640,height:360,fps:15,min:10,max:18},clear:{width:1280,height:720,fps:24,min:18,max:24}} as const;
export interface OutputSettings {quality:Quality;bufferMs:0|100|200;fpsMin:number;fpsMax:number}
export interface SourceMetadata {source_id:string;source_sha256:string;canonical:{width:number;height:number}}
export interface AvatarDocument {rig:Rig;assets:Record<string,Uint8Array>;sourceLabel:string;warnings:string[];seed:number;blinkEnabled:boolean;source:SourceMetadata;regions:readonly PhotoRegion[];composition?:{original:Uint8Array;mask:Uint8Array}}
export interface SelectedPhoto {name:string;bytes:Uint8Array}
export interface GeneratedInputs {portrait?:Uint8Array;person?:Uint8Array;background?:Uint8Array;closedEyes?:Uint8Array;sourceLabel:string;warnings:string[]}
export interface Environment {platform:string;arch:string;appVersion:string;electronVersion:string;modelsReady:boolean;helperReady:boolean}
export interface OutputStatus {state:'stopped'|'starting'|'sending'|'stopping'|'error';message:string;details?:unknown}
export type SetupSnapshot=import('./obs-setup.js').OBSSetupSnapshot;
export interface BelkaBridge {
 environment():Promise<Environment>;clock():Promise<number>;restoreAvatar():Promise<AvatarDocument|null>;
 selectPhoto():Promise<SelectedPhoto|null>;markPhotoNeedsRepair(required:boolean):Promise<void>;saveCanonical(bytes:Uint8Array):Promise<{hash:string;width:number;height:number}>;
 setAvatar(document:AvatarDocument):Promise<void>;startOutput(settings:OutputSettings):Promise<void>;stopOutput():Promise<void>;
 action(action:Action):void;onAction(listener:(action:Action,atSeconds:number)=>void):()=>void;
 onOutputStatus(listener:(status:OutputStatus)=>void):()=>void;configureShortcuts(mapping:Record<Action,string>|null):Promise<string[]>;
 openSetup():Promise<void>;setupStatus():Promise<SetupSnapshot>;downloadSetup():Promise<SetupSnapshot>;launchSetup():Promise<SetupSnapshot>;onSetupProgress(listener:(snapshot:SetupSnapshot)=>void):()=>void;getOutputDocument():Promise<{document:AvatarDocument;settings:OutputSettings;fps:number}>;
 outputReady():void;outputError(message:string):void;
 reportAssetIssue(issue:'generated-alignment'|'closed-eyes-not-closed'):Promise<string>;copyInstructions():Promise<void>;exportWorkPackage():Promise<string|null>;importWorkPackage():Promise<GeneratedInputs|null>;
 importAssetFiles(files:readonly{name:string;bytes:Uint8Array}[]):Promise<GeneratedInputs>;
}
declare global {interface Window{belka:BelkaBridge}}
