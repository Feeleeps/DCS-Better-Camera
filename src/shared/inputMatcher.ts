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

export function getPresetBindings(
  preset: Pick<CameraPreset, 'binding' | 'extraBindings'>
): InputBinding[] {
  const out: InputBinding[] = [];
  if (preset.binding) out.push(preset.binding);
  if (preset.extraBindings?.length) out.push(...preset.extraBindings);
  return out;
}

export function setPresetBindingAt(
  preset: CameraPreset,
  slotIndex: number,
  binding: InputBinding | null
): Pick<CameraPreset, 'binding' | 'extraBindings'> {
  const list = [...getPresetBindings(preset)];
  if (binding) {
    if (slotIndex < list.length) {
      list[slotIndex] = binding;
    } else {
      list.push(binding);
    }
    const deduped: InputBinding[] = [];
    const seen = new Set<string>();
    for (const item of list) {
      const sig = bindingSignature(item);
      if (sig && !seen.has(sig)) {
        seen.add(sig);
        deduped.push(item);
      }
    }
    return {
      binding: deduped[0] ?? null,
      extraBindings: deduped.length > 1 ? deduped.slice(1) : [],
    };
  }
  if (slotIndex >= 0 && slotIndex < list.length) {
    list.splice(slotIndex, 1);
  }
  return {
    binding: list[0] ?? null,
    extraBindings: list.length > 1 ? list.slice(1) : [],
  };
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

  for (const [action, bindings] of Object.entries(keybinds) as [
    ManipulationAction,
    InputBinding[],
  ][]) {
    for (const binding of bindings ?? []) {
      const sig = bindingSignature(binding);
      if (!sig) continue;
      const entry = buckets.get(sig) ?? { display: binding.display, targets: [] };
      if (!entry.targets.some((t) => t.kind === 'action' && t.id === action)) {
        entry.targets.push({
          id: action,
          label: metaLookup.get(action) ?? action,
          kind: 'action',
        });
      }
      buckets.set(sig, entry);
    }
  }

  for (const preset of presets) {
    for (const binding of getPresetBindings(preset)) {
      const sig = bindingSignature(binding);
      if (!sig) continue;
      const entry = buckets.get(sig) ?? {
        display: binding.display,
        targets: [],
      };
      if (!entry.targets.some((t) => t.kind === 'preset' && t.id === preset.id)) {
        entry.targets.push({
          id: preset.id,
          label: `Preset: ${preset.name}`,
          kind: 'preset',
        });
      }
      buckets.set(sig, entry);
    }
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
