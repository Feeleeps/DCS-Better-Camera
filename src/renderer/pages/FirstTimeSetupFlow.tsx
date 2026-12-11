import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  FolderOpen,
  HardDriveDownload,
  Keyboard,
  Maximize2,
  Monitor,
  RefreshCw,
  Share2,
  ShieldAlert,
  Sparkles,
  Upload,
} from 'lucide-react';
import { StartupMode } from '../../shared/types';
import { useAppStore } from '../store/useAppStore';
import { AppLogo } from '../components/AppLogo';
import { ShareProfileModal } from '../components/ShareProfileModal';

const STEPS = [
  { id: 0, title: 'DCS Folder' },
  { id: 1, title: 'Scripts & Range' },
  { id: 2, title: 'Camera Views' },
  { id: 3, title: 'Controls & Startup' },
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
      setFeedback(err instanceof Error ? err.message : 'Action failed.');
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
    });
    setActiveTab('cameras');
    if (tuckToTray) {
      setTimeout(() => {
        window.dcsCam.toggleOverlay(false);
      }, 60);
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col items-center justify-center p-6 overflow-y-auto bg-[#0B0F17]">
      <div className="w-full max-w-2xl bg-[#121826] border border-slate-800/90 rounded-2xl shadow-2xl overflow-hidden flex flex-col">
        {/* Header & Stepper */}
        <div className="px-6 py-5 border-b border-slate-800/80 bg-[#0F1522]/70 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <AppLogo className="w-9 h-9 shrink-0" />
              <div>
                <h1 className="text-base font-bold text-slate-100">
                  Welcome to DCS Better Camera
                </h1>
                <p className="text-xs text-slate-400">
                  First-time setup — takes about 30 seconds.
                </p>
              </div>
            </div>
            <button
              onClick={() => finishSetup('tray', false)}
              className="text-xs text-slate-500 hover:text-slate-300 cursor-pointer"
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
                  className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-left text-[11px] transition-colors cursor-pointer ${
                    current
                      ? 'bg-sky-500/15 border-sky-500/40 text-sky-200 font-semibold'
                      : done
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                        : 'bg-slate-900/70 border-slate-800 text-slate-500 hover:text-slate-300'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] shrink-0 ${
                      current
                        ? 'bg-sky-500 text-slate-950 font-bold'
                        : done
                          ? 'bg-emerald-500/25 text-emerald-300'
                          : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {done ? <Check className="w-2.5 h-2.5" /> : s.id + 1}
                  </span>
                  <span className="truncate">{s.title}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Step Content */}
        <div className="p-6 space-y-4 min-h-[300px]">
          {feedback && (
            <div className="px-3.5 py-2.5 rounded-xl bg-sky-500/10 border border-sky-500/30 text-xs text-sky-200">
              {feedback}
            </div>
          )}

          {step === 0 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">
                    1. Locate your DCS Saved Games folder
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Used to install the camera Lua hook, read Snap Views, and back up keybinds.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => window.dcsCam.browseDcsPath()}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Browse...
                  </button>
                  <button
                    onClick={() => window.dcsCam.detectInstallations()}
                    title="Re-scan folders"
                    className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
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
                        className={`w-full p-3 rounded-xl border text-left flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                          selected
                            ? 'bg-sky-500/10 border-sky-500/50'
                            : 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-100">
                            {inst.label}
                          </div>
                          <div className="text-[11px] font-mono-tabular text-slate-400 truncate mt-0.5">
                            {inst.path}
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-medium shrink-0 ${
                            inst.status === 'installed'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : inst.status === 'update_available'
                                ? 'bg-amber-500/15 text-amber-300'
                                : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {inst.status === 'installed'
                            ? 'Scripts Installed'
                            : inst.status === 'update_available'
                              ? 'Update Available'
                              : 'Not Installed'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="p-5 text-center text-xs text-slate-400 border border-dashed border-slate-800 rounded-xl">
                  No DCS Saved Games folder detected automatically. Click{' '}
                  <strong className="text-slate-200">Browse...</strong> to select it.
                </div>
              )}

              <div className="p-3 rounded-xl bg-slate-900/60 border border-slate-800 flex items-start gap-2.5 text-xs text-slate-400">
                <Monitor className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                <span>
                  For the <strong className="text-slate-200">{keybinds.toggleOverlay?.display ?? 'Alt+O'}</strong>{' '}
                  overlay to appear inside DCS World, keep DCS <strong className="text-slate-200">Full Screen</strong> unchecked (Borderless / Windowed).
                </span>
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-3.5">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  2. Install Camera Scripts & Optional Cockpit Helpers
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {activeInstall
                    ? `Target: ${activeInstall.path}`
                    : 'Select a DCS folder in Step 1 first.'}
                </p>
              </div>

              {activeInstall ? (
                <div className="space-y-2.5">
                  {/* Install scripts */}
                  <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-xs font-semibold text-slate-100 flex items-center gap-2">
                        <HardDriveDownload className="w-3.5 h-3.5 text-sky-400" />
                        Install DCS Camera Hook & Export Script
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Required for 6DOF cockpit & external camera control. Safely chains with existing Export.lua scripts.
                      </div>
                    </div>
                    <button
                      disabled={busy}
                      onClick={() =>
                        runAction(async () => {
                          const res = await window.dcsCam.installDcsScript(activeInstall.path);
                          return res.backupPath
                            ? 'Scripts installed (existing Export.lua backed up).'
                            : 'Scripts installed cleanly.';
                        })
                      }
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer shrink-0 disabled:opacity-50 ${
                        activeInstall.status === 'installed'
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                          : 'bg-sky-500 hover:bg-sky-400 text-slate-950'
                      }`}
                    >
                      {activeInstall.status === 'installed'
                        ? 'Reinstall'
                        : activeInstall.status === 'update_available'
                          ? 'Update'
                          : 'Install'}
                    </button>
                  </div>

                  {/* Expand 6DOF cockpit range */}
                  <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-xs font-semibold text-slate-100 flex items-center gap-2">
                        <Maximize2 className="w-3.5 h-3.5 text-sky-400" />
                        Expand Cockpit 6DOF Movement Range
                        {activeInstall.cockpitRangeExpanded && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Recommended for moving freely across wide cockpits (e.g., co-pilot seat / cargo hold). Backed up automatically.
                      </div>
                    </div>
                    <button
                      disabled={busy || activeInstall.cockpitRangeExpanded}
                      onClick={() =>
                        runAction(async () => {
                          await window.dcsCam.expandCockpitRange(activeInstall.path);
                          return 'Expanded cockpit 6DOF limits in View.lua (with backup). Restart DCS if currently running.';
                        })
                      }
                      className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      {activeInstall.cockpitRangeExpanded ? 'Expanded' : 'Expand'}
                    </button>
                  </div>

                  {/* Unbind DCS camera keys */}
                  <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-xs font-semibold text-slate-100 flex items-center gap-2">
                        <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
                        Unbind Clashing DCS Camera Keys
                        {activeInstall.cameraKeysUnbound && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Stops DCS Numpad / mouse camera keys from fighting Better Camera. Fully backed up to restore anytime.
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
                      className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      {activeInstall.cameraKeysUnbound ? 'Unbound' : 'Unbind Keys'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
                  Go back to Step 1 and select your DCS Saved Games folder first.
                </div>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  3. Import Starting Camera Views (Optional)
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Starter views for <strong className="text-slate-200">{activeProfile.displayName}</strong> are already ready ({activeProfile.presets.length} views), or you can import existing ones now.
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
                  className="p-4 rounded-xl bg-slate-900/80 hover:bg-slate-800/80 border border-slate-800 text-left space-y-1.5 cursor-pointer"
                >
                  <div className="text-xs font-semibold text-sky-300 flex items-center gap-2">
                    <Upload className="w-4 h-4" />
                    Import DCS SnapViews.lua
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Pulls your saved DCS cockpit snap views into Better Camera presets.
                  </div>
                </button>

                <button
                  onClick={() => setShareOpen(true)}
                  className="p-4 rounded-xl bg-slate-900/80 hover:bg-slate-800/80 border border-slate-800 text-left space-y-1.5 cursor-pointer"
                >
                  <div className="text-xs font-semibold text-emerald-300 flex items-center gap-2">
                    <Share2 className="w-4 h-4" />
                    Import Shared Profile / Code
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Load a <span className="font-mono-tabular">.dcs-cam.json</span> file or paste a <span className="font-mono-tabular">DCSBC1:</span> share code.
                  </div>
                </button>
              </div>

              <div className="p-3 rounded-xl bg-slate-900/60 border border-slate-800 text-[11px] text-slate-400 flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>
                  You can always import, capture new views with <strong className="text-slate-200">{keybinds.capturePreset?.display ?? 'Alt+K'}</strong>, or share profiles later from the Cameras page.
                </span>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  4. Keybinds & Startup Behavior
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Choose how DCS Better Camera launches after today.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-slate-900/70 border border-slate-800 text-[11px]">
                <div className="flex items-center justify-between text-slate-300">
                  <span className="flex items-center gap-1.5 text-slate-400">
                    <Keyboard className="w-3.5 h-3.5 text-sky-400" />
                    Show / Hide In-Sim UI
                  </span>
                  <span className="font-mono-tabular px-1.5 py-0.5 rounded bg-slate-800 text-slate-200">
                    {keybinds.toggleOverlay?.display ?? 'Alt+O'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-300">
                  <span className="text-slate-400">Mouse Look / Zoom</span>
                  <span className="font-mono-tabular px-1.5 py-0.5 rounded bg-slate-800 text-slate-200">
                    {keybinds.mouseLookHold?.display ?? 'Right Mouse'} + Scroll
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-300">
                  <span className="text-slate-400">Capture Current View</span>
                  <span className="font-mono-tabular px-1.5 py-0.5 rounded bg-slate-800 text-slate-200">
                    {keybinds.capturePreset?.display ?? 'Alt+K'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-300">
                  <span className="text-slate-400">Reset Active View</span>
                  <span className="font-mono-tabular px-1.5 py-0.5 rounded bg-slate-800 text-slate-200">
                    {keybinds.resetCamera?.display ?? 'Alt+R'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  onClick={() => setStartupChoice('tray')}
                  className={`p-3.5 rounded-xl border text-left cursor-pointer transition-colors ${
                    startupChoice === 'tray'
                      ? 'bg-sky-500/15 border-sky-500/50'
                      : 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="text-xs font-semibold text-slate-100">
                    Start in System Tray (Default)
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">
                    Runs quietly in the background. Press{' '}
                    <strong className="text-slate-200">
                      {keybinds.toggleOverlay?.display ?? 'Alt+O'}
                    </strong>{' '}
                    inside DCS to fade Compact UI in/out, or open Full UI from the tray icon.
                  </div>
                </button>

                <button
                  onClick={() => setStartupChoice('full')}
                  className={`p-3.5 rounded-xl border text-left cursor-pointer transition-colors ${
                    startupChoice === 'full'
                      ? 'bg-sky-500/15 border-sky-500/50'
                      : 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="text-xs font-semibold text-slate-100">
                    Open Full UI in Taskbar
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">
                    Always opens the full camera manager window in the Windows taskbar on startup.
                  </div>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer Nav */}
        <div className="px-6 py-4 border-t border-slate-800/80 bg-[#0F1522]/70 flex items-center justify-between">
          <button
            disabled={step === 0}
            onClick={() => {
              setFeedback(null);
              setStep((s) => Math.max(0, s - 1));
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-300 cursor-pointer disabled:opacity-40"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back
          </button>

          {step < STEPS.length - 1 ? (
            <button
              onClick={() => {
                setFeedback(null);
                setStep((s) => Math.min(STEPS.length - 1, s + 1));
              }}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs cursor-pointer"
            >
              Next
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <div className="flex items-center gap-2">
              {startupChoice === 'tray' && (
                <button
                  onClick={() => finishSetup('tray', true)}
                  className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                >
                  Finish & Hide to Tray
                </button>
              )}
              <button
                onClick={() => finishSetup(startupChoice, false)}
                className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                {startupChoice === 'tray'
                  ? 'Finish & Open Compact UI'
                  : 'Finish & Open Full UI'}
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
