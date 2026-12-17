import React, { useEffect, useState } from 'react';
import { Download, ExternalLink, RefreshCw, X } from 'lucide-react';
import { summarizeReleaseNotes } from '../utils/releaseNotesMarkdown';
import { useAppStore } from '../store/useAppStore';

export const UpdateBanner: React.FC = () => {
  const {
    settings,
    updateStatus,
    downloadUpdate,
    installUpdate,
    openReleasePage,
    setActiveTab,
  } = useAppStore();
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);

  useEffect(() => {
    if (updateStatus.phase === 'downloaded') {
      setDismissedVersion(null);
    }
  }, [updateStatus.phase]);

  if (!settings.onboardingCompleted) return null;

  const isUpdatePhase =
    updateStatus.phase === 'available' ||
    updateStatus.phase === 'downloading' ||
    updateStatus.phase === 'downloaded';

  if (!isUpdatePhase) return null;
  if (
    updateStatus.phase === 'available' &&
    updateStatus.latestVersion &&
    dismissedVersion === updateStatus.latestVersion
  ) {
    return null;
  }

  const versionLabel = updateStatus.latestVersion
    ? `v${updateStatus.latestVersion}`
    : 'New version';

  const isReady = updateStatus.phase === 'downloaded';
  const isDownloading = updateStatus.phase === 'downloading';

  return (
    <div
      className={`shrink-0 border-b px-4 py-2 flex items-center justify-between gap-3 ${
        isReady
          ? 'bg-emerald-500/15 border-emerald-400/35'
          : 'bg-sky-500/12 border-sky-400/35'
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <span
          className={`w-2 h-2 rounded-full shrink-0 ${
            isReady ? 'bg-emerald-400' : 'bg-sky-400 animate-pulse'
          }`}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-xs font-medium text-[#EDEDED]">
            <span className="truncate">
              {isReady
                ? `Update ${versionLabel} is ready to install`
                : isDownloading
                  ? `Downloading update ${versionLabel} (${updateStatus.downloadPercent ?? 0}%)`
                  : `Update ${versionLabel} is available`}
            </span>
          </div>
          {!settings.compactMode &&
            updateStatus.phase === 'available' &&
            updateStatus.releaseNotes && (
              <div className="text-[11px] text-[#A1A1A6] truncate">
                {summarizeReleaseNotes(updateStatus.releaseNotes)}
              </div>
            )}
          {isDownloading && (
            <div className="mt-1 w-full max-w-xs h-1 rounded-full bg-[#19191B] overflow-hidden">
              <div
                className="h-full bg-sky-400 transition-[width] duration-150"
                style={{ width: `${updateStatus.downloadPercent ?? 0}%` }}
              />
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {isReady ? (
          <button
            onClick={installUpdate}
            className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-[#0F0F10] text-xs font-semibold transition-colors duration-150 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" strokeWidth={2} />
            Restart to update
          </button>
        ) : updateStatus.phase === 'available' ? (
          <>
            {updateStatus.isPortable ? (
              <button
                onClick={openReleasePage}
                className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-sky-400 hover:bg-sky-300 text-[#0F0F10] text-xs font-semibold transition-colors duration-150 cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" strokeWidth={2} />
                Download
              </button>
            ) : (
              <button
                onClick={downloadUpdate}
                className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-sky-400 hover:bg-sky-300 text-[#0F0F10] text-xs font-semibold transition-colors duration-150 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" strokeWidth={2} />
                Update now
              </button>
            )}
            {!settings.compactMode && (
              <button
                onClick={() => setActiveTab('settings')}
                className="px-2 py-1 rounded-lg text-[11px] font-medium text-[#A1A1A6] hover:text-[#EDEDED] hover:bg-[#232325] transition-colors duration-150 cursor-pointer"
              >
                Details
              </button>
            )}
            <button
              onClick={() =>
                setDismissedVersion(updateStatus.latestVersion ?? 'dismissed')
              }
              title="Dismiss for now"
              className="p-1 rounded-[6px] text-[#85858B] hover:text-[#EDEDED] hover:bg-[#232325] transition-colors duration-150 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
};
