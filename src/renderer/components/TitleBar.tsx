import React from 'react';
import {
  Camera,
  Download,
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
import { DEFAULT_SETTINGS } from '../../shared/defaults';
import { getHeadtrackerIndicator } from '../utils/headtrackerIndicator';
import { ActiveTab, useAppStore } from '../store/useAppStore';
import { AppLogo } from './AppLogo';

export const TitleBar: React.FC = () => {
  const {
    activeTab,
    setActiveTab,
    telemetry,
    headtrackerStatus,
    inputStatus,
    updateStatus,
    settings,
    profiles,
    activeAircraftId,
    selectedPresetId,
    setActiveAircraft,
    setHeadtrackerHandoff,
    updateSettings,
    downloadUpdate,
    installUpdate,
    openReleasePage,
  } = useAppStore();

  const hasUpdate =
    updateStatus.phase === 'available' ||
    updateStatus.phase === 'downloading' ||
    updateStatus.phase === 'downloaded';

  const tabs: { id: ActiveTab; label: string; icon: React.ReactNode }[] = [
    { id: 'cameras', label: 'Cameras', icon: <Camera className="w-4 h-4" strokeWidth={1.5} /> },
    { id: 'keybinds', label: 'Keybinds', icon: <Keyboard className="w-4 h-4" strokeWidth={1.5} /> },
    { id: 'settings', label: 'Settings', icon: <Sliders className="w-4 h-4" strokeWidth={1.5} /> },
    { id: 'setup', label: 'Setup', icon: <Wrench className="w-4 h-4" strokeWidth={1.5} /> },
  ];

  const profileList = Object.values(profiles);
  const onboarding = !settings.onboardingCompleted;
  const activePresets = profiles[activeAircraftId]?.presets ?? [];
  const activePresetId = telemetry.activePresetId ?? selectedPresetId;
  const activePreset = activePresets.find((p) => p.id === activePresetId) ?? null;
  const htIndicator = getHeadtrackerIndicator(
    settings.headtracker ?? DEFAULT_SETTINGS.headtracker,
    headtrackerStatus,
    telemetry,
    activePreset
  );

  return (
    <header className="h-12 bg-[#0F0F10] border-b border-[#EDEDED]/[0.08] flex items-center justify-between px-3 drag-region shrink-0">
      {/* Left: Brand + Nav Tabs */}
      <div className="flex items-center gap-3 no-drag min-w-0">
        <div className="flex items-center gap-2 pr-1">
          <AppLogo className="w-6 h-6 shrink-0" />
          {(onboarding || !settings.compactMode) && (
            <span className="text-[13px] font-medium text-[#EDEDED] whitespace-nowrap">
              DCS Better Camera
            </span>
          )}
        </div>

        {!onboarding && !settings.compactMode && (
          <nav className="flex items-center gap-1 bg-[#19191B] p-1 rounded-lg border border-[#EDEDED]/[0.08]">
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-2 px-3 py-1 rounded-[6px] text-xs font-medium transition-colors duration-150 cursor-pointer ${
                    active
                      ? 'bg-[#232325] text-[#EDEDED] border border-[#EDEDED]/[0.12] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                      : 'text-[#85858B] hover:text-[#EDEDED] border border-transparent'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                  {tab.id === 'settings' && hasUpdate && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        updateStatus.phase === 'downloaded' ? 'bg-emerald-400' : 'bg-sky-400'
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </nav>
        )}
      </div>

      {/* Right: Aircraft + Quick Controls + Window */}
      <div className="flex items-center gap-2 no-drag shrink-0">
        {!onboarding && (
          <div className="flex items-center gap-2 bg-[#19191B] border border-[#EDEDED]/[0.08] rounded-lg px-2 py-1">
            <Plane className="w-3.5 h-3.5 text-[#85858B] shrink-0" strokeWidth={1.5} />
            <select
              value={activeAircraftId}
              onChange={(e) => setActiveAircraft(e.target.value)}
              className={`bg-transparent text-xs font-medium text-[#EDEDED] focus:outline-none cursor-pointer ${
                settings.compactMode ? 'max-w-28' : 'max-w-40'
              }`}
            >
              {profileList.map((p) => (
                <option key={p.aircraftId} value={p.aircraftId} className="bg-[#19191B] text-[#EDEDED]">
                  {p.displayName}
                </option>
              ))}
            </select>
          </div>
        )}

        {!onboarding && !settings.compactMode && (
          <button
            onClick={() => setHeadtrackerHandoff(!telemetry.headtrackerHandoff)}
            title={htIndicator.tooltip}
            className={`flex items-center gap-2 px-2 py-1 rounded-lg text-xs font-medium border transition-colors duration-150 cursor-pointer whitespace-nowrap ${htIndicator.pillClass}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${htIndicator.dotClass}`} />
            {htIndicator.label}
          </button>
        )}

        {!onboarding && !settings.compactMode && hasUpdate && (
          <button
            onClick={() => {
              if (updateStatus.phase === 'downloaded') {
                installUpdate();
              } else if (updateStatus.phase === 'available') {
                if (updateStatus.isPortable) {
                  openReleasePage();
                } else {
                  downloadUpdate();
                }
              } else {
                setActiveTab('settings');
              }
            }}
            title={
              updateStatus.phase === 'downloaded'
                ? `Restart and install v${updateStatus.latestVersion}`
                : updateStatus.phase === 'downloading'
                  ? `Downloading update (${updateStatus.downloadPercent ?? 0}%)`
                  : `Download and install v${updateStatus.latestVersion}`
            }
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold transition-colors duration-150 cursor-pointer ${
              updateStatus.phase === 'downloaded'
                ? 'bg-emerald-400 hover:bg-emerald-300 text-[#0F0F10] border-transparent'
                : 'bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border-sky-400/60'
            }`}
          >
            <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>
              {updateStatus.phase === 'downloaded'
                ? 'Restart to update'
                : updateStatus.phase === 'downloading'
                  ? `Updating ${updateStatus.downloadPercent ?? 0}%`
                  : `Update v${updateStatus.latestVersion}`}
            </span>
          </button>
        )}

        {!onboarding && (
          <button
            onClick={() => updateSettings({ compactMode: !settings.compactMode })}
            title={settings.compactMode ? 'Switch to Full UI' : 'Switch to Compact UI'}
            className="flex items-center gap-1.5 px-2 py-1 rounded-lg border text-xs font-medium transition-colors duration-150 cursor-pointer bg-[#19191B] text-[#A1A1A6] border-[#EDEDED]/[0.08] hover:text-[#EDEDED] hover:border-[#EDEDED]/[0.16]"
          >
            {settings.compactMode ? (
              <>
                <Maximize2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>Full</span>
              </>
            ) : (
              <>
                <Minimize2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>Compact</span>
              </>
            )}
          </button>
        )}

        {!onboarding && (
          <button
            onClick={() => updateSettings({ alwaysOnTop: !settings.alwaysOnTop })}
            title={settings.alwaysOnTop ? 'Unpin window from top' : 'Pin window always on top'}
            className={`p-1.5 rounded-lg border transition-colors duration-150 cursor-pointer ${
              settings.alwaysOnTop
                ? 'bg-sky-500/15 text-sky-300 border-sky-500/35'
                : 'bg-[#19191B] text-[#85858B] border-[#EDEDED]/[0.08] hover:text-[#EDEDED]'
            }`}
          >
            <Pin className="w-3.5 h-3.5" strokeWidth={1.5} />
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
          className="flex items-center gap-2 px-2 py-1 rounded-lg text-[11px] font-medium border bg-[#19191B] border-[#EDEDED]/[0.08] text-[#A1A1A6]"
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              telemetry.connected
                ? 'bg-[#4CC38A]'
                : inputStatus.dcsRunning
                  ? 'bg-[#F59E0B]'
                  : 'bg-[#52525B]'
            }`}
          />
          {!settings.compactMode && (
            <span className={telemetry.connected ? 'text-[#EDEDED]' : 'text-[#85858B]'}>
              {telemetry.connected
                ? 'In flight'
                : inputStatus.dcsRunning
                  ? 'Sim open'
                  : 'Offline'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 pl-2 border-l border-[#EDEDED]/[0.08]">
          <button
            onClick={() => window.dcsCam.windowControl('minimize')}
            className="p-1.5 rounded-[6px] hover:bg-[#232325] text-[#85858B] hover:text-[#EDEDED] transition-colors duration-150 cursor-pointer"
          >
            <Minus className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
          {!onboarding && !settings.compactMode && (
            <button
              onClick={() => window.dcsCam.windowControl('maximize')}
              className="p-1.5 rounded-[6px] hover:bg-[#232325] text-[#85858B] hover:text-[#EDEDED] transition-colors duration-150 cursor-pointer"
            >
              <Square className="w-3 h-3" strokeWidth={1.5} />
            </button>
          )}
          <button
            onClick={() => window.dcsCam.windowControl('close')}
            className="p-1.5 rounded-[6px] hover:bg-[#E5484D]/20 text-[#85858B] hover:text-[#E5484D] transition-colors duration-150 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        </div>
      </div>
    </header>
  );
};
