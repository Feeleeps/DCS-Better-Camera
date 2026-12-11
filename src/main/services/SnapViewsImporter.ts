import fs from 'fs';
import os from 'os';
import path from 'path';
import { inferInternalViewType } from '../../shared/defaults';
import { CameraPreset, EasingType } from '../../shared/types';
import {
  discoverDcsRootCandidates,
  discoverSavedGamesCandidates,
} from './DcsPathDiscovery';

export interface ParsedSnapView {
  slot: number;
  name: string;
  viewAngle: number;
  hAngle: number;
  vAngle: number;
  x_trans: number;
  y_trans: number;
  z_trans: number;
  rollAngle: number;
}

const SLOT_NAMES: Record<number, string> = {
  1: 'Snap View 0',
  2: 'Snap View 1',
  3: 'Snap View 2',
  4: 'Snap View 3',
  5: 'Snap View 4',
  6: 'Snap View 5',
  7: 'Snap View 6',
  8: 'Snap View 7',
  9: 'Snap View 8',
  10: 'Snap View 9',
  11: 'Left Mirror (Snap)',
  12: 'Right Mirror (Snap)',
  13: 'Default View (Snap)',
};

function findMatchingBrace(text: string, openIdx: number): number {
  let depth = 0;
  let inString: string | null = null;
  for (let i = openIdx; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === '\\') {
        i++;
      } else if (ch === inString) {
        inString = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = ch;
    } else if (ch === '-' && text[i + 1] === '-') {
      // Skip Lua line comment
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

function extractNumberField(block: string, field: string, fallback = 0): number {
  const re = new RegExp(`\\b${field}\\s*=\\s*(-?\\d+(?:\\.\\d+)?)`);
  const m = block.match(re);
  if (!m) return fallback;
  const n = parseFloat(m[1]);
  return Number.isFinite(n) ? n : fallback;
}

export class SnapViewsImporter {
  static findSnapViewsFiles(
    userHomeDir = os.homedir(),
    customDcsPath = ''
  ): string[] {
    const candidates: string[] = [];
    if (customDcsPath && customDcsPath.trim()) {
      candidates.push(path.join(customDcsPath.trim(), 'Config', 'View', 'SnapViews.lua'));
    }
    for (const c of discoverSavedGamesCandidates(userHomeDir, customDcsPath)) {
      candidates.push(path.join(c.dir, 'Config', 'View', 'SnapViews.lua'));
    }
    for (const root of discoverDcsRootCandidates(userHomeDir, customDcsPath)) {
      candidates.push(path.join(root, 'Config', 'View', 'SnapViewsDefault.lua'));
    }
    const seen = new Set<string>();
    return candidates.filter((p) => {
      const k = path.resolve(p).toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return fs.existsSync(p);
    });
  }

  static parseAircraftSnapViews(
    luaContent: string,
    aircraftId: string
  ): ParsedSnapView[] {
    const escaped = aircraftId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const acRegex = new RegExp(`SnapViews\\[["']${escaped}["']\\]\\s*=\\s*\\{`);
    const match = acRegex.exec(luaContent);
    if (!match) return [];

    const acOpen = match.index + match[0].length - 1;
    const acClose = findMatchingBrace(luaContent, acOpen);
    if (acClose < 0) return [];

    const acBlock = luaContent.slice(acOpen + 1, acClose);

    // Inside SnapViews["..."], slot [1] is player seat 1
    const seatMatch = /\[1\]\s*=\s*\{/.exec(acBlock);
    if (!seatMatch) return [];
    const seatOpen = seatMatch.index + seatMatch[0].length - 1;
    const seatClose = findMatchingBrace(acBlock, seatOpen);
    if (seatClose < 0) return [];

    const seatBlock = acBlock.slice(seatOpen + 1, seatClose);
    const results: ParsedSnapView[] = [];

    const slotRegex = /\[(\d+)\]\s*=\s*\{/g;
    let slotMatch: RegExpExecArray | null;
    while ((slotMatch = slotRegex.exec(seatBlock)) !== null) {
      const slot = parseInt(slotMatch[1], 10);
      const sOpen = slotMatch.index + slotMatch[0].length - 1;
      const sClose = findMatchingBrace(seatBlock, sOpen);
      if (sClose < 0) break;

      // Advance regex past this nested table
      slotRegex.lastIndex = sClose + 1;

      // Only import standard snap slots [1..13] (skip [14] VR)
      if (slot < 1 || slot > 13) continue;

      const body = seatBlock.slice(sOpen + 1, sClose);
      results.push({
        slot,
        name: SLOT_NAMES[slot] ?? `Snap View ${slot}`,
        viewAngle: extractNumberField(body, 'viewAngle', 75),
        hAngle: extractNumberField(body, 'hAngle', 0),
        vAngle: extractNumberField(body, 'vAngle', 0),
        x_trans: extractNumberField(body, 'x_trans', 0),
        y_trans: extractNumberField(body, 'y_trans', 0),
        z_trans: extractNumberField(body, 'z_trans', 0),
        rollAngle: extractNumberField(body, 'rollAngle', 0),
      });
    }

    return results;
  }

  static toPresets(
    parsed: ParsedSnapView[],
    transitionDurationMs: number,
    easing: EasingType,
    startingOrder = 0
  ): CameraPreset[] {
    // DCS iCommandView*Abs (2010..2053) operates relative to slot [13] Default View
    const base = parsed.find((sv) => sv.slot === 13);
    const baseX = base?.x_trans ?? 0;
    const baseY = base?.y_trans ?? 0;
    const baseZ = base?.z_trans ?? 0;
    const baseYaw = base ? -base.hAngle : 0;
    const basePitch = base?.vAngle ?? 0;
    const baseRoll = base?.rollAngle ?? 0;

    return parsed.map((sv, idx) => {
      let yaw = -sv.hAngle - baseYaw;
      while (yaw > 180) yaw -= 360;
      while (yaw < -180) yaw += 360;
      return {
        id: `snap-${sv.slot}`,
        name: sv.name,
        mode: 'internal',
        internalViewType: inferInternalViewType(sv.name),
        attachMode: 'rigid',
        pose: {
          x: sv.x_trans - baseX,
          y: sv.y_trans - baseY,
          z: sv.z_trans - baseZ,
          // DCS SnapViews use positive hAngle = look left; CameraPose uses positive yaw = look right
          yaw,
          pitch: sv.vAngle - basePitch,
          roll: sv.rollAngle - baseRoll,
          fov: sv.viewAngle,
        },
        transitionDurationMs,
        easing,
        releaseToHeadtracker: false,
        includeInCycle: true,
        binding: null,
        order: startingOrder + idx,
      };
    });
  }

  static importForAircraft(
    aircraftId: string,
    transitionDurationMs: number,
    easing: EasingType,
    startingOrder = 0,
    userHomeDir = os.homedir(),
    customDcsPath = ''
  ): { presets: CameraPreset[]; sourcePath: string | null } {
    const files = this.findSnapViewsFiles(userHomeDir, customDcsPath);
    for (const filePath of files) {
      const content = fs.readFileSync(filePath, 'utf8');
      const parsed = this.parseAircraftSnapViews(content, aircraftId);
      if (parsed.length > 0) {
        return {
          presets: this.toPresets(parsed, transitionDurationMs, easing, startingOrder),
          sourcePath: filePath,
        };
      }
    }
    return { presets: [], sourcePath: files[0] ?? null };
  }
}
