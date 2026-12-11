import React from 'react';
import { Camera, GripHorizontal, X } from 'lucide-react';
import { AppLogo } from '../components/AppLogo';
import { useAppStore } from '../store/useAppStore';

export const OverlayView: React.FC = () => {
  const {
    profiles,
    activeAircraftId,
    telemetry,
    activatePreset,
    captureAsNewPreset,
    setHeadtrackerHandoff,
    toggleOverlay,
  } = useAppStore();

  const presets = (profiles[activeAircraftId]?.presets ?? [])
    .slice()
    .sort((a, b) => a.order - b.order);

  return (
    <div className="h-screen w-screen flex items-center px-2 select-none">
      <div className="w-full h-14 bg-[#0B0F17]/90 backdrop-blur-md border border-slate-700/80 rounded-2xl shadow-2xl px-3 flex items-center gap-2.5">
        <div className="drag-region flex items-center gap-1.5 text-slate-400 pr-2 border-r border-slate-800 cursor-move">
          <GripHorizontal className="w-4 h-4" />
          <AppLogo className="w-4 h-4 shrink-0" />
          <span className="text-[11px] font-bold text-slate-200 max-w-[90px] truncate">
            {activeAircraftId}
          </span>
        </div>

        {/* Scrollable Quick Presets */}
        <div className="flex-1 flex items-center gap-1.5 overflow-x-auto no-drag py-1">
          {presets.map((p) => {
            const active = telemetry.activePresetId === p.id;
            const isInt = p.mode === 'internal';
            return (
              <button
                key={p.id}
                onClick={() => activatePreset(p.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap border transition-all cursor-pointer ${
                  active
                    ? isInt
                      ? 'bg-sky-500/25 text-sky-200 border-sky-400/60'
                      : 'bg-amber-500/25 text-amber-200 border-amber-400/60'
                    : 'bg-slate-900/90 text-slate-300 border-slate-800 hover:border-slate-700'
                }`}
              >
                {p.name}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 pl-2 border-l border-slate-800 no-drag">
          <button
            onClick={() =>
              captureAsNewPreset(telemetry.activeMode, telemetry.attachMode)
            }
            title="Capture Current View"
            className="p-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-500/30 cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => setHeadtrackerHandoff(!telemetry.headtrackerHandoff)}
            className={`px-2 py-1 rounded-lg text-[11px] font-medium border cursor-pointer ${
              telemetry.headtrackerHandoff
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                : 'bg-slate-900 text-slate-400 border-slate-800'
            }`}
          >
            {telemetry.headtrackerHandoff ? 'TrackIR' : 'Locked'}
          </button>

          <button
            onClick={toggleOverlay}
            className="p-1 rounded-lg text-slate-500 hover:text-slate-200 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
