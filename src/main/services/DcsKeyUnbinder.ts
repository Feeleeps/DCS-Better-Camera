import fs from 'fs';
import path from 'path';

export interface CameraKeyEntry {
  section?: 'keyDiffs' | 'axisDiffs';
  hash: string;
  name: string;
  key: string;
  reformers: string[];
}

interface BackupManifest {
  createdAt: string;
  files: {
    relPath: string;
    existed: boolean;
    backupFile: string | null;
  }[];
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
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

const SUPPLEMENTAL_CAMERA_KEYS: CameraKeyEntry[] = Array.from({ length: 10 }, (_, idx) => ({
  hash: `d${396 + idx}pnilu406cdnilvdnilvpnilvunil`,
  name: `Custom Snap View  ${idx}`,
  key: `Num${idx}`,
  reformers: ['LWin'],
}));

function stripAddedBlockInEntry(entryText: string): string {
  const addedRegex = /[\t ]*\["added"\]\s*=\s*\{/;
  const m = addedRegex.exec(entryText);
  if (!m) return entryText;
  const openIdx = entryText.indexOf('{', m.index);
  const closeIdx = findMatchingBrace(entryText, openIdx);
  if (closeIdx < 0) return entryText;
  let endIdx = closeIdx + 1;
  while (endIdx < entryText.length && (entryText[endIdx] === ',' || entryText[endIdx] === '\r' || entryText[endIdx] === '\n')) {
    const ch = entryText[endIdx];
    endIdx++;
    if (ch === '\n') break;
  }
  return entryText.slice(0, m.index) + entryText.slice(endIdx);
}

function luaQuote(str: string): string {
  return `"${str.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function buildRemovedEntryLua(entry: CameraKeyEntry): string {
  const lines: string[] = [];
  lines.push(`\t\t[${luaQuote(entry.hash)}] = {`);
  lines.push(`\t\t\t["name"] = ${luaQuote(entry.name)},`);
  lines.push(`\t\t\t["removed"] = {`);
  lines.push(`\t\t\t\t[1] = {`);
  lines.push(`\t\t\t\t\t["key"] = ${luaQuote(entry.key)},`);
  if (entry.reformers && entry.reformers.length > 0) {
    lines.push(`\t\t\t\t\t["reformers"] = {`);
    entry.reformers.forEach((r, idx) => {
      lines.push(`\t\t\t\t\t\t[${idx + 1}] = ${luaQuote(r)},`);
    });
    lines.push(`\t\t\t\t\t},`);
  }
  lines.push(`\t\t\t\t},`);
  lines.push(`\t\t\t},`);
  lines.push(`\t\t},`);
  return lines.join('\n');
}

function patchDiffSection(
  existingContent: string,
  sectionName: 'keyDiffs' | 'axisDiffs',
  entries: CameraKeyEntry[]
): string {
  if (entries.length === 0) return existingContent;

  const sectionToken = `["${sectionName}"]`;
  let updated = existingContent;

  if (!updated || !updated.includes('local diff')) {
    const body = entries.map(buildRemovedEntryLua).join('\n');
    return `local diff = {\n\t${sectionToken} = {\n${body}\n\t},\n}\nreturn diff\n`;
  }

  for (const entry of entries) {
    const hashHeader = `[${luaQuote(entry.hash)}]`;
    const hIdx = updated.indexOf(hashHeader);
    if (hIdx < 0) continue;
    const eqIdx = updated.indexOf('=', hIdx);
    const openIdx = eqIdx >= 0 ? updated.indexOf('{', eqIdx) : -1;
    if (openIdx < 0) continue;
    const closeIdx = findMatchingBrace(updated, openIdx);
    if (closeIdx < 0) continue;
    const block = updated.slice(openIdx, closeIdx + 1);
    const cleanedBlock = stripAddedBlockInEntry(block);
    if (cleanedBlock !== block) {
      updated = updated.slice(0, openIdx) + cleanedBlock + updated.slice(closeIdx + 1);
    }
  }

  let sectionIdx = updated.indexOf(sectionToken);
  if (sectionIdx < 0) {
    // Insert new section (e.g. ["axisDiffs"] into a Mouse.diff.lua that only had ["keyDiffs"])
    const diffMatch = /local\s+diff\s*=\s*\{/.exec(updated);
    if (!diffMatch) return updated;
    const diffOpen = updated.indexOf('{', diffMatch.index);
    const body = entries.map(buildRemovedEntryLua).join('\n');
    const sectionText = `\n\t${sectionToken} = {\n${body}\n\t},`;
    return updated.slice(0, diffOpen + 1) + sectionText + updated.slice(diffOpen + 1);
  }

  const openBrace = updated.indexOf('{', sectionIdx);
  if (openBrace < 0) return updated;

  const missing = entries.filter(
    (e) => !updated.includes(`[${luaQuote(e.hash)}]`)
  );
  if (missing.length === 0) return updated;

  const insertText = '\n' + missing.map(buildRemovedEntryLua).join('\n');
  return (
    updated.slice(0, openBrace + 1) +
    insertText +
    updated.slice(openBrace + 1)
  );
}

export function patchKeyboardDiffLua(
  existingContent: string,
  entries: CameraKeyEntry[]
): string {
  return patchDiffSection(existingContent, 'keyDiffs', entries);
}

export function patchMouseDiffLua(
  existingContent: string,
  entries: CameraKeyEntry[]
): string {
  const keyEntries = entries.filter((e) => (e.section ?? 'keyDiffs') === 'keyDiffs');
  const axisEntries = entries.filter((e) => e.section === 'axisDiffs');
  let out = patchDiffSection(existingContent, 'keyDiffs', keyEntries);
  out = patchDiffSection(out, 'axisDiffs', axisEntries);
  return out;
}

export class DcsKeyUnbinder {
  private static getBackupDir(dcsSavedGamesDir: string): string {
    return path.join(
      dcsSavedGamesDir,
      'Scripts',
      'DCSBetterCamera',
      'input_backup'
    );
  }

  private static getKeysJsonPath(dcsSavedGamesDir: string): string {
    return path.join(
      dcsSavedGamesDir,
      'Scripts',
      'DCSBetterCamera',
      'camera_view_keys.json'
    );
  }

  private static getMouseKeysJsonPath(dcsSavedGamesDir: string): string {
    return path.join(
      dcsSavedGamesDir,
      'Scripts',
      'DCSBetterCamera',
      'camera_mouse_keys.json'
    );
  }

  static getStatus(dcsSavedGamesDir: string): {
    ready: boolean;
    unbound: boolean;
    backupExists: boolean;
  } {
    const keysPath = this.getKeysJsonPath(dcsSavedGamesDir);
    const manifestPath = path.join(
      this.getBackupDir(dcsSavedGamesDir),
      'manifest.json'
    );
    const backupExists = fs.existsSync(manifestPath);
    return {
      ready: fs.existsSync(keysPath),
      unbound: backupExists,
      backupExists,
    };
  }

  static unbind(dcsSavedGamesDir: string): { modifiedCount: number } {
    const keysPath = this.getKeysJsonPath(dcsSavedGamesDir);
    if (!fs.existsSync(keysPath)) {
      throw new Error(
        'Camera key list not exported yet. Launch DCS once into a mission so DCSBetterCameraHook.lua can generate camera_view_keys.json.'
      );
    }

    const rawEntries = JSON.parse(
      fs.readFileSync(keysPath, 'utf8')
    ) as CameraKeyEntry[];
    if (!Array.isArray(rawEntries) || rawEntries.length === 0) {
      throw new Error('camera_view_keys.json is empty');
    }

    const seenHashes = new Set(rawEntries.map((e) => e.hash));
    const entries: CameraKeyEntry[] = [
      ...rawEntries,
      ...SUPPLEMENTAL_CAMERA_KEYS.filter((s) => !seenHashes.has(s.hash)),
    ];

    const mouseKeysPath = this.getMouseKeysJsonPath(dcsSavedGamesDir);
    let mouseEntries: CameraKeyEntry[] = [];
    if (fs.existsSync(mouseKeysPath)) {
      try {
        const parsedMouse = JSON.parse(fs.readFileSync(mouseKeysPath, 'utf8'));
        if (Array.isArray(parsedMouse)) {
          mouseEntries = parsedMouse as CameraKeyEntry[];
        }
      } catch {
        mouseEntries = [];
      }
    }

    const inputRoot = path.join(dcsSavedGamesDir, 'Config', 'Input');
    const kbTargets = new Set<string>();
    const mouseTargets = new Set<string>();
    kbTargets.add(path.join(inputRoot, 'Default', 'keyboard', 'Keyboard.diff.lua'));
    if (mouseEntries.length > 0) {
      mouseTargets.add(path.join(inputRoot, 'Default', 'mouse', 'Mouse.diff.lua'));
    }

    if (fs.existsSync(inputRoot)) {
      for (const entry of fs.readdirSync(inputRoot, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        kbTargets.add(
          path.join(inputRoot, entry.name, 'keyboard', 'Keyboard.diff.lua')
        );
        if (mouseEntries.length > 0) {
          mouseTargets.add(
            path.join(inputRoot, entry.name, 'mouse', 'Mouse.diff.lua')
          );
        }
      }
    }

    const backupDir = this.getBackupDir(dcsSavedGamesDir);
    const manifestPath = path.join(backupDir, 'manifest.json');
    if (fs.existsSync(manifestPath)) {
      // Re-apply latest unbind entries from preserved original backups, and include any newly added targets
      const existingManifest = JSON.parse(
        fs.readFileSync(manifestPath, 'utf8')
      ) as BackupManifest;
      const trackedRelPaths = new Set(existingManifest.files.map((f) => f.relPath));
      let nextBakIdx = existingManifest.files.length;
      let updatedCount = 0;

      for (const item of existingManifest.files) {
        const targetPath = path.join(dcsSavedGamesDir, item.relPath);
        const origRaw =
          item.existed && item.backupFile && fs.existsSync(path.join(backupDir, item.backupFile))
            ? fs.readFileSync(path.join(backupDir, item.backupFile), 'utf8')
            : '';
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        const isMouse = item.relPath.toLowerCase().endsWith('mouse.diff.lua');
        if (isMouse && mouseEntries.length > 0) {
          fs.writeFileSync(targetPath, patchMouseDiffLua(origRaw, mouseEntries), 'utf8');
          updatedCount++;
        } else if (!isMouse) {
          fs.writeFileSync(targetPath, patchKeyboardDiffLua(origRaw, entries), 'utf8');
          updatedCount++;
        }
      }

      const allNewTargets = [...kbTargets, ...mouseTargets];
      for (const filePath of allNewTargets) {
        const relPath = path.relative(dcsSavedGamesDir, filePath);
        if (trackedRelPaths.has(relPath)) continue;
        const isMouse = relPath.toLowerCase().endsWith('mouse.diff.lua');
        const existed = fs.existsSync(filePath);
        let backupFile: string | null = null;
        const raw = existed ? fs.readFileSync(filePath, 'utf8') : '';
        if (existed) {
          backupFile = `${isMouse ? 'Mouse' : 'Keyboard'}.diff.${nextBakIdx++}.bak`;
          fs.writeFileSync(path.join(backupDir, backupFile), raw, 'utf8');
        } else {
          fs.mkdirSync(path.dirname(filePath), { recursive: true });
        }
        const patched = isMouse
          ? patchMouseDiffLua(raw, mouseEntries)
          : patchKeyboardDiffLua(raw, entries);
        fs.writeFileSync(filePath, patched, 'utf8');
        existingManifest.files.push({ relPath, existed, backupFile });
        updatedCount++;
      }

      fs.writeFileSync(manifestPath, JSON.stringify(existingManifest, null, 2), 'utf8');
      return { modifiedCount: updatedCount };
    }

    fs.mkdirSync(inputRoot, { recursive: true });
    fs.mkdirSync(backupDir, { recursive: true });

    const manifest: BackupManifest = {
      createdAt: new Date().toISOString(),
      files: [],
    };

    let idx = 0;
    const allTargets: { filePath: string; isMouse: boolean }[] = [
      ...[...kbTargets].map((filePath) => ({ filePath, isMouse: false })),
      ...[...mouseTargets].map((filePath) => ({ filePath, isMouse: true })),
    ];
    for (const { filePath, isMouse } of allTargets) {
      const relPath = path.relative(dcsSavedGamesDir, filePath);
      const existed = fs.existsSync(filePath);
      let backupFile: string | null = null;

      if (existed) {
        const raw = fs.readFileSync(filePath, 'utf8');
        backupFile = `${isMouse ? 'Mouse' : 'Keyboard'}.diff.${idx++}.bak`;
        fs.writeFileSync(path.join(backupDir, backupFile), raw, 'utf8');
        const patched = isMouse
          ? patchMouseDiffLua(raw, mouseEntries)
          : patchKeyboardDiffLua(raw, entries);
        fs.writeFileSync(filePath, patched, 'utf8');
      } else {
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        const patched = isMouse
          ? patchMouseDiffLua('', mouseEntries)
          : patchKeyboardDiffLua('', entries);
        fs.writeFileSync(filePath, patched, 'utf8');
      }

      manifest.files.push({ relPath, existed, backupFile });
    }

    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
    return { modifiedCount: manifest.files.length };
  }

  static restore(dcsSavedGamesDir: string): { restoredCount: number } {
    const backupDir = this.getBackupDir(dcsSavedGamesDir);
    const manifestPath = path.join(backupDir, 'manifest.json');
    if (!fs.existsSync(manifestPath)) {
      return { restoredCount: 0 };
    }

    const manifest = JSON.parse(
      fs.readFileSync(manifestPath, 'utf8')
    ) as BackupManifest;

    let restoredCount = 0;
    for (const item of manifest.files) {
      const targetPath = path.join(dcsSavedGamesDir, item.relPath);
      if (item.existed && item.backupFile) {
        const bakPath = path.join(backupDir, item.backupFile);
        if (fs.existsSync(bakPath)) {
          fs.mkdirSync(path.dirname(targetPath), { recursive: true });
          fs.copyFileSync(bakPath, targetPath);
          restoredCount++;
        }
      } else if (!item.existed) {
        if (fs.existsSync(targetPath)) {
          fs.rmSync(targetPath, { force: true });
          restoredCount++;
        }
      }
    }

    fs.rmSync(backupDir, { recursive: true, force: true });
    return { restoredCount };
  }
}
