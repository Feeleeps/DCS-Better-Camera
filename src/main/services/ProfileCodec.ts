import zlib from 'zlib';
import { DEFAULT_POSE, inferInternalViewType } from '../../shared/defaults';
import {
  AircraftProfile,
  CameraMode,
  CameraPose,
  CameraPreset,
  EasingType,
  ExportedProfileDocument,
  ExternalAttachMode,
  InputBinding,
  InternalViewType,
  ModifierKey,
  MouseBindButton,
  ProfileExportOptions,
  ProfileImportPreview,
} from '../../shared/types';

export const SHARE_CODE_PREFIX = 'DCSBC1:';
const MAX_DECOMPRESSED_BYTES = 2 * 1024 * 1024;

const VALID_MODES = new Set<CameraMode>(['internal', 'external']);
const VALID_ATTACH = new Set<ExternalAttachMode>(['rigid', 'horizon', 'orbit', 'free']);
const VALID_EASING = new Set<EasingType>(['linear', 'easeInOut', 'smoothDamp']);
const VALID_MODIFIERS = new Set<ModifierKey>(['ctrl', 'alt', 'shift']);
const VALID_MOUSE = new Set<MouseBindButton>(['middle', 'right', 'x1', 'x2']);

function finiteOr(val: unknown, fallback: number): number {
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

function clamp(val: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, val));
}

function sanitizePose(raw: unknown): CameraPose {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Partial<CameraPose>;
  return {
    x: finiteOr(p.x, DEFAULT_POSE.x),
    y: finiteOr(p.y, DEFAULT_POSE.y),
    z: finiteOr(p.z, DEFAULT_POSE.z),
    yaw: finiteOr(p.yaw, DEFAULT_POSE.yaw),
    pitch: clamp(finiteOr(p.pitch, DEFAULT_POSE.pitch), -89, 89),
    roll: finiteOr(p.roll, DEFAULT_POSE.roll),
    fov: clamp(finiteOr(p.fov, DEFAULT_POSE.fov), 5, 175),
  };
}

function sanitizeBinding(raw: unknown): InputBinding | null {
  if (!raw || typeof raw !== 'object') return null;
  const b = raw as Record<string, unknown>;
  if (b.kind === 'keyboard') {
    if (typeof b.vkCode !== 'number' || !Number.isFinite(b.vkCode)) return null;
    const mods = Array.isArray(b.modifiers)
      ? b.modifiers.filter((m): m is ModifierKey => VALID_MODIFIERS.has(m as ModifierKey))
      : [];
    return {
      kind: 'keyboard',
      vkCode: b.vkCode,
      modifiers: mods,
      display: typeof b.display === 'string' && b.display.trim() ? b.display : `VK ${b.vkCode}`,
    };
  }
  if (b.kind === 'mouse') {
    if (!VALID_MOUSE.has(b.button as MouseBindButton)) return null;
    const mods = Array.isArray(b.modifiers)
      ? b.modifiers.filter((m): m is ModifierKey => VALID_MODIFIERS.has(m as ModifierKey))
      : [];
    return {
      kind: 'mouse',
      button: b.button as MouseBindButton,
      modifiers: mods,
      display: typeof b.display === 'string' && b.display.trim() ? b.display : String(b.button),
    };
  }
  if (b.kind === 'joystick') {
    if (
      typeof b.joyId !== 'number' ||
      typeof b.index !== 'number' ||
      (b.control !== 'button' && b.control !== 'pov')
    ) {
      return null;
    }
    return {
      kind: 'joystick',
      joyId: b.joyId,
      deviceName: typeof b.deviceName === 'string' ? b.deviceName : 'Controller',
      control: b.control,
      index: b.index,
      display:
        typeof b.display === 'string' && b.display.trim()
          ? b.display
          : `Joy ${b.joyId} ${b.control} ${b.index}`,
    };
  }
  return null;
}

export function sanitizePreset(
  raw: unknown,
  idx: number,
  includeBindings: boolean
): CameraPreset | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Partial<CameraPreset>;
  const mode: CameraMode = VALID_MODES.has(p.mode as CameraMode) ? (p.mode as CameraMode) : 'internal';
  const attachMode: ExternalAttachMode = VALID_ATTACH.has(p.attachMode as ExternalAttachMode)
    ? (p.attachMode as ExternalAttachMode)
    : 'rigid';
  const easing: EasingType = VALID_EASING.has(p.easing as EasingType)
    ? (p.easing as EasingType)
    : 'easeInOut';

  const name =
    typeof p.name === 'string' && p.name.trim()
      ? p.name.trim().slice(0, 80)
      : `View ${idx + 1}`;

  const internalViewType: InternalViewType | undefined =
    mode === 'internal'
      ? p.internalViewType === 'pilot' || p.internalViewType === 'instrument'
        ? p.internalViewType
        : inferInternalViewType(name)
      : undefined;

  return {
    id: typeof p.id === 'string' && p.id.trim() ? p.id : `imported-${Date.now()}-${idx}`,
    name,
    mode,
    ...(internalViewType ? { internalViewType } : {}),
    attachMode,
    pose: sanitizePose(p.pose),
    transitionDurationMs: clamp(Math.round(finiteOr(p.transitionDurationMs, 350)), 0, 10000),
    easing,
    releaseToHeadtracker: Boolean(p.releaseToHeadtracker),
    includeInCycle: p.includeInCycle !== false,
    binding: includeBindings ? sanitizeBinding(p.binding) : null,
    order: typeof p.order === 'number' && Number.isFinite(p.order) ? p.order : idx,
  };
}

