import { describe, expect, it } from 'vitest';
import { domKeyEventToVk, isModifierVkCode } from '../src/renderer/utils/webVkMap';

describe('webVkMap', () => {
  it('maps letter, digit, function, numpad, and modifier codes to Win32 VKs', () => {
    expect(domKeyEventToVk({ code: 'KeyO', keyCode: 79 })).toBe(0x4f);
    expect(domKeyEventToVk({ code: 'Digit5', keyCode: 53 })).toBe(0x35);
    expect(domKeyEventToVk({ code: 'F10', keyCode: 121 })).toBe(0x79);
    expect(domKeyEventToVk({ code: 'NumpadAdd', keyCode: 107 })).toBe(0x6b);
    expect(domKeyEventToVk({ code: 'Numpad1', keyCode: 35 })).toBe(0x61);
    expect(domKeyEventToVk({ code: 'AltLeft', keyCode: 18 })).toBe(0x12);
    expect(domKeyEventToVk({ code: 'ShiftRight', keyCode: 16 })).toBe(0x10);
    expect(domKeyEventToVk({ code: 'Escape', keyCode: 27 })).toBe(0x1b);
  });

  it('falls back to keyCode when code is empty or unrecognized', () => {
    expect(domKeyEventToVk({ code: 'IntlBackslash', keyCode: 226 })).toBe(226);
    expect(domKeyEventToVk({ keyCode: 0 })).toBe(0);
  });

  it('identifies modifier VK codes accurately', () => {
    expect(isModifierVkCode(0x10)).toBe(true);
    expect(isModifierVkCode(0x11)).toBe(true);
    expect(isModifierVkCode(0x12)).toBe(true);
    expect(isModifierVkCode(0xa4)).toBe(true);
    expect(isModifierVkCode(0x4f)).toBe(false);
  });
});
