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
          ? 'Installed! Existing Export.lua was backed up.'
          : 'Installed DCSBetterCamera scripts cleanly.'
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
      setStatusMessage('Uninstalled DCSBetterCamera scripts cleanly.');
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
        'Expanded cockpit 6DOF movement range in Config/View/View.lua (with backup). Restart DCS World for the wider range to take effect.'
      );
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? err.message : 'Failed to expand cockpit 6DOF range'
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
        'Restored default DCS View.lua cockpit 6DOF range. Restart DCS World for the change to take effect.'
      );
    } finally {
      setBusyPath(null);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-5">
      <div className="max-w-3xl mx-auto space-y-4">
        {/* DCS World Script Installer */}
        <section className="bg-[#121826] border border-slate-800/80 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h1 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <HardDriveDownload className="w-4 h-4 text-sky-400" />
                DCS World Integration
              </h1>
              <p className="text-xs text-slate-400 mt-0.5">
                Installs the camera script into your DCS Saved Games folder.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => updateSettings({ onboardingCompleted: false })}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-xs text-sky-300 cursor-pointer"
              >
                Setup Wizard
              </button>
              <button
                onClick={() => window.dcsCam.browseDcsPath()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                Browse
              </button>
              <button
                onClick={() => window.dcsCam.detectInstallations()}
                className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 cursor-pointer"
                title="Refresh"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {statusMessage && (
            <div className="px-3 py-2 rounded-lg bg-sky-500/10 border border-sky-500/30 text-xs text-sky-200">
              {statusMessage}
            </div>
          )}

          {installations.length > 0 ? (
            <div className="space-y-2">
              {installations.map((inst) => (
                <div
                  key={inst.id}
                  className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-slate-100">
                        {inst.label}
                      </span>
                      <span
                        className={`text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full ${
                          inst.status === 'installed'
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                            : inst.status === 'update_available'
                              ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                              : 'bg-slate-800 text-slate-400 border border-slate-700'
                        }`}
                      >
                        {inst.status.replace('_', ' ')}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono-tabular text-slate-500 truncate mt-0.5">
                      {inst.path}
                    </div>
                    {inst.status !== 'not_installed' && (
                      <div className="mt-2 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {inst.cameraKeysUnbound ? (
                            <>
                              <button
                                disabled={busyPath === inst.path}
                                onClick={() => handleRestoreKeys(inst.path)}
                                className="px-2.5 py-1 rounded-md bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[11px] cursor-pointer"
                              >
                                DCS Camera Keys Unbound • Restore Backup
                              </button>
                              <button
                                disabled={busyPath === inst.path || !inst.cameraKeysReady}
                                onClick={() => handleUnbindKeys(inst.path)}
                                title="Re-apply camera/snap-view unbinds from preserved backup"
                                className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] cursor-pointer disabled:opacity-50"
                              >
                                Re-apply Unbinds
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
                              className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] cursor-pointer disabled:opacity-50"
                            >
                              {inst.cameraKeysReady
                                ? 'Backup & Unbind DCS Camera Keys'
                                : 'Unbind DCS Keys (Start DCS once first)'}
                            </button>
                          )}
                          {inst.cockpitRangeExpanded ? (
                            <button
                              disabled={busyPath === inst.path}
                              onClick={() => handleRestoreRange(inst.path)}
                              title="Restore original DCS View.lua TrackIR translation limits"
                              className="px-2.5 py-1 rounded-md bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[11px] cursor-pointer"
                            >
                              Full Cockpit Range • Restore View.lua
                            </button>
                          ) : (
                            <button
                              disabled={busyPath === inst.path}
                              onClick={() => handleExpandRange(inst.path)}
                              title="Expands Saved Games Config/View/View.lua TrackIR gains so internal views reach the whole cockpit (e.g. First Officer seat)"
                              className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] cursor-pointer disabled:opacity-50"
                            >
                              Expand Cockpit 6DOF Range
                            </button>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500">
                          DCS loads input and View.lua files on startup — restart DCS after unbinding, expanding 6DOF range, or restoring.
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      disabled={busyPath === inst.path}
                      onClick={() => handleInstall(inst.path)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs cursor-pointer disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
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
                        className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 cursor-pointer"
                        title="Uninstall"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-6 text-center text-xs text-slate-400 border border-dashed border-slate-800 rounded-xl">
              No DCS Saved Games folder detected. Click <strong className="text-slate-200">Browse</strong> to select it.
            </div>
          )}
        </section>

        {/* Collapsible Submenu: Advanced / Testing / Diagnostics */}
        <section className="bg-[#121826] border border-slate-800/80 rounded-xl overflow-hidden">
          <button
            onClick={() => setShowAdvanced((v) => !v)}
            className="w-full px-5 py-3 flex items-center justify-between text-xs font-semibold text-slate-300 hover:bg-slate-800/40 cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Wrench className="w-3.5 h-3.5 text-slate-400" />
              Advanced & Diagnostics
            </span>
            {showAdvanced ? (
              <ChevronDown className="w-4 h-4 text-slate-400" />
            ) : (
              <ChevronRight className="w-4 h-4 text-slate-400" />
            )}
          </button>

          {showAdvanced && (
            <div className="p-5 pt-3 border-t border-slate-800/80 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Command TX Port
                  </label>
                  <input
                    type="number"
                    value={settings.txPort}
                    onChange={(e) =>
                      updateSettings({ txPort: parseInt(e.target.value, 10) || 16901 })
                    }
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono-tabular text-slate-200"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Telemetry RX Port
                  </label>
                  <input
                    type="number"
                    value={settings.rxPort}
                    onChange={(e) =>
                      updateSettings({ rxPort: parseInt(e.target.value, 10) || 16902 })
                    }
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono-tabular text-slate-200"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-slate-800/80 grid grid-cols-2 gap-y-1.5 text-xs">
                <span className="text-slate-400">Source / Aircraft</span>
                <span className="font-mono-tabular text-slate-200">
                  {telemetry.source.toUpperCase()} • {telemetry.aircraftName}
                </span>
                <span className="text-slate-400">Mode / Packets</span>
                <span className="font-mono-tabular text-slate-200">
                  {telemetry.activeMode} ({telemetry.attachMode}) • {telemetry.packetsReceived} pkts
                </span>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
