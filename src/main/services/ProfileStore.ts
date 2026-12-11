import fs from 'fs';
import path from 'path';
import {
  createStarterPresets,
  DEFAULT_CAMERA_EFFECTS,
  DEFAULT_KEYBINDS,
  DEFAULT_SETTINGS,
} from '../../shared/defaults';
import {
  AircraftProfile,
  AppSettings,
  CameraMode,
  CameraPreset,
  KeybindMap,
  ManipulationAction,
  InputBinding,
  ProfileExportOptions,
  ProfileImportOptions,
  ProfileImportResult,
} from '../../shared/types';
import {
  buildExportDocument,
  decodeAndValidateProfile,
  encodeProfileShareCode,
} from './ProfileCodec';

function atomicWriteJson(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function safeReadJson<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export class ProfileStore {
  private profilesPath: string;
  private keybindsPath: string;
  private settingsPath: string;

  private profiles: Record<string, AircraftProfile>;
  private keybinds: KeybindMap;
  private settings: AppSettings;

  constructor(dataDir: string) {
    this.profilesPath = path.join(dataDir, 'profiles.json');
    this.keybindsPath = path.join(dataDir, 'keybinds.json');
    this.settingsPath = path.join(dataDir, 'settings.json');

    this.profiles = safeReadJson<Record<string, AircraftProfile>>(
      this.profilesPath,
      {}
    );
    const savedBinds = safeReadJson<Partial<KeybindMap>>(this.keybindsPath, {});
    this.keybinds = { ...DEFAULT_KEYBINDS, ...savedBinds };

    const savedSettings = safeReadJson<Partial<AppSettings>>(
      this.settingsPath,
      {}
    );
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...savedSettings,
      effects: {
        ...DEFAULT_CAMERA_EFFECTS,
        ...(savedSettings.effects ?? {}),
      },
    };

    if (Object.keys(this.profiles).length === 0) {
      this.getOrCreateProfile('FA-18C_hornet', 'F/A-18C Hornet');
    }
  }

  getProfiles(): Record<string, AircraftProfile> {
    return this.profiles;
  }

  getOrCreateProfile(
    aircraftId: string,
    displayName?: string
  ): AircraftProfile {
    const cleanId = aircraftId.trim() || 'FA-18C_hornet';
    if (!this.profiles[cleanId]) {
      this.profiles[cleanId] = {
        aircraftId: cleanId,
        displayName: displayName || cleanId.replace(/_/g, ' '),
        presets: createStarterPresets(),
        updatedAt: new Date().toISOString(),
      };
      this.saveProfiles();
    }
    return this.profiles[cleanId];
  }

  upsertPreset(aircraftId: string, preset: CameraPreset): AircraftProfile {
    const profile = this.getOrCreateProfile(aircraftId);
    const idx = profile.presets.findIndex((p) => p.id === preset.id);
    if (idx >= 0) {
      profile.presets[idx] = preset;
    } else {
      const sameModeCount = profile.presets.filter(
        (p) => p.mode === preset.mode
      ).length;
      profile.presets.push({ ...preset, order: sameModeCount });
    }
    profile.updatedAt = new Date().toISOString();
    this.saveProfiles();
    return profile;
  }

  deletePreset(aircraftId: string, presetId: string): AircraftProfile {
    const profile = this.getOrCreateProfile(aircraftId);
    profile.presets = profile.presets.filter((p) => p.id !== presetId);
    profile.updatedAt = new Date().toISOString();
    this.saveProfiles();
    return profile;
  }

  duplicatePreset(aircraftId: string, presetId: string): {
    profile: AircraftProfile;
    created: CameraPreset | null;
  } {
    const profile = this.getOrCreateProfile(aircraftId);
    const src = profile.presets.find((p) => p.id === presetId);
    if (!src) return { profile, created: null };
    const copy: CameraPreset = {
      ...src,
      id: `preset-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `${src.name} Copy`,
      pose: { ...src.pose },
      binding: null,
      order: profile.presets.filter((p) => p.mode === src.mode).length,
    };
    profile.presets.push(copy);
    profile.updatedAt = new Date().toISOString();
    this.saveProfiles();
    return { profile, created: copy };
  }

  reorderPresets(
    aircraftId: string,
    mode: CameraMode,
    orderedIds: string[]
  ): AircraftProfile {
    const profile = this.getOrCreateProfile(aircraftId);
    const orderMap = new Map(orderedIds.map((id, idx) => [id, idx]));
    for (const preset of profile.presets) {
      if (preset.mode === mode && orderMap.has(preset.id)) {
        preset.order = orderMap.get(preset.id)!;
      }
    }
    profile.presets.sort((a, b) => a.order - b.order);
    profile.updatedAt = new Date().toISOString();
    this.saveProfiles();
    return profile;
  }

  importStarterPresets(aircraftId: string): AircraftProfile {
    const profile = this.getOrCreateProfile(aircraftId);
    const starters = createStarterPresets().map((s) => ({
      ...s,
      id: `starter-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    }));
    const existingNames = new Set(profile.presets.map((p) => p.name));
    for (const s of starters) {
      if (!existingNames.has(s.name)) {
        profile.presets.push(s);
      }
    }
    profile.updatedAt = new Date().toISOString();
    this.saveProfiles();
    return profile;
  }

  exportProfileJson(aircraftId: string, options?: ProfileExportOptions): string {
    const profile = this.getOrCreateProfile(aircraftId);
    return JSON.stringify(buildExportDocument(profile, options), null, 2);
  }

  exportProfileCode(aircraftId: string, options?: ProfileExportOptions): string {
    const profile = this.getOrCreateProfile(aircraftId);
    return encodeProfileShareCode(buildExportDocument(profile, options));
  }

  importProfile(
    rawInput: string,
    options?: ProfileImportOptions
  ): ProfileImportResult {
    const doc = decodeAndValidateProfile(rawInput);
    const targetId = options?.targetAircraftId?.trim() || doc.aircraftId;
    const strategy = options?.strategy ?? 'merge';
    const includeBindings = Boolean(options?.includeBindings);

    const isNewProfile = !this.profiles[targetId];
    const target: AircraftProfile = isNewProfile
      ? {
          aircraftId: targetId,
          displayName:
            targetId === doc.aircraftId
              ? doc.displayName
              : targetId.replace(/_/g, ' '),
          presets: [],
          updatedAt: new Date().toISOString(),
        }
      : this.profiles[targetId];

    const incoming = doc.presets.map((p, idx) => ({
      ...p,
      pose: { ...p.pose },
      binding: includeBindings ? p.binding : null,
      order: typeof p.order === 'number' ? p.order : idx,
    }));

    let importedCount = 0;
    let updatedCount = 0;

    if (strategy === 'replace' || isNewProfile) {
      const counters: Record<CameraMode, number> = { internal: 0, external: 0 };
      const sorted = [...incoming].sort((a, b) => a.order - b.order);
      target.presets = sorted.map((p, idx) => ({
        ...p,
        id: `preset-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        order: counters[p.mode]++,
      }));
      importedCount = target.presets.length;
    } else {
      for (const inc of incoming) {
        const keyName = inc.name.trim().toLowerCase();
        const match = target.presets.find(
          (e) => e.mode === inc.mode && e.name.trim().toLowerCase() === keyName
        );
        if (match) {
          match.attachMode = inc.attachMode;
          match.pose = { ...inc.pose };
          match.transitionDurationMs = inc.transitionDurationMs;
          match.easing = inc.easing;
          match.releaseToHeadtracker = inc.releaseToHeadtracker;
          match.includeInCycle = inc.includeInCycle;
          if (includeBindings && inc.binding) {
            match.binding = inc.binding;
          }
          updatedCount++;
        } else {
          const sameModeCount = target.presets.filter(
            (e) => e.mode === inc.mode
          ).length;
          target.presets.push({
            ...inc,
            id: `preset-${Date.now()}-${importedCount}-${Math.random().toString(36).slice(2, 6)}`,
            order: sameModeCount,
          });
          importedCount++;
        }
      }
    }

    target.updatedAt = new Date().toISOString();
    this.profiles[targetId] = target;
    this.saveProfiles();

    return {
      aircraftId: target.aircraftId,
      displayName: target.displayName,
      importedCount,
      updatedCount,
      totalCount: target.presets.length,
      strategy,
    };
  }

  importProfileJson(jsonString: string): AircraftProfile {
    const res = this.importProfile(jsonString, {
      strategy: 'replace',
      includeBindings: true,
    });
    return this.profiles[res.aircraftId];
  }

  getKeybinds(): KeybindMap {
    return { ...this.keybinds };
  }

  setKeybind(
    action: ManipulationAction,
    binding: InputBinding | null
  ): KeybindMap {
    this.keybinds[action] = binding;
    atomicWriteJson(this.keybindsPath, this.keybinds);
    return this.getKeybinds();
  }

  resetDefaultKeybinds(): KeybindMap {
    this.keybinds = { ...DEFAULT_KEYBINDS };
    atomicWriteJson(this.keybindsPath, this.keybinds);
    return this.getKeybinds();
  }

  getSettings(): AppSettings {
    return {
      ...this.settings,
      effects: { ...this.settings.effects },
    };
  }

  updateSettings(partial: Partial<AppSettings>): AppSettings {
    this.settings = {
      ...this.settings,
      ...partial,
      effects: {
        ...this.settings.effects,
        ...(partial.effects ?? {}),
      },
    };
    atomicWriteJson(this.settingsPath, this.settings);
    return this.getSettings();
  }

  private saveProfiles(): void {
    atomicWriteJson(this.profilesPath, this.profiles);
  }
}
