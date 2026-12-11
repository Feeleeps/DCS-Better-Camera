import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

let cachedSavedGamesBase: string | null | undefined;
let cachedRegInstallRoots: string[] | undefined;

function expandWinEnv(raw: string): string {
  return raw.replace(/%([^%]+)%/g, (_m, name) => process.env[name] ?? `%${name}%`);
}

function queryRegValue(keyPath: string, valueName: string): string | null {
  if (process.platform !== 'win32') return null;
  try {
    const out = execFileSync('reg.exe', ['query', keyPath, '/v', valueName], {
      encoding: 'utf8',
      timeout: 1500,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const re = new RegExp(`REG_(?:SZ|EXPAND_SZ)\\s+(.+)$`, 'im');
    const match = out.match(re);
    if (!match) return null;
    return expandWinEnv(match[1].trim());
  } catch {
    return null;
  }
}

export function resolveSavedGamesBase(userHomeDir = os.homedir()): string {
  // Respect explicit non-default home directory (used in isolated unit tests)
  if (userHomeDir !== os.homedir()) {
    return path.join(userHomeDir, 'Saved Games');
  }
  if (cachedSavedGamesBase !== undefined) {
    return cachedSavedGamesBase ?? path.join(userHomeDir, 'Saved Games');
  }
  const fromReg = queryRegValue(
    'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders',
    '{4C5C32FF-BB9D-43B0-B5B4-2D72E54EAAA4}'
  );
  if (fromReg && fs.existsSync(fromReg)) {
    cachedSavedGamesBase = fromReg;
    return fromReg;
  }
  cachedSavedGamesBase = null;
  return path.join(userHomeDir, 'Saved Games');
}

export function discoverSavedGamesCandidates(
  userHomeDir = os.homedir(),
  customDcsPath = ''
): { id: string; label: string; dir: string; isCustom?: boolean }[] {
  const savedGamesBase = resolveSavedGamesBase(userHomeDir);
  const seen = new Set<string>();
  const out: { id: string; label: string; dir: string; isCustom?: boolean }[] = [];

  const pushIfNew = (item: { id: string; label: string; dir: string; isCustom?: boolean }) => {
    const key = path.resolve(item.dir).toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(item);
  };

  pushIfNew({
    id: 'dcs-release',
    label: 'DCS World (Saved Games/DCS)',
    dir: path.join(savedGamesBase, 'DCS'),
  });
  pushIfNew({
    id: 'dcs-openbeta',
    label: 'DCS World OpenBeta (Saved Games/DCS.openbeta)',
    dir: path.join(savedGamesBase, 'DCS.openbeta'),
  });

  if (fs.existsSync(savedGamesBase)) {
    try {
      for (const entry of fs.readdirSync(savedGamesBase, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        if (!/^dcs(\..+)?$/i.test(entry.name)) continue;
        const full = path.join(savedGamesBase, entry.name);
        if (
          fs.existsSync(path.join(full, 'Scripts')) ||
          fs.existsSync(path.join(full, 'Config')) ||
          fs.existsSync(path.join(full, 'Logs'))
        ) {
          pushIfNew({
            id: `dcs-${entry.name.toLowerCase()}`,
            label: `DCS World (Saved Games/${entry.name})`,
            dir: full,
          });
        }
      }
    } catch {
      // Ignore directory enumeration errors
    }
  }

  if (customDcsPath && customDcsPath.trim()) {
    pushIfNew({
      id: 'dcs-custom',
      label: 'Custom DCS Saved Games',
      dir: customDcsPath.trim(),
      isCustom: true,
    });
  }

  return out;
}

function getRegistryInstallRoots(): string[] {
  if (cachedRegInstallRoots !== undefined) return cachedRegInstallRoots;
  const found: string[] = [];
  const regQueries: [string, string][] = [
    ['HKCU\\Software\\Eagle Dynamics\\DCS World', 'Path'],
    ['HKCU\\Software\\Eagle Dynamics\\DCS World OpenBeta', 'Path'],
    ['HKLM\\SOFTWARE\\Eagle Dynamics\\DCS World', 'Path'],
    ['HKLM\\SOFTWARE\\Eagle Dynamics\\DCS World OpenBeta', 'Path'],
    ['HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Steam App 223750', 'InstallLocation'],
  ];

  for (const [k, v] of regQueries) {
    const val = queryRegValue(k, v);
    if (val && fs.existsSync(val)) {
      found.push(val);
    }
  }

  const steamPath =
    queryRegValue('HKCU\\Software\\Valve\\Steam', 'SteamPath') ??
    queryRegValue('HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam', 'InstallPath');
  if (steamPath) {
    const steamDefault = path.join(steamPath, 'steamapps', 'common', 'DCSWorld');
    if (fs.existsSync(steamDefault)) found.push(steamDefault);

    const libVdf = path.join(steamPath, 'steamapps', 'libraryfolders.vdf');
    if (fs.existsSync(libVdf)) {
      try {
        const text = fs.readFileSync(libVdf, 'utf8');
        for (const m of text.matchAll(/"path"\s+"([^"]+)"/g)) {
          const libDir = m[1].replace(/\\\\/g, '\\');
          const dcsSteam = path.join(libDir, 'steamapps', 'common', 'DCSWorld');
          if (fs.existsSync(dcsSteam)) found.push(dcsSteam);
        }
      } catch {
        // Ignore malformed libraryfolders.vdf
      }
    }
  }

  cachedRegInstallRoots = found;
  return found;
}

function getLogInstallRoots(savedGamesDirs: string[]): string[] {
  const roots: string[] = [];
  for (const sg of savedGamesDirs) {
    const logPath = path.join(sg, 'Logs', 'dcs.log');
    if (!fs.existsSync(logPath)) continue;
    try {
      const fd = fs.openSync(logPath, 'r');
      const buf = Buffer.alloc(4096);
      const readBytes = fs.readSync(fd, buf, 0, buf.length, 0);
      fs.closeSync(fd);
      const head = buf.toString('utf8', 0, readBytes);
      const m = head.match(/Command line:\s*"([^"]+\\bin(?:-mt)?\\DCS\.exe)"/i);
      if (m) {
        // Strip \bin\DCS.exe or \bin-mt\DCS.exe
        const root = path.dirname(path.dirname(m[1]));
        if (fs.existsSync(root)) roots.push(root);
      }
    } catch {
      // Ignore unreadable log
    }
  }
  return roots;
}

export function discoverDcsRootCandidates(
  userHomeDir = os.homedir(),
  customDcsPath = ''
): string[] {
  const savedGames = discoverSavedGamesCandidates(userHomeDir, customDcsPath)
    .map((c) => c.dir)
    .filter((d) => fs.existsSync(d));

  const candidates: string[] = [
    ...getRegistryInstallRoots(),
    ...getLogInstallRoots(savedGames),
    'C:\\Program Files\\Eagle Dynamics\\DCS World',
    'C:\\Program Files\\Eagle Dynamics\\DCS World OpenBeta',
    'C:\\Program Files (x86)\\Steam\\steamapps\\common\\DCSWorld',
  ];

  for (const drive of ['C', 'D', 'E', 'F', 'G', 'H']) {
    candidates.push(
      `${drive}:\\DCS World`,
      `${drive}:\\DCS World OpenBeta`,
      `${drive}:\\DCSWorld`,
      `${drive}:\\Eagle Dynamics\\DCS World`,
      `${drive}:\\Games\\DCS World`,
      `${drive}:\\SteamLibrary\\steamapps\\common\\DCSWorld`
    );
  }

  const seen = new Set<string>();
  const existing: string[] = [];
  for (const raw of candidates) {
    const norm = path.resolve(raw).toLowerCase();
    if (seen.has(norm)) continue;
    seen.add(norm);
    if (fs.existsSync(raw)) {
      existing.push(raw);
    }
  }
  return existing;
}
