import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: {
    getVersion: () => '1.0.0',
    isPackaged: false,
  },
  shell: {
    openExternal: vi.fn(),
  },
}));

vi.mock('electron-updater', () => ({
  autoUpdater: {
    autoDownload: false,
    autoInstallOnAppQuit: true,
    allowPrerelease: false,
    on: vi.fn(),
    checkForUpdates: vi.fn(),
    downloadUpdate: vi.fn(),
    quitAndInstall: vi.fn(),
  },
}));

import { createDefaultUpdateStatus } from '../src/shared/defaults';
import { ProfileStore } from '../src/main/services/ProfileStore';
import {
  formatReleaseNotes,
  GITHUB_RELEASES_URL,
  sanitizeUpdateError,
} from '../src/main/services/AppUpdaterService';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-updater-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('AppUpdaterService helpers & settings', () => {
  it('points to Feeleeps/DCS-Better-Camera GitHub Releases by default', () => {
    const status = createDefaultUpdateStatus('1.2.3');
    expect(status.currentVersion).toBe('1.2.3');
    expect(status.phase).toBe('idle');
    expect(status.releaseUrl).toBe(GITHUB_RELEASES_URL);
    expect(GITHUB_RELEASES_URL).toBe(
      'https://github.com/Feeleeps/DCS-Better-Camera/releases/latest'
    );
  });

  it('defaults autoCheckUpdates to true and persists setting updates', () => {
    const dir = makeTempDir();
    const store = new ProfileStore(dir);
    expect(store.getSettings().autoCheckUpdates).toBe(true);

    store.updateSettings({ autoCheckUpdates: false });
    expect(new ProfileStore(dir).getSettings().autoCheckUpdates).toBe(false);
  });

  it('formats HTML release notes and sanitizes common update errors', () => {
    expect(formatReleaseNotes('<p>Fixed <b>HOTAS</b> names</p>')).toBe(
      'Fixed HOTAS names'
    );
    expect(formatReleaseNotes([{ version: '1.1.0', note: '<ul><li>Added updates</li></ul>' }])).toBe(
      'Added updates'
    );
    expect(sanitizeUpdateError(new Error('HttpError: 404 Cannot find latest.yml'))).toContain(
      'latest.yml'
    );
    expect(sanitizeUpdateError(new Error('net::ERR_INTERNET_DISCONNECTED'))).toContain(
      'internet connection'
    );
  });
});
