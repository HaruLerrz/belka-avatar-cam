import path from 'node:path';
import {createHash} from 'node:crypto';
import {checkedView, replaceFrame, sampleFrame, stepFrame, type FrameMotion, type SceneSize} from '../../packages/avatar-core/src/live-framing.js';
import type {FrameView} from '../../packages/avatar-core/src/frame-view.js';
import {checkSlot, shotName, type FrameDetails, type FrameKey, type Slots} from './framing-contract.js';
import {readPreferenceBytes, commitPreferenceBytes} from './preferences.js';
import type {AvatarDocument, ClipAvatarDocument} from './shared.js';

function fields(input:unknown, names:string[]):asserts input is Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).length !== names.length || names.some(k => !Object.hasOwn(input, k))) {
    throw Error('取景資料有誤，請重新開啟小控制窗。');
  }
}

function readSlots(bytes:Buffer, key:string, size:SceneSize):Slots {
  const saved:unknown = JSON.parse(bytes.toString('utf8'));
  fields(saved, ['schemaVersion','key','slots']);
  if (saved.schemaVersion !== 1 || saved.key !== key || !Array.isArray(saved.slots) || saved.slots.length !== 3) {
    throw Error('無法辨識機位設定。');
  }
  return saved.slots.map(shot => {
    if (shot === null) return null;
    fields(shot, ['name','view']);
    return {name:shotName(shot.name), view:checkedView(size, shot.view)};
  }) as Slots;
}

interface Loaded extends FrameDetails {file:string; known:Buffer|null}
interface Active {
  key:string;
  document:ClipAvatarDocument;
  base:FrameView;
  motion:FrameMotion;
  grab?:number;
  loading?:Promise<Loaded>;
  data?:Loaded;
  saving?:Promise<void>;
  pendingKeys?:{keys:Map<FrameKey,()=>boolean>; done:Promise<FrameMotion|undefined>};
}
interface Options {
  root:string;
  now:()=>number;
  thumbnail:(document:ClipAvatarDocument)=>Promise<SceneSize & {image:Uint8Array}>;
  send:(motion:FrameMotion)=>void;
}
const stale = () => Error('人物或場景已更換，請在目前的畫面操作。');

/** One timeline belongs to the active scene, independent of the controller
 * window and of stream start/stop. Only explicit slot edits touch the disk. */
