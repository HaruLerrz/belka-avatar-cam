import type {FrameView} from '../../packages/avatar-core/src/frame-view.js';
import type {FrameMotion, SceneSize} from '../../packages/avatar-core/src/live-framing.js';

export const FRAME_LABELS = {
  left:'取景框向左', right:'取景框向右', up:'取景框向上', down:'取景框向下',
  shot1:'切換機位 1', shot2:'切換機位 2', shot3:'切換機位 3', reset:'回到原構圖'
} as const;
export type FrameKey = keyof typeof FRAME_LABELS;
export const FRAME_KEYS = Object.keys(FRAME_LABELS) as FrameKey[];
export type FrameKeys = Partial<Record<FrameKey, string>>;

export interface Shot {name:string; view:FrameView}
export type Slots = [Shot|null, Shot|null, Shot|null];
export type Slot = 0|1|2;
export type FrameEdit =
  | {action:'save'|'update'; slot:Slot; name:string; view:FrameView}
  | {action:'rename'; slot:Slot; name:string}
  | {action:'clear'; slot:Slot};
export type FrameCommand =
  | {action:'set'; view:FrameView; grab?:{id:number; phase:'start'|'move'|'end'}}
  | {action:'recall'; slot:Slot}
  | {action:'reset'};
export interface FrameDetails extends SceneSize {
  generation:number;
  image:Uint8Array;
  slots:Slots;
  warning:string;
}
export interface FrameReader {
  onFrameMove(listener:(value:FrameMotion)=>void):()=>void;
}
export interface FrameRemote extends FrameReader {
  onFrameInterrupted(listener:()=>void):()=>void;
  frameDetails(session:string, generation:number):Promise<FrameDetails>;
  frameCommand(session:string, generation:number, input:FrameCommand):Promise<FrameMotion>;
  editShot(session:string, generation:number, input:FrameEdit):Promise<Slots>;
}

export function shotName(input:unknown):string {
  if (typeof input === 'string') {
    const name = input.trim();
    if (name && name.length <= 24 && !/[\p{Cc}\p{Cf}]/u.test(name)) return name;
  }
  throw Error('請輸入 1 到 24 個字的機位名稱。');
}

export function checkSlot(value:unknown):asserts value is Slot {
  if (value !== 0 && value !== 1 && value !== 2) throw Error('請選擇機位 1、2 或 3。');
}
