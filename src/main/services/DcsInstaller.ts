import fs from 'fs';
import os from 'os';
import path from 'path';
import { DcsInstallation } from '../../shared/types';
import { DcsKeyUnbinder } from './DcsKeyUnbinder';
import { discoverSavedGamesCandidates } from './DcsPathDiscovery';
import { DcsViewLimitsResolver } from './DcsViewLimitsResolver';

const BEGIN_MARKER = '-- BEGIN DCS BETTER CAMERA';
const END_MARKER = '-- END DCS BETTER CAMERA';
const HOOK_BLOCK = `${BEGIN_MARKER}
pcall(function() local lfs = require('lfs'); dofile(lfs.writedir()..[[Scripts\\DCSBetterCamera\\DCSBetterCamera.lua]]) end)
${END_MARKER}`;

export function removeMarkerBlock(content: string): string {
  const regex = new RegExp(
    `\\r?\\n?${BEGIN_MARKER}[\\s\\S]*?${END_MARKER}\\r?\\n?`,
    'g'
  );
  return content.replace(regex, '\n').replace(/^\n+/, '').replace(/\n{3,}/g, '\n\n');
}

export class DcsInstaller {
  static getBundledLuaPath(): string {
    // Works across tsc watch (dist-main/main/services), esbuild bundle (dist-main/main), and packaged app
    const candidates = [
      path.resolve(__dirname, '../../../lua/DCSBetterCamera.lua'),
      path.resolve(__dirname, '../../lua/DCSBetterCamera.lua'),
      path.join(process.resourcesPath ?? '', 'lua', 'DCSBetterCamera.lua'),
    ];
    return candidates.find((p) => fs.existsSync(p)) ?? candidates[candidates.length - 1];
  }

  static detectInstallations(
    userHomeDir = os.homedir(),
    customPath = ''
  ): DcsInstallation[] {
    const candidates = discoverSavedGamesCandidates(userHomeDir, customPath);

    const bundledPath = this.getBundledLuaPath();
    const results: DcsInstallation[] = [];

    for (const c of candidates) {
      if (!fs.existsSync(c.dir)) continue;
      const scriptsDir = path.join(c.dir, 'Scripts');
      const exportPath = path.join(scriptsDir, 'Export.lua');
      const targetLua = path.join(
        scriptsDir,
        'DCSBetterCamera',
        'DCSBetterCamera.lua'
      );

      const targetHook = path.join(
        scriptsDir,
        'Hooks',
        'DCSBetterCameraHook.lua'
      );
      const bundledHookPath = path.join(
        path.dirname(bundledPath),
        'DCSBetterCameraHook.lua'
      );

      const exportLuaExists = fs.existsSync(exportPath);
      const exportContent = exportLuaExists
        ? fs.readFileSync(exportPath, 'utf8')
        : '';
      const hasMarker = exportContent.includes(BEGIN_MARKER);

      let status: DcsInstallation['status'] = 'not_installed';
      if (hasMarker && fs.existsSync(targetLua)) {
        const luaMatches =
          !fs.existsSync(bundledPath) ||
          fs.readFileSync(bundledPath, 'utf8') ===
            fs.readFileSync(targetLua, 'utf8');
        const hookMatches =
          !fs.existsSync(bundledHookPath) ||
          (fs.existsSync(targetHook) &&
            fs.readFileSync(bundledHookPath, 'utf8') ===
              fs.readFileSync(targetHook, 'utf8'));
        status = luaMatches && hookMatches ? 'installed' : 'update_available';
      }

      const keyStatus = DcsKeyUnbinder.getStatus(c.dir);
      const rangeStatus = DcsViewLimitsResolver.getViewRangeStatus(c.dir);

      results.push({
        id: c.id,
        label: c.label,
        path: c.dir,
        status,
        exportLuaExists,
        cameraKeysUnbound: keyStatus.unbound,
        cameraKeysBackupExists: keyStatus.backupExists,
        cameraKeysReady: keyStatus.ready,
        cockpitRangeExpanded: rangeStatus.expanded,
      });
    }

    return results;
  }

  static syncInstalled(customPath = ''): void {
    const installs = this.detectInstallations(undefined, customPath);
    for (const inst of installs) {
      if (inst.status === 'update_available') {
        try {
          this.install(inst.path);
        } catch {
          // Ignore sync failure if file is temporarily locked
        }
      }
    }
  }

  static install(dcsSavedGamesDir: string, bundledLuaPath?: string): {
    backupPath: string | null;
  } {
    const srcLua = bundledLuaPath || this.getBundledLuaPath();
    if (!fs.existsSync(srcLua)) {
      throw new Error(`Bundled Lua script not found at ${srcLua}`);
    }

    const scriptsDir = path.join(dcsSavedGamesDir, 'Scripts');
    const modDir = path.join(scriptsDir, 'DCSBetterCamera');
    fs.mkdirSync(modDir, { recursive: true });

    const destLua = path.join(modDir, 'DCSBetterCamera.lua');
    fs.copyFileSync(srcLua, destLua);

    // Also install Hooks companion script to resolve exact iCommandView* numeric IDs
    const srcHook = path.join(path.dirname(srcLua), 'DCSBetterCameraHook.lua');
    if (fs.existsSync(srcHook)) {
      const hooksDir = path.join(scriptsDir, 'Hooks');
      fs.mkdirSync(hooksDir, { recursive: true });
      fs.copyFileSync(srcHook, path.join(hooksDir, 'DCSBetterCameraHook.lua'));
    }

    const exportPath = path.join(scriptsDir, 'Export.lua');
    let backupPath: string | null = null;
    let existing = '';

    if (fs.existsSync(exportPath)) {
      existing = fs.readFileSync(exportPath, 'utf8');
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      backupPath = path.join(scriptsDir, `Export.lua.bak.${stamp}`);
      fs.writeFileSync(backupPath, existing, 'utf8');
    }

    const cleaned = removeMarkerBlock(existing).trimEnd();
    const updated = cleaned ? `${cleaned}\n\n${HOOK_BLOCK}\n` : `${HOOK_BLOCK}\n`;
    fs.writeFileSync(exportPath, updated, 'utf8');

    return { backupPath };
  }

  static uninstall(dcsSavedGamesDir: string): void {
    // Restore any backed-up DCS camera keybinds and View.lua before removing DCSBetterCamera files
    try {
      DcsKeyUnbinder.restore(dcsSavedGamesDir);
      DcsViewLimitsResolver.restoreCockpitRange(dcsSavedGamesDir);
    } catch {
      // Continue uninstall even if restore encounters an issue
    }

    const scriptsDir = path.join(dcsSavedGamesDir, 'Scripts');
    const exportPath = path.join(scriptsDir, 'Export.lua');
    if (fs.existsSync(exportPath)) {
      const existing = fs.readFileSync(exportPath, 'utf8');
      const cleaned = removeMarkerBlock(existing);
      fs.writeFileSync(exportPath, cleaned, 'utf8');
    }

    const modDir = path.join(scriptsDir, 'DCSBetterCamera');
    if (fs.existsSync(modDir)) {
      fs.rmSync(modDir, { recursive: true, force: true });
    }

    const hookFile = path.join(scriptsDir, 'Hooks', 'DCSBetterCameraHook.lua');
    if (fs.existsSync(hookFile)) {
      fs.rmSync(hookFile, { force: true });
    }
  }
}