export function createLiveFraming(options:Options) {
  let nextGeneration = 0;
  let active:Active|undefined;
  function snapshot(document:AvatarDocument|null|undefined):FrameMotion|null {
    if (active && active.document === document) return active.motion;
    const scene = document?.scene;
    if (document?.kind !== 'clips' || scene?.modelSpace !== 'full-scene-v1' || !scene.approvedSceneId) {
      active = undefined;
      return null;
    }
    // Both layer images and the approved scene are content addressed. Neither
    // the window session nor a variant's expression/atlas digest is an identity.
    const key = createHash('sha256').update(JSON.stringify([
      scene.id, scene.approvedSceneId, document.source.source_sha256
    ])).digest('hex');
    const base = scene.view;
    if (active?.key === key && active.base.cx === base.cx && active.base.cy === base.cy && active.base.zoom === base.zoom) {
      active.document = document;
    } else {
      active = {key, document, base, motion:{
        generation:++nextGeneration, revision:0, from:base, to:base, startedAt:0, duration:0
      }};
    }
    return active.motion;
  }

  async function load(owner:Active):Promise<Loaded> {
    const thumb = await options.thumbnail(owner.document);
    checkedView(thumb, owner.base);
    const file = path.join(options.root, 'camera-shots', owner.key + '.json');
    const data:Loaded = {...thumb, generation:owner.motion.generation, slots:[null,null,null], file, known:null, warning:''};
    try {
      data.known = await readPreferenceBytes(file);
      if (data.known) data.slots = readSlots(data.known, owner.key, data);
    } catch {
      data.warning = '無法讀取機位，已保留原檔。可繼續取景，請檢查資料夾後重開程式。';
    }
    if (active !== owner) throw stale();
    owner.data = data;
    return data;
  }

  function current(generation:number) {
    if (!active || active.motion.generation !== generation) throw stale();
    return active;
  }
  async function details(generation:number):Promise<FrameDetails> {
    const owner = current(generation);
    const data = owner.data ?? await (owner.loading ??= load(owner).catch(error => {
      delete owner.loading;
      throw error;
    }));
    // A new controller may connect while the previous one is committing.
    // On failure the writer gets the error and readers keep the last good copy.
    while (owner.saving) await owner.saving.catch(()=>{});
    current(generation);
    const {width,height,image,slots,warning} = data;
    return {generation, width, height, image, slots:structuredClone(slots), warning};
  }

  function move(owner:Active, data:Loaded, to:FrameView, smooth:boolean):FrameMotion {
    const target = checkedView(data, to);
    const motion = replaceFrame(owner.motion, target, options.now(), smooth);
    // A successful recall/reset supersedes only the grab already accepted
    // here. Its remaining samples may still be in flight from the controller.
    if (smooth) delete owner.grab;
    owner.motion = motion;
    options.send(motion);
    return motion;
  }

  function command(generation:number, input:unknown):FrameMotion {
    const owner = current(generation), data = owner.data;
    if (!data) throw stale();
    const action = (input as {action?:unknown}|null)?.action;
    if (action === 'set') {
      const pointer = Object.hasOwn(input as object,'grab');
      fields(input, pointer ? ['action','view','grab'] : ['action','view']);
      const view = checkedView(data, input.view);
      if (pointer) {
        fields(input.grab, ['id','phase']);
        const {id,phase} = input.grab;
        if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1 ||
            (phase !== 'start' && phase !== 'move' && phase !== 'end')) {
          throw Error('取景操作有誤，請放開滑鼠後再拖曳。');
        }
        if (phase === 'start') owner.grab = id;
        else if (owner.grab !== id) return owner.motion;
        else if (phase === 'end') delete owner.grab;
      }
      return move(owner, data, view, false);
    }
    if (action === 'reset') {
      fields(input, ['action']);
      return move(owner, data, owner.base, true);
    }
    if (action !== 'recall') throw Error('請選擇取景操作。');
    fields(input, ['action','slot']);
    checkSlot(input.slot);
    const shot = data.slots[input.slot];
    if (!shot) throw Error('請先在小控制窗儲存這個機位。');
    return move(owner, data, shot.view, true);
  }

  async function edit(generation:number, input:unknown):Promise<Slots> {
    const owner = current(generation), data = owner.data;
    if (!data || data.warning || owner.saving) throw Error('目前無法儲存機位，請稍後重試。');
    const action = (input as {action?:unknown}|null)?.action;
    const storesView = action === 'save' || action === 'update';
    if (!storesView && action !== 'clear' && action !== 'rename') throw Error('請選擇機位操作。');
    fields(input, ['action','slot',...(action === 'clear' ? [] : ['name']),...(storesView ? ['view'] : [])]);
    checkSlot(input.slot);
    const slots = structuredClone(data.slots);
    const previous = slots[input.slot];
    if (previous && action === 'save') throw Error('這個機位已儲存。請重新開啟小控制窗，使用筆形按鈕更新。');
    if (!previous && action !== 'save') throw Error('這個機位是空的。');
    slots[input.slot] = action === 'clear' ? null : {
      name:shotName(input.name),
      view:storesView ? checkedView(data, input.view) : previous!.view
    };
    const bytes = Buffer.from(JSON.stringify({schemaVersion:1, key:owner.key, slots}) + '\n');
    owner.saving = commitPreferenceBytes(data.file, data.known, bytes, undefined, () => current(generation)).then(()=>{
      data.known = bytes;
      data.slots = slots;
    });
    try {
      await owner.saving;
      return structuredClone(slots);
    } catch {
      throw Error('機位未儲存。請確認資料夾可寫入，若設定已在別處變更，請重開程式後再試。');
    } finally {
      delete owner.saving;
    }
  }

  function applyShortcut(owner:Active, key:FrameKey) {
    const {generation} = owner.motion;
    if (key === 'reset') return command(generation, {action:'reset'});
    if (key === 'shot1' || key === 'shot2' || key === 'shot3') {
      return command(generation, {action:'recall', slot:Number(key.slice(-1)) - 1});
    }
    const data = owner.data!;
    const at = checkedView(data, sampleFrame(owner.motion, options.now()));
    return move(owner, data, stepFrame(data, at, key, true), false);
  }

  async function shortcut(key:FrameKey, enabled:()=>boolean) {
    const owner = active;
    if (!owner || !enabled()) return;
    if (owner.data) return applyShortcut(owner,key);

    // One load, one decision. Keep at most one entry per key in press order.
    // Manual moves, changing scenes and disabling a binding still take priority.
    if (owner.pendingKeys) {
      owner.pendingKeys.keys.delete(key);
      owner.pendingKeys.keys.set(key,enabled);
      return owner.pendingKeys.done;
    }
    const {generation, revision} = owner.motion;
    const keys = new Map([[key,enabled]]);
    const done = details(generation).then(({slots})=>{
      if (owner !== active || revision !== owner.motion.revision) return;
      const usable = [...keys].reverse().filter(([,allowed])=>allowed()).map(([k])=>k);
      // An empty slot cannot displace a valid target. If none is valid,
      // let command() give the usual empty-slot feedback.
      const latest = usable.find(k=>!k.startsWith('shot') || slots[Number(k.slice(-1))-1]) ?? usable[0];
      if (latest) return applyShortcut(owner,latest);
    }).finally(()=>{delete owner.pendingKeys;});
    owner.pendingKeys = {keys,done};
    return done;
  }
  return {snapshot, details, command, edit, shortcut};
}
