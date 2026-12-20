import type {FrameKeys,FrameReader,FrameRemote} from './framing-contract.js';
import type {FrameMotion} from '../../packages/avatar-core/src/live-framing.js';
import type {SourceSceneInput,SourceSceneDocument,SourceSceneReference,SceneWorkflowDraft} from './source-scene-storage.js';
export type {SourceSceneInput,SourceSceneDocument,SourceSceneReference,SourceSceneView,SceneWorkflowDraft} from './source-scene-storage.js';
import type {AimTransition} from '../../packages/avatar-core/src/aim-control.js';
import type { MotionBundle } from '../../packages/avatar-core/src/motion-bundle.js';
import type { Rig } from 'mesh-avatar';
import type { PhotoRegion } from '../../packages/avatar-core/src/photo-preparation.js';
import { isCurrentSourceExpressionAssessment, type SourceExpressionAssessment } from '../../packages/avatar-core/src/source-expression.js';
import { MOTION_ACTIONS } from '../../packages/avatar-core/src/motion-controller.js';
export const ACTIONS=MOTION_ACTIONS;
export type Action=typeof ACTIONS[number];
export function hasCurrentShortcutKeys(value:unknown):boolean{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const keys=Object.keys(value).filter(name=>name!=='smile'); // Ignore only the removed legacy action.
 return keys.length===ACTIONS.length&&ACTIONS.every(name=>Object.hasOwn(value,name));
}
export function restoreShortcutMapping(value:unknown):Record<Action,string>{
 const prefix='CommandOrControl+Alt+',defaults=Object.fromEntries(ACTIONS.map((name,index)=>[name,prefix+(index+1)])) as Record<Action,string>;
 if(!value||typeof value!=='object'||Array.isArray(value))return defaults;
 const stored=value as Record<string,unknown>,legacy=['nod','smile','look-left','look-right','neutral'];
 if(legacy.every((name,index)=>stored[name]===prefix+(index+1)))return defaults;
 for(const name of ACTIONS){const accelerator=stored[name];if(typeof accelerator==='string'&&accelerator.trim()&&accelerator.length<=80)defaults[name]=accelerator;}
 const key=(value:string)=>value.toLowerCase().replace(/\s/g,'').replace(/commandorcontrol|command|control|ctrl|cmd/g,'primary').replace(/option/g,'alt');
 const used=new Set(ACTIONS.filter(name=>name!=='talk').map(name=>key(defaults[name])));
 if(used.has(key(defaults.talk))){const candidates=[prefix+'5',prefix+'6','CommandOrControl+Alt+Shift+5','CommandOrControl+Alt+Shift+6',prefix+'7',prefix+'8',prefix+'9'];defaults.talk=candidates.find(value=>!used.has(key(value)))!;}
 return defaults;
}
export type Quality='economy'|'standard'|'clear';
export const DEFAULT_QUALITY:Quality='clear';
export const MIN_OUTPUT_FPS=4,MAX_OUTPUT_FPS=24;
export const PRESETS={economy:{width:320,height:180,fps:6,min:4,max:8},standard:{width:640,height:360,fps:8,min:6,max:11},clear:{width:1280,height:720,fps:6,min:4,max:8}} as const;
export type CameraTexture='off'|'standard'|'strong'|'webcam';
export interface OutputSettings {quality:Quality;bufferMs:0|100|200;fpsMin:number;fpsMax:number;cameraTexture?:CameraTexture;blinkEnabled?:boolean;signalArtifacts?:boolean}
export const DEFAULT_OUTPUT_SETTINGS:Readonly<OutputSettings>=Object.freeze({quality:DEFAULT_QUALITY,bufferMs:0,cameraTexture:'webcam',blinkEnabled:true,signalArtifacts:false,fpsMin:PRESETS[DEFAULT_QUALITY].min,fpsMax:PRESETS[DEFAULT_QUALITY].max});
export function validateOutputSettings(value:OutputSettings):OutputSettings{
 if(!value||!Object.hasOwn(PRESETS,value.quality)||![0,100,200].includes(value.bufferMs))throw new Error('請選擇有效的畫質與影像緩衝。');
 if(!Number.isInteger(value.fpsMin)||!Number.isInteger(value.fpsMax)||value.fpsMin<MIN_OUTPUT_FPS||value.fpsMax>MAX_OUTPUT_FPS||value.fpsMin>value.fpsMax)throw new Error('更新率範圍須介於 4–24 FPS，且下限不可超過上限。');
 if(value.cameraTexture!==undefined&&!['off','standard','strong','webcam'].includes(value.cameraTexture))throw new Error('請選擇原畫面、鏡頭雜訊或舊筆電鏡頭。');
 if(value.signalArtifacts!==undefined&&typeof value.signalArtifacts!=='boolean')throw new Error('訊號效果設定不正確。');
 if(value.blinkEnabled!==undefined&&typeof value.blinkEnabled!=='boolean')throw new Error('眨眼設定無效。');
 return {quality:value.quality,bufferMs:value.bufferMs,fpsMin:value.fpsMin,fpsMax:value.fpsMax,cameraTexture:value.cameraTexture??'webcam',blinkEnabled:value.blinkEnabled??true,signalArtifacts:value.signalArtifacts??false};
}
/** A stable pre-output preview rate within the user's range; output chooses independently on each start. */
export function previewConfiguration(value:OutputSettings):{width:number;height:number;fps:number}{
 const settings=validateOutputSettings(value),preset=PRESETS[settings.quality];
 return {width:preset.width,height:preset.height,fps:Math.min(settings.fpsMax,Math.max(settings.fpsMin,preset.fps))};
}
export interface SourceMetadata {source_id:string;source_sha256:string;canonical:{width:number;height:number}}
export function isSourceMetadata(value:unknown):value is SourceMetadata{
 if(!value||typeof value!=='object')return false;
 const source=value as SourceMetadata;
 return typeof source.source_id==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(source.source_id)
  &&typeof source.source_sha256==='string'&&/^[a-f0-9]{64}$/.test(source.source_sha256)
  &&Boolean(source.canonical)&&[source.canonical.width,source.canonical.height].every(size=>Number.isInteger(size)&&size>=1&&size<=16384);
}
export interface NeutralAnalysis {source_sha256:string;assessment:SourceExpressionAssessment}
/** Analysis completed is distinct from human acceptance of expression, identity and motion. */
export function hasCurrentNeutralAnalysis(value:{source:SourceMetadata;neutralAnalysis?:NeutralAnalysis}):boolean{
 if(!value||!isSourceMetadata(value.source))return false;
 const review=value.neutralAnalysis,assessment=review?.assessment;
 return Boolean(review&&review.source_sha256===value.source.source_sha256
  &&isCurrentSourceExpressionAssessment(assessment)&&assessment.requiresRepair===false);
}
export interface ImportedMotionPackage {motionBundle:MotionBundle;scene?:SourceSceneReference;expressionFamilyId?:string}
interface AvatarBase {expressionFamilyId?:string;scene?:SourceSceneReference;neutralAnalysis?:NeutralAnalysis;derivedFrom?:SourceMetadata;sourceLabel:string;warnings:string[];seed:number;source:SourceMetadata}
export interface MeshAvatarDocument extends AvatarBase {kind?:'mesh';rig:Rig;assets:Record<string,Uint8Array>;blinkEnabled:boolean;regions:readonly PhotoRegion[];composition?:{original:Uint8Array;mask:Uint8Array}}
export interface ClipAvatarDocument extends AvatarBase {kind:'clips';motionBundle:MotionBundle}
export type AvatarDocument=MeshAvatarDocument|ClipAvatarDocument;
export function avatarSourcePng(document:AvatarDocument):Uint8Array|undefined{return document.kind==='clips'?document.motionBundle.sourcePng:document.composition?.original;}
export interface MotionProgress {diagnostic?:{id:string;code:string;stage?:string;reason:string;saved:boolean};event?:string;stage?:string;message?:string;progress?:number;phase?:string;clip?:string;frame?:number;total?:number;completed?:number;estimatedRemainingSeconds?:number}
export interface MotionPreparationInput {landmarks:readonly Readonly<{x:number;y:number;z:number}>[];sourceSha256:string;sourceId:string;scene?:SourceSceneReference;layers?:{foregroundPng:Uint8Array;backgroundPng:Uint8Array}}

