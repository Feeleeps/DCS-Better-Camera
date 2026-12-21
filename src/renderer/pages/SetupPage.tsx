import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FolderOpen,
  HardDriveDownload,
  RefreshCw,
  Trash2,
  Wrench,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

const INSTALL_STATUS_LABELS: Record<string, string> = {
  installed: 'Installed',
  update_available: 'Update available',
  not_installed: 'Not installed',
};

export const SetupPage: React.FC = () => {
  const { installations, settings, telemetry, updateSettings } = useAppStore();
  const [busyPath, setBusyPath] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const handleInstall = async (dcsPath: string) => {
    setBusyPath(dcsPath);
    setStatusMessage(null);
    try {
      const res = await window.dcsCam.installDcsScript(dcsPath);
      setStatusMessage(
        res.backupPath
          ? 'Installed. Existing Export.lua was backed up.'
          : 'Installed DCSBetterCamera scripts.'
      );
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? err.message : 'Failed to install script'
      );
    } finally {
      setBusyPath(null);
    }
  };

  const handleUninstall = async (dcsPath: string) => {
    setBusyPath(dcsPath);
    setStatusMessage(null);
    try {
      await window.dcsCam.uninstallDcsScript(dcsPath);
      setStatusMessage('Uninstalled DCSBetterCamera scripts.');
    } finally {
      setBusyPath(null);
    }
  };

  const handleUnbindKeys = async (dcsPath: string) => {
    setBusyPath(dcsPath);
    setStatusMessage(null);
    try {
      const res = await window.dcsCam.unbindDcsCameraKeys(dcsPath);
      setStatusMessage(
        `Backed up and unbound default DCS camera keys across ${res.modifiedCount} input profile(s). If DCS World is running, restart DCS World for the changes to take effect.`
      );
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? err.message : 'Failed to unbind DCS camera keys'
      );
    } finally {
      setBusyPath(null);
    }
  };

  const handleRestoreKeys = async (dcsPath: string) => {
    setBusyPath(dcsPath);
    setStatusMessage(null);
    try {
      const res = await window.dcsCam.restoreDcsCameraKeys(dcsPath);
      setStatusMessage(
        `Restored ${res.restoredCount} original DCS input file(s) from backup. If DCS World is running, restart DCS World for the changes to take effect.`
      );
    } finally {
      setBusyPath(null);
    }
  };

  const handleExpandRange = async (dcsPath: string) => {
    setBusyPath(dcsPath);
    setStatusMessage(null);
    try {
      await window.dcsCam.expandCockpitRange(dcsPath);
      setStatusMessage(
        'Expanded cockpit movement range in Config/View/View.lua (with backup). Restart DCS World for the wider range to take effect.'
      );
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? err.message : 'Failed to expand cockpit movement range'
      );
    } finally {
      setBusyPath(null);
    }
  };

  const handleRestoreRange = async (dcsPath: string) => {
    setBusyPath(dcsPath);
    setStatusMessage(null);
    try {
      await window.dcsCam.restoreCockpitRange(dcsPath);
      setStatusMessage(
        'Restored default DCS View.lua cockpit movement range. Restart DCS World for the change to take effect.'
      );
    } finally {
      setBusyPath(null);
    }
  };

  const handleHideBookmarksBar = async (dcsPath: string) => {
    setBusyPath(dcsPath);
    setStatusMessage(null);
    try {
      await window.dcsCam.hideBookmarksBar(dcsPath);
      setStatusMessage(
        'Hidden the top F4 camera toolbar in DCS (single-player / non-IC patch, original backed up). Restart DCS World for it to take effect. Re-apply here after DCS updates.'
      );
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? err.message : 'Failed to hide F4 top camera toolbar'
      );
    } finally {
      setBusyPath(null);
    }
  };

  const handleRestoreBookmarksBar = async (dcsPath: string) => {
    setBusyPath(dcsPath);
    setStatusMessage(null);
    try {
      await window.dcsCam.restoreBookmarksBar(dcsPath);
      setStatusMessage(
        'Restored original DCS MenuBarBookmarksDialog.lua (safe for multiplayer Integrity Check). Restart DCS World for it to take effect.'
      );
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? err.message : 'Failed to restore F4 top camera toolbar'
      );
    } finally {
      setBusyPath(null);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 bg-[#141415]">
      <div className="max-w-3xl mx-auto space-y-4">
        {/* DCS World Script Installer */}
        <section className="bg-[#19191B] border border-[#EDEDED]/[0.08] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h1 className="text-sm font-medium text-[#EDEDED] flex items-center gap-2">
                <HardDriveDownload className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
                DCS World setup
              </h1>
              <p className="text-xs text-[#85858B] mt-1">
                Installs the camera script into your DCS Saved Games folder
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => updateSettings({ onboardingCompleted: false })}
                className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#232325] hover:bg-[#2C2C30] border border-[#EDEDED]/[0.1] text-xs font-medium text-[#EDEDED] transition-colors duration-150 cursor-pointer"
              >
                Run setup wizard
              </button>
              <button
                onClick={() => window.dcsCam.browseDcsPath()}
                className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#141415] hover:bg-[#232325] border border-[#EDEDED]/[0.08] text-xs font-medium text-[#A1A1A6] hover:text-[#EDEDED] transition-colors duration-150 cursor-pointer"
              >
                <FolderOpen className="w-4 h-4" strokeWidth={1.5} />
                Browse
              </button>
              <button
                onClick={() => window.dcsCam.detectInstallations()}
                className="p-2 rounded-lg bg-[#141415] hover:bg-[#232325] border border-[#EDEDED]/[0.08] text-[#A1A1A6] hover:text-[#EDEDED] transition-colors duration-150 cursor-pointer"
                title="Refresh"
              >
                <RefreshCw className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>
          </div>

          {statusMessage && (
            <div className="px-3 py-2 rounded-lg bg-sky-500/10 border border-sky-500/25 text-xs text-sky-200">
              {statusMessage}
            </div>
          )}

          {installations.length > 0 ? (
            <div className="space-y-3">
              {installations.map((inst) => (
                <div
                  key={inst.id}
                  className="p-4 rounded-xl bg-[#141415] border border-[#EDEDED]/[0.08] flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-[#EDEDED]">
                        {inst.label}
                      </span>
                      <span className="flex items-center gap-1.5 text-[11px] font-mono-tabular text-[#85858B]">
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            inst.status === 'installed'
                              ? 'bg-[#4CC38A]'
                              : inst.status === 'update_available'
                                ? 'bg-[#F59E0B]'
                                : 'bg-[#52525B]'
                          }`}
                        />
                        {INSTALL_STATUS_LABELS[inst.status] ?? inst.status}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono-tabular text-[#85858B] truncate mt-1">
                      {inst.path}
                    </div>
                    {inst.status !== 'not_installed' && (
                      <div className="mt-3 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          {inst.cameraKeysUnbound ? (
                            <>
                              <button
                                disabled={busyPath === inst.path}
                                onClick={() => handleRestoreKeys(inst.path)}
                                title="Restores original DCS camera keys while keeping any non-camera keybinds you added since"
                                className="px-2.5 py-1 rounded-[6px] bg-[#4CC38A]/10 hover:bg-[#4CC38A]/20 text-[#4CC38A] border border-[#4CC38A]/30 text-[11px] font-medium transition-colors duration-150 cursor-pointer"
                              >
                                Restore backed-up DCS keys
                              </button>
                              <button
                                disabled={busyPath === inst.path || !inst.cameraKeysReady}
                                onClick={() => handleUnbindKeys(inst.path)}
                                title="Re-apply camera and snap-view unbinds from preserved backup"
                                className="px-2.5 py-1 rounded-[6px] bg-[#232325] hover:bg-[#2C2C30] text-[#EDEDED] border border-[#EDEDED]/[0.1] text-[11px] font-medium transition-colors duration-150 cursor-pointer disabled:opacity-45"
                              >
                                Re-apply unbinds
                              </button>
                            </>
                          ) : (
                            <button
                              disabled={busyPath === inst.path || !inst.cameraKeysReady}
                              onClick={() => handleUnbindKeys(inst.path)}
                              title={
                                inst.cameraKeysReady
                                  ? 'Backs up Config/Input and unbinds conflicting DCS camera keys'
                                  : 'Start DCS once after installing so camera_view_keys.json is generated'
                              }
                              className="px-2.5 py-1 rounded-[6px] bg-[#232325] hover:bg-[#2C2C30] text-[#EDEDED] border border-[#EDEDED]/[0.1] text-[11px] font-medium transition-colors duration-150 cursor-pointer disabled:opacity-45"
                            >
                              {inst.cameraKeysReady
                                ? 'Unbind conflicting DCS camera keys'
                                : 'Unbind DCS keys (launch DCS once first)'}
                            </button>
                          )}
                          {inst.cockpitRangeExpanded ? (
                            <button
                              disabled={busyPath === inst.path}
                              onClick={() => handleRestoreRange(inst.path)}
                              title="Restore original DCS View.lua cockpit movement limits"
                              className="px-2.5 py-1 rounded-[6px] bg-[#4CC38A]/10 hover:bg-[#4CC38A]/20 text-[#4CC38A] border border-[#4CC38A]/30 text-[11px] font-medium transition-colors duration-150 cursor-pointer"
                            >
                              Restore cockpit range
                            </button>
                          ) : (
                            <button
                              disabled={busyPath === inst.path}
                              onClick={() => handleExpandRange(inst.path)}
                              title="Expands Saved Games Config/View/View.lua limits so cockpit views can move further around the cockpit"
                              className="px-2.5 py-1 rounded-[6px] bg-[#232325] hover:bg-[#2C2C30] text-[#EDEDED] border border-[#EDEDED]/[0.1] text-[11px] font-medium transition-colors duration-150 cursor-pointer disabled:opacity-45"
                            >
                              Expand cockpit range
                            </button>
                          )}
                          {inst.bookmarksBarHidden ? (
                            <button
                              disabled={busyPath === inst.path || !inst.bookmarksBarPatchAvailable}
                              onClick={() => handleRestoreBookmarksBar(inst.path)}
                              title="Restores the original DCS MenuBarBookmarksDialog.lua (safe for multiplayer Integrity Check)"
                              className="px-2.5 py-1 rounded-[6px] bg-[#4CC38A]/10 hover:bg-[#4CC38A]/20 text-[#4CC38A] border border-[#4CC38A]/30 text-[11px] font-medium transition-colors duration-150 cursor-pointer disabled:opacity-45"
                            >
                              Restore F4 top bar
                            </button>
                          ) : (
                            <button
                              disabled={busyPath === inst.path || !inst.bookmarksBarPatchAvailable}
                              onClick={() => handleHideBookmarksBar(inst.path)}
                              title={
                                inst.bookmarksBarPatchAvailable
                                  ? 'Single-player only: patches DCS MenuBarBookmarksDialog.lua to hide the grey toolbar in F4. May trip multiplayer Integrity Check and resets after DCS updates.'
                                  : 'Could not locate DCS Scripts/UI/View/MenuBarBookmarksDialog.lua'
                              }
                              className="px-2.5 py-1 rounded-[6px] bg-[#232325] hover:bg-[#2C2C30] text-[#EDEDED] border border-[#EDEDED]/[0.1] text-[11px] font-medium transition-colors duration-150 cursor-pointer disabled:opacity-45"
                            >
                              Hide F4 top bar (SP only)
                            </button>
                          )}
                        </div>
                        <p className="text-[11px] text-[#85858B]">
                          Restart DCS after changing keys, cockpit range, or the F4 top bar. The F4 top bar option edits a core DCS file (may trip multiplayer Integrity Check) and should be re-applied here after DCS updates.
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      disabled={busyPath === inst.path}
                      onClick={() => handleInstall(inst.path)}
                      className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#EDEDED] hover:bg-white text-[#0F0F10] font-medium text-xs shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] transition-colors duration-150 active:scale-[0.98] cursor-pointer disabled:opacity-45"
                    >
                      <CheckCircle2 className="w-4 h-4" strokeWidth={1.5} />
                      {inst.status === 'installed'
                        ? 'Reinstall'
                        : inst.status === 'update_available'
                          ? 'Update'
                          : 'Install'}
                    </button>

                    {inst.status !== 'not_installed' && (
                      <button
                        disabled={busyPath === inst.path}
                        onClick={() => handleUninstall(inst.path)}
                        className="p-2 rounded-lg bg-[#E5484D]/10 hover:bg-[#E5484D]/20 text-[#E5484D] border border-[#E5484D]/25 transition-colors duration-150 cursor-pointer"
                        title="Uninstall"
                      >
                        <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-6 text-center text-xs text-[#85858B] border border-dashed border-[#EDEDED]/[0.1] rounded-xl">
              No DCS Saved Games folder detected — click <strong className="text-[#EDEDED] font-medium">Browse</strong> to select it
            </div>
          )}
        </section>

        {/* Collapsible Submenu: Advanced / Testing / Diagnostics */}
        <section className="bg-[#19191B] border border-[#EDEDED]/[0.08] rounded-xl overflow-hidden">
          <button
            onClick={() => setShowAdvanced((v) => !v)}
            className="w-full px-5 py-3 flex items-center justify-between text-xs font-medium text-[#EDEDED] hover:bg-[#232325]/60 transition-colors duration-150 cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Wrench className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
              Advanced and diagnostics
            </span>
            {showAdvanced ? (
              <ChevronDown className="w-4 h-4 text-[#85858B]" strokeWidth={1.5} />
            ) : (
              <ChevronRight className="w-4 h-4 text-[#85858B]" strokeWidth={1.5} />
            )}
          </button>

          {showAdvanced && (
            <div className="p-5 pt-4 border-t border-[#EDEDED]/[0.08] space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-[#A1A1A6] mb-1">
                    Command TX port
                  </label>
                  <input
                    type="number"
                    value={settings.txPort}
                    onChange={(e) =>
                      updateSettings({ txPort: parseInt(e.target.value, 10) || 16901 })
                    }
                    className="w-full bg-[#141415] border border-[#EDEDED]/[0.08] rounded-lg px-3 py-1.5 text-xs font-mono-tabular text-[#EDEDED] focus:outline-none focus:border-[#EDEDED]/[0.24]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#A1A1A6] mb-1">
                    Telemetry RX port
                  </label>
                  <input
                    type="number"
                    value={settings.rxPort}
                    onChange={(e) =>
                      updateSettings({ rxPort: parseInt(e.target.value, 10) || 16902 })
                    }
                    className="w-full bg-[#141415] border border-[#EDEDED]/[0.08] rounded-lg px-3 py-1.5 text-xs font-mono-tabular text-[#EDEDED] focus:outline-none focus:border-[#EDEDED]/[0.24]"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-[#EDEDED]/[0.08] grid grid-cols-2 gap-y-2 text-xs">
                <span className="text-[#85858B]">Source / aircraft</span>
                <span className="font-mono-tabular text-[#EDEDED]">
                  {telemetry.source} / {telemetry.aircraftName}
                </span>
                <span className="text-[#85858B]">Mode / packets</span>
                <span className="font-mono-tabular text-[#EDEDED]">
                  {telemetry.activeMode} ({telemetry.attachMode}) / {telemetry.packetsReceived} pkts
                </span>
              </div>

              <div className="pt-3 border-t border-[#EDEDED]/[0.08] flex items-center justify-between gap-3">
                <div className="text-[11px] text-[#85858B]">
                  Crash and event log (auto-rotates, max 1 MB total)
                </div>
                <button
                  type="button"
                  onClick={() => window.dcsCam.openLogFolder?.()}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#232325] hover:bg-[#2C2C30] border border-[#EDEDED]/[0.1] text-xs font-medium text-[#EDEDED] transition-colors duration-150 cursor-pointer shrink-0"
                >
                  <FolderOpen className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Open log folder
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