export function buildExportDocument(
  profile: AircraftProfile,
  options?: ProfileExportOptions
): ExportedProfileDocument {
  const includeBindings = Boolean(options?.includeBindings);
  const author = options?.author?.trim() || undefined;
  const notes = options?.notes?.trim() || undefined;

  return {
    shareMeta: {
      version: 1,
      app: 'DCS Better Camera',
      exportedAt: new Date().toISOString(),
      ...(author ? { author } : {}),
      ...(notes ? { notes } : {}),
      bindingsIncluded: includeBindings,
    },
    aircraftId: profile.aircraftId,
    displayName: profile.displayName,
    presets: profile.presets.map((p) => ({
      ...p,
      pose: { ...p.pose },
      binding: includeBindings ? p.binding : null,
    })),
    updatedAt: profile.updatedAt,
  };
}

export function encodeProfileShareCode(doc: ExportedProfileDocument): string {
  const compactJson = JSON.stringify(doc);
  const deflated = zlib.deflateRawSync(Buffer.from(compactJson, 'utf8'), { level: 9 });
  const b64 = deflated
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `${SHARE_CODE_PREFIX}${b64}`;
}

export function decodeAndValidateProfile(rawInput: string): ExportedProfileDocument {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('Paste a DCS Better Camera share code or profile JSON first.');
  }

  let jsonText = trimmed;
  if (trimmed.startsWith(SHARE_CODE_PREFIX)) {
    const body = trimmed.slice(SHARE_CODE_PREFIX.length).replace(/\s+/g, '');
    if (!body) {
      throw new Error('Invalid share code: empty payload.');
    }
    const base64 = body.replace(/-/g, '+').replace(/_/g, '/');
    const pad = base64.length % 4 === 0 ? '' : '='.repeat(4 - (base64.length % 4));
    let inflated: Buffer;
    try {
      inflated = zlib.inflateRawSync(Buffer.from(base64 + pad, 'base64'), {
        maxOutputLength: MAX_DECOMPRESSED_BYTES,
      });
    } catch {
      throw new Error('Invalid or corrupted DCS Better Camera share code.');
    }
    jsonText = inflated.toString('utf8');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Invalid DCS Better Camera profile JSON.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid DCS Better Camera profile JSON.');
  }

  const obj = parsed as Partial<ExportedProfileDocument>;
  if (typeof obj.aircraftId !== 'string' || !obj.aircraftId.trim() || !Array.isArray(obj.presets)) {
    throw new Error('Invalid DCS Better Camera profile: missing aircraftId or presets.');
  }

  const sanitizedPresets = obj.presets
    .map((p, idx) => sanitizePreset(p, idx, true))
    .filter((p): p is CameraPreset => p !== null);

  if (sanitizedPresets.length === 0) {
    throw new Error('Profile contains no valid camera presets.');
  }

  const shareMeta =
    obj.shareMeta && typeof obj.shareMeta === 'object'
      ? {
          version: 1 as const,
          app: 'DCS Better Camera' as const,
          exportedAt:
            typeof obj.shareMeta.exportedAt === 'string'
              ? obj.shareMeta.exportedAt
              : new Date().toISOString(),
          author:
            typeof obj.shareMeta.author === 'string' && obj.shareMeta.author.trim()
              ? obj.shareMeta.author.trim()
              : undefined,
          notes:
            typeof obj.shareMeta.notes === 'string' && obj.shareMeta.notes.trim()
              ? obj.shareMeta.notes.trim()
              : undefined,
          bindingsIncluded: Boolean(obj.shareMeta.bindingsIncluded),
        }
      : undefined;

  return {
    shareMeta,
    aircraftId: obj.aircraftId.trim(),
    displayName:
      typeof obj.displayName === 'string' && obj.displayName.trim()
        ? obj.displayName.trim()
        : obj.aircraftId.trim().replace(/_/g, ' '),
    presets: sanitizedPresets,
    updatedAt:
      typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
  };
}

export function previewImportedProfile(rawInput: string): ProfileImportPreview {
  const doc = decodeAndValidateProfile(rawInput);
  const internalCount = doc.presets.filter((p) => p.mode === 'internal').length;
  const externalCount = doc.presets.filter((p) => p.mode === 'external').length;
  const bindingsCount = doc.presets.filter((p) => p.binding !== null).length;

  return {
    aircraftId: doc.aircraftId,
    displayName: doc.displayName,
    presetCount: doc.presets.length,
    internalCount,
    externalCount,
    bindingsCount,
    author: doc.shareMeta?.author,
    notes: doc.shareMeta?.notes,
    presetNames: doc.presets.map((p) => ({
      name: p.name,
      mode: p.mode,
      attachMode: p.attachMode,
    })),
    rawText: rawInput.trim(),
  };
}
