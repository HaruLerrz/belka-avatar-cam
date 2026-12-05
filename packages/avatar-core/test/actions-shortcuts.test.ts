import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTIONS, hasCurrentShortcutKeys, restoreShortcutMapping } from '../../../apps/desktop/shared.js';
import { MOTION_ACTIONS } from '../src/motion-controller.js';
const prefix='CommandOrControl+Alt+';
const defaults={nod:prefix+'1','look-left':prefix+'2','look-right':prefix+'3',neutral:prefix+'4',talk:prefix+'5'};

test('five classroom actions preserve original shortcut positions and append manual talk at five',()=>{
 assert.deepEqual(ACTIONS,['nod','look-left','look-right','neutral','talk']);assert.deepEqual(ACTIONS,MOTION_ACTIONS);
 assert.deepEqual(restoreShortcutMapping(null),defaults);
});

test('obsolete smile default bindings migrate to neutral four and talk five without reintroducing smile',()=>{
 const legacy={nod:prefix+'1',smile:prefix+'2','look-left':prefix+'3','look-right':prefix+'4',neutral:prefix+'5'};
 assert.equal(hasCurrentShortcutKeys(legacy),false);const restored=restoreShortcutMapping(legacy);assert.equal(hasCurrentShortcutKeys(restored),true);
 assert.deepEqual(restored,defaults);assert.equal(Object.hasOwn(restored,'smile'),false);
});

test('legacy four custom shortcuts survive with a safe new talk binding while foreign shapes are rejected',()=>{
 const custom={nod:'Control+Q','look-left':'Control+W','look-right':'Control+E',neutral:'Control+R'};
 assert.deepEqual(restoreShortcutMapping({...custom,smile:{ignored:true}}),{...custom,talk:prefix+'5'});
 assert.equal(hasCurrentShortcutKeys(custom),false);assert.equal(hasCurrentShortcutKeys(restoreShortcutMapping(custom)),true);assert.equal(hasCurrentShortcutKeys({...custom,talk:'Control+T'}),true);
 assert.equal(hasCurrentShortcutKeys({...custom,smile:'Control+S'}),false);assert.equal(hasCurrentShortcutKeys({...restoreShortcutMapping(custom),smile:'Control+S'}),true);
 assert.equal(hasCurrentShortcutKeys({...custom,unrelated:'Control+X'}),false);
 assert.equal(hasCurrentShortcutKeys({nod:'Control+Q',smile:'Control+S'}),false);
 assert.equal(hasCurrentShortcutKeys(null),false);assert.equal(hasCurrentShortcutKeys([]),false);
 assert.deepEqual(restoreShortcutMapping([]),defaults);
 assert.deepEqual(restoreShortcutMapping({...custom,talk:'Control+T'}),{...custom,talk:'Control+T'});
});

test('new talk shortcut never steals a custom neutral binding and skips occupied fallback accelerators',()=>{
 const four={nod:prefix+'1','look-left':prefix+'2','look-right':prefix+'3',neutral:prefix+'5'};
 const restored=restoreShortcutMapping(four);assert.equal(restored.neutral,prefix+'5');assert.equal(restored.talk,prefix+'6');
 const occupied=restoreShortcutMapping({...four,'look-right':prefix+'6'});
 assert.notEqual(occupied.talk,prefix+'5');assert.notEqual(occupied.talk,prefix+'6');assert.match(occupied.talk,/Shift/);
 assert.equal(new Set(Object.values(occupied).map(value=>value.toLowerCase())).size,5);
 const duplicate=restoreShortcutMapping({...four,talk:four.nod});
 assert.equal(duplicate.nod,four.nod);assert.notEqual(duplicate.talk,four.nod);assert.equal(duplicate.talk,prefix+'6');
});
