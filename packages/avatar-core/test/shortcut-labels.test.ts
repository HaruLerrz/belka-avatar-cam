import test from 'node:test';
import assert from 'node:assert/strict';
import { acceleratorFromKeyboardEvent, normalizeShortcutAccelerator, shortcutLabel, type ShortcutKeyboardEvent } from '../../../apps/desktop/shortcut-labels.js';
import { restoreShortcutMapping } from '../../../apps/desktop/shared.js';

const key = (value: Partial<ShortcutKeyboardEvent> = {}): ShortcutKeyboardEvent => ({
  key: '3', code: 'Digit3', type: 'keydown', ctrlKey: true,
  metaKey: false, altKey: true, shiftKey: false, ...value,
});

test('default labels name keys on each platform without exposing Electron aliases', () => {
  assert.equal(shortcutLabel('CommandOrControl+Alt+3', 'win32'), 'Ctrl + Alt + 3');
  assert.equal(shortcutLabel('CommandOrControl+Alt+3', 'darwin'), '⌘ + ⌥ + 3');
  assert.equal(normalizeShortcutAccelerator('CommandOrControl+Alt+3', 'win32'), 'Control+Alt+3');
  assert.equal(normalizeShortcutAccelerator('CommandOrControl+Alt+3', 'darwin'), 'Command+Alt+3');
  assert.equal(shortcutLabel('ctrl+option+shift+q', 'win32'), 'Ctrl + Alt + Shift + Q');
});

test('explicit custom modifiers keep their meaning instead of adopting platform defaults', () => {
  assert.equal(shortcutLabel('Control+Q', 'darwin'), '⌃ + Q');
  assert.equal(shortcutLabel('Command+Q', 'darwin'), '⌘ + Q');
  assert.equal(normalizeShortcutAccelerator('Control+Q', 'darwin'), 'Control+Q');
  assert.equal(normalizeShortcutAccelerator('Command+Q', 'win32'), null);
  assert.equal(shortcutLabel('Command+Q', 'win32'), '不適用此電腦，請重新設定');
  assert.equal(shortcutLabel('Super+Alt+2', 'win32'), 'Win + Alt + 2');
  assert.equal(normalizeShortcutAccelerator('Meta+Alt+2', 'darwin'), 'Command+Alt+2');
});

test('legacy default migration and custom mapping still pass through the display adapter', () => {
  const legacy = { nod: 'CommandOrControl+Alt+1', smile: 'CommandOrControl+Alt+2',
    'look-left': 'CommandOrControl+Alt+3', 'look-right': 'CommandOrControl+Alt+4', neutral: 'CommandOrControl+Alt+5' };
  const migrated = restoreShortcutMapping(legacy);
  assert.equal(shortcutLabel(migrated['look-right'], 'win32'), 'Ctrl + Alt + 3');
  const custom = restoreShortcutMapping({ nod: 'Control+Q', 'look-left': 'Alt+W', 'look-right': 'Control+Shift+E', neutral: 'Control+R' });
  assert.equal(shortcutLabel(custom.nod, 'darwin'), '⌃ + Q');
  assert.equal(shortcutLabel(custom['look-left'], 'win32'), 'Alt + W');
  assert.equal(shortcutLabel(custom['look-right'], 'win32'), 'Ctrl + Shift + E');
});

test('capture uses actual platform modifiers and handles Shift or Option generated characters', () => {
  assert.equal(acceleratorFromKeyboardEvent(key(), 'win32'), 'Control+Alt+3');
  assert.equal(acceleratorFromKeyboardEvent(key({ ctrlKey: false, metaKey: true }), 'darwin'), 'Command+Alt+3');
  assert.equal(acceleratorFromKeyboardEvent(key({ ctrlKey: false, metaKey: true }), 'win32'), 'Super+Alt+3');
  assert.equal(acceleratorFromKeyboardEvent(key({ key: '#', shiftKey: true }), 'win32'), 'Control+Alt+Shift+3');
  assert.equal(acceleratorFromKeyboardEvent(key({ key: 'œ', code: 'KeyQ', ctrlKey: false }), 'darwin'), 'Alt+Q');
  assert.equal(acceleratorFromKeyboardEvent(key({ key: 'q', code: '' }), 'win32'), 'Control+Alt+Q');
  assert.equal(acceleratorFromKeyboardEvent(key({ key: 'z', code: 'KeyY' }), 'win32'), 'Control+Alt+Z');
  assert.equal(acceleratorFromKeyboardEvent(key({ key: 'a', code: 'KeyQ' }), 'win32'), 'Control+Alt+A');
});

test('numeric keypad bindings stay distinct and NumLock-off navigation is not captured', () => {
  assert.equal(acceleratorFromKeyboardEvent(key({ code: 'Numpad3' }), 'win32'), 'Control+Alt+num3');
  assert.equal(shortcutLabel('Control+Alt+num3', 'win32'), 'Ctrl + Alt + 數字鍵盤 3');
  assert.equal(acceleratorFromKeyboardEvent(key({ key: 'PageDown', code: 'Numpad3' }), 'win32'), null);
});

test('capture ignores IME, composition, keyup, repeats, modifier-only and unsupported keys', () => {
  for (const change of [
    { isComposing: true }, { keyCode: 229 }, { key: 'Process' }, { key: 'Dead' }, { key: 'Unidentified' },
    { repeat: true }, { type: 'keyup' }, { key: 'Control', code: 'ControlLeft' }, { key: 'AltGraph', code: 'AltRight' },
    { key: 'Escape', code: 'KeyQ' }, { key: 'Escape', code: 'Escape' }, { key: 'Esc', code: '' },
    { key: 'F25', code: 'F25' }, { key: 'Enter', code: 'KeyA' }, { key: '中', code: '' }, { key: '+', code: '' },
    { ctrlKey: false, altKey: false }, { ctrlKey: false, altKey: false, shiftKey: true },
    { getModifierState: (name: string) => name === 'AltGraph' },
  ] satisfies Partial<ShortcutKeyboardEvent>[]) assert.equal(acceleratorFromKeyboardEvent(key(change), 'win32'), null, JSON.stringify(change));
});

