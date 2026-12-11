import { ModifierKey } from '../../shared/types';

export const VK_NAMES: Record<number, string> = {
  0x08: 'Backspace',
  0x09: 'Tab',
  0x0d: 'Enter',
  0x10: 'Shift',
  0x11: 'Ctrl',
  0x12: 'Alt',
  0x13: 'Pause',
  0x14: 'CapsLock',
  0x1b: 'Escape',
  0x20: 'Space',
  0x21: 'PageUp',
  0x22: 'PageDown',
  0x23: 'End',
  0x24: 'Home',
  0x25: 'Left',
  0x26: 'Up',
  0x27: 'Right',
  0x28: 'Down',
  0x2c: 'PrintScreen',
  0x2d: 'Insert',
  0x2e: 'Delete',
  0x30: '0',
  0x31: '1',
  0x32: '2',
  0x33: '3',
  0x34: '4',
  0x35: '5',
  0x36: '6',
  0x37: '7',
  0x38: '8',
  0x39: '9',
  0x41: 'A',
  0x42: 'B',
  0x43: 'C',
  0x44: 'D',
  0x45: 'E',
  0x46: 'F',
  0x47: 'G',
  0x48: 'H',
  0x49: 'I',
  0x4a: 'J',
  0x4b: 'K',
  0x4c: 'L',
  0x4d: 'M',
  0x4e: 'N',
  0x4f: 'O',
  0x50: 'P',
  0x51: 'Q',
  0x52: 'R',
  0x53: 'S',
  0x54: 'T',
  0x55: 'U',
  0x56: 'V',
  0x57: 'W',
  0x58: 'X',
  0x59: 'Y',
  0x5a: 'Z',
  0x60: 'Num 0',
  0x61: 'Num 1',
  0x62: 'Num 2',
  0x63: 'Num 3',
  0x64: 'Num 4',
  0x65: 'Num 5',
  0x66: 'Num 6',
  0x67: 'Num 7',
  0x68: 'Num 8',
  0x69: 'Num 9',
  0x6a: 'Num *',
  0x6b: 'Num +',
  0x6d: 'Num -',
  0x6e: 'Num .',
  0x6f: 'Num /',
  0x70: 'F1',
  0x71: 'F2',
  0x72: 'F3',
  0x73: 'F4',
  0x74: 'F5',
  0x75: 'F6',
  0x76: 'F7',
  0x77: 'F8',
  0x78: 'F9',
  0x79: 'F10',
  0x7a: 'F11',
  0x7b: 'F12',
  0xa0: 'Shift',
  0xa1: 'Shift',
  0xa2: 'Ctrl',
  0xa3: 'Ctrl',
  0xa4: 'Alt',
  0xa5: 'Alt',
  0xba: ';',
  0xbb: '=',
  0xbc: ',',
  0xbd: '-',
  0xbe: '.',
  0xbf: '/',
  0xc0: '`',
  0xdb: '[',
  0xdc: '\\',
  0xdd: ']',
  0xde: "'",
};

export function normalizeVkCode(vkCode: number): number {
  if (vkCode === 0xa0 || vkCode === 0xa1) return 0x10; // Shift
  if (vkCode === 0xa2 || vkCode === 0xa3) return 0x11; // Ctrl
  if (vkCode === 0xa4 || vkCode === 0xa5) return 0x12; // Alt
  return vkCode;
}

export function isModifierVk(vkCode: number): boolean {
  const norm = normalizeVkCode(vkCode);
  return norm === 0x10 || norm === 0x11 || norm === 0x12;
}

export function vkToModifier(vkCode: number): ModifierKey | null {
  const norm = normalizeVkCode(vkCode);
  if (norm === 0x11) return 'ctrl';
  if (norm === 0x12) return 'alt';
  if (norm === 0x10) return 'shift';
  return null;
}

export function vkToName(vkCode: number): string {
  const norm = normalizeVkCode(vkCode);
  return VK_NAMES[norm] ?? `VK_${norm}`;
}
