import fs from 'fs';
import path from 'path';

export interface CameraKeyEntry {
  section?: 'keyDiffs' | 'axisDiffs';
  hash: string;
  name: string;
  key: string;
  reformers: string[];
}

type DiffSectionName = 'keyDiffs' | 'axisDiffs';

interface BackupManifest {
  createdAt: string;
  unbindHashes?: {
    keyDiffs: string[];
    axisDiffs: string[];
  };
  files: {
    relPath: string;
    existed: boolean;
    backupFile: string | null;
  }[];
}

interface DiffEntrySpan {
  hash: string;
  lineStart: number;
  endAfterComma: number;
  endWithNewline: number;
  rawEntry: string;
}

interface DiffSectionSpan {
  name: DiffSectionName;
  lineStart: number;
  openBrace: number;
  closeBrace: number;
  endWithNewline: number;
  entries: DiffEntrySpan[];
  entryMap: Map<string, DiffEntrySpan>;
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

function parseLuaQuotedString(
  text: string,
  quoteIdx: number
): { value: string; nextIdx: number } | null {
  const quoteChar = text[quoteIdx];
  if (quoteChar !== '"' && quoteChar !== "'") return null;
  let out = '';
  for (let i = quoteIdx + 1; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\' && i + 1 < text.length) {
      out += text[i + 1];
      i++;
      continue;
    }
    if (ch === quoteChar) {
      return { value: out, nextIdx: i + 1 };
    }
    out += ch;
  }
  return null;
}

function scanLineStart(text: string, idx: number): number {
  let pos = idx;
  while (pos > 0 && (text[pos - 1] === ' ' || text[pos - 1] === '\t')) {
    pos--;
  }
  return pos;
}

function scanTrailingEnd(text: string, closeBrace: number): {
  endAfterComma: number;
  endWithNewline: number;
} {
  let endAfterComma = closeBrace + 1;
  while (
    endAfterComma < text.length &&
    (text[endAfterComma] === ' ' || text[endAfterComma] === '\t')
  ) {
    endAfterComma++;
  }
  if (endAfterComma < text.length && text[endAfterComma] === ',') {
    endAfterComma++;
  } else {
    endAfterComma = closeBrace + 1;
  }

  let endWithNewline = endAfterComma;
  while (
    endWithNewline < text.length &&
    (text[endWithNewline] === ' ' || text[endWithNewline] === '\t')
  ) {
    endWithNewline++;
  }
  if (endWithNewline < text.length && text[endWithNewline] === '\r') {
    endWithNewline++;
  }
  if (endWithNewline < text.length && text[endWithNewline] === '\n') {
    endWithNewline++;
  }
  return { endAfterComma, endWithNewline };
}

function parseTopLevelTableEntries(
  text: string,
  openBrace: number,
  closeBrace: number
): {
  key: string;
  lineStart: number;
  keyStart: number;
  blockOpen: number;
  blockClose: number;
  endAfterComma: number;
  endWithNewline: number;
}[] {
  const results: {
    key: string;
    lineStart: number;
    keyStart: number;
    blockOpen: number;
    blockClose: number;
    endAfterComma: number;
    endWithNewline: number;
  }[] = [];

  let i = openBrace + 1;
  while (i < closeBrace) {
    const ch = text[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === ',') {
      i++;
      continue;
    }
    if (ch === '-' && text[i + 1] === '-') {
      const nl = text.indexOf('\n', i);
      if (nl < 0 || nl >= closeBrace) break;
      i = nl + 1;
      continue;
    }
    if (ch === '[') {
      const keyStart = i;
      let p = i + 1;
      while (p < closeBrace && (text[p] === ' ' || text[p] === '\t')) p++;
      const parsed = parseLuaQuotedString(text, p);
      if (parsed) {
        p = parsed.nextIdx;
        while (p < closeBrace && (text[p] === ' ' || text[p] === '\t')) p++;
        if (text[p] === ']') {
          p++;
          while (p < closeBrace && /\s/.test(text[p])) p++;
          if (text[p] === '=') {
            p++;
            while (p < closeBrace && /\s/.test(text[p])) p++;
            if (text[p] === '{') {
              const blockClose = findMatchingBrace(text, p);
              if (blockClose > 0 && blockClose <= closeBrace) {
                const { endAfterComma, endWithNewline } = scanTrailingEnd(
                  text,
                  blockClose
                );
                results.push({
                  key: parsed.value,
                  lineStart: scanLineStart(text, keyStart),
                  keyStart,
                  blockOpen: p,
                  blockClose,
                  endAfterComma,
                  endWithNewline,
                });
                i = endAfterComma;
                continue;
              }
            }
          }
        }
      }
    }
    if (ch === '"' || ch === "'") {
      const parsed = parseLuaQuotedString(text, i);
      i = parsed ? parsed.nextIdx : i + 1;
      continue;
    }
    if (ch === '{') {
      const nestedClose = findMatchingBrace(text, i);
      i = nestedClose > 0 ? nestedClose + 1 : i + 1;
      continue;
    }
    i++;
  }
  return results;
}

