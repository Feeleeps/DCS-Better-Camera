import React, { useMemo, useState } from 'react';
import {
  Camera,
  MapPin,
  Maximize2,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { DCS_NATIVE_VIEWS, DEFAULT_SETTINGS, getPresetInternalViewType } from '../../shared/defaults';
import { getPresetBindings } from '../../shared/inputMatcher';
import { CameraMode, CameraPreset } from '../../shared/types';
import { getHeadtrackerIndicator } from '../utils/headtrackerIndicator';
import { useAppStore } from '../store/useAppStore';

export const CompactView: React.FC = () => {
  const {
    profiles,
    activeAircraftId,
    selectedPresetId,
    telemetry,
    settings,
    headtrackerStatus,
    activatePreset,
    captureAsNewPreset,
    dropStaticWorldCam,
    updatePresetFromCurrent,
    activateDcsView,
    resetCamera,
    setHeadtrackerHandoff,
    updateSettings,
  } = useAppStore();

  const [filter, setFilter] = useState<'all' | CameraMode>('all');
  const presets = useMemo(
    () => profiles[activeAircraftId]?.presets ?? [],
    [profiles, activeAircraftId]
  );

  const internal = useMemo(
    () => presets.filter((p) => p.mode === 'internal').sort((a, b) => a.order - b.order),
    [presets]
  );
  const external = useMemo(
    () => presets.filter((p) => p.mode === 'external').sort((a, b) => a.order - b.order),
    [presets]
  );

  const activePreset = useMemo(() => {
    const id = telemetry.activePresetId ?? selectedPresetId;
    return presets.find((p) => p.id === id) ?? null;
  }, [presets, telemetry.activePresetId, selectedPresetId]);

  const htIndicator = useMemo(
    () =>
      getHeadtrackerIndicator(
        settings.headtracker ?? DEFAULT_SETTINGS.headtracker,
        headtrackerStatus,
        telemetry,
        activePreset
      ),
    [settings.headtracker, headtrackerStatus, telemetry, activePreset]
  );

  const isStaticWorldActive = Boolean(
    telemetry.overrideActive &&
      !telemetry.nativeView &&
      telemetry.activeMode === 'external' &&
      telemetry.attachMode === 'free' &&
      !telemetry.activePresetId
  );

  const renderItem = (preset: CameraPreset) => {
    const isActive = (telemetry.activePresetId ?? selectedPresetId) === preset.id;
    const isInt = preset.mode === 'internal';
    return (
      <button
        key={preset.id}
        onClick={() => activatePreset(preset.id)}
        className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left transition-colors duration-150 cursor-pointer ${
          isActive
            ? isInt
              ? 'bg-[#232325] border-sky-400/50 text-[#EDEDED] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
              : 'bg-[#232325] border-amber-400/50 text-[#EDEDED] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
            : 'bg-[#19191B] border-[#EDEDED]/[0.08] hover:border-[#EDEDED]/[0.16] text-[#A1A1A6] hover:text-[#EDEDED]'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              isInt ? 'bg-sky-400' : 'bg-amber-400'
            }`}
          />
          <span className="text-xs font-medium truncate">{preset.name}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] text-[#85858B]">
            {isInt
              ? getPresetInternalViewType(preset) === 'instrument'
                ? 'Fixed'
                : ''
              : preset.attachMode}
          </span>
          {(() => {
            const presetBinds = getPresetBindings(preset);
            if (presetBinds.length === 0) return null;
            const summary =
              presetBinds.length === 1
                ? presetBinds[0].display
                : `${presetBinds[0].display} +${presetBinds.length - 1}`;
            return (
              <kbd
                title={presetBinds.map((b) => b.display).join(', ')}
                className="text-[11px] font-mono-tabular px-1.5 py-0.5 rounded-[4px] bg-[#141415] border border-[#EDEDED]/[0.1] text-[#A1A1A6]"
              >
                {summary}
              </kbd>
            );
          })()}
        </div>
      </button>
    );
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#141415]">
      {/* Quick Actions */}
      <div className="p-3 border-b border-[#EDEDED]/[0.08] bg-[#0F0F10] space-y-2 shrink-0">
        <div className="flex items-center gap-2">
          <button
            onClick={() =>
              captureAsNewPreset(telemetry.activeMode, telemetry.attachMode)
            }
            title="Save your current DCS camera angle as a new preset"
            className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg bg-[#EDEDED] hover:bg-white text-[#0F0F10] font-medium text-xs transition-colors duration-150 active:scale-[0.98] cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" strokeWidth={1.5} />
            Save view
          </button>

          <button
            onClick={dropStaticWorldCam}
            title="Temporary static world camera. Recalls its last spot if within 250 m; press again while active to reset behind the tail."
            className={`flex items-center gap-1.5 py-1.5 px-2.5 rounded-lg border text-xs font-medium transition-colors duration-150 cursor-pointer ${
              isStaticWorldActive
                ? 'bg-amber-500/15 border-amber-400/50 text-amber-200'
                : 'bg-[#232325] hover:bg-[#2C2C30] border-[#EDEDED]/[0.1] text-[#EDEDED]'
            }`}
          >
            <MapPin className={`w-3.5 h-3.5 ${isStaticWorldActive ? 'text-amber-300' : 'text-[#A1A1A6]'}`} strokeWidth={1.5} />
            Static
          </button>

          <button
            disabled={!activePreset}
            onClick={() => activePreset && updatePresetFromCurrent(activePreset)}
            title={
              activePreset
                ? `Overwrite "${activePreset.name}" with current live camera`
                : 'Select a view first'
            }
            className="flex items-center gap-1.5 py-1.5 px-2.5 rounded-lg bg-[#19191B] hover:bg-[#232325] border border-[#EDEDED]/[0.08] text-xs font-medium text-[#A1A1A6] hover:text-[#EDEDED] transition-colors duration-150 cursor-pointer disabled:opacity-40"
          >
            <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.5} />
            Overwrite
          </button>

          <button
            onClick={resetCamera}
            title="Return camera to active preset"
            className="p-1.5 rounded-lg bg-[#19191B] hover:bg-[#232325] border border-[#EDEDED]/[0.08] text-[#A1A1A6] hover:text-[#EDEDED] transition-colors duration-150 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>

          <button
            onClick={() => setHeadtrackerHandoff(!telemetry.headtrackerHandoff)}
            title={htIndicator.tooltip}
            className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-medium border transition-colors duration-150 cursor-pointer whitespace-nowrap ${htIndicator.pillClass}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${htIndicator.dotClass}`} />
            {htIndicator.compactLabel}
          </button>
        </div>

        {/* Filter Pills */}
        <div className="grid grid-cols-3 gap-1 bg-[#19191B] p-1 rounded-lg border border-[#EDEDED]/[0.08]">
          {(
            [
              { id: 'all', label: `All (${presets.length})` },
              { id: 'internal', label: `Internal (${internal.length})` },
              { id: 'external', label: `External (${external.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              onClick={() => setFilter(tab.id)}
              className={`py-1 rounded-[6px] text-[11px] font-medium cursor-pointer transition-colors duration-150 ${
                filter === tab.id
                  ? 'bg-[#232325] text-[#EDEDED]'
                  : 'text-[#85858B] hover:text-[#EDEDED]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Native DCS Views */}
        <div className="flex flex-wrap items-center gap-1">
          {DCS_NATIVE_VIEWS.map((v) => {
            const isActive =
              !telemetry.overrideActive && telemetry.nativeView === v.id;
            return (
              <button
                key={v.id}
                onClick={() => activateDcsView(v.id)}
                title={v.title}
                className={`flex-auto px-2 py-1 rounded-[6px] text-[11px] font-medium whitespace-nowrap border transition-colors duration-150 cursor-pointer ${
                  isActive
                    ? 'bg-[#4CC38A]/15 text-[#4CC38A] border-[#4CC38A]/35'
                    : 'bg-[#19191B] text-[#A1A1A6] border-[#EDEDED]/[0.08] hover:border-[#EDEDED]/[0.16] hover:text-[#EDEDED]'
                }`}
              >
                {v.label}
              </button>
            );
          })}
          <button
            onClick={() => activateDcsView('walkaround')}
            title="Pauses Better Camera so DCS controls the view natively (e.g. C-130J walkaround and crew seats 3–5). Click again to resume."
            className={`flex-auto px-2 py-1 rounded-[6px] text-[11px] font-medium whitespace-nowrap border transition-colors duration-150 cursor-pointer ${
              !telemetry.overrideActive && telemetry.nativeView === 'walkaround'
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                : 'bg-[#19191B] text-[#A1A1A6] border-[#EDEDED]/[0.08] hover:border-[#EDEDED]/[0.16] hover:text-[#EDEDED]'
            }`}
          >
            {!telemetry.overrideActive && telemetry.nativeView === 'walkaround'
              ? 'Paused (DCS)'
              : 'Pause / DCS'}
          </button>
        </div>
      </div>

      {/* Camera List */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-4">
        {(filter === 'all' || filter === 'internal') && (
          <div className="space-y-2">
            {filter === 'all' && (
              <div className="px-1 text-xs font-medium text-[#A1A1A6] flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
                Internal
              </div>
            )}
            {internal.map(renderItem)}
            {internal.length === 0 && (
              <p className="text-center text-xs text-[#85858B] py-3">No internal views</p>
            )}
          </div>
        )}

        {(filter === 'all' || filter === 'external') && (
          <div className="space-y-2">
            {filter === 'all' && (
              <div className="px-1 text-xs font-medium text-[#A1A1A6] flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                External
              </div>
            )}
            {external.map(renderItem)}
            {external.length === 0 && (
              <p className="text-center text-xs text-[#85858B] py-3">No external views</p>
            )}
          </div>
        )}
      </div>

      {/* Footer: Switch to Full UI */}
      <div className="px-3 py-2 border-t border-[#EDEDED]/[0.08] bg-[#0F0F10] shrink-0">
        <button
          onClick={() => updateSettings({ compactMode: false })}
          className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-[#19191B] hover:bg-[#232325] border border-[#EDEDED]/[0.08] text-xs font-medium text-[#A1A1A6] hover:text-[#EDEDED] transition-colors duration-150 cursor-pointer"
        >
          <Maximize2 className="w-3.5 h-3.5" strokeWidth={1.5} />
          Open full editor
        </button>
      </div>
    </div>
  );
};
