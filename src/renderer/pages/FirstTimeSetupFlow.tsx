import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  FolderOpen,
  HardDriveDownload,
  Info,
  Keyboard,
  Maximize2,
  Monitor,
  RefreshCw,
  Share2,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import { StartupMode } from '../../shared/types';
import { useAppStore } from '../store/useAppStore';
import { AppLogo } from '../components/AppLogo';
import { ShareProfileModal } from '../components/ShareProfileModal';

const STEPS = [
  { id: 0, title: 'DCS folder' },
  { id: 1, title: 'Scripts and range' },
  { id: 2, title: 'Camera views' },
  { id: 3, title: 'Controls and startup' },
];

export const FirstTimeSetupFlow: React.FC = () => {
  const {
    installations,
    profiles,
    activeAircraftId,
    keybinds,
    settings,
    importSnapViews,
    updateSettings,
    setActiveTab,
  } = useAppStore();

  const [step, setStep] = useState(0);
  const [selectedPath, setSelectedPath] = useState<string>(
    installations[0]?.path ?? ''
  );
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [startupChoice, setStartupChoice] = useState<StartupMode>(
    settings.startupMode === 'full' ? 'full' : 'tray'
  );
  const [autoLaunchWithDcs, setAutoLaunchWithDcs] = useState<boolean>(
    settings.autoLaunchWithDcs ?? true
  );
  const [shareOpen, setShareOpen] = useState(false);

  useEffect(() => {
    if (
      installations.length > 0 &&
      !installations.some((i) => i.path === selectedPath)
    ) {
      setSelectedPath(installations[0].path);
    }
  }, [installations, selectedPath]);

  const activeInstall =
    installations.find((i) => i.path === selectedPath) ?? installations[0] ?? null;

  const activeProfile = profiles[activeAircraftId] ?? {
    aircraftId: activeAircraftId,
    displayName: activeAircraftId,
    presets: [],
    updatedAt: '',
  };

  const runAction = async (fn: () => Promise<string>) => {
    setBusy(true);
    setFeedback(null);
    try {
      const msg = await fn();
      setFeedback(msg);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusy(false);
    }
  };

  const finishSetup = async (mode: StartupMode, tuckToTray: boolean) => {
    await updateSettings({
      onboardingCompleted: true,
      startupMode: mode,
      compactMode: mode !== 'full',
      alwaysOnTop: false,
      autoLaunchWithDcs,
    });
    setActiveTab('cameras');
    if (tuckToTray) {
      setTimeout(() => {
        window.dcsCam.toggleOverlay(false);
      }, 60);
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col items-center justify-center p-6 overflow-y-auto bg-[#141415]">
      <div className="w-full max-w-2xl bg-[#19191B] border border-[#EDEDED]/[0.08] rounded-2xl shadow-2xl overflow-hidden flex flex-col">
        {/* Header & Stepper */}
        <div className="px-6 py-5 border-b border-[#EDEDED]/[0.08] bg-[#0F0F10] space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <AppLogo className="w-9 h-9 shrink-0" />
              <div>
                <h1 className="text-base font-medium text-[#EDEDED]">
                  DCS Better Camera setup
                </h1>
                <p className="text-xs text-[#85858B]">
                  Initial configuration — takes about 30 seconds
                </p>
              </div>
            </div>
            <button
              onClick={() => finishSetup('tray', false)}
              className="text-xs text-[#85858B] hover:text-[#EDEDED] transition-colors duration-150 cursor-pointer"
            >
              Skip setup
            </button>
          </div>

          <div className="grid grid-cols-4 gap-2">
            {STEPS.map((s) => {
              const done = s.id < step;
              const current = s.id === step;
              return (
                <button
                  key={s.id}
                  onClick={() => {
                    setFeedback(null);
                    setStep(s.id);
                  }}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-left text-xs transition-colors duration-150 cursor-pointer ${
                    current
                      ? 'bg-[#232325] border-sky-400/50 text-[#EDEDED] font-medium'
                      : done
                        ? 'bg-[#141415] border-[#4CC38A]/35 text-[#4CC38A]'
                        : 'bg-[#141415] border-[#EDEDED]/[0.08] text-[#85858B] hover:text-[#EDEDED]'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full flex items-center justify-center text-[11px] font-mono-tabular shrink-0 ${
                      current
                        ? 'bg-[#EDEDED] text-[#0F0F10] font-medium'
                        : done
                          ? 'bg-[#4CC38A]/20 text-[#4CC38A]'
                          : 'bg-[#232325] text-[#85858B]'
                    }`}
                  >
                    {done ? <Check className="w-3 h-3" strokeWidth={1.5} /> : s.id + 1}
                  </span>
                  <span className="truncate">{s.title}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Step Content */}
        <div className="p-6 space-y-4 min-h-76">
          {feedback && (
            <div className="px-3 py-2 rounded-lg bg-sky-500/10 border border-sky-500/25 text-xs text-sky-200">
              {feedback}
            </div>
          )}

          {step === 0 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-medium text-[#EDEDED]">
                    Locate your DCS Saved Games folder
                  </h2>
                  <p className="text-xs text-[#85858B] mt-1">
                    Used to install the camera Lua hook, read Snap Views, and back up keybinds.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => window.dcsCam.browseDcsPath()}
                    className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#232325] hover:bg-[#2C2C30] border border-[#EDEDED]/[0.1] text-xs font-medium text-[#EDEDED] transition-colors duration-150 cursor-pointer"
                  >
                    <FolderOpen className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
                    Browse
                  </button>
                  <button
                    onClick={() => window.dcsCam.detectInstallations()}
                    title="Re-scan folders"
                    className="p-2 rounded-lg bg-[#232325] hover:bg-[#2C2C30] border border-[#EDEDED]/[0.1] text-[#A1A1A6] hover:text-[#EDEDED] transition-colors duration-150 cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4" strokeWidth={1.5} />
                  </button>
                </div>
              </div>

              {installations.length > 0 ? (
                <div className="space-y-2">
                  {installations.map((inst) => {
                    const selected = activeInstall?.path === inst.path;
                    return (
                      <button
                        key={inst.id}
                        onClick={() => setSelectedPath(inst.path)}
                        className={`w-full p-3 rounded-xl border text-left flex items-center justify-between gap-3 cursor-pointer transition-colors duration-150 ${
                          selected
                            ? 'bg-[#232325] border-sky-400/50'
                            : 'bg-[#141415] border-[#EDEDED]/[0.08] hover:border-[#EDEDED]/[0.16]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[#EDEDED]">
                            {inst.label}
                          </div>
                          <div className="text-[11px] font-mono-tabular text-[#85858B] truncate mt-0.5">
                            {inst.path}
                          </div>
                        </div>
                        <span className="flex items-center gap-1.5 text-[11px] font-mono-tabular text-[#A1A1A6] shrink-0">
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              inst.status === 'installed'
                                ? 'bg-[#4CC38A]'
                                : inst.status === 'update_available'
                                  ? 'bg-[#F59E0B]'
                                  : 'bg-[#52525B]'
                            }`}
                          />
                          {inst.status === 'installed'
                            ? 'Installed'
                            : inst.status === 'update_available'
                              ? 'Update available'
                              : 'Not installed'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="p-5 text-center text-xs text-[#85858B] border border-dashed border-[#EDEDED]/[0.1] rounded-xl">
                  No DCS Saved Games folder detected automatically — click{' '}
                  <strong className="text-[#EDEDED] font-medium">Browse</strong> to select it.
                </div>
              )}

              <div className="p-3 rounded-xl bg-[#141415] border border-[#EDEDED]/[0.08] flex items-start gap-2 text-xs text-[#A1A1A6]">
                <Monitor className="w-4 h-4 text-[#85858B] shrink-0 mt-0.5" strokeWidth={1.5} />
                <span>
                  For the <kbd className="px-1.5 py-0.5 rounded-[4px] bg-[#232325] border border-[#EDEDED]/[0.1] font-mono-tabular text-[#EDEDED]">{keybinds.toggleOverlay?.[0]?.display ?? 'Alt+O'}</kbd>{' '}
                  overlay to appear inside DCS World, keep DCS <strong className="text-[#EDEDED] font-medium">Full screen</strong> unchecked (borderless or windowed).
                </span>
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-sm font-medium text-[#EDEDED]">
                  Install camera scripts and cockpit helpers
                </h2>
                <p className="text-xs font-mono-tabular text-[#85858B] mt-1 truncate">
                  {activeInstall
                    ? activeInstall.path
                    : 'Select a DCS folder in Step 1 first'}
                </p>
              </div>

              {activeInstall ? (
                <div className="space-y-3">
                  <div className="p-4 rounded-xl bg-[#141415] border border-[#EDEDED]/[0.08] flex items-center justify-between gap-4">
                    <div>
                      <div className="text-xs font-medium text-[#EDEDED] flex items-center gap-2">
                        <HardDriveDownload className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
                        Install DCS camera hook and export script
                      </div>
                      <div className="text-[11px] text-[#85858B] mt-1">
                        Required for cockpit and external camera control. Safely chains with existing Export.lua scripts.
                      </div>
                    </div>
                    <button
                      disabled={busy}
                      onClick={() =>
                        runAction(async () => {
                          const res = await window.dcsCam.installDcsScript(activeInstall.path);
                          return res.backupPath
                            ? 'Scripts installed (existing Export.lua backed up).'
                            : 'Scripts installed.';
                        })
                      }
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors duration-150 cursor-pointer shrink-0 disabled:opacity-45 ${
                        activeInstall.status === 'installed'
                          ? 'bg-[#4CC38A]/15 text-[#4CC38A] border border-[#4CC38A]/30'
                          : 'bg-[#EDEDED] hover:bg-white text-[#0F0F10]'
                      }`}
                    >
                      {activeInstall.status === 'installed'
                        ? 'Reinstall'
                        : activeInstall.status === 'update_available'
                          ? 'Update'
                          : 'Install'}
                    </button>
                  </div>

                  <div className="p-4 rounded-xl bg-[#141415] border border-[#EDEDED]/[0.08] flex items-center justify-between gap-4">
                    <div>
                      <div className="text-xs font-medium text-[#EDEDED] flex items-center gap-2">
                        <Maximize2 className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
                        Expand cockpit movement range
                        {activeInstall.cockpitRangeExpanded && (
                          <CheckCircle2 className="w-4 h-4 text-[#4CC38A]" strokeWidth={1.5} />
                        )}
                      </div>
                      <div className="text-[11px] text-[#85858B] mt-1">
                        Lets internal views reach across wide cockpits (co-pilot seat and cargo hold). Backed up automatically.
                      </div>
                    </div>
                    <button
                      disabled={busy || activeInstall.cockpitRangeExpanded}
                      onClick={() =>
                        runAction(async () => {
                          await window.dcsCam.expandCockpitRange(activeInstall.path);
                          return 'Expanded cockpit movement range in View.lua (with backup). Restart DCS if currently running.';
                        })
                      }
                      className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#232325] hover:bg-[#2C2C30] text-[#EDEDED] border border-[#EDEDED]/[0.1] cursor-pointer shrink-0 disabled:opacity-45"
                    >
                      {activeInstall.cockpitRangeExpanded ? 'Expanded' : 'Expand'}
                    </button>
                  </div>

                  <div className="p-4 rounded-xl bg-[#141415] border border-[#EDEDED]/[0.08] flex items-center justify-between gap-4">
                    <div>
                      <div className="text-xs font-medium text-[#EDEDED] flex items-center gap-2">
                        <ShieldAlert className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
                        Unbind clashing DCS camera keys
                        {activeInstall.cameraKeysUnbound && (
                          <CheckCircle2 className="w-4 h-4 text-[#4CC38A]" strokeWidth={1.5} />
                        )}
                      </div>
                      <div className="text-[11px] text-[#85858B] mt-1">
                        Stops DCS numpad and mouse camera keys from fighting Better Camera. Fully backed up to restore anytime.
                      </div>
                    </div>
                    <button
                      disabled={busy || activeInstall.cameraKeysUnbound}
                      onClick={() =>
                        runAction(async () => {
                          const res = await window.dcsCam.unbindDcsCameraKeys(activeInstall.path);
                          return `Backed up and unbound DCS camera keys across ${res.modifiedCount} profile(s).`;
                        })
                      }
                      className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#232325] hover:bg-[#2C2C30] text-[#EDEDED] border border-[#EDEDED]/[0.1] cursor-pointer shrink-0 disabled:opacity-45"
                    >
                      {activeInstall.cameraKeysUnbound ? 'Unbound' : 'Unbind keys'}
                    </button>
                  </div>

                  <div className="p-4 rounded-xl bg-[#141415] border border-[#EDEDED]/[0.08] flex items-center justify-between gap-4">
                    <div>
                      <div className="text-xs font-medium text-[#EDEDED] flex items-center gap-2">
                        <Monitor className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
                        Hide top camera bar in F4 (optional, single-player only)
                        {activeInstall.bookmarksBarHidden && (
                          <CheckCircle2 className="w-4 h-4 text-[#4CC38A]" strokeWidth={1.5} />
                        )}
                      </div>
                      <div className="text-[11px] text-[#85858B] mt-1">
                        Leave off if you fly multiplayer. Edits MenuBarBookmarksDialog.lua (may trip Integrity Check) and resets on DCS updates — you can re-apply or restore anytime in Setup.
                      </div>
                    </div>
                    <button
                      disabled={busy || !activeInstall.bookmarksBarPatchAvailable}
                      onClick={() =>
                        runAction(async () => {
                          if (activeInstall.bookmarksBarHidden) {
                            await window.dcsCam.restoreBookmarksBar(activeInstall.path);
                            return 'Restored original DCS MenuBarBookmarksDialog.lua (safe for multiplayer).';
                          }
                          await window.dcsCam.hideBookmarksBar(activeInstall.path);
                          return 'Hidden F4 top camera bar (original backed up). Restart DCS if running, and re-apply in Setup after DCS updates.';
                        })
                      }
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors duration-150 cursor-pointer shrink-0 disabled:opacity-45 ${
                        activeInstall.bookmarksBarHidden
                          ? 'bg-[#4CC38A]/15 text-[#4CC38A] border border-[#4CC38A]/30'
                          : 'bg-[#232325] hover:bg-[#2C2C30] text-[#EDEDED] border border-[#EDEDED]/[0.1]'
                      }`}
                    >
                      {activeInstall.bookmarksBarHidden ? 'Restore' : 'Hide bar'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200">
                  Go back to Step 1 and select your DCS Saved Games folder first.
                </div>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-sm font-medium text-[#EDEDED]">
                  Import starting camera views (optional)
                </h2>
                <p className="text-xs text-[#85858B] mt-1">
                  Starter views for <strong className="text-[#EDEDED] font-medium">{activeProfile.displayName}</strong> are ready ({activeProfile.presets.length} views), or you can import existing ones now.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <button
                  disabled={busy}
                  onClick={() =>
                    runAction(async () => {
                      const res = await importSnapViews();
                      return res.importedCount > 0
                        ? `Imported ${res.importedCount} DCS Snap View(s) into ${activeProfile.displayName}.`
                        : `No custom SnapViews.lua entries found for ${activeProfile.displayName}.`;
                    })
                  }
                  className="p-4 rounded-xl bg-[#141415] hover:bg-[#232325] border border-[#EDEDED]/[0.08] text-left space-y-2 transition-colors duration-150 cursor-pointer"
                >
                  <div className="text-xs font-medium text-[#EDEDED] flex items-center gap-2">
                    <Upload className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
                    Import DCS SnapViews.lua
                  </div>
                  <div className="text-[11px] text-[#85858B]">
                    Pulls your saved DCS cockpit snap views into Better Camera presets
                  </div>
                </button>

                <button
                  onClick={() => setShareOpen(true)}
                  className="p-4 rounded-xl bg-[#141415] hover:bg-[#232325] border border-[#EDEDED]/[0.08] text-left space-y-2 transition-colors duration-150 cursor-pointer"
                >
                  <div className="text-xs font-medium text-[#EDEDED] flex items-center gap-2">
                    <Share2 className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
                    Import shared profile or code
                  </div>
                  <div className="text-[11px] text-[#85858B]">
                    Load a <span className="font-mono-tabular">.dcs-cam.json</span> file or paste a <span className="font-mono-tabular">DCSBC1:</span> code
                  </div>
                </button>
              </div>

              <div className="p-3 rounded-xl bg-[#141415] border border-[#EDEDED]/[0.08] text-[11px] text-[#A1A1A6] flex items-center gap-2">
                <Info className="w-4 h-4 text-[#85858B] shrink-0" strokeWidth={1.5} />
                <span>
                  You can always capture new views with <kbd className="px-1.5 py-0.5 rounded-[4px] bg-[#232325] border border-[#EDEDED]/[0.1] font-mono-tabular text-[#EDEDED]">{keybinds.capturePreset?.[0]?.display ?? 'Alt+K'}</kbd> or share profiles later from Cameras.
                </span>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-sm font-medium text-[#EDEDED]">
                  Keybinds and startup behavior
                </h2>
                <p className="text-xs text-[#85858B] mt-1">
                  Choose how DCS Better Camera launches after today
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-[#141415] border border-[#EDEDED]/[0.08] text-[11px]">
                <div className="flex items-center justify-between text-[#A1A1A6]">
                  <span className="flex items-center gap-2">
                    <Keyboard className="w-4 h-4 text-[#85858B]" strokeWidth={1.5} />
                    Show / hide in-sim UI
                  </span>
                  <kbd className="font-mono-tabular px-2 py-0.5 rounded-[4px] bg-[#232325] border border-[#EDEDED]/[0.1] text-[#EDEDED]">
                    {keybinds.toggleOverlay?.[0]?.display ?? 'Alt+O'}
                  </kbd>
                </div>
                <div className="flex items-center justify-between text-[#A1A1A6]">
                  <span>Mouse look / zoom</span>
                  <kbd className="font-mono-tabular px-2 py-0.5 rounded-[4px] bg-[#232325] border border-[#EDEDED]/[0.1] text-[#EDEDED]">
                    {keybinds.mouseLookHold?.[0]?.display ?? 'Right Mouse'} + Scroll
                  </kbd>
                </div>
                <div className="flex items-center justify-between text-[#A1A1A6]">
                  <span>Save current view</span>
                  <kbd className="font-mono-tabular px-2 py-0.5 rounded-[4px] bg-[#232325] border border-[#EDEDED]/[0.1] text-[#EDEDED]">
                    {keybinds.capturePreset?.[0]?.display ?? 'Alt+K'}
                  </kbd>
                </div>
                <div className="flex items-center justify-between text-[#A1A1A6]">
                  <span>Return to active view</span>
                  <kbd className="font-mono-tabular px-2 py-0.5 rounded-[4px] bg-[#232325] border border-[#EDEDED]/[0.1] text-[#EDEDED]">
                    {keybinds.resetCamera?.[0]?.display ?? 'Alt+R'}
                  </kbd>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <button
                  onClick={() => setStartupChoice('tray')}
                  className={`p-4 rounded-xl border text-left cursor-pointer transition-colors duration-150 ${
                    startupChoice === 'tray'
                      ? 'bg-[#232325] border-sky-400/50'
                      : 'bg-[#141415] border-[#EDEDED]/[0.08] hover:border-[#EDEDED]/[0.16]'
                  }`}
                >
                  <div className="text-xs font-medium text-[#EDEDED]">
                    Start in system tray (default)
                  </div>
                  <div className="text-[11px] text-[#85858B] mt-1">
                    Runs quietly in the background. Press{' '}
                    <span className="text-[#EDEDED] font-mono-tabular">
                      {keybinds.toggleOverlay?.[0]?.display ?? 'Alt+O'}
                    </span>{' '}
                    inside DCS for Compact UI, or open Full UI from the tray icon.
                  </div>
                </button>

                <button
                  onClick={() => setStartupChoice('full')}
                  className={`p-4 rounded-xl border text-left cursor-pointer transition-colors duration-150 ${
                    startupChoice === 'full'
                      ? 'bg-[#232325] border-sky-400/50'
                      : 'bg-[#141415] border-[#EDEDED]/[0.08] hover:border-[#EDEDED]/[0.16]'
                  }`}
                >
                  <div className="text-xs font-medium text-[#EDEDED]">
                    Open full UI in taskbar
                  </div>
                  <div className="text-[11px] text-[#85858B] mt-1">
                    Opens the full camera manager window in the Windows taskbar on startup.
                  </div>
                </button>
              </div>

              <label className="p-3.5 rounded-xl bg-[#141415] border border-[#EDEDED]/[0.08] flex items-center justify-between gap-3 cursor-pointer hover:border-[#EDEDED]/[0.16] transition-colors duration-150">
                <div>
                  <div className="text-xs font-medium text-[#EDEDED]">
                    Auto-launch in system tray when DCS starts
                  </div>
                  <div className="text-[11px] text-[#85858B] mt-0.5">
                    Runs a lightweight background watcher at Windows sign-in so Better Camera opens in the tray whenever DCS.exe launches.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={autoLaunchWithDcs}
                  onChange={(e) => setAutoLaunchWithDcs(e.target.checked)}
                  className="accent-sky-400 cursor-pointer shrink-0"
                />
              </label>
            </div>
          )}
        </div>

        {/* Footer Nav */}
        <div className="px-6 py-4 border-t border-[#EDEDED]/[0.08] bg-[#0F0F10] flex items-center justify-between">
          <button
            disabled={step === 0}
            onClick={() => {
              setFeedback(null);
              setStep((s) => Math.max(0, s - 1));
            }}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#19191B] hover:bg-[#232325] border border-[#EDEDED]/[0.08] text-xs font-medium text-[#A1A1A6] hover:text-[#EDEDED] transition-colors duration-150 cursor-pointer disabled:opacity-40"
          >
            <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
            Back
          </button>

          {step < STEPS.length - 1 ? (
            <button
              onClick={() => {
                setFeedback(null);
                setStep((s) => Math.min(STEPS.length - 1, s + 1));
              }}
              className="flex items-center gap-2 px-4 py-1.5 rounded-lg bg-[#EDEDED] hover:bg-white text-[#0F0F10] font-medium text-xs shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] transition-colors duration-150 active:scale-[0.98] cursor-pointer"
            >
              Next
              <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
            </button>
          ) : (
            <div className="flex items-center gap-2">
              {startupChoice === 'tray' && (
                <button
                  onClick={() => finishSetup('tray', true)}
                  className="px-3 py-1.5 rounded-lg bg-[#19191B] hover:bg-[#232325] border border-[#EDEDED]/[0.1] text-xs font-medium text-[#EDEDED] transition-colors duration-150 cursor-pointer"
                >
                  Finish and hide to tray
                </button>
              )}
              <button
                onClick={() => finishSetup(startupChoice, false)}
                className="flex items-center gap-2 px-4 py-1.5 rounded-lg bg-[#EDEDED] hover:bg-white text-[#0F0F10] font-medium text-xs shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] transition-colors duration-150 active:scale-[0.98] cursor-pointer"
              >
                <Check className="w-4 h-4" strokeWidth={1.5} />
                {startupChoice === 'tray'
                  ? 'Finish and open compact UI'
                  : 'Finish and open full UI'}
              </button>
            </div>
          )}
        </div>
      </div>

      <ShareProfileModal
        open={shareOpen}
        initialTab="import"
        activeProfile={activeProfile}
        onClose={() => setShareOpen(false)}
        onImported={(res) => {
          setFeedback(
            `Imported ${res.totalCount} view(s) into ${res.displayName}.`
          );
        }}
      />
    </div>
  );
};
