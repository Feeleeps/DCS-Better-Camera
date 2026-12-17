import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildLaunchCommand,
  buildWatcherPowerShellScript,
  buildWatcherVbsLauncher,
  escapePowerShellSingleQuoted,
} from '../src/main/services/DcsWatcherService';
import { ProfileStore } from '../src/main/services/ProfileStore';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-watcher-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('DcsWatcherService helpers & lifecycle settings', () => {
  it('builds launch commands for packaged and dev runtimes', () => {
    expect(
      buildLaunchCommand(
        'C:\\Program Files\\DCS Better Camera\\DCS Better Camera.exe',
        'C:\\ignored',
        true
      )
    ).toEqual({
      file: 'C:\\Program Files\\DCS Better Camera\\DCS Better Camera.exe',
      args: ['--launched-by-watcher'],
    });

    expect(
      buildLaunchCommand(
        'C:\\repo\\node_modules\\electron\\dist\\electron.exe',
        'C:\\repo',
        false
      )
    ).toEqual({
      file: 'C:\\repo\\node_modules\\electron\\dist\\electron.exe',
      args: ['C:\\repo', '--launched-by-watcher'],
    });
  });

  it('escapes apostrophes and spaces in generated PowerShell & VBS watcher scripts', () => {
    expect(escapePowerShellSingleQuoted("C:\\Pilot's Folder\\App.exe")).toBe(
      "C:\\Pilot''s Folder\\App.exe"
    );

    const ps = buildWatcherPowerShellScript({
      launchExe: "C:\\Pilot's Apps\\DCS Better Camera\\DCS Better Camera.exe",
      launchArgs: ['C:\\My Projects\\DCS Better Camera', '--launched-by-watcher'],
      pidFile: "C:\\Pilot's Apps\\watcher\\dcs-watcher.pid",
      pollMs: 2500,
    });

    expect(ps).toContain('Local\\DCSBetterCameraIdleWatcherMutex');
    expect(ps).toContain("GetProcessesByName('DCS')");
    expect(ps).toContain("Start-Sleep -Milliseconds 2500");
    expect(ps).toContain("C:\\Pilot''s Apps\\DCS Better Camera\\DCS Better Camera.exe");
    expect(ps).toContain('\'"C:\\My Projects\\DCS Better Camera"\'');
    expect(ps).toContain('\'"--launched-by-watcher"\'');

    const vbs = buildWatcherVbsLauncher('C:\\Users\\Pilot\\watcher\\dcs-watcher.ps1');
    expect(vbs).toContain('-WindowStyle Hidden');
    expect(vbs).toContain('""C:\\Users\\Pilot\\watcher\\dcs-watcher.ps1""');
    expect(vbs).toContain('shell.Run cmd, 0, False');
  });

  it('defaults autoLaunchWithDcs to true and autoCloseWithDcs to false and persists updates', () => {
    const dir = makeTempDir();
    const store = new ProfileStore(dir);
    expect(store.getSettings().autoLaunchWithDcs).toBe(true);
    expect(store.getSettings().autoCloseWithDcs).toBe(false);

    store.updateSettings({ autoLaunchWithDcs: false, autoCloseWithDcs: true });
    const reloaded = new ProfileStore(dir).getSettings();
    expect(reloaded.autoLaunchWithDcs).toBe(false);
    expect(reloaded.autoCloseWithDcs).toBe(true);
  });
});
