import React, { useMemo, useState } from 'react';
import {
  Camera,
  Maximize2,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { DCS_NATIVE_VIEWS, getPresetInternalViewType } from '../../shared/defaults';
import { CameraMode, CameraPreset } from '../../shared/types';
import { useAppStore } from '../store/useAppStore';

export const CompactView: React.FC = () => {
  const {
    profiles,
    activeAircraftId,
    selectedPresetId,
    telemetry,
    activatePreset,
    captureAsNewPreset,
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

  const renderItem = (preset: CameraPreset) => {
    const isActive = (telemetry.activePresetId ?? selectedPresetId) === preset.id;
    const isInt = preset.mode === 'internal';
    return (
      <button
        key={preset.id}
        onClick={() => activatePreset(preset.id)}
        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-left transition-all cursor-pointer ${
          isActive
            ? isInt
              ? 'bg-sky-500/15 border-sky-400/60 text-slate-100'
              : 'bg-amber-500/15 border-amber-400/60 text-slate-100'
            : 'bg-[#121826]/90 border-slate-800/80 hover:border-slate-700 text-slate-300'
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
        <div className="flex items-center gap-1.5 shrink-0">
          {isInt ? (
            getPresetInternalViewType(preset) === 'instrument' && (
              <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300/90">
                Mounted
              </span>
            )
          ) : (
            <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-300/80">
              {preset.attachMode}
            </span>
          )}
          {preset.binding && (
            <span className="text-[10px] font-mono-tabular px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700/80 text-slate-300">
              {preset.binding.display}
            </span>
          )}
        </div>
      </button>
    );
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#0B0F17]">
      {/* Quick Actions */}
      <div className="p-2.5 border-b border-slate-800/80 bg-[#0F1522]/70 space-y-2 shrink-0">
        <div className="flex items-center gap-1.5">
          <button
            onClick={() =>
              captureAsNewPreset(telemetry.activeMode, telemetry.attachMode)
            }
            className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
            Capture View
          </button>

          <button
            disabled={!activePreset}
            onClick={() => activePreset && updatePresetFromCurrent(activePreset)}
            title={
              activePreset
                ? `Update "${activePreset.name}" from current camera`
                : 'Select a view first'
            }
            className="flex items-center gap-1 py-1.5 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-sky-300 cursor-pointer disabled:opacity-40"
          >
            <RefreshCw className="w-3 h-3" />
            Update
          </button>

          <button
            onClick={resetCamera}
            title="Reset camera to active preset"
            className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => setHeadtrackerHandoff(!telemetry.headtrackerHandoff)}
            title="Toggle TrackIR Hand-off"
            className={`px-2 py-1.5 rounded-lg text-[11px] font-medium border cursor-pointer ${
              telemetry.headtrackerHandoff
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'
            }`}
          >
            {telemetry.headtrackerHandoff ? 'TrackIR' : 'Locked'}
          </button>
        </div>

        {/* Filter Pills */}
        <div className="grid grid-cols-3 gap-1 bg-slate-900/90 p-0.5 rounded-lg border border-slate-800">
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
              className={`py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                filter === tab.id
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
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
                className={`flex-auto px-2 py-1 rounded-md text-[10px] font-medium whitespace-nowrap border transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : 'bg-slate-900/90 text-slate-300 border-slate-800 hover:border-slate-700 hover:text-slate-100'
                }`}
              >
                {v.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Camera List */}
      <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-3">
        {(filter === 'all' || filter === 'internal') && (
          <div className="space-y-1.5">
            {filter === 'all' && (
              <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-sky-400">
                Internal
              </div>
            )}
            {internal.map(renderItem)}
            {internal.length === 0 && (
              <p className="text-center text-xs text-slate-500 py-3">No internal views.</p>
            )}
          </div>
        )}

        {(filter === 'all' || filter === 'external') && (
          <div className="space-y-1.5">
            {filter === 'all' && (
              <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-amber-400">
                External
              </div>
            )}
            {external.map(renderItem)}
            {external.length === 0 && (
              <p className="text-center text-xs text-slate-500 py-3">No external views.</p>
            )}
          </div>
        )}
      </div>

      {/* Footer: Switch to Full UI */}
      <div className="px-2.5 py-2 border-t border-slate-800/80 bg-[#0F1522]/70 shrink-0">
        <button
          onClick={() => updateSettings({ compactMode: false })}
          className="w-full py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[11px] text-slate-300 hover:text-slate-100 flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Maximize2 className="w-3 h-3 text-sky-400" />
          Open Full UI to tune views & keybinds
        </button>
      </div>
    </div>
  );
};