test('invalid or ambiguous accelerator text is rejected without leaking its internal representation', () => {
  for (const value of ['', 'Control', 'Control+', 'Shift+A', 'Control+Alt', 'Control+A+B', 'Ctrl+Control+A',
    'Control+Control+A', 'Control++A', 'Control+中', 'AltGraph+A', 'Command+Super+A']) {
    assert.equal(normalizeShortcutAccelerator(value, 'darwin'), null, value);
    assert.equal(shortcutLabel(value, 'darwin'), '尚未設定', value);
  }
  assert.equal(normalizeShortcutAccelerator(' Shift + cmdorctrl + q ', 'darwin'), 'Command+Shift+Q');
});

test('existing function and navigation bindings preserve their Electron meaning and readable labels', () => {
  for (const [input, canonical] of [
    ['F1', 'F1'], ['f24', 'F24'], ['Space', 'Space'], ['Tab', 'Tab'], ['Enter', 'Return'],
    ['Esc', 'Escape'], ['Escape', 'Escape'], ['Backspace', 'Backspace'], ['Delete', 'Delete'],
    ['Insert', 'Insert'], ['Home', 'Home'], ['End', 'End'], ['PageUp', 'PageUp'],
    ['PageDown', 'PageDown'], ['Up', 'Up'], ['Down', 'Down'], ['Left', 'Left'], ['Right', 'Right'],
  ]) {
    assert.equal(normalizeShortcutAccelerator('Control+' + input, 'win32'), 'Control+' + canonical, input);
    assert.notEqual(shortcutLabel('Control+' + input, 'win32'), '尚未設定', input);
  }
  assert.equal(shortcutLabel('Control+Enter', 'win32'), 'Ctrl + Enter');
  assert.equal(shortcutLabel('CommandOrControl+Esc', 'darwin'), '⌘ + Esc');
  assert.equal(shortcutLabel('Alt+Left', 'win32'), 'Alt + ←');
  const custom = restoreShortcutMapping({ nod: 'Control+F12', 'look-left': 'Control+Left', 'look-right': 'Alt+Space', neutral: 'Control+Home' });
  assert.equal(shortcutLabel(custom.nod, 'win32'), 'Ctrl + F12');
  assert.equal(shortcutLabel(custom['look-left'], 'win32'), 'Ctrl + ←');
});

test('function and navigation recording works while Escape always remains UI cancellation', () => {
  for (const [eventKey, code, expected] of [
    ['F1', 'F1', 'F1'], ['F24', 'F24', 'F24'], [' ', 'Space', 'Space'], ['Tab', 'Tab', 'Tab'],
    ['Enter', 'Enter', 'Return'], ['Enter', 'NumpadEnter', 'Return'], ['Backspace', 'Backspace', 'Backspace'],
    ['Delete', 'Delete', 'Delete'], ['Insert', 'Insert', 'Insert'], ['Home', 'Home', 'Home'],
    ['End', 'End', 'End'], ['PageUp', 'PageUp', 'PageUp'], ['PageDown', 'PageDown', 'PageDown'],
    ['ArrowUp', 'ArrowUp', 'Up'], ['ArrowDown', 'ArrowDown', 'Down'],
    ['ArrowLeft', 'ArrowLeft', 'Left'], ['ArrowRight', 'ArrowRight', 'Right'],
  ]) assert.equal(acceleratorFromKeyboardEvent(key({ key: eventKey!, code: code! }), 'win32'), 'Control+Alt+' + expected, eventKey);
  assert.equal(acceleratorFromKeyboardEvent(key({ key: 'F12', code: '' }), 'win32'), 'Control+Alt+F12');
  assert.equal(acceleratorFromKeyboardEvent(key({ key: 'Escape', code: 'Escape' }), 'win32'), null);
  assert.equal(acceleratorFromKeyboardEvent(key({ key: 'Esc', code: '' }), 'win32'), null);
});


test('adding manual talk preserves four custom keys and supplies its portable fifth default', () => {
  const previous = { nod: 'Control+Q', 'look-left': 'Alt+W', 'look-right': 'Control+Shift+E', neutral: 'Control+R' };
  const restored = restoreShortcutMapping(previous);
  for (const [name, accelerator] of Object.entries(previous)) assert.equal(restored[name as keyof typeof restored], accelerator);
  assert.equal(restored.talk, 'CommandOrControl+Alt+5');
  assert.equal(shortcutLabel(restored.talk, 'win32'), 'Ctrl + Alt + 5');
  assert.equal(shortcutLabel(restored.talk, 'darwin'), '⌘ + ⌥ + 5');
});

test('the fifth talk shortcut records physical Windows and Mac modifier intent', () => {
  assert.equal(acceleratorFromKeyboardEvent(key({ key: '5', code: 'Digit5' }), 'win32'), 'Control+Alt+5');
  assert.equal(acceleratorFromKeyboardEvent(key({ key: '5', code: 'Digit5', ctrlKey: false, metaKey: true }), 'darwin'), 'Command+Alt+5');
  const explicit = restoreShortcutMapping({ talk: 'Control+Shift+T' });
  assert.equal(explicit.talk, 'Control+Shift+T');
  assert.equal(shortcutLabel(explicit.talk, 'darwin'), '⌃ + ⇧ + T');
});
