import { app, shell } from 'electron';
import { EventEmitter } from 'events';
import { autoUpdater, UpdateInfo } from 'electron-updater';
import { createDefaultUpdateStatus } from '../../shared/defaults';
import { AppUpdateStatus } from '../../shared/types';

export const GITHUB_RELEASES_URL =
  'https://github.com/Feeleeps/DCS-Better-Camera/releases/latest';

export function formatReleaseNotes(
  notes: UpdateInfo['releaseNotes'] | undefined
): string | null {
  if (!notes) return null;
  if (typeof notes === 'string') {
    const trimmed = notes.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return trimmed ? trimmed.slice(0, 320) : null;
  }
  if (Array.isArray(notes)) {
    const parts = notes
      .map((n) => (typeof n?.note === 'string' ? n.note.replace(/<[^>]+>/g, ' ').trim() : ''))
      .filter(Boolean);
    if (parts.length === 0) return null;
    return parts.join(' ').replace(/\s+/g, ' ').trim().slice(0, 320);
  }
  return null;
}

export function sanitizeUpdateError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/404|Cannot find latest\.yml/i.test(msg)) {
    return 'No published release manifest (latest.yml) found on GitHub yet.';
  }
  if (/ENOTFOUND|EAI_AGAIN|ERR_INTERNET_DISCONNECTED|ETIMEDOUT|ECONNREFUSED/i.test(msg)) {
    return 'Unable to reach GitHub. Check your internet connection.';
  }
  const firstLine = msg.split(/\r?\n/)[0]?.trim() || 'Update check failed.';
  return firstLine.slice(0, 180);
}

export class AppUpdaterService extends EventEmitter {
  private status: AppUpdateStatus;
  private initialized = false;
  private manualRequest = false;
  private checkInFlight = false;

  constructor() {
    super();
    const version = app.getVersion() || '1.0.0';
    this.status = {
      ...createDefaultUpdateStatus(version),
      isPortable: Boolean(process.env.PORTABLE_EXECUTABLE_FILE),
      releaseUrl: GITHUB_RELEASES_URL,
    };
  }

  init(): void {
    if (this.initialized) return;
    this.initialized = true;

    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowPrerelease = false;

    autoUpdater.on('checking-for-update', () => {
      this.setStatus({
        phase: 'checking',
        error: null,
        downloadPercent: null,
      });
    });

    autoUpdater.on('update-available', (info: UpdateInfo) => {
      this.checkInFlight = false;
      this.setStatus({
        phase: 'available',
        latestVersion: info.version,
        releaseNotes: formatReleaseNotes(info.releaseNotes),
        downloadPercent: null,
        lastCheckedAt: new Date().toISOString(),
        error: null,
      });
    });

    autoUpdater.on('update-not-available', (info: UpdateInfo) => {
      this.checkInFlight = false;
      this.setStatus({
        phase: this.manualRequest ? 'up_to_date' : 'idle',
        latestVersion: info?.version ?? this.status.currentVersion,
        releaseNotes: null,
        downloadPercent: null,
        lastCheckedAt: new Date().toISOString(),
        error: null,
      });
    });

    autoUpdater.on('download-progress', (progress) => {
      const pct = Math.max(0, Math.min(100, Math.round(progress.percent)));
      if (this.status.phase !== 'downloading' || this.status.downloadPercent !== pct) {
        this.setStatus({
          phase: 'downloading',
          downloadPercent: pct,
          error: null,
        });
      }
    });

    autoUpdater.on('update-downloaded', (info: UpdateInfo) => {
      this.setStatus({
        phase: 'downloaded',
        latestVersion: info?.version ?? this.status.latestVersion,
        downloadPercent: 100,
        error: null,
      });
    });

    autoUpdater.on('error', (err) => {
      this.checkInFlight = false;
      if (!this.manualRequest && this.status.phase === 'checking') {
        // Do not alarm offline users during background startup checks
        this.setStatus({ phase: 'idle', error: null, downloadPercent: null });
        return;
      }
      this.setStatus({
        phase: 'error',
        downloadPercent: null,
        error: sanitizeUpdateError(err),
      });
    });
  }

  private setStatus(partial: Partial<AppUpdateStatus>): void {
    this.status = { ...this.status, ...partial };
    this.emit('status', this.getStatus());
  }

  getStatus(): AppUpdateStatus {
    return { ...this.status };
  }

  async checkForUpdates(manual = false): Promise<AppUpdateStatus> {
    this.init();
    this.manualRequest = manual;

    if (!app.isPackaged) {
      if (manual) {
        this.setStatus({
          phase: 'unsupported',
          lastCheckedAt: new Date().toISOString(),
          error: 'Auto-updates only run in packaged builds.',
        });
      }
      return this.getStatus();
    }

    if (this.checkInFlight || this.status.phase === 'downloading') {
      return this.getStatus();
    }

    this.checkInFlight = true;
    try {
      await autoUpdater.checkForUpdates();
    } catch (err) {
      if (manual) {
        this.setStatus({
          phase: 'error',
          error: sanitizeUpdateError(err),
        });
      } else {
        this.setStatus({ phase: 'idle', error: null });
      }
    } finally {
      this.checkInFlight = false;
    }
    return this.getStatus();
  }

  async downloadUpdate(): Promise<void> {
    this.init();
    if (this.status.isPortable) {
      this.openReleasePage();
      return;
    }
    if (!app.isPackaged) return;
    if (this.status.phase !== 'available' && this.status.phase !== 'error') {
      return;
    }
    this.manualRequest = true;
    this.setStatus({ phase: 'downloading', downloadPercent: 0, error: null });
    try {
      await autoUpdater.downloadUpdate();
    } catch (err) {
      this.setStatus({
        phase: 'error',
        downloadPercent: null,
        error: sanitizeUpdateError(err),
      });
    }
  }

  quitAndInstall(): void {
    if (this.status.phase !== 'downloaded') return;
    autoUpdater.quitAndInstall(false, true);
  }

  openReleasePage(): void {
    shell.openExternal(this.status.releaseUrl);
  }
}
