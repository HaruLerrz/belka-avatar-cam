/**
 * Electron accelerator strings stay internal. These pure helpers map them to
 * the keys printed on this computer and capture an actual key combination.
 */
export interface ShortcutKeyboardEvent {
  key: string;
  code?: string;
  type?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  keyCode?: number;
  getModifierState?: (key: string) => boolean;
}
type Modifier = 'Control' | 'Command' | 'Super' | 'Alt' | 'Shift';
const MODIFIER_ORDER: readonly Modifier[] = ['Control', 'Command', 'Super', 'Alt', 'Shift'];
const MODIFIER_KEYS = /^(Control|Alt|AltGraph|Shift|Meta|OS|Super|Command|CapsLock|NumLock|ScrollLock|Fn|FnLock)$/i;
const NON_CHARACTER_KEYS = /^(Dead|Process|Unidentified|Compose)$/i;
const NAMED_KEYS: Readonly<Record<string, string>> = {
  space: 'Space', tab: 'Tab', enter: 'Return', return: 'Return', esc: 'Escape', escape: 'Escape',
  backspace: 'Backspace', delete: 'Delete', insert: 'Insert', home: 'Home', end: 'End',
  pageup: 'PageUp', pagedown: 'PageDown', up: 'Up', down: 'Down', left: 'Left', right: 'Right',
};

function modifier(value: string, platform: string): Modifier | null {
  switch (value.toLowerCase()) {
    case 'commandorcontrol': case 'cmdorctrl': return platform === 'darwin' ? 'Command' : 'Control';
    case 'control': case 'ctrl': return 'Control';
    case 'command': case 'cmd': return platform === 'darwin' ? 'Command' : null;
    case 'super': case 'meta': return platform === 'darwin' ? 'Command' : 'Super';
    case 'alt': case 'option': return 'Alt';
    case 'shift': return 'Shift';
    default: return null;
  }
}
function acceleratorKey(value: string): string | null {
  if (/^[a-z0-9]$/i.test(value)) return value.toUpperCase();
  if (/^num[0-9]$/i.test(value)) return value.toLowerCase();
  if (/^f(?:[1-9]|1[0-9]|2[0-4])$/i.test(value)) return value.toUpperCase();
  const name = value.toLowerCase();
  return Object.hasOwn(NAMED_KEYS, name) ? NAMED_KEYS[name]! : null;
}
/** Canonical supported Electron accelerator. Explicit Control never becomes Command. */
export function normalizeShortcutAccelerator(value: string, platform: string): string | null {
  if (typeof value !== 'string' || value.length > 80) return null;
  const tokens = value.split('+').map(token => token.trim());
  if (tokens.length < 2 || tokens.some(token => !token)) return null;
  const key = acceleratorKey(tokens.pop()!);
  if (!key) return null;
  const modifiers = new Set<Modifier>();
  for (const token of tokens) {
    const parsed = modifier(token, platform);
    if (!parsed || modifiers.has(parsed)) return null;
    modifiers.add(parsed);
  }
  // Shift alone is ordinary text input; a global binding needs a command modifier.
  if (![...modifiers].some(value => value !== 'Shift')) return null;
  return [...MODIFIER_ORDER.filter(value => modifiers.has(value)), key].join('+');
}
/** No Electron-only words such as CommandOrControl are shown to the user. */
export function shortcutLabel(value: string, platform: string): string {
  const canonical = normalizeShortcutAccelerator(value, platform);
  if (!canonical) {
    return platform !== 'darwin' && /(^|\+)\s*(Command|Cmd)\s*(\+|$)/i.test(value)
      ? '不適用此電腦，請重新設定' : '尚未設定';
  }
  const labels: Record<Modifier, string> = platform === 'darwin'
    ? { Control: '⌃', Command: '⌘', Super: '⌘', Alt: '⌥', Shift: '⇧' }
    : { Control: 'Ctrl', Command: '⌘', Super: platform === 'win32' ? 'Win' : 'Super', Alt: 'Alt', Shift: 'Shift' };
  return canonical.split('+').map(token => {
    if (/^num[0-9]$/.test(token)) return '數字鍵盤 ' + token.slice(3);
    return labels[token as Modifier] ?? ({ Return: 'Enter', Escape: 'Esc', Space: '空白鍵', Up: '↑', Down: '↓', Left: '←', Right: '→' } as Record<string,string>)[token] ?? token;
  }).join(' + ');
}
/**
 * Record only one non-repeated keydown with a command modifier. Printable letters
 * keep their keyboard-layout label; codes handle Option/Shift-generated symbols.
 * Escape stays reserved for the UI to cancel recording.
 * NumPad keys remain distinct from the top number row in Electron registration.
 */
export function acceleratorFromKeyboardEvent(event: ShortcutKeyboardEvent, platform: string): string | null {
  if (!event || typeof event.key !== 'string'
    || (event.type !== undefined && event.type !== 'keydown')
    || event.repeat || event.isComposing || event.keyCode === 229
    || MODIFIER_KEYS.test(event.key) || NON_CHARACTER_KEYS.test(event.key)
    || /^(Esc|Escape)$/i.test(event.key)
    || event.getModifierState?.('AltGraph')) return null;
  if (['ctrlKey', 'metaKey', 'altKey', 'shiftKey'].some(name => typeof event[name as 'ctrlKey'] !== 'boolean')) return null;
  if (!event.ctrlKey && !event.metaKey && !event.altKey) return null;
  const namedEventKey = event.key === ' ' ? 'Space' : acceleratorKey(event.key.replace(/^Arrow/, ''));
  let key: string | null;
  if (event.code) {
    const letter = /^Key([A-Z])$/.exec(event.code), digit = /^Digit([0-9])$/.exec(event.code), numpad = /^Numpad([0-9])$/.exec(event.code);
    if (letter || digit) {
      if (event.key.length !== 1) return null;
      key = letter ? (/^[a-z]$/i.test(event.key) ? event.key.toUpperCase() : letter[1]!) : digit![1]!;
    } else if (numpad) key = 'num' + numpad[1]!;
    else {
      const codeKey = event.code === 'NumpadEnter' ? 'Return' : acceleratorKey(event.code.replace(/^Arrow/, ''));
      key = codeKey && namedEventKey === codeKey ? codeKey : null;
    }
    // NumLock off emits navigation rather than a numeric key.
    if (numpad && !/^[0-9]$/.test(event.key)) return null;
  } else key = namedEventKey;
  if (!key) return null;
  const modifiers = [
    ...(event.ctrlKey ? ['Control'] : []),
    ...(event.metaKey ? [platform === 'darwin' ? 'Command' : 'Super'] : []),
    ...(event.altKey ? ['Alt'] : []),
    ...(event.shiftKey ? ['Shift'] : []),
  ];
  return normalizeShortcutAccelerator([...modifiers, key].join('+'), platform);
}
