import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ACTION_METADATA,
  DEFAULT_CAMERA_EFFECTS,
  DEFAULT_KEYBINDS,
  getPresetInternalViewType,
  inferInternalViewType,
  isWalkaroundAircraft,
} from '../src/shared/defaults';
import {
  previewImportedProfile,
  SHARE_CODE_PREFIX,
} from '../src/main/services/ProfileCodec';
import { ProfileStore } from '../src/main/services/ProfileStore';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-cam-store-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('ProfileStore', () => {
  it('initializes default profile, persists presets, duplicates, and reorders', () => {
    const dir = makeTempDir();
    const store = new ProfileStore(dir);
    const profile = store.getOrCreateProfile('F-16C_50', 'F-16C Viper');
    expect(profile.presets.length).toBeGreaterThanOrEqual(8);

    const dup = store.duplicatePreset('F-16C_50', profile.presets[0].id);
    expect(dup.created).not.toBeNull();

    const internalIds = store
      .getOrCreateProfile('F-16C_50')
      .presets.filter((p) => p.mode === 'internal')
      .map((p) => p.id)
      .reverse();
    store.reorderPresets('F-16C_50', 'internal', internalIds);

    // Reload from disk
    const reloaded = new ProfileStore(dir);
    const reorderedInternal = reloaded
      .getOrCreateProfile('F-16C_50')
      .presets.filter((p) => p.mode === 'internal')
      .sort((a, b) => a.order - b.order)
      .map((p) => p.id);
    expect(reorderedInternal).toEqual(internalIds);
  });

  it('exports and imports aircraft profile JSON cleanly', () => {
    const dir = makeTempDir();
    const store = new ProfileStore(dir);
    const json = store.exportProfileJson('FA-18C_hornet');
    const parsed = JSON.parse(json);
    parsed.aircraftId = 'A-10C_2';
    parsed.displayName = 'A-10C II';

    const imported = store.importProfileJson(JSON.stringify(parsed));
    expect(imported.aircraftId).toBe('A-10C_2');
    expect(store.getProfiles()['A-10C_2'].presets.length).toBe(
      parsed.presets.length
    );
  });

  it('encodes share codes, strips bindings by default, and merges cleanly', () => {
    const dir = makeTempDir();
    const authorStore = new ProfileStore(dir);
    const hornet = authorStore.getOrCreateProfile('FA-18C_hornet');
    const first = hornet.presets[0];
    authorStore.upsertPreset('FA-18C_hornet', {
      ...first,
      pose: { ...first.pose, fov: 92 },
      binding: { kind: 'keyboard', vkCode: 0x61, modifiers: [], display: 'Num 1' },
    });
    authorStore.upsertPreset('FA-18C_hornet', {
      id: 'custom-wing-shot',
      name: 'Wingtip GoPro',
      mode: 'external',
      attachMode: 'rigid',
      pose: { x: 1.5, y: 0.4, z: -5.2, yaw: 15, pitch: -4, roll: 0, fov: 85 },
      transitionDurationMs: 400,
      easing: 'easeInOut',
      releaseToHeadtracker: false,
      includeInCycle: true,
      binding: { kind: 'keyboard', vkCode: 0x62, modifiers: [], display: 'Num 2' },
      order: 99,
    });

    const code = authorStore.exportProfileCode('FA-18C_hornet', {
      author: 'Maverick',
      notes: 'Carrier deck setup',
    });
    expect(code.startsWith(SHARE_CODE_PREFIX)).toBe(true);

    const preview = previewImportedProfile(code);
    expect(preview.bindingsCount).toBe(0);
    expect(preview.author).toBe('Maverick');
    expect(preview.notes).toBe('Carrier deck setup');

    const recipientDir = makeTempDir();
    const recipientStore = new ProfileStore(recipientDir);
    const recFirst = recipientStore.getOrCreateProfile('FA-18C_hornet').presets[0];
    recipientStore.upsertPreset('FA-18C_hornet', {
      ...recFirst,
      binding: { kind: 'keyboard', vkCode: 0x69, modifiers: [], display: 'Num 9' },
    });

    const res = recipientStore.importProfile(code, {
      targetAircraftId: 'FA-18C_hornet',
      strategy: 'merge',
      includeBindings: false,
    });
    expect(res.updatedCount).toBeGreaterThanOrEqual(1);
    expect(res.importedCount).toBe(1);

    const merged = recipientStore.getOrCreateProfile('FA-18C_hornet');
    const updatedFirst = merged.presets.find((p) => p.id === recFirst.id)!;
    expect(updatedFirst.pose.fov).toBe(92);
    expect(updatedFirst.binding?.display).toBe('Num 9');

    const wingtip = merged.presets.find((p) => p.name === 'Wingtip GoPro')!;
    expect(wingtip.binding).toBeNull();
  });

  it('rejects malformed share codes', () => {
    expect(() => previewImportedProfile('DCSBC1:not-valid-deflate!')).toThrow();
    expect(() => previewImportedProfile('{"aircraftId":"F-16C","presets":[]}')).toThrow();
  });

  it('defaults to tray startup after onboarding and compact UI', () => {
    const dir = makeTempDir();
    const store = new ProfileStore(dir);
    const settings = store.getSettings();
    expect(settings.startupMode).toBe('tray');
    expect(settings.onboardingCompleted).toBe(false);
    expect(settings.compactMode).toBe(true);
    expect(settings.effects).toEqual(DEFAULT_CAMERA_EFFECTS);

    const updated = store.updateSettings({
      effects: { ...settings.effects, engineVibration: 0.9, weaponRecoil: 0 },
    });
    expect(updated.effects.engineVibration).toBe(0.9);
    expect(updated.effects.weaponRecoil).toBe(0);
    expect(updated.effects.carrierOpsImpulse).toBe(DEFAULT_CAMERA_EFFECTS.carrierOpsImpulse);
  });

  it('infers and preserves internal view types for pilot vs hard-mounted instrument views', () => {
    expect(inferInternalViewType('Pilot Default')).toBe('pilot');
    expect(inferInternalViewType('HUD Close-Up')).toBe('pilot');
    expect(inferInternalViewType('Left Console')).toBe('instrument');
    expect(inferInternalViewType('Overhead Panel')).toBe('instrument');
    expect(inferInternalViewType('Center Pedestal CDU')).toBe('instrument');

    expect(
      getPresetInternalViewType({ name: 'Left Console', internalViewType: 'pilot' })
    ).toBe('pilot');
    expect(
      getPresetInternalViewType({ name: 'Right Console', internalViewType: undefined })
    ).toBe('instrument');
  });

  it('identifies C-130J aircraft for walkaround seat auto-pause and enables it by default', () => {
    const dir = makeTempDir();
    const store = new ProfileStore(dir);
    expect(store.getSettings().autoPauseWalkaroundSeats).toBe(true);
    expect(isWalkaroundAircraft('C-130J-30')).toBe(true);
    expect(isWalkaroundAircraft('C130J')).toBe(true);
    expect(isWalkaroundAircraft('FA-18C_hornet')).toBe(false);
  });

  it('registers dropStaticCam action and preserves free world-space presets', () => {
    expect(DEFAULT_KEYBINDS.dropStaticCam).toBeNull();
    const meta = ACTION_METADATA.find((m) => m.action === 'dropStaticCam');
    expect(meta?.category).toBe('system');
    expect(meta?.label).toBe('Drop Static World Cam');

    const dir = makeTempDir();
    const store = new ProfileStore(dir);
    store.upsertPreset('FA-18C_hornet', {
      id: 'static-world-1',
      name: 'Static World 1',
      mode: 'external',
      attachMode: 'free',
      pose: { x: -45120.5, y: 1420.2, z: 31800.9, yaw: 45, pitch: -8, roll: 0, fov: 65 },
      transitionDurationMs: 0,
      easing: 'easeInOut',
      releaseToHeadtracker: false,
      includeInCycle: true,
      binding: null,
      order: 9,
    });
    const saved = new ProfileStore(dir)
      .getOrCreateProfile('FA-18C_hornet')
      .presets.find((p) => p.id === 'static-world-1');
    expect(saved?.attachMode).toBe('free');
    expect(saved?.pose.x).toBe(-45120.5);
    expect(saved?.pose.z).toBe(31800.9);
  });
});
