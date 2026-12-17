import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  RotateCcw,
  Search,
} from 'lucide-react';
import { ACTION_METADATA, ActionMeta } from '../../shared/defaults';
import {
  findBindingConflicts,
  getPresetBindings,
  setPresetBindingAt,
} from '../../shared/inputMatcher';
import { useAppStore } from '../store/useAppStore';
import { KeybindCaptureButton } from '../components/KeybindCaptureButton';
import { DcsClashBanner } from '../components/DcsClashBanner';

type KeybindsSubTab = 'controls' | 'views';

const CATEGORY_TITLES: Record<ActionMeta['category'], string> = {
  translation: 'Camera movement',
  orientation: 'Look and zoom',
  modifiers: 'Mouse, zoom and speed modifiers',
  system: 'View switching and window',
};

export const KeybindsPage: React.FC = () => {
  const {
    profiles,
    activeAircraftId,
    keybinds,
    inputStatus,
    dcsClashes,
    setKeybind,
    resetDefaultKeybinds,
    upsertPreset,
  } = useAppStore();

  const [subTab, setSubTab] = useState<KeybindsSubTab>('controls');
  const [search, setSearch] = useState('');
  const [openCategories, setOpenCategories] = useState<Record<string, boolean>>({
    translation: true,
    orientation: true,
    modifiers: true,
    system: true,
  });

  const presets = useMemo(
    () => profiles[activeAircraftId]?.presets ?? [],
    [profiles, activeAircraftId]
  );

  const conflicts = useMemo(
    () => findBindingConflicts(keybinds, presets),
    [keybinds, presets]
  );

  const conflictMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of conflicts) {
      for (const t of c.targets) {
        const others = c.targets
          .filter((o) => o.id !== t.id)
          .map((o) => o.label)
          .join(', ');
        map.set(t.id, others);
      }
    }
    return map;
  }, [conflicts]);

  const dcsClashMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of dcsClashes) {
      map.set(c.targetId, c.dcsActions.join(', '));
    }
    return map;
  }, [dcsClashes]);

  const categories: ActionMeta['category'][] = [
    'translation',
    'orientation',
    'modifiers',
    'system',
  ];

  const normalizedSearch = search.trim().toLowerCase();

  const filteredPresets = useMemo(() => {
    if (!normalizedSearch) return presets;
    return presets.filter(
      (p) =>
        p.name.toLowerCase().includes(normalizedSearch) ||
        getPresetBindings(p).some((b) => b.display.toLowerCase().includes(normalizedSearch))
    );
  }, [presets, normalizedSearch]);

  return (
    <div className="flex-1 overflow-y-auto p-6 bg-[#141415]">
      <div className="max-w-3xl mx-auto space-y-4">
        {/* Submenu Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 bg-[#19191B] border border-[#EDEDED]/[0.08] rounded-lg p-1">
              {(
                [
                  { id: 'controls', label: 'Camera controls' },
                  { id: 'views', label: 'View hotkeys' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  onClick={() => setSubTab(t.id)}
                  className={`px-3 py-1.5 rounded-[6px] text-xs font-medium transition-colors duration-150 cursor-pointer ${
                    subTab === t.id
                      ? 'bg-[#232325] text-[#EDEDED]'
                      : 'text-[#85858B] hover:text-[#EDEDED]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-[#85858B] absolute left-3 top-1/2 -translate-y-1/2"
                strokeWidth={1.5}
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search keybinds"
                className="bg-[#19191B] border border-[#EDEDED]/[0.08] rounded-lg pl-8 pr-3 py-1.5 text-xs text-[#EDEDED] placeholder-[#85858B] focus:outline-none focus:border-[#EDEDED]/[0.24] w-44"
              />
            </div>
          </div>

          {subTab === 'controls' && (
            <button
              onClick={resetDefaultKeybinds}
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#19191B] hover:bg-[#232325] border border-[#EDEDED]/[0.08] text-xs font-medium text-[#A1A1A6] hover:text-[#EDEDED] transition-colors duration-150 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" strokeWidth={1.5} />
              Reset defaults
            </button>
          )}
        </div>

        <DcsClashBanner clashes={dcsClashes} />

        {!inputStatus.hooksActive && inputStatus.error && (
          <div className="bg-[#E5484D]/10 border border-[#E5484D]/30 rounded-xl p-3 flex items-center gap-2 text-xs text-[#FCA5A5]">
            <AlertTriangle className="w-4 h-4 text-[#E5484D] shrink-0" strokeWidth={1.5} />
            <span>
              Global keyboard/mouse hooks are inactive ({inputStatus.error}). Hotkeys inside DCS may require running DCS Better Camera as Administrator if DCS runs elevated.
            </span>
          </div>
        )}

        {conflicts.length > 0 && (
          <div className="bg-amber-500/10 border border-amber-500/25 rounded-xl p-3 flex items-center gap-2 text-xs text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" strokeWidth={1.5} />
            <span>
              {conflicts.length} binding conflict{conflicts.length > 1 ? 's' : ''}:{' '}
              {conflicts
                .map((c) => `${c.bindingDisplay} (${c.targets.map((t) => t.label).join(' & ')})`)
                .join(', ')}
            </span>
          </div>
        )}

        {/* Submenu 1: Camera Manipulation Controls */}
        {subTab === 'controls' && (
          <div className="space-y-3">
            {categories.map((cat) => {
              const items = ACTION_METADATA.filter((m) => {
                if (m.category !== cat) return false;
                if (!normalizedSearch) return true;
                const bindDisplay = (keybinds[m.action] ?? [])
                  .map((b) => b.display.toLowerCase())
                  .join(' ');
                return (
                  m.label.toLowerCase().includes(normalizedSearch) ||
                  m.description.toLowerCase().includes(normalizedSearch) ||
                  bindDisplay.includes(normalizedSearch)
                );
              });
              if (normalizedSearch && items.length === 0) return null;
              const isOpen = normalizedSearch ? true : openCategories[cat];
              return (
                <div
                  key={cat}
                  className="bg-[#19191B] border border-[#EDEDED]/[0.08] rounded-xl overflow-hidden"
                >
                  <button
                    onClick={() =>
                      setOpenCategories((prev) => ({ ...prev, [cat]: !prev[cat] }))
                    }
                    className="w-full px-4 py-3 flex items-center justify-between text-xs font-medium text-[#EDEDED] hover:bg-[#232325]/60 transition-colors duration-150 cursor-pointer"
                  >
                    <span>{CATEGORY_TITLES[cat]}</span>
                    {isOpen ? (
                      <ChevronDown className="w-4 h-4 text-[#85858B]" strokeWidth={1.5} />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-[#85858B]" strokeWidth={1.5} />
                    )}
                  </button>

                  {isOpen && (
                    <div className="divide-y divide-[#EDEDED]/[0.06] border-t border-[#EDEDED]/[0.08]">
                      {items.map((item) => (
                        <div
                          key={item.action}
                          className="px-4 py-2 flex items-center justify-between gap-4 hover:bg-[#232325]/40 transition-colors duration-150"
                        >
                          <div>
                            <div className="text-xs font-medium text-[#EDEDED]">
                              {item.label}
                            </div>
                            <div className="text-[11px] text-[#85858B]">
                              {item.description}
                            </div>
                          </div>
                          <KeybindCaptureButton
                            bindings={keybinds[item.action] ?? []}
                            target={{ kind: 'action', action: item.action }}
                            conflictLabel={conflictMap.get(item.action)}
                            dcsClashLabel={dcsClashMap.get(item.action)}
                            onRemoveSlot={(slotIndex) => setKeybind(item.action, null, slotIndex)}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Submenu 2: View Preset Hotkeys */}
        {subTab === 'views' && (
          <div className="bg-[#19191B] border border-[#EDEDED]/[0.08] rounded-xl overflow-hidden divide-y divide-[#EDEDED]/[0.06]">
            {(!normalizedSearch ||
              'temp static camera'.includes(normalizedSearch) ||
              (keybinds.dropStaticCam ?? []).some((b) =>
                b.display.toLowerCase().includes(normalizedSearch)
              )) && (
              <div className="px-4 py-2 flex items-center justify-between gap-4 hover:bg-[#232325]/40 transition-colors duration-150">
                <div className="flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  <span className="text-xs font-medium text-[#EDEDED]">
                    Temp Static Camera
                  </span>
                  <span className="text-[11px] text-[#85858B]">
                    Session action
                  </span>
                </div>
                <KeybindCaptureButton
                  bindings={keybinds.dropStaticCam ?? []}
                  target={{ kind: 'action', action: 'dropStaticCam' }}
                  conflictLabel={conflictMap.get('dropStaticCam')}
                  dcsClashLabel={dcsClashMap.get('dropStaticCam')}
                  onRemoveSlot={(slotIndex) => setKeybind('dropStaticCam', null, slotIndex)}
                />
              </div>
            )}
            {filteredPresets.map((preset) => (
              <div
                key={preset.id}
                className="px-4 py-2 flex items-center justify-between gap-4 hover:bg-[#232325]/40 transition-colors duration-150"
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      preset.mode === 'internal' ? 'bg-sky-400' : 'bg-amber-400'
                    }`}
                  />
                  <span className="text-xs font-medium text-[#EDEDED]">
                    {preset.name}
                  </span>
                  <span className="text-[11px] text-[#85858B] capitalize">
                    {preset.mode}
                  </span>
                </div>
                <KeybindCaptureButton
                  bindings={getPresetBindings(preset)}
                  target={{
                    kind: 'preset',
                    aircraftId: activeAircraftId,
                    presetId: preset.id,
                  }}
                  conflictLabel={conflictMap.get(preset.id)}
                  dcsClashLabel={dcsClashMap.get(preset.id)}
                  onRemoveSlot={(slotIndex) =>
                    upsertPreset({ ...preset, ...setPresetBindingAt(preset, slotIndex, null) })
                  }
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
