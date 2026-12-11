import React from 'react';
import {
  Camera,
  Keyboard,
  Maximize2,
  Minimize2,
  Minus,
  Pin,
  Plane,
  Sliders,
  Square,
  Wrench,
  X,
} from 'lucide-react';
import { ActiveTab, useAppStore } from '../store/useAppStore';
import { AppLogo } from './AppLogo';

export const TitleBar: React.FC = () => {
  const {
    activeTab,
    setActiveTab,
    telemetry,
    inputStatus,
    settings,
    profiles,
    activeAircraftId,
    setActiveAircraft,
    setHeadtrackerHandoff,
    updateSettings,
  } = useAppStore();

  const tabs: { id: ActiveTab; label: string; icon: React.ReactNode }[] = [
    { id: 'cameras', label: 'Cameras', icon: <Camera className="w-3.5 h-3.5" /> },
    { id: 'keybinds', label: 'Keybinds', icon: <Keyboard className="w-3.5 h-3.5" /> },
    { id: 'settings', label: 'Settings', icon: <Sliders className="w-3.5 h-3.5" /> },
    { id: 'setup', label: 'Setup', icon: <Wrench className="w-3.5 h-3.5" /> },
  ];

  const profileList = Object.values(profiles);
  const onboarding = !settings.onboardingCompleted;

  return (
    <header className="h-11 bg-[#0F1522] border-b border-slate-800/80 flex items-center justify-between px-3 drag-region shrink-0">
      {/* Left: Brand + Nav Tabs */}
      <div className="flex items-center gap-3 no-drag min-w-0">
        <div className="flex items-center gap-2 pr-1">
          <AppLogo className="w-6 h-6 shrink-0" />
          {(onboarding || !settings.compactMode) && (
            <span className="text-xs font-bold tracking-wide text-slate-100 whitespace-nowrap">
              DCS Better Camera
            </span>
          )}
        </div>

        {!onboarding && !settings.compactMode && (
          <nav className="flex items-center gap-0.5 bg-slate-900/80 p-0.5 rounded-lg border border-slate-800">
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-all cursor-pointer ${
                    active
                      ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {tab.icon}
                  {tab.label}
                </button>
              );
            })}
          </nav>
        )}
      </div>

      {/* Right: Aircraft + Quick Controls + Window */}
      <div className="flex items-center gap-1.5 no-drag shrink-0">
        {!onboarding && (
          <div className="flex items-center gap-1.5 bg-slate-900/90 border border-slate-800 rounded-lg px-2 py-1">
            <Plane className="w-3 h-3 text-sky-400 shrink-0" />
            <select
              value={activeAircraftId}
              onChange={(e) => setActiveAircraft(e.target.value)}
              className={`bg-transparent text-xs font-medium text-slate-200 focus:outline-none cursor-pointer ${
                settings.compactMode ? 'max-w-[105px]' : 'max-w-[160px]'
              }`}
            >
              {profileList.map((p) => (
                <option key={p.aircraftId} value={p.aircraftId} className="bg-slate-900">
                  {p.displayName}
                </option>
              ))}
            </select>
          </div>
        )}

        {!onboarding && !settings.compactMode && (
          <button
            onClick={() => setHeadtrackerHandoff(!telemetry.headtrackerHandoff)}
            title="Toggle TrackIR Hand-off"
            className={`flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs font-medium border transition-all cursor-pointer ${
              telemetry.headtrackerHandoff
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                : 'bg-slate-900/90 text-slate-300 border-slate-800 hover:border-slate-700'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                telemetry.headtrackerHandoff ? 'bg-amber-400' : 'bg-slate-500'
              }`}
            />
            {telemetry.headtrackerHandoff ? 'TrackIR' : 'Locked'}
          </button>
        )}

        {!onboarding && (
          <button
            onClick={() => updateSettings({ compactMode: !settings.compactMode })}
            title={settings.compactMode ? 'Switch to Full UI' : 'Switch to Compact UI'}
            className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-medium transition-all cursor-pointer ${
              settings.compactMode
                ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                : 'bg-slate-900/90 text-slate-300 border-slate-800 hover:text-slate-100'
            }`}
          >
            {settings.compactMode ? (
              <>
                <Maximize2 className="w-3 h-3" />
                <span>Full</span>
              </>
            ) : (
              <>
                <Minimize2 className="w-3 h-3" />
                <span>Compact</span>
              </>
            )}
          </button>
        )}

        {!onboarding && (
          <button
            onClick={() => updateSettings({ alwaysOnTop: !settings.alwaysOnTop })}
            title={settings.alwaysOnTop ? 'Unpin window from top' : 'Pin window always on top'}
            className={`p-1.5 rounded-lg border transition-all cursor-pointer ${
              settings.alwaysOnTop
                ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                : 'bg-slate-900/90 text-slate-400 border-slate-800 hover:text-slate-200'
            }`}
          >
            <Pin className="w-3.5 h-3.5" />
          </button>
        )}

        <div
          title={
            telemetry.connected
              ? `Connected to active DCS flight (${telemetry.aircraftName})`
              : inputStatus.dcsRunning
                ? 'DCS World is open (no flight loaded)'
                : 'DCS World is not running'
          }
          className={`flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] font-semibold border ${
            telemetry.connected
              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
              : inputStatus.dcsRunning
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                : 'bg-slate-900 text-slate-500 border-slate-800'
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              telemetry.connected
                ? 'bg-emerald-400 animate-pulse'
                : inputStatus.dcsRunning
                  ? 'bg-amber-400'
                  : 'bg-slate-600'
            }`}
          />
          {!settings.compactMode &&
            (telemetry.connected
              ? 'In Flight'
              : inputStatus.dcsRunning
                ? 'Sim Open'
                : 'Offline')}
        </div>

        <div className="flex items-center gap-0.5 pl-1 border-l border-slate-800">
          <button
            onClick={() => window.dcsCam.windowControl('minimize')}
            className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 cursor-pointer"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          {!onboarding && !settings.compactMode && (
            <button
              onClick={() => window.dcsCam.windowControl('maximize')}
              className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              <Square className="w-3 h-3" />
            </button>
          )}
          <button
            onClick={() => window.dcsCam.windowControl('close')}
            className="p-1.5 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
};
