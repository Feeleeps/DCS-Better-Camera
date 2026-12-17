import { describe, expect, it } from 'vitest';
import {
  bindingsEqual,
  findBindingConflicts,
  modifiersEqual,
} from '../src/shared/inputMatcher';
import { DEFAULT_KEYBINDS, createStarterPresets } from '../src/shared/defaults';
import { InputBinding } from '../src/shared/types';

describe('inputMatcher', () => {
  it('compares modifiers regardless of order', () => {
    expect(modifiersEqual(['shift', 'alt'], ['alt', 'shift'])).toBe(true);
    expect(modifiersEqual(['ctrl'], ['alt'])).toBe(false);
  });

  it('matches identical bindings across keyboard, mouse, and joystick', () => {
    const kb1: InputBinding = {
      kind: 'keyboard',
      vkCode: 0x57,
      modifiers: ['alt', 'ctrl'],
      display: 'Ctrl+Alt+W',
    };
    const kb2: InputBinding = {
      kind: 'keyboard',
      vkCode: 0x57,
      modifiers: ['ctrl', 'alt'],
      display: 'Ctrl+Alt+W',
    };
    expect(bindingsEqual(kb1, kb2)).toBe(true);

    const joy1: InputBinding = {
      kind: 'joystick',
      joyId: 0,
      deviceName: 'WinWing Orion2',
      control: 'button',
      index: 4,
      display: 'WinWing Orion2 Btn 4',
    };
    expect(bindingsEqual(joy1, { ...joy1 })).toBe(true);
    expect(bindingsEqual(joy1, { ...joy1, index: 5 })).toBe(false);
  });

  it('detects conflicts between manipulation actions and presets', () => {
    const presets = createStarterPresets();
    presets[0].binding = { ...DEFAULT_KEYBINDS.moveForward! };
    const conflicts = findBindingConflicts(DEFAULT_KEYBINDS, presets);
    expect(conflicts.length).toBe(1);
    expect(conflicts[0].targets.map((t) => t.kind)).toContain('action');
    expect(conflicts[0].targets.map((t) => t.kind)).toContain('preset');
  });

  it('allows multiple presets to share the same binding without flagging a conflict', () => {
    const presets = createStarterPresets();
    const shared: InputBinding = {
      kind: 'keyboard',
      vkCode: 0x69,
      modifiers: [],
      display: 'Num 9',
    };
    presets[0].binding = { ...shared };
    presets[1].binding = { ...shared };
    const conflicts = findBindingConflicts(DEFAULT_KEYBINDS, presets);
    expect(conflicts.length).toBe(0);
  });
});