function parseDiffSections(text: string): {
  sections: Map<DiffSectionName, DiffSectionSpan>;
  hasOtherDiffEntries: boolean;
} {
  const sections = new Map<DiffSectionName, DiffSectionSpan>();
  let hasOtherDiffEntries = false;
  const diffMatch = /local\s+diff\s*=\s*\{/.exec(text);
  if (!diffMatch) return { sections, hasOtherDiffEntries };

  const diffOpen = text.indexOf('{', diffMatch.index);
  const diffClose = findMatchingBrace(text, diffOpen);
  if (diffClose < 0) return { sections, hasOtherDiffEntries };

  const topLevel = parseTopLevelTableEntries(text, diffOpen, diffClose);
  for (const sec of topLevel) {
    if (sec.key !== 'keyDiffs' && sec.key !== 'axisDiffs') {
      const otherChildren = parseTopLevelTableEntries(
        text,
        sec.blockOpen,
        sec.blockClose
      );
      if (otherChildren.length > 0) {
        hasOtherDiffEntries = true;
      }
      continue;
    }
    const rawEntries = parseTopLevelTableEntries(
      text,
      sec.blockOpen,
      sec.blockClose
    );
    const entries: DiffEntrySpan[] = rawEntries.map((child) => ({
      hash: child.key,
      lineStart: child.lineStart,
      endAfterComma: child.endAfterComma,
      endWithNewline: child.endWithNewline,
      rawEntry: text.slice(child.lineStart, child.endAfterComma),
    }));
    const entryMap = new Map(entries.map((e) => [e.hash, e]));
    sections.set(sec.key, {
      name: sec.key,
      lineStart: sec.lineStart,
      openBrace: sec.blockOpen,
      closeBrace: sec.blockClose,
      endWithNewline: sec.endWithNewline,
      entries,
      entryMap,
    });
  }

  return { sections, hasOtherDiffEntries };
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
  sectionName: DiffSectionName,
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

  const sectionIdx = updated.indexOf(sectionToken);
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

/**
 * Surgically restores camera entries in `currentContent` back to `originalContent` (or removes
 * injected camera unbind entries) while preserving every non-camera keybind added or edited in DCS
 * after the backup was created.
 */
export function restoreDiffLuaContent(
  currentContent: string,
  originalContent: string,
  managedHashes: {
    keyDiffs: Set<string>;
    axisDiffs: Set<string>;
  }
): { content: string; hasRemainingEntries: boolean } {
  if (!currentContent || !currentContent.includes('local diff')) {
    const origParsed = parseDiffSections(originalContent);
    const hasAny =
      origParsed.hasOtherDiffEntries ||
      Array.from(origParsed.sections.values()).some((s) => s.entries.length > 0);
    return { content: originalContent, hasRemainingEntries: hasAny };
  }

  const origParsed = parseDiffSections(originalContent);
  const curParsed = parseDiffSections(currentContent);

  const edits: { start: number; end: number; replacement: string }[] = [];

  for (const sectionName of ['keyDiffs', 'axisDiffs'] as const) {
    const hashes = managedHashes[sectionName];
    const origSection = origParsed.sections.get(sectionName);
    const curSection = curParsed.sections.get(sectionName);

    if (curSection) {
      for (const curEntry of curSection.entries) {
        if (!hashes.has(curEntry.hash)) {
          continue;
        }
        const origEntry = origSection?.entryMap.get(curEntry.hash);
        if (origEntry) {
          edits.push({
            start: curEntry.lineStart,
            end: curEntry.endAfterComma,
            replacement: origEntry.rawEntry,
          });
        } else if (!/\["added"\]\s*=/.test(curEntry.rawEntry)) {
          edits.push({
            start: curEntry.lineStart,
            end: curEntry.endWithNewline,
            replacement: '',
          });
        }
      }

      if (origSection) {
        const missingOrig = origSection.entries.filter(
          (oe) => hashes.has(oe.hash) && !curSection.entryMap.has(oe.hash)
        );
        if (missingOrig.length > 0) {
          edits.push({
            start: curSection.openBrace + 1,
            end: curSection.openBrace + 1,
            replacement: '\n' + missingOrig.map((e) => e.rawEntry).join('\n'),
          });
        }
      }
    } else if (origSection) {
      const origManaged = origSection.entries.filter((oe) => hashes.has(oe.hash));
      if (origManaged.length > 0) {
        const diffMatch = /local\s+diff\s*=\s*\{/.exec(currentContent);
        if (diffMatch) {
          const diffOpen = currentContent.indexOf('{', diffMatch.index);
          const body = origManaged.map((e) => e.rawEntry).join('\n');
          edits.push({
            start: diffOpen + 1,
            end: diffOpen + 1,
            replacement: `\n\t["${sectionName}"] = {\n${body}\n\t},`,
          });
        }
      }
    }
  }

  edits.sort((a, b) => b.start - a.start || b.end - a.end);
  let merged = currentContent;
  for (const edit of edits) {
    merged = merged.slice(0, edit.start) + edit.replacement + merged.slice(edit.end);
  }

  // Remove empty sections that did not exist in the original backup (e.g. injected axisDiffs)
  let finalParsed = parseDiffSections(merged);
  const emptySectionEdits: { start: number; end: number }[] = [];
  for (const [secName, secSpan] of finalParsed.sections.entries()) {
    if (secSpan.entries.length === 0 && !origParsed.sections.has(secName)) {
      emptySectionEdits.push({
        start: secSpan.lineStart,
        end: secSpan.endWithNewline,
      });
    }
  }
  if (emptySectionEdits.length > 0) {
    emptySectionEdits.sort((a, b) => b.start - a.start);
    for (const del of emptySectionEdits) {
      merged = merged.slice(0, del.start) + merged.slice(del.end);
    }
    finalParsed = parseDiffSections(merged);
  }

  const hasRemainingEntries =
    finalParsed.hasOtherDiffEntries ||
    Array.from(finalParsed.sections.values()).some((s) => s.entries.length > 0);

  return { content: merged, hasRemainingEntries };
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

  private static readManagedHashes(
    dcsSavedGamesDir: string,
    manifest?: BackupManifest
  ): { keyDiffs: Set<string>; axisDiffs: Set<string> } {
    const keyDiffs = new Set<string>(SUPPLEMENTAL_CAMERA_KEYS.map((s) => s.hash));
    const axisDiffs = new Set<string>();

    if (manifest?.unbindHashes) {
      for (const h of manifest.unbindHashes.keyDiffs) keyDiffs.add(h);
      for (const h of manifest.unbindHashes.axisDiffs) axisDiffs.add(h);
    }

    const keysPath = this.getKeysJsonPath(dcsSavedGamesDir);
    if (fs.existsSync(keysPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(keysPath, 'utf8'));
        if (Array.isArray(parsed)) {
          for (const e of parsed as CameraKeyEntry[]) {
            if (e?.hash) keyDiffs.add(e.hash);
          }
        }
      } catch {
        // Ignore parse failures
      }
    }

    const mouseKeysPath = this.getMouseKeysJsonPath(dcsSavedGamesDir);
    if (fs.existsSync(mouseKeysPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(mouseKeysPath, 'utf8'));
        if (Array.isArray(parsed)) {
          for (const e of parsed as CameraKeyEntry[]) {
            if (!e?.hash) continue;
            if (e.section === 'axisDiffs') axisDiffs.add(e.hash);
            else keyDiffs.add(e.hash);
          }
        }
      } catch {
        // Ignore parse failures
      }
    }

    return { keyDiffs, axisDiffs };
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

    const unbindHashes = {
      keyDiffs: Array.from(
        new Set([
          ...entries.map((e) => e.hash),
          ...mouseEntries
            .filter((e) => (e.section ?? 'keyDiffs') === 'keyDiffs')
            .map((e) => e.hash),
        ])
      ),
      axisDiffs: Array.from(
        new Set(
          mouseEntries.filter((e) => e.section === 'axisDiffs').map((e) => e.hash)
        )
      ),
    };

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
      const existingManifest = JSON.parse(
        fs.readFileSync(manifestPath, 'utf8')
      ) as BackupManifest;
      const mergedHashes = this.readManagedHashes(dcsSavedGamesDir, existingManifest);
      const trackedRelPaths = new Set(existingManifest.files.map((f) => f.relPath));
      let nextBakIdx = existingManifest.files.length;
      let updatedCount = 0;

      for (const item of existingManifest.files) {
        const targetPath = path.join(dcsSavedGamesDir, item.relPath);
        const origRaw =
          item.existed && item.backupFile && fs.existsSync(path.join(backupDir, item.backupFile))
            ? fs.readFileSync(path.join(backupDir, item.backupFile), 'utf8')
            : '';
        // Preserve non-camera binds the user added/edited in DCS since initial unbind
        const baseContent = fs.existsSync(targetPath)
          ? restoreDiffLuaContent(
              fs.readFileSync(targetPath, 'utf8'),
              origRaw,
              mergedHashes
            ).content
          : origRaw;
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        const isMouse = item.relPath.toLowerCase().endsWith('mouse.diff.lua');
        if (isMouse && mouseEntries.length > 0) {
          fs.writeFileSync(targetPath, patchMouseDiffLua(baseContent, mouseEntries), 'utf8');
          updatedCount++;
        } else if (!isMouse) {
          fs.writeFileSync(targetPath, patchKeyboardDiffLua(baseContent, entries), 'utf8');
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

      existingManifest.unbindHashes = {
        keyDiffs: Array.from(new Set([...mergedHashes.keyDiffs, ...unbindHashes.keyDiffs])),
        axisDiffs: Array.from(new Set([...mergedHashes.axisDiffs, ...unbindHashes.axisDiffs])),
      };
      fs.writeFileSync(manifestPath, JSON.stringify(existingManifest, null, 2), 'utf8');
      return { modifiedCount: updatedCount };
    }

    fs.mkdirSync(inputRoot, { recursive: true });
    fs.mkdirSync(backupDir, { recursive: true });

    const manifest: BackupManifest = {
      createdAt: new Date().toISOString(),
      unbindHashes,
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
    const managedHashes = this.readManagedHashes(dcsSavedGamesDir, manifest);

    let restoredCount = 0;
    for (const item of manifest.files) {
      const targetPath = path.join(dcsSavedGamesDir, item.relPath);
      const bakPath =
        item.existed && item.backupFile ? path.join(backupDir, item.backupFile) : null;
      const origRaw = bakPath && fs.existsSync(bakPath) ? fs.readFileSync(bakPath, 'utf8') : '';

      if (item.existed) {
        if (!bakPath || !fs.existsSync(bakPath)) continue;
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        if (!fs.existsSync(targetPath)) {
          fs.copyFileSync(bakPath, targetPath);
        } else {
          const curRaw = fs.readFileSync(targetPath, 'utf8');
          const { content } = restoreDiffLuaContent(curRaw, origRaw, managedHashes);
          fs.writeFileSync(targetPath, content, 'utf8');
        }
        restoredCount++;
      } else {
        if (!fs.existsSync(targetPath)) continue;
        const curRaw = fs.readFileSync(targetPath, 'utf8');
        const { content, hasRemainingEntries } = restoreDiffLuaContent(
          curRaw,
          '',
          managedHashes
        );
        if (hasRemainingEntries) {
          fs.writeFileSync(targetPath, content, 'utf8');
        } else {
          fs.rmSync(targetPath, { force: true });
        }
        restoredCount++;
      }
    }

    fs.rmSync(backupDir, { recursive: true, force: true });
    return { restoredCount };
  }
}
