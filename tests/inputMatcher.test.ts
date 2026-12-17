import { describe, expect, it } from 'vitest';
import {
  bindingsEqual,
  findBindingConflicts,
  modifiersEqual,
  setPresetBindingAt,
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

  it('detects conflicts between manipulation actions and presets including secondary binds', () => {
    const presets = createStarterPresets();
    presets[0].binding = { ...DEFAULT_KEYBINDS.moveForward[0] };
    const conflicts = findBindingConflicts(DEFAULT_KEYBINDS, presets);
    expect(conflicts.length).toBe(1);
    expect(conflicts[0].targets.map((t) => t.kind)).toContain('action');
    expect(conflicts[0].targets.map((t) => t.kind)).toContain('preset');

    const extraConflictPresets = createStarterPresets();
    extraConflictPresets[0].extraBindings = [{ ...DEFAULT_KEYBINDS.resetCamera[0] }];
    const extraConflicts = findBindingConflicts(DEFAULT_KEYBINDS, extraConflictPresets);
    expect(extraConflicts.length).toBe(1);
  });

  it('adds and promotes preset keybind slots cleanly', () => {
    const preset = createStarterPresets()[0];
    const b1: InputBinding = { kind: 'keyboard', vkCode: 0x70, modifiers: [], display: 'F1' };
    const b2: InputBinding = { kind: 'keyboard', vkCode: 0x71, modifiers: [], display: 'F2' };
    Object.assign(preset, setPresetBindingAt(preset, 0, b1));
    Object.assign(preset, setPresetBindingAt(preset, 1, b2));
    expect(preset.binding).toEqual(b1);
    expect(preset.extraBindings).toEqual([b2]);
    Object.assign(preset, setPresetBindingAt(preset, 0, null));
    expect(preset.binding).toEqual(b2);
    expect(preset.extraBindings).toEqual([]);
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
    presets[1].extraBindings = [{ ...shared }];
    const conflicts = findBindingConflicts(DEFAULT_KEYBINDS, presets);
    expect(conflicts.length).toBe(0);
  });
});
