import { describe, expect, it } from 'vitest';
import fs from 'fs';
import { DEFAULT_KEYBINDS, createStarterPresets } from '../src/shared/defaults';
import {
  DcsClashDetector,
  applyDiffLuaToMap,
  bindingToDcsSignature,
} from '../src/main/services/DcsClashDetector';

describe('DcsClashDetector', () => {
  it('converts keyboard and mouse bindings to DCS signatures', () => {
    expect(
      bindingToDcsSignature({
        kind: 'keyboard',
        vkCode: 0x69,
        modifiers: [],
        display: 'Num 9',
      })
    ).toBe('Num9|');
    expect(
      bindingToDcsSignature({
        kind: 'mouse',
        button: 'right',
        modifiers: [],
        display: 'Right Mouse',
      })
    ).toBe('MOUSE_BTN2|');
  });

  it('tracks removed and added diff entries and detects clashes accurately', () => {
    const comboMap = new Map<string, Set<string>>();
    comboMap.set('Num9|', new Set(['View Up Right slow']));
    comboMap.set('Num9|win', new Set(['Custom Snap View 9']));

    const diffLua = `
      local diff = {
        ["keyDiffs"] = {
          ["dnilp210u214cdnilvdnilvpnilvunil"] = {
            ["name"] = "View Up Right slow",
            ["removed"] = {
              [1] = { ["key"] = "Num9" },
            },
          },
          ["d405pnilu406cdnilvdnilvpnilvunil"] = {
            ["added"] = {
              [1] = { ["key"] = "Num9" },
            },
            ["name"] = "Custom Snap View  9",
            ["removed"] = {
              [1] = { ["key"] = "Num9", ["reformers"] = { [1] = "LWin" } },
            },
          },
        },
      }
      return diff
    `;

    applyDiffLuaToMap(diffLua, comboMap);
    expect(comboMap.has('Num9|win')).toBe(false);
    expect([...(comboMap.get('Num9|') ?? [])]).toEqual(['Custom Snap View 9']);

    const presets = createStarterPresets();
    presets[0].binding = {
      kind: 'keyboard',
      vkCode: 0x69,
      modifiers: [],
      display: 'Num 9',
    };

    const clashes = DcsClashDetector.matchBindingsAgainstMap(
      { ...DEFAULT_KEYBINDS },
      presets,
      comboMap
    );
    expect(clashes.length).toBe(1);
    expect(clashes[0].targetKind).toBe('preset');
    expect(clashes[0].dcsActions).toContain('Custom Snap View 9');
  });

  it('detects live clashes on disk for C-130J-30 when DCS is installed', () => {
    if (!fs.existsSync('E:\\DCS World\\Config\\Input\\Aircrafts\\Default\\keyboard\\default.lua')) {
      return;
    }
    const comboMap = DcsClashDetector.buildEffectiveDcsBindings('C-130J-30');
    expect(comboMap.size).toBeGreaterThan(0);
  });
});
