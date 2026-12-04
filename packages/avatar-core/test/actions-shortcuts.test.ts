import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTIONS, hasCurrentShortcutKeys, restoreShortcutMapping } from '../../../apps/desktop/shared.js';
import { MOTION_ACTIONS } from '../src/motion-controller.js';

test('classroom actions and numeric shortcut order are exactly nod, left, right, neutral', () => {
  assert.deepEqual(ACTIONS, ['nod', 'look-left', 'look-right', 'neutral']);
  assert.deepEqual(ACTIONS, MOTION_ACTIONS);
  assert.deepEqual(restoreShortcutMapping(null), {
    nod: 'CommandOrControl+Alt+1', 'look-left': 'CommandOrControl+Alt+2',
    'look-right': 'CommandOrControl+Alt+3', neutral: 'CommandOrControl+Alt+4',
  });
});

test('legacy five-action defaults migrate to four and removed smile is never registered', () => {
  const legacy = { nod: 'CommandOrControl+Alt+1', smile: 'CommandOrControl+Alt+2',
    'look-left': 'CommandOrControl+Alt+3', 'look-right': 'CommandOrControl+Alt+4', neutral: 'CommandOrControl+Alt+5' };
  assert.equal(hasCurrentShortcutKeys(legacy), true);
  const restored = restoreShortcutMapping(legacy);
  assert.deepEqual(restored, restoreShortcutMapping(null));
  assert.equal(Object.hasOwn(restored, 'smile'), false);
});

test('custom current bindings survive legacy extra smile while foreign shapes are rejected', () => {
  const custom = { nod: 'Control+Q', 'look-left': 'Control+W', 'look-right': 'Control+E', neutral: 'Control+R' };
  assert.deepEqual(restoreShortcutMapping({ ...custom, smile: { ignored: true } }), custom);
  assert.equal(hasCurrentShortcutKeys({ ...custom, smile: 'Control+S' }), true);
  assert.equal(hasCurrentShortcutKeys({ ...custom, unrelated: 'Control+X' }), false);
  assert.equal(hasCurrentShortcutKeys({ nod: 'Control+Q', smile: 'Control+S' }), false);
  assert.equal(hasCurrentShortcutKeys(null), false);
  assert.equal(hasCurrentShortcutKeys([]), false);
  assert.deepEqual(restoreShortcutMapping([]), restoreShortcutMapping(null));
});
