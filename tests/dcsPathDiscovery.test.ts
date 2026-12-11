import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  discoverDcsRootCandidates,
  discoverSavedGamesCandidates,
} from '../src/main/services/DcsPathDiscovery';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-cam-disc-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('DcsPathDiscovery', () => {
  it('discovers Saved Games/DCS*, custom paths, and DCS install root from dcs.log', () => {
    const fakeHome = makeTempDir();
    const fakeInstall = makeTempDir();
    fs.mkdirSync(path.join(fakeInstall, 'bin'), { recursive: true });
    fs.writeFileSync(path.join(fakeInstall, 'bin', 'DCS.exe'), '');

    const savedVariant = path.join(fakeHome, 'Saved Games', 'DCS.mt');
    fs.mkdirSync(path.join(savedVariant, 'Logs'), { recursive: true });
    fs.mkdirSync(path.join(savedVariant, 'Scripts'), { recursive: true });
    fs.writeFileSync(
      path.join(savedVariant, 'Logs', 'dcs.log'),
      `2026-12-11 10:00:00.000 INFO APP: Command line: "${path.join(fakeInstall, 'bin', 'DCS.exe')}" --restarted\n`,
      'utf8'
    );

    const customDir = makeTempDir();
    const candidates = discoverSavedGamesCandidates(fakeHome, customDir);
    expect(candidates.some((c) => c.dir === savedVariant)).toBe(true);
    expect(candidates.some((c) => c.dir === customDir)).toBe(true);

    const roots = discoverDcsRootCandidates(fakeHome, customDir);
    expect(roots.some((r) => r.toLowerCase() === fakeInstall.toLowerCase())).toBe(true);
  });
});
