import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { DcsKeyUnbinder } from '../src/main/services/DcsKeyUnbinder';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-cam-keys-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('DcsKeyUnbinder', () => {
  it('backs up existing Keyboard.diff.lua files, unbinds camera keys, and restores cleanly', () => {
    const dir = makeTempDir();
    const modDir = path.join(dir, 'Scripts', 'DCSBetterCamera');
    fs.mkdirSync(modDir, { recursive: true });
    fs.writeFileSync(
      path.join(modDir, 'camera_view_keys.json'),
      JSON.stringify([
        {
          hash: 'dnilp19u20cdnilvdnilvpnilvunil',
          name: 'View Left slow',
          key: 'Num4',
          reformers: [],
        },
      ]),
      'utf8'
    );

    const f16KbDir = path.join(dir, 'Config', 'Input', 'F-16C_50', 'keyboard');
    fs.mkdirSync(f16KbDir, { recursive: true });
    const f16KbPath = path.join(f16KbDir, 'Keyboard.diff.lua');
    const originalF16 = `local diff = {\n\t["keyDiffs"] = {\n\t\t["d123pnilunilcdnilvdnilvpnilvunil"] = {\n\t\t\t["name"] = "Existing User Bind",\n\t\t},\n\t\t["d405pnilu406cdnilvdnilvpnilvunil"] = {\n\t\t\t["added"] = {\n\t\t\t\t[1] = {\n\t\t\t\t\t["key"] = "Num9",\n\t\t\t\t},\n\t\t\t},\n\t\t\t["name"] = "Custom Snap View  9",\n\t\t\t["removed"] = {\n\t\t\t\t[1] = {\n\t\t\t\t\t["key"] = "Num9",\n\t\t\t\t\t["reformers"] = {\n\t\t\t\t\t\t[1] = "LWin",\n\t\t\t\t\t},\n\t\t\t\t},\n\t\t\t},\n\t\t},\n\t},\n}\nreturn diff\n`;
    fs.writeFileSync(f16KbPath, originalF16, 'utf8');

    const { modifiedCount } = DcsKeyUnbinder.unbind(dir);
    expect(modifiedCount).toBe(2); // Default + F-16C_50
    expect(DcsKeyUnbinder.getStatus(dir).unbound).toBe(true);

    const patchedF16 = fs.readFileSync(f16KbPath, 'utf8');
    expect(patchedF16).toContain('Existing User Bind');
    expect(patchedF16).toContain('dnilp19u20cdnilvdnilvpnilvunil');
    expect(patchedF16).not.toContain('["added"]');
    expect(
      fs.existsSync(path.join(dir, 'Config', 'Input', 'Default', 'keyboard', 'Keyboard.diff.lua'))
    ).toBe(true);

    // Restore reverts F-16C_50 byte-for-byte and removes newly created Default diff
    const { restoredCount } = DcsKeyUnbinder.restore(dir);
    expect(restoredCount).toBe(2);
    expect(fs.readFileSync(f16KbPath, 'utf8')).toBe(originalF16);
    expect(
      fs.existsSync(path.join(dir, 'Config', 'Input', 'Default', 'keyboard', 'Keyboard.diff.lua'))
    ).toBe(false);
    expect(DcsKeyUnbinder.getStatus(dir).unbound).toBe(false);
  });

  it('unbinds and restores Mouse.diff.lua camera transpose and mouse view axes', () => {
    const dir = makeTempDir();
    const modDir = path.join(dir, 'Scripts', 'DCSBetterCamera');
    fs.mkdirSync(modDir, { recursive: true });
    fs.writeFileSync(
      path.join(modDir, 'camera_view_keys.json'),
      JSON.stringify([
        { hash: 'dnilp19u20cdnilvdnilvpnilvunil', name: 'View Left slow', key: 'Num4', reformers: [] },
      ]),
      'utf8'
    );
    fs.writeFileSync(
      path.join(modDir, 'camera_mouse_keys.json'),
      JSON.stringify([
        { section: 'keyDiffs', hash: 'd1590pnilu1591cdnilvdnilvpnilvunil', name: 'Camera transpose mode (press and hold)', key: 'MOUSE_BTN3', reformers: [] },
        { section: 'axisDiffs', hash: 'a2007cdnil', name: 'Camera Horizontal View', key: 'MOUSE_X', reformers: [] },
      ]),
      'utf8'
    );

    const f16MouseDir = path.join(dir, 'Config', 'Input', 'F-16C_50', 'mouse');
    fs.mkdirSync(f16MouseDir, { recursive: true });
    const mouseDiffPath = path.join(f16MouseDir, 'Mouse.diff.lua');
    const origMouse = `local diff = {\n\t["keyDiffs"] = {\n\t\t["d363pnilunilcdnilvdnilvpnilvunil"] = {\n\t\t\t["name"] = "Force cursor to show, toggle",\n\t\t},\n\t},\n}\nreturn diff\n`;
    fs.writeFileSync(mouseDiffPath, origMouse, 'utf8');

    const { modifiedCount } = DcsKeyUnbinder.unbind(dir);
    expect(modifiedCount).toBe(4); // Default + F-16C_50 keyboard & mouse

    const patchedMouse = fs.readFileSync(mouseDiffPath, 'utf8');
    expect(patchedMouse).toContain('MOUSE_BTN3');
    expect(patchedMouse).toContain('["axisDiffs"]');
    expect(patchedMouse).toContain('a2007cdnil');
    expect(patchedMouse).toContain('Force cursor to show, toggle');

    const { restoredCount } = DcsKeyUnbinder.restore(dir);
    expect(restoredCount).toBe(4);
    expect(fs.readFileSync(mouseDiffPath, 'utf8')).toBe(origMouse);
  });

  it('preserves non-camera keybinds added in DCS after unbinding when restoring or re-applying', () => {
    const dir = makeTempDir();
    const modDir = path.join(dir, 'Scripts', 'DCSBetterCamera');
    fs.mkdirSync(modDir, { recursive: true });
    fs.writeFileSync(
      path.join(modDir, 'camera_view_keys.json'),
      JSON.stringify([
        { hash: 'dnilp19u20cdnilvdnilvpnilvunil', name: 'View Left slow', key: 'Num4', reformers: [] },
      ]),
      'utf8'
    );

    const f18KbDir = path.join(dir, 'Config', 'Input', 'FA-18C_hornet', 'keyboard');
    fs.mkdirSync(f18KbDir, { recursive: true });
    const f18KbPath = path.join(f18KbDir, 'Keyboard.diff.lua');
    const origF18 = `local diff = {\n\t["keyDiffs"] = {\n\t\t["d405pnilu406cdnilvdnilvpnilvunil"] = {\n\t\t\t["added"] = {\n\t\t\t\t[1] = {\n\t\t\t\t\t["key"] = "F15",\n\t\t\t\t},\n\t\t\t},\n\t\t\t["name"] = "Custom Snap View  9",\n\t\t},\n\t},\n}\nreturn diff\n`;
    fs.writeFileSync(f18KbPath, origF18, 'utf8');

    DcsKeyUnbinder.unbind(dir);

    // User later adds a Master Arm keybind in FA-18C and a Weapon Release bind in Default (which didn't exist before unbind)
    const addMasterArm = (raw: string) =>
      raw.replace(
        '\t["keyDiffs"] = {',
        '\t["keyDiffs"] = {\n\t\t["d84pnilunilcdnilvdnilvpnilvunil"] = {\n\t\t\t["added"] = {\n\t\t\t\t[1] = {\n\t\t\t\t\t["key"] = "M",\n\t\t\t\t},\n\t\t\t},\n\t\t\t["name"] = "Master Arm Switch",\n\t\t},'
      );
    const addWeaponRelease = (raw: string) =>
      raw.replace(
        '\t["keyDiffs"] = {',
        '\t["keyDiffs"] = {\n\t\t["d350pnilu351cdnilvdnilvpnilvunil"] = {\n\t\t\t["added"] = {\n\t\t\t\t[1] = {\n\t\t\t\t\t["key"] = "Space",\n\t\t\t\t},\n\t\t\t},\n\t\t\t["name"] = "Weapon Release",\n\t\t},'
      );

    const defaultKbPath = path.join(dir, 'Config', 'Input', 'Default', 'keyboard', 'Keyboard.diff.lua');
    fs.writeFileSync(f18KbPath, addMasterArm(fs.readFileSync(f18KbPath, 'utf8')), 'utf8');
    fs.writeFileSync(defaultKbPath, addWeaponRelease(fs.readFileSync(defaultKbPath, 'utf8')), 'utf8');

    // Re-applying unbinds must NOT wipe out newly added non-camera binds
    DcsKeyUnbinder.unbind(dir);
    expect(fs.readFileSync(f18KbPath, 'utf8')).toContain('Master Arm Switch');
    expect(fs.readFileSync(defaultKbPath, 'utf8')).toContain('Weapon Release');

    // Restoring removes injected camera unbinds & restores original Custom Snap View 9, while keeping Master Arm & Weapon Release
    DcsKeyUnbinder.restore(dir);
    const restoredF18 = fs.readFileSync(f18KbPath, 'utf8');
    expect(restoredF18).toContain('Master Arm Switch');
    expect(restoredF18).toContain('["key"] = "F15"');
    expect(restoredF18).not.toContain('dnilp19u20cdnilvdnilvpnilvunil');
    expect(restoredF18).not.toContain('d396pnilu406cdnilvdnilvpnilvunil');

    // Default file had Weapon Release added post-unbind, so it stays with ONLY Weapon Release
    expect(fs.existsSync(defaultKbPath)).toBe(true);
    const restoredDefault = fs.readFileSync(defaultKbPath, 'utf8');
    expect(restoredDefault).toContain('Weapon Release');
    expect(restoredDefault).not.toContain('dnilp19u20cdnilvdnilvpnilvunil');
  });
});
