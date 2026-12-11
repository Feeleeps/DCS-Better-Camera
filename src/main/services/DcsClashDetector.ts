import fs from 'fs';
import os from 'os';
import path from 'path';
import { ACTION_METADATA } from '../../shared/defaults';
import {
  CameraPreset,
  DcsKeyClash,
  InputBinding,
  KeybindMap,
  ManipulationAction,
} from '../../shared/types';
import { DcsViewLimitsResolver } from './DcsViewLimitsResolver';

const VK_TO_DCS_KEY: Record<number, string> = {
  0x08: 'Back',
  0x09: 'Tab',
  0x0d: 'Return',
  0x13: 'Pause',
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
  0x60: 'Num0',
  0x61: 'Num1',
  0x62: 'Num2',
  0x63: 'Num3',
  0x64: 'Num4',
  0x65: 'Num5',
  0x66: 'Num6',
  0x67: 'Num7',
  0x68: 'Num8',
  0x69: 'Num9',
  0x6a: 'Num*',
  0x6b: 'Num+',
  0x6d: 'Num-',
  0x6e: 'Num.',
  0x6f: 'Num/',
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

const MOUSE_TO_DCS_KEY: Record<string, string> = {
  right: 'MOUSE_BTN2',
  middle: 'MOUSE_BTN3',
  x1: 'MOUSE_BTN4',
  x2: 'MOUSE_BTN5',
};

function normalizeDcsReformer(ref: string): string {
  const r = ref.trim().toLowerCase();
  if (r === 'lctrl' || r === 'rctrl' || r === 'ctrl') return 'ctrl';
  if (r === 'lalt' || r === 'ralt' || r === 'alt') return 'alt';
  if (r === 'lshift' || r === 'rshift' || r === 'shift') return 'shift';
  if (r === 'lwin' || r === 'rwin' || r === 'win') return 'win';
  return r;
}

function normalizeDcsKeyName(key: string): string {
  const trimmed = key.trim();
  const upper = trimmed.toUpperCase();
  if (/^NUM\s*[0-9]$/.test(upper)) return 'Num' + upper.slice(-1);
  if (upper === 'SPACE' || upper === ' ') return 'Space';
  if (upper === 'ENTER' || upper === 'RETURN') return 'Return';
  if (upper === 'NUMENTER') return 'NumEnter';
  if (trimmed.length === 1 && /[a-z]/.test(trimmed)) return trimmed.toUpperCase();
  return trimmed;
}

function makeComboSignature(key: string, reformers: string[]): string {
  const normKey = normalizeDcsKeyName(key);
  const normMods = [...new Set(reformers.map(normalizeDcsReformer))].sort();
  return `${normKey}|${normMods.join(',')}`;
}

export function bindingToDcsSignature(binding: InputBinding | null): string | null {
  if (!binding) return null;
  if (binding.kind === 'keyboard') {
    const dcsKey = VK_TO_DCS_KEY[binding.vkCode];
    if (!dcsKey) return null;
    const mods = [...new Set(binding.modifiers)].sort();
    return `${dcsKey}|${mods.join(',')}`;
  }
  if (binding.kind === 'mouse') {
    const dcsKey = MOUSE_TO_DCS_KEY[binding.button];
    if (!dcsKey) return null;
    const mods = [...new Set(binding.modifiers)].sort();
    return `${dcsKey}|${mods.join(',')}`;
  }
  return null;
}

function findMatchingBrace(text: string, openIdx: number): number {
  let depth = 0;
  let inString: string | null = null;
  for (let i = openIdx; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === inString) inString = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = ch;
    } else if (ch === '-' && text[i + 1] === '-') {
      const nl = text.indexOf('\n', i);
      if (nl === -1) return -1;
      i = nl;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function parseDefaultLuaBindings(
  content: string,
  comboMap: Map<string, Set<string>>
): void {
  const lines = content.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('--')) continue;
    if (!trimmed.includes('combos')) continue;

    const nameMatch = trimmed.match(/\bname\s*=\s*_\(\s*(['"])(.*?)\1\s*\)/);
    const actionName = nameMatch ? nameMatch[2].trim() : '';
    if (!actionName) continue;

    const combosMatch = /\bcombos\s*=\s*\{/.exec(trimmed);
    if (!combosMatch) continue;
    const cOpen = trimmed.indexOf('{', combosMatch.index);
    const cClose = findMatchingBrace(trimmed, cOpen);
    if (cClose < 0) continue;

    const combosBody = trimmed.slice(cOpen + 1, cClose);
    let pos = 0;
    while (pos < combosBody.length) {
      const nextOpen = combosBody.indexOf('{', pos);
      if (nextOpen < 0) break;
      const nextClose = findMatchingBrace(combosBody, nextOpen);
      if (nextClose < 0) break;
      pos = nextClose + 1;

      const comboBlock = combosBody.slice(nextOpen + 1, nextClose);
      const km = comboBlock.match(/\bkey\s*=\s*['"]([^'"]+)['"]/);
      if (!km) continue;
      const key = km[1];
      const refs: string[] = [];
      const refMatch = comboBlock.match(/\breformers\s*=\s*\{([^}]*)\}/);
      if (refMatch) {
        const strRe = /['"]([^'"]+)['"]/g;
        let rm: RegExpExecArray | null;
        while ((rm = strRe.exec(refMatch[1])) !== null) {
          refs.push(rm[1]);
        }
      }
      const sig = makeComboSignature(key, refs);
      const set = comboMap.get(sig) ?? new Set<string>();
      set.add(actionName);
      comboMap.set(sig, set);
    }
  }
}

function extractDiffCombos(subBlock: string): { key: string; reformers: string[] }[] {
  const out: { key: string; reformers: string[] }[] = [];
  const itemRegex = /\[\d+\]\s*=\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = itemRegex.exec(subBlock)) !== null) {
    const open = subBlock.indexOf('{', m.index);
    const close = findMatchingBrace(subBlock, open);
    if (close < 0) break;
    itemRegex.lastIndex = close + 1;

    const body = subBlock.slice(open + 1, close);
    const keyMatch = body.match(/\["key"\]\s*=\s*["']([^"']+)["']/);
    if (!keyMatch) continue;
    const refs: string[] = [];
    const refMatch = /\["reformers"\]\s*=\s*\{([^}]*)\}/.exec(body);
    if (refMatch) {
      const strRe = /["']([^"']+)["']/g;
      let rm: RegExpExecArray | null;
      while ((rm = strRe.exec(refMatch[1])) !== null) {
        refs.push(rm[1]);
      }
    }
    out.push({ key: keyMatch[1], reformers: refs });
  }
  return out;
}

export function applyDiffLuaToMap(
  diffContent: string,
  comboMap: Map<string, Set<string>>
): void {
  const keyDiffsMatch = /\["keyDiffs"\]\s*=\s*\{/.exec(diffContent);
  if (!keyDiffsMatch) return;
  const kdOpen = diffContent.indexOf('{', keyDiffsMatch.index);
  const kdClose = findMatchingBrace(diffContent, kdOpen);
  if (kdClose < 0) return;

  const body = diffContent.slice(kdOpen + 1, kdClose);
  const entryRegex = /\["[^"]+"\]\s*=\s*\{/g;
  let em: RegExpExecArray | null;
  while ((em = entryRegex.exec(body)) !== null) {
    const open = body.indexOf('{', em.index);
    const close = findMatchingBrace(body, open);
    if (close < 0) break;
    entryRegex.lastIndex = close + 1;

    const entryBlock = body.slice(open + 1, close);
    const nameMatch = entryBlock.match(/\["name"\]\s*=\s*["']([\s\S]*?)["']/);
    const rawName = nameMatch ? nameMatch[1].replace(/\s+/g, ' ').trim() : '';
    const actionName = rawName && rawName !== "'" ? rawName : 'DCS Action';

    const removedMatch = /\["removed"\]\s*=\s*\{/.exec(entryBlock);
    if (removedMatch) {
      const rOpen = entryBlock.indexOf('{', removedMatch.index);
      const rClose = findMatchingBrace(entryBlock, rOpen);
      if (rClose >= 0) {
        const removed = extractDiffCombos(entryBlock.slice(rOpen + 1, rClose));
        for (const c of removed) {
          const sig = makeComboSignature(c.key, c.reformers);
          const set = comboMap.get(sig);
          if (set) {
            if (!rawName || rawName === "'") {
              // Legacy placeholder name from early unbinder: clear matching default signature
              set.clear();
            } else {
              set.delete(rawName);
            }
            if (set.size === 0) comboMap.delete(sig);
          }
        }
      }
    }

    const addedMatch = /\["added"\]\s*=\s*\{/.exec(entryBlock);
    if (addedMatch) {
      const aOpen = entryBlock.indexOf('{', addedMatch.index);
      const aClose = findMatchingBrace(entryBlock, aOpen);
      if (aClose >= 0) {
        const added = extractDiffCombos(entryBlock.slice(aOpen + 1, aClose));
        for (const c of added) {
          const sig = makeComboSignature(c.key, c.reformers);
          const set = comboMap.get(sig) ?? new Set<string>();
          set.add(actionName);
          comboMap.set(sig, set);
        }
      }
    }
  }
}

export class DcsClashDetector {
  private static getAircraftInputFolderCandidates(aircraftId: string): string[] {
    const list = [aircraftId];
    const base = aircraftId.replace(/-\d+$/, '');
    if (base && base !== aircraftId) list.push(base);
    const noUnderscoreSuffix = aircraftId.replace(/_[a-z0-9]+$/i, '');
    if (noUnderscoreSuffix && !list.includes(noUnderscoreSuffix)) {
      list.push(noUnderscoreSuffix);
    }
    return list;
  }

  static buildEffectiveDcsBindings(
    aircraftId: string,
    userHomeDir = os.homedir(),
    customDcsPath = ''
  ): Map<string, Set<string>> {
    const comboMap = new Map<string, Set<string>>();
    const dcsRoots = DcsViewLimitsResolver.getDcsRootCandidates();
    const savedGames = DcsViewLimitsResolver.getSavedGamesCandidates(userHomeDir, customDcsPath);
    const acFolders = this.getAircraftInputFolderCandidates(aircraftId);

    for (const root of dcsRoots) {
      const commonKb = path.join(root, 'Config', 'Input', 'Aircrafts', 'common_keyboard_binding.lua');
      if (fs.existsSync(commonKb)) {
        parseDefaultLuaBindings(fs.readFileSync(commonKb, 'utf8'), comboMap);
      }
      const defKb = path.join(root, 'Config', 'Input', 'Aircrafts', 'Default', 'keyboard', 'default.lua');
      if (fs.existsSync(defKb)) {
        parseDefaultLuaBindings(fs.readFileSync(defKb, 'utf8'), comboMap);
      }
      const defMouse = path.join(root, 'Config', 'Input', 'Aircrafts', 'Default', 'mouse', 'default.lua');
      if (fs.existsSync(defMouse)) {
        parseDefaultLuaBindings(fs.readFileSync(defMouse, 'utf8'), comboMap);
      }

      // Check aircraft-specific Input defaults under Mods/aircraft and CoreMods/aircraft
      for (const modsSub of ['Mods\\aircraft', 'CoreMods\\aircraft']) {
        const modsDir = path.join(root, modsSub);
        if (!fs.existsSync(modsDir)) continue;
        let modEntries: fs.Dirent[];
        try {
          modEntries = fs.readdirSync(modsDir, { withFileTypes: true });
        } catch {
          continue;
        }
        for (const mod of modEntries) {
          if (!mod.isDirectory()) continue;
          for (const folder of acFolders) {
            const kbDef = path.join(modsDir, mod.name, 'Input', folder, 'keyboard', 'default.lua');
            if (fs.existsSync(kbDef)) {
              parseDefaultLuaBindings(fs.readFileSync(kbDef, 'utf8'), comboMap);
            }
            const msDef = path.join(modsDir, mod.name, 'Input', folder, 'mouse', 'default.lua');
            if (fs.existsSync(msDef)) {
              parseDefaultLuaBindings(fs.readFileSync(msDef, 'utf8'), comboMap);
            }
          }
        }
      }
    }

    // Apply user Saved Games diffs (Default first, then aircraft-specific)
    for (const sg of savedGames) {
      const defaultDiff = path.join(sg, 'Config', 'Input', 'Default', 'keyboard', 'Keyboard.diff.lua');
      if (fs.existsSync(defaultDiff)) {
        applyDiffLuaToMap(fs.readFileSync(defaultDiff, 'utf8'), comboMap);
      }
      const defaultMouseDiff = path.join(sg, 'Config', 'Input', 'Default', 'mouse', 'Mouse.diff.lua');
      if (fs.existsSync(defaultMouseDiff)) {
        applyDiffLuaToMap(fs.readFileSync(defaultMouseDiff, 'utf8'), comboMap);
      }

      for (const folder of acFolders) {
        const acKbDiff = path.join(sg, 'Config', 'Input', folder, 'keyboard', 'Keyboard.diff.lua');
        if (fs.existsSync(acKbDiff)) {
          applyDiffLuaToMap(fs.readFileSync(acKbDiff, 'utf8'), comboMap);
        }
        const acMouseDiff = path.join(sg, 'Config', 'Input', folder, 'mouse', 'Mouse.diff.lua');
        if (fs.existsSync(acMouseDiff)) {
          applyDiffLuaToMap(fs.readFileSync(acMouseDiff, 'utf8'), comboMap);
        }
      }
    }

    return comboMap;
  }

  static findDcsClashes(
    aircraftId: string,
    keybinds: KeybindMap,
    presets: CameraPreset[],
    userHomeDir = os.homedir(),
    customDcsPath = ''
  ): DcsKeyClash[] {
    const comboMap = this.buildEffectiveDcsBindings(aircraftId, userHomeDir, customDcsPath);
    return this.matchBindingsAgainstMap(keybinds, presets, comboMap);
  }

  static matchBindingsAgainstMap(
    keybinds: KeybindMap,
    presets: CameraPreset[],
    comboMap: Map<string, Set<string>>
  ): DcsKeyClash[] {
    const clashes: DcsKeyClash[] = [];
    const metaLookup = new Map<ManipulationAction, string>(
      ACTION_METADATA.map((m) => [m.action, m.label])
    );

    for (const [action, binding] of Object.entries(keybinds) as [
      ManipulationAction,
      InputBinding | null,
    ][]) {
      const sig = bindingToDcsSignature(binding);
      if (!sig || !binding) continue;
      const dcsSet = comboMap.get(sig);
      if (dcsSet && dcsSet.size > 0) {
        clashes.push({
          targetId: action,
          targetKind: 'action',
          targetLabel: metaLookup.get(action) ?? action,
          bindingDisplay: binding.display,
          dcsActions: [...dcsSet],
        });
      }
    }

    for (const preset of presets) {
      const sig = bindingToDcsSignature(preset.binding);
      if (!sig || !preset.binding) continue;
      const dcsSet = comboMap.get(sig);
      if (dcsSet && dcsSet.size > 0) {
        clashes.push({
          targetId: preset.id,
          targetKind: 'preset',
          targetLabel: preset.name,
          bindingDisplay: preset.binding.display,
          dcsActions: [...dcsSet],
        });
      }
    }

    return clashes;
  }
}
