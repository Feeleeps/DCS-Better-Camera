import {
  BindingConflict,
  CameraPreset,
  InputBinding,
  KeybindMap,
  ManipulationAction,
  ModifierKey,
} from './types';
import { ACTION_METADATA } from './defaults';

export function sortModifiers(mods: ModifierKey[]): ModifierKey[] {
  const order: Record<ModifierKey, number> = { ctrl: 0, alt: 1, shift: 2 };
  return [...new Set(mods)].sort((a, b) => order[a] - order[b]);
}

export function modifiersEqual(a: ModifierKey[], b: ModifierKey[]): boolean {
  const sa = sortModifiers(a);
  const sb = sortModifiers(b);
  if (sa.length !== sb.length) return false;
  return sa.every((m, idx) => m === sb[idx]);
}

export function formatModifiersPrefix(mods: ModifierKey[]): string {
  const sorted = sortModifiers(mods);
  const labels: Record<ModifierKey, string> = {
    ctrl: 'Ctrl',
    alt: 'Alt',
    shift: 'Shift',
  };
  return sorted.map((m) => labels[m]).join('+');
}

export function formatBindingDisplay(binding: InputBinding): string {
  if (binding.kind === 'keyboard' || binding.kind === 'mouse') {
    const prefix = formatModifiersPrefix(binding.modifiers);
    return prefix ? `${prefix}+${binding.display.split('+').pop()}` : binding.display;
  }
  return binding.display;
}

export function bindingSignature(binding: InputBinding | null): string | null {
  if (!binding) return null;
  if (binding.kind === 'keyboard') {
    const mods = sortModifiers(binding.modifiers).join(',');
    return `kb:${binding.vkCode}:${mods}`;
  }
  if (binding.kind === 'mouse') {
    const mods = sortModifiers(binding.modifiers).join(',');
    return `mouse:${binding.button}:${mods}`;
  }
  return `joy:${binding.joyId}:${binding.control}:${binding.index}`;
}

export function bindingsEqual(
  a: InputBinding | null,
  b: InputBinding | null
): boolean {
  if (!a || !b) return false;
  return bindingSignature(a) === bindingSignature(b);
}

export function findBindingConflicts(
  keybinds: KeybindMap,
  presets: CameraPreset[]
): BindingConflict[] {
  const buckets = new Map<
    string,
    { display: string; targets: { id: string; label: string; kind: 'action' | 'preset' }[] }
  >();

  const metaLookup = new Map<ManipulationAction, string>(
    ACTION_METADATA.map((m) => [m.action, m.label])
  );

  for (const [action, binding] of Object.entries(keybinds) as [
    ManipulationAction,
    InputBinding | null,
  ][]) {
    const sig = bindingSignature(binding);
    if (!sig || !binding) continue;
    const entry = buckets.get(sig) ?? { display: binding.display, targets: [] };
    entry.targets.push({
      id: action,
      label: metaLookup.get(action) ?? action,
      kind: 'action',
    });
    buckets.set(sig, entry);
  }

  for (const preset of presets) {
    const sig = bindingSignature(preset.binding);
    if (!sig || !preset.binding) continue;
    const entry = buckets.get(sig) ?? {
      display: preset.binding.display,
      targets: [],
    };
    entry.targets.push({
      id: preset.id,
      label: `Preset: ${preset.name}`,
      kind: 'preset',
    });
    buckets.set(sig, entry);
  }

  const conflicts: BindingConflict[] = [];
  for (const entry of buckets.values()) {
    if (entry.targets.length > 1) {
      // Multiple presets sharing a binding intentionally cycle through those views in order
      const hasAction = entry.targets.some((t) => t.kind === 'action');
      if (hasAction) {
        conflicts.push({
          bindingDisplay: entry.display,
          targets: entry.targets,
        });
      }
    }
  }
  return conflicts;
}
