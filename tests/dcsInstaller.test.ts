import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { DcsInstaller } from '../src/main/services/DcsInstaller';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-cam-inst-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('DcsInstaller', () => {
  it('installs cleanly alongside existing Export.lua scripts, creates backup, and uninstalls idempotently', () => {
    const dir = makeTempDir();
    const scriptsDir = path.join(dir, 'Scripts');
    fs.mkdirSync(scriptsDir, { recursive: true });

    const originalExport =
      '-- Tacview & SRS\ndofile(lfs.writedir()..[[Scripts\\TacviewGameExport.lua]])\n';
    const exportPath = path.join(scriptsDir, 'Export.lua');
    fs.writeFileSync(exportPath, originalExport, 'utf8');

    const bundledLua = path.resolve(__dirname, '../lua/DCSBetterCamera.lua');
    const { backupPath } = DcsInstaller.install(dir, bundledLua);

    expect(backupPath).not.toBeNull();
    expect(fs.existsSync(backupPath!)).toBe(true);
    expect(
      fs.existsSync(path.join(scriptsDir, 'DCSBetterCamera', 'DCSBetterCamera.lua'))
    ).toBe(true);
    expect(
      fs.existsSync(path.join(scriptsDir, 'Hooks', 'DCSBetterCameraHook.lua'))
    ).toBe(true);

    const afterInstall = fs.readFileSync(exportPath, 'utf8');
    expect(afterInstall).toContain('TacviewGameExport.lua');
    expect(afterInstall).toContain('-- BEGIN DCS BETTER CAMERA');
    expect(afterInstall).toContain('-- END DCS BETTER CAMERA');

    // Re-install should not duplicate markers
    DcsInstaller.install(dir, bundledLua);
    const afterReinstall = fs.readFileSync(exportPath, 'utf8');
    expect(afterReinstall.match(/-- BEGIN DCS BETTER CAMERA/g)?.length).toBe(1);

    // Uninstall should remove only our block and preserve Tacview
    DcsInstaller.uninstall(dir);
    const afterUninstall = fs.readFileSync(exportPath, 'utf8');
    expect(afterUninstall).toContain('TacviewGameExport.lua');
    expect(afterUninstall).not.toContain('DCS BETTER CAMERA');
    expect(fs.existsSync(path.join(scriptsDir, 'DCSBetterCamera'))).toBe(false);
    expect(
      fs.existsSync(path.join(scriptsDir, 'Hooks', 'DCSBetterCameraHook.lua'))
    ).toBe(false);
  });
});
