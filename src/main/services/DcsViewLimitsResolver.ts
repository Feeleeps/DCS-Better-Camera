import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  discoverDcsRootCandidates,
  discoverSavedGamesCandidates,
} from './DcsPathDiscovery';

export interface AircraftViewLimits {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  zMin: number;
  zMax: number;
  yawMax: number;
  pitchMin: number;
  pitchMax: number;
  rollMax: number;
  fovMin: number;
  fovMax: number;
  trackIrGainX?: number;
  trackIrGainY?: number;
  trackIrGainZ?: number;
}

export const DEFAULT_VIEW_LIMITS: AircraftViewLimits = {
  xMin: -0.5,
  xMax: 0.5,
  yMin: -0.5,
  yMax: 0.5,
  zMin: -0.5,
  zMax: 0.5,
  yawMax: 180,
  pitchMin: -90,
  pitchMax: 90,
  rollMax: 90,
  fovMin: 20,
  fovMax: 140,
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

function stripLuaComments(text: string): string {
  return text.replace(/--\[\[[\s\S]*?\]\]/g, '').replace(/--[^\r\n]*/g, '');
}

function parseSimpleNumExpr(expr: string): number | null {
  // Resolve common DCS adjustment variable `adj` (default 0) in view scripts
  const cleaned = expr.replace(/\badj\b/g, '0').trim();
  if (!/^[-+*/().\d\s]+$/.test(cleaned)) return null;
  try {
    // Evaluate pure numeric expression safely without Function/eval
    const tokens = cleaned.match(/[+-]?\d+(?:\.\d+)?|[+-]/g);
    if (!tokens) return null;
    // Handle simple sum/difference terms like "-0.5-0" or "0.6+0"
    let sum = 0;
    let sign = 1;
    let expectNum = true;
    for (const tok of tokens) {
      if (tok === '+' && !expectNum) {
        sign = 1;
        expectNum = true;
      } else if (tok === '-' && !expectNum) {
        sign = -1;
        expectNum = true;
      } else {
        const n = parseFloat(tok);
        if (!Number.isFinite(n)) return null;
        sum += sign * n;
        sign = 1;
        expectNum = false;
      }
    }
    return Number.isFinite(sum) ? sum : null;
  } catch {
    return null;
  }
}

function extractBraceBlockAfter(text: string, regex: RegExp): string | null {
  const m = regex.exec(text);
  if (!m) return null;
  const openIdx = text.indexOf('{', m.index);
  if (openIdx < 0) return null;
  const closeIdx = findMatchingBrace(text, openIdx);
  if (closeIdx < 0) return null;
  return text.slice(openIdx + 1, closeIdx);
}

function parseNumberList(inner: string): number[] {
  return inner
    .split(',')
    .map((part) => parseSimpleNumExpr(part))
    .filter((v): v is number => v !== null);
}

export function parseCockpitViewBlock(block: string, base: AircraftViewLimits = DEFAULT_VIEW_LIMITS): AircraftViewLimits {
  const clean = stripLuaComments(block);
  const res: AircraftViewLimits = { ...base };

  const fovBlock = extractBraceBlockAfter(clean, /\bCameraViewAngleLimits\s*=\s*\{/);
  if (fovBlock) {
    const nums = parseNumberList(fovBlock);
    if (nums.length >= 2 && nums[1] > nums[0]) {
      res.fovMin = nums[0];
      res.fovMax = nums[1];
    }
  }

  const angBlock = extractBraceBlockAfter(clean, /\bCameraAngleLimits\s*=\s*\{/);
  if (angBlock) {
    const nums = parseNumberList(angBlock);
    if (nums.length >= 3) {
      res.yawMax = Math.max(10, Math.abs(nums[0]));
      res.pitchMin = nums[1];
      res.pitchMax = nums[2];
    }
  }

  const dofBlock = extractBraceBlockAfter(clean, /\blimits_6DOF\s*=\s*\{/);
  if (dofBlock) {
    const xPair = extractBraceBlockAfter(dofBlock, /\bx\s*=\s*\{/);
    if (xPair) {
      const nums = parseNumberList(xPair);
      if (nums.length >= 2) {
        res.xMin = nums[0];
        res.xMax = nums[1];
      }
    }
    const yPair = extractBraceBlockAfter(dofBlock, /\by\s*=\s*\{/);
    if (yPair) {
      const nums = parseNumberList(yPair);
      if (nums.length >= 2) {
        res.yMin = nums[0];
        res.yMax = nums[1];
      }
    }
    const zPair = extractBraceBlockAfter(dofBlock, /\bz\s*=\s*\{/);
    if (zPair) {
      const nums = parseNumberList(zPair);
      if (nums.length >= 2) {
        res.zMin = nums[0];
        res.zMax = nums[1];
      }
    }
    const rollMatch = dofBlock.match(/\broll\s*=\s*([^,\r\n}]+)/);
    if (rollMatch) {
      const r = parseSimpleNumExpr(rollMatch[1]);
      if (r !== null && r > 0) res.rollMax = r;
    }
  }

  return res;
}

const DEFAULT_FIGHTER_PLAYER_LIMITS: AircraftViewLimits = {
  xMin: -0.05,
  xMax: 0.45,
  yMin: -0.3,
  yMax: 0.1,
  zMin: -0.22,
  zMax: 0.22,
  yawMax: 200,
  pitchMin: -80,
  pitchMax: 110,
  rollMax: 90,
  fovMin: 20,
  fovMax: 140,
};

function parseCockpitSlot1FromViewTable(tableBody: string): AircraftViewLimits {
  const cockpitBody = extractBraceBlockAfter(tableBody, /\bCockpit\s*=\s*\{/);
  const targetBody = cockpitBody ?? tableBody;
  const usesFighterDefault = /\bdefault_fighter_player\s*\(/.test(targetBody);
  const base = usesFighterDefault ? DEFAULT_FIGHTER_PLAYER_LIMITS : DEFAULT_VIEW_LIMITS;

  const slot1 = extractBraceBlockAfter(targetBody, /\[1\]\s*=\s*(?:default_fighter_player\s*\(\s*)?\{/);
  if (slot1) {
    return parseCockpitViewBlock(slot1, base);
  }
  return parseCockpitViewBlock(targetBody, base);
}

export class DcsViewLimitsResolver {
  private static cache = new Map<string, AircraftViewLimits>();

  static clearCache(): void {
    this.cache.clear();
  }

  static getDcsRootCandidates(customDcsPath = ''): string[] {
    return discoverDcsRootCandidates(os.homedir(), customDcsPath);
  }

  static getSavedGamesCandidates(userHomeDir = os.homedir(), customDcsPath = ''): string[] {
    return discoverSavedGamesCandidates(userHomeDir, customDcsPath)
      .map((c) => c.dir)
      .filter((p) => fs.existsSync(p));
  }

  static resolveForAircraft(
    aircraftId: string,
    userHomeDir = os.homedir(),
    customDcsPath = ''
  ): AircraftViewLimits {
    const cleanId = aircraftId.trim();
    if (!cleanId || cleanId === 'Unknown') return { ...DEFAULT_VIEW_LIMITS };

    const cacheKey = `${cleanId}|${customDcsPath}`;
    const cached = this.cache.get(cacheKey);
    if (cached) return { ...cached };

    const limits = this.findAndParseLimits(cleanId, userHomeDir, customDcsPath);
    const gains = this.resolveTrackIrGains(userHomeDir, customDcsPath);
    limits.trackIrGainX = gains.x;
    limits.trackIrGainY = gains.y;
    limits.trackIrGainZ = gains.z;
    this.cache.set(cacheKey, limits);
    return { ...limits };
  }

  static resolveTrackIrGains(
    userHomeDir = os.homedir(),
    customDcsPath = ''
  ): { x: number; y: number; z: number } {
    const searchBases = [
      ...this.getSavedGamesCandidates(userHomeDir, customDcsPath),
      ...this.getDcsRootCandidates(customDcsPath),
    ];
    for (const base of searchBases) {
      const viewLua = path.join(base, 'Config', 'View', 'View.lua');
      if (!fs.existsSync(viewLua)) continue;
      const content = stripLuaComments(fs.readFileSync(viewLua, 'utf8'));
      const gx = content.match(/\bTrackIR_gain_x\s*=\s*([+-]?\d+(?:\.\d+)?)/);
      const gy = content.match(/\bTrackIR_gain_y\s*=\s*([+-]?\d+(?:\.\d+)?)/);
      const gz = content.match(/\bTrackIR_gain_z\s*=\s*([+-]?\d+(?:\.\d+)?)/);
      if (gx && gy && gz) {
        return {
          // DCS View.lua maps TrackIR_gain_z -> forward/back (X), y -> up/down (Y), x -> left/right (Z)
          x: Math.max(Math.abs(parseFloat(gz[1])), 0.1),
          y: Math.max(Math.abs(parseFloat(gy[1])), 0.1),
          z: Math.max(Math.abs(parseFloat(gx[1])), 0.1),
        };
      }
    }
    return { x: 0.25, y: 0.3, z: 0.6 };
  }

  static getViewRangeStatus(dcsSavedGamesDir: string): {
    expanded: boolean;
    backupExists: boolean;
  } {
    const viewPath = path.join(dcsSavedGamesDir, 'Config', 'View', 'View.lua');
    const bakPath = path.join(dcsSavedGamesDir, 'Config', 'View', 'View.lua.dcs-better-camera.bak');
    const expanded =
      fs.existsSync(viewPath) &&
      fs.readFileSync(viewPath, 'utf8').includes('-- DCSBetterCamera Expanded 6DOF');
    return { expanded, backupExists: fs.existsSync(bakPath) };
  }

  static expandCockpitRange(dcsSavedGamesDir: string): { expanded: boolean } {
    const roots = this.getDcsRootCandidates(dcsSavedGamesDir);
    let baseContent = '';
    for (const r of roots) {
      const stockView = path.join(r, 'Config', 'View', 'View.lua');
      if (fs.existsSync(stockView)) {
        baseContent = fs.readFileSync(stockView, 'utf8');
        break;
      }
    }
    if (!baseContent) {
      throw new Error('Could not locate stock DCS Config/View/View.lua');
    }

    const viewDir = path.join(dcsSavedGamesDir, 'Config', 'View');
    fs.mkdirSync(viewDir, { recursive: true });
    const destView = path.join(viewDir, 'View.lua');
    const bakPath = path.join(viewDir, 'View.lua.dcs-better-camera.bak');

    if (fs.existsSync(destView)) {
      const existing = fs.readFileSync(destView, 'utf8');
      if (!existing.includes('-- DCSBetterCamera Expanded 6DOF') && !fs.existsSync(bakPath)) {
        fs.writeFileSync(bakPath, existing, 'utf8');
      }
    }

    const updated =
      `-- DCSBetterCamera Expanded 6DOF\n` +
      baseContent
        .replace(/(\bTrackIR_gain_x\s*=\s*)[+-]?\d+(?:\.\d+)?/, '$1-2.0')
        .replace(/(\bTrackIR_gain_y\s*=\s*)[+-]?\d+(?:\.\d+)?/, '$11.5')
        .replace(/(\bTrackIR_gain_z\s*=\s*)[+-]?\d+(?:\.\d+)?/, '$1-1.5');
    fs.writeFileSync(destView, updated, 'utf8');
    this.clearCache();
    return { expanded: true };
  }

  static restoreCockpitRange(dcsSavedGamesDir: string): { restored: boolean } {
    const viewDir = path.join(dcsSavedGamesDir, 'Config', 'View');
    const destView = path.join(viewDir, 'View.lua');
    const bakPath = path.join(viewDir, 'View.lua.dcs-better-camera.bak');
    let restored = false;

    if (fs.existsSync(bakPath)) {
      fs.copyFileSync(bakPath, destView);
      fs.rmSync(bakPath, { force: true });
      restored = true;
    } else if (
      fs.existsSync(destView) &&
      fs.readFileSync(destView, 'utf8').includes('-- DCSBetterCamera Expanded 6DOF')
    ) {
      fs.rmSync(destView, { force: true });
      restored = true;
    }
    this.clearCache();
    return { restored };
  }

  private static findAndParseLimits(
    aircraftId: string,
    userHomeDir: string,
    customDcsPath: string
  ): AircraftViewLimits {
    // 1. Check Saved Games Server.lua override & Mods first, then DCS installation Mods/CoreMods/Server.lua
    const searchBases = [
      ...this.getSavedGamesCandidates(userHomeDir, customDcsPath),
      ...this.getDcsRootCandidates(customDcsPath),
    ];

    for (const base of searchBases) {
      const serverLua = path.join(base, 'Config', 'View', 'Server.lua');
      if (fs.existsSync(serverLua)) {
        const parsed = this.tryParseFromServerLua(fs.readFileSync(serverLua, 'utf8'), aircraftId);
        if (parsed) return parsed;
      }

      for (const modsSub of ['Mods\\aircraft', 'CoreMods\\aircraft']) {
        const modsDir = path.join(base, modsSub);
        if (!fs.existsSync(modsDir)) continue;
        const parsed = this.tryScanModsDir(modsDir, aircraftId);
        if (parsed) return parsed;
      }
    }

    return { ...DEFAULT_VIEW_LIMITS };
  }

  static tryParseFromServerLua(content: string, aircraftId: string): AircraftViewLimits | null {
    const escaped = aircraftId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const eqRegex = new RegExp(`ViewSettings\\[["']${escaped}["']\\]\\s*=\\s*\\{`);
    const eqBody = extractBraceBlockAfter(content, eqRegex);
    if (eqBody) {
      return parseCockpitSlot1FromViewTable(eqBody);
    }

    // Also handle `ViewSettings["MiG-29A"] = fulcrum()`
    const fnCallRegex = new RegExp(`ViewSettings\\[["']${escaped}["']\\]\\s*=\\s*(\\w+)\\s*\\(`);
    const fnMatch = content.match(fnCallRegex);
    if (fnMatch) {
      const fnName = fnMatch[1];
      const fnBody = extractBraceBlockAfter(
        content,
        new RegExp(`function\\s+${fnName}\\s*\\([^)]*\\)[\\s\\S]*?return\\s*\\{`)
      );
      if (fnBody) {
        return parseCockpitSlot1FromViewTable(fnBody);
      }
    }

    return null;
  }

  private static tryScanModsDir(modsDir: string, aircraftId: string): AircraftViewLimits | null {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(modsDir, { withFileTypes: true });
    } catch {
      return null;
    }

    const escaped = aircraftId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const makeViewRegex = new RegExp(
      `make_view_settings\\s*\\(\\s*["']${escaped}["']\\s*,\\s*([\\w]+)`
    );

    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const modRoot = path.join(modsDir, ent.name);
      const entryLua = path.join(modRoot, 'entry.lua');
      if (!fs.existsSync(entryLua)) continue;

      const entryContent = fs.readFileSync(entryLua, 'utf8');
      const m = entryContent.match(makeViewRegex);
      if (!m) continue;

      const viewTableVar = m[1];
      // Find all dofile(...) view files or View*.lua inside the mod directory
      const luaFiles = this.collectViewLuaFiles(modRoot);
      for (const file of luaFiles) {
        const content = fs.readFileSync(file, 'utf8');
        const tableBlock = extractBraceBlockAfter(
          content,
          new RegExp(`\\b${viewTableVar}\\s*=\\s*\\{`)
        );
        if (tableBlock) {
          return parseCockpitSlot1FromViewTable(tableBlock);
        }
      }
    }

    return null;
  }

  private static collectViewLuaFiles(modRoot: string, depth = 0): string[] {
    if (depth > 3) return [];
    const out: string[] = [];
    let items: fs.Dirent[];
    try {
      items = fs.readdirSync(modRoot, { withFileTypes: true });
    } catch {
      return out;
    }
    for (const item of items) {
      const fullPath = path.join(modRoot, item.name);
      if (item.isDirectory()) {
        out.push(...this.collectViewLuaFiles(fullPath, depth + 1));
      } else if (item.isFile() && (/view.*\.lua$/i.test(item.name) || item.name === 'entry.lua')) {
        out.push(fullPath);
      }
    }
    return out;
  }
}
