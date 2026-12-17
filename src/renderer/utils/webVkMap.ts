const CODE_TO_VK: Record<string, number> = {
  Backspace: 0x08,
  Tab: 0x09,
  Enter: 0x0d,
  NumpadEnter: 0x0d,
  ShiftLeft: 0x10,
  ShiftRight: 0x10,
  ControlLeft: 0x11,
  ControlRight: 0x11,
  AltLeft: 0x12,
  AltRight: 0x12,
  Pause: 0x13,
  CapsLock: 0x14,
  Escape: 0x1b,
  Space: 0x20,
  PageUp: 0x21,
  PageDown: 0x22,
  End: 0x23,
  Home: 0x24,
  ArrowLeft: 0x25,
  ArrowUp: 0x26,
  ArrowRight: 0x27,
  ArrowDown: 0x28,
  PrintScreen: 0x2c,
  Insert: 0x2d,
  Delete: 0x2e,
  NumpadMultiply: 0x6a,
  NumpadAdd: 0x6b,
  NumpadSubtract: 0x6d,
  NumpadDecimal: 0x6e,
  NumpadDivide: 0x6f,
  Semicolon: 0xba,
  Equal: 0xbb,
  Comma: 0xbc,
  Minus: 0xbd,
  Period: 0xbe,
  Slash: 0xbf,
  Backquote: 0xc0,
  BracketLeft: 0xdb,
  Backslash: 0xdc,
  BracketRight: 0xdd,
  Quote: 0xde,
};

export interface DomKeyLike {
  code?: string;
  key?: string;
  keyCode?: number;
}

export function domKeyEventToVk(e: DomKeyLike): number {
  const code = e.code ?? '';
  if (code in CODE_TO_VK) {
    return CODE_TO_VK[code];
  }
  if (/^Key[A-Z]$/.test(code)) {
    return code.charCodeAt(3);
  }
  if (/^Digit[0-9]$/.test(code)) {
    return 0x30 + Number(code.charAt(5));
  }
  if (/^Numpad[0-9]$/.test(code)) {
    return 0x60 + Number(code.charAt(6));
  }
  if (/^F([1-9]|1[0-2])$/.test(code)) {
    return 0x70 + (Number(code.slice(1)) - 1);
  }
  if (typeof e.keyCode === 'number' && e.keyCode > 0) {
    return e.keyCode;
  }
  return 0;
}

export function isModifierVkCode(vk: number): boolean {
  return vk === 0x10 || vk === 0x11 || vk === 0x12 || (vk >= 0xa0 && vk <= 0xa5);
}