export interface SelectedPhoto {name:string;bytes:Uint8Array}
export interface GeneratedInputs {originalSource?:SourceMetadata;portrait?:Uint8Array;person?:Uint8Array;background?:Uint8Array;closedEyes?:Uint8Array;sourceLabel:string;warnings:string[]}
export interface Environment {platform:string;arch:string;appVersion:string;buildHash:string;sourceFingerprint:string;sourceRevision:string|null;electronVersion:string;modelsReady:boolean;helperReady:boolean;cameraBackend:'native-mf'|'native-cmio'|'simulated'|null}
export interface OutputStatus {state:'stopped'|'starting'|'sending'|'stopping'|'error';message:string;details?:unknown}
export type SetupSnapshot=import('./camera-backend.js').CameraSetupSnapshot;
export interface StorageLocation {portable:boolean;dataPath:string;appFolder:string;storagePaths?:{userData:string;sessionData:string;logs:string;crashDumps:string}}
export type AccelerationMode='light'|'cpu'|'cuda';
export interface AccelerationSnapshot {deviceName:string|null;selection:AccelerationMode;recommended:AccelerationMode;cudaAvailable:boolean;reason:string;plans:{cpu:import('./component-installation.js').ComponentPlan;cuda?:import('./component-installation.js').ComponentPlan;light?:import('./component-installation.js').ComponentPlan};ready:boolean}
export interface ComponentSnapshot {ready:boolean;plan:import('./component-installation.js').ComponentPlan;reason?:string}
export interface ComponentStorageSnapshot {supported:boolean;totalBytes:number;items:readonly {mode:'cpu'|'cuda';bytes:number;logicalBytes?:number;removable:boolean;reason?:string}[]}
export interface ComponentStorageProgress {phase:'checking'|'removing';completedBytes:number;totalBytes:number}
export interface AppPreferences {
 schemaVersion:1;
 outputSettings:Required<OutputSettings>;
 globalEnabled:boolean;
 shortcuts:Record<Action,string>|null;
 framingKeys?:FrameKeys;
 controller:{pinned:boolean;eyesFollowHead:boolean;hold:boolean;mode:'head'|'body'|'camera';expressionLevel:0|1|2|3};
}
export interface PreferencesPatch {
 outputSettings?:Partial<Required<OutputSettings>>;
 globalEnabled?:boolean;
 shortcuts?:Record<Action,string>|null;
 framingKeys?:FrameKeys;
 controller?:Partial<AppPreferences['controller']>;
}
export interface PreferencesBridge {
 getPreferences():Promise<AppPreferences>;
 updatePreferences(patch:PreferencesPatch):Promise<AppPreferences>;
 onPreferencesChanged(listener:(preferences:AppPreferences)=>void):()=>void;
}
export type ExpressionFamilyLevel=0|1|2|3;
export interface ExpressionFamilyState {desiredLevel:ExpressionFamilyLevel;activeLevel:ExpressionFamilyLevel;availableLevels:ExpressionFamilyLevel[];needsPreparation:boolean;busy:boolean;revision:number;sourceId:string}
export type AvatarChange={revision:number;phase:'prepare'|'rollback';document:AvatarDocument;controller:ControllerState}|{revision:number;phase:'commit';controller:ControllerState};
export interface AvatarChangeAcknowledgement {revision:number;ok:boolean;error?:string}
export interface ExpressionFamilyBridge {getExpressionFamily():Promise<ExpressionFamilyState>;selectExpression(level:ExpressionFamilyLevel):Promise<ExpressionFamilyState>}
export interface ControllerState {framing?:FrameMotion|null;revision:number;session:string|null;aim:AimTransition|null;speakingSince:number|null;lastAction:{name:Action;atSeconds:number}|null;ready:boolean;lookControl:boolean;cameraGaze:boolean;eyesFollowHead:boolean;expressionReady:boolean;expressionCurrent:boolean;expressionLevel:0|1|2|3;expressionFamily:ExpressionFamilyState;body:AimTransition|null;bodyLean:boolean;bodyStatus:string;busy:boolean;pinned:boolean;visible:boolean;output:OutputStatus['state'];shortcutLabel:string;shortcutAvailable:boolean;motionEpoch:number;buildHash:string}
export interface ControllerBridge extends FrameRemote,PreferencesBridge,ExpressionFamilyBridge {
 state():Promise<ControllerState>;clock():Promise<number>;setAim(x:number,y:number,session:string):Promise<ControllerState>;holdDirection(x:number,y:number,session:string):Promise<ControllerState>;release(session:string):Promise<ControllerState>;keepAlive(session:string):void;
 setPinned(pinned:boolean):Promise<ControllerState>;setEyesFollowHead(enabled:boolean):Promise<ControllerState>;setBodyLean(sideways:number,forward:number,session:string):Promise<ControllerState>;holdBodyLean(sideways:number,forward:number,session:string):Promise<ControllerState>;releaseBodyLean(session:string):Promise<ControllerState>;action(action:Action):Promise<ControllerState>;setTalking(talking:boolean):Promise<ControllerState>;close():Promise<void>;prepareDirections():Promise<void>;prepareCameraGaze():Promise<void>;prepareBodyLean():Promise<void>;prepareExpression():Promise<void>;onState(listener:(state:ControllerState)=>void):()=>void;
}
export interface BelkaBridge extends FrameReader,PreferencesBridge,ExpressionFamilyBridge {
 onFrameNotice(listener:(message:string)=>void):()=>void;
 onPreviewMinimized(listener:(value:boolean)=>void):()=>void;
 startupPhase(input:{event:'renderer-restore-start'|'renderer-restore-end'|'renderer-png-decode-start'|'renderer-png-decode-end'|'renderer-webgl-start'|'renderer-webgl-end';run:number;outcome?:import('./startup-timeline.js').StartupOutcome;durationMs?:number}):Promise<void>;
 startupState():Promise<import('./startup-lifecycle.js').StartupSnapshot>;startupUiReady():Promise<import('./startup-lifecycle.js').StartupSnapshot>;retryStartupAvatar():Promise<AvatarDocument|null>;skipStartupAvatar():Promise<import('./startup-lifecycle.js').StartupSnapshot>;startupPreviewReady(run:number,outputEligible:boolean):Promise<void>;onStartupState(listener:(state:import('./startup-lifecycle.js').StartupSnapshot)=>void):()=>void;
 openController():Promise<ControllerState>;controllerState():Promise<ControllerState>;onAim(listener:(aim:AimTransition)=>void):()=>void;onControllerState(listener:(state:ControllerState)=>void):()=>void;onLookControlRequest(listener:()=>void):()=>void;prepareLookControl(input:MotionPreparationInput):Promise<MotionBundle>;prepareSpeaking(input:MotionPreparationInput):Promise<MotionBundle>;prepareCameraGaze(input:MotionPreparationInput):Promise<MotionBundle>;onCameraGazeRequest(listener:()=>void):()=>void;onBodyLeanRequest(listener:()=>void):()=>void;onExpressionRequest(listener:()=>void):()=>void;prepareExpression(input:MotionPreparationInput):Promise<MotionBundle>;prepareBodyLean(input:{sourceSha256:string;neutralFrameSha256:string;background:Uint8Array;mask:Uint8Array}):Promise<MotionBundle>;bodyRenderingStatus(input:{sourceSha256:string;ready:boolean;reason?:string}):Promise<void>;
 componentStorage():Promise<ComponentStorageSnapshot>;releaseComponents(target:'unused'|'all'):Promise<{removedBytes:number}>;onComponentStorageProgress(listener:(progress:ComponentStorageProgress)=>void):()=>void;
 storageLocation():Promise<StorageLocation>;openStorageFolder(target:'app'|'data'):Promise<void>;manageCamera():Promise<SetupSnapshot>;
 accelerationStatus():Promise<AccelerationSnapshot>;setAcceleration(mode:AccelerationMode):Promise<AccelerationSnapshot>;
 componentStatus():Promise<ComponentSnapshot>;installComponents(mode:AccelerationMode):Promise<ComponentSnapshot>;cancelComponents():Promise<void>;onComponentProgress(listener:(progress:import('./component-installation.js').ComponentProgress)=>void):()=>void;
 environment():Promise<Environment>;clock():Promise<number>;restoreAvatar():Promise<AvatarDocument|null>;
 prepareExpressionProfile(input:MotionPreparationInput):Promise<ExpressionFamilyState>;onAvatarChanged(listener:(change:AvatarChange)=>void):()=>void;acknowledgeAvatarChange(value:AvatarChangeAcknowledgement):Promise<void>;
 prepareMotion(input:MotionPreparationInput):Promise<MotionBundle>;cancelMotion():Promise<void>;onMotionProgress(listener:(progress:MotionProgress)=>void):()=>void;importMotionPackage():Promise<ImportedMotionPackage|null>;exportMotionPackage():Promise<string|null>;
 saveSourceScene(input:SourceSceneInput):Promise<SourceSceneDocument>;getSourceScene(id:string):Promise<SourceSceneDocument|null>;hasCompleteSourceScene(reference:SourceSceneReference):Promise<boolean>;saveSceneWorkflow(draft:SceneWorkflowDraft|null):Promise<SceneWorkflowDraft|null>;loadSceneWorkflow():Promise<SceneWorkflowDraft|null>;
 selectPhoto():Promise<SelectedPhoto|null>;markPhotoNeedsRepair(required:boolean,sourceSha256:string,goal?:'photo-repair'|'body-layer',sceneId?:string):Promise<void>;saveCanonical(bytes:Uint8Array):Promise<{hash:string;width:number;height:number}>;
 setAvatar(document:AvatarDocument):Promise<void|{warning?:string}>;startOutput(settings:OutputSettings):Promise<void>;stopOutput():Promise<void>;
 action(action:Action):void;onAction(listener:(action:Action,atSeconds:number)=>void):()=>void;
 onMotionEpoch(listener:(atSeconds:number,speakingSince?:number|null)=>void):()=>void;
 onOutputStatus(listener:(status:OutputStatus)=>void):()=>void;configureShortcuts(mapping:Record<Action,string>|null):Promise<string[]>;
 setupStatus():Promise<SetupSnapshot>;launchSetup():Promise<SetupSnapshot>;openOBSHost():Promise<SetupSnapshot>;openCameraSettings():Promise<SetupSnapshot>;cancelCameraSetup():Promise<SetupSnapshot>;onSetupProgress(listener:(snapshot:SetupSnapshot)=>void):()=>void;getOutputDocument():Promise<{document:AvatarDocument;settings:OutputSettings;fps:number;motionEpoch:number;speakingSince:number|null;aim?:AimTransition|null}>;
 outputReady():void;outputError(message:string):void;
 reportAssetIssue(issue:'generated-alignment'|'closed-eyes-not-closed'):Promise<string>;getAssetInstructions():Promise<string>;copyInstructions():Promise<void>;getBodyLayerInstructions(role:'person'|'room'):Promise<string>;copyBodyLayerInstructions(role:'person'|'room'):Promise<string>;exportWorkPackage():Promise<string|null>;importWorkPackage():Promise<GeneratedInputs|null>;
 importAssetFiles(files:readonly{name:string;bytes:Uint8Array}[]):Promise<GeneratedInputs>;
}
declare global {interface Window{belka:BelkaBridge;remote:ControllerBridge}}
