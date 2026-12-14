import { execFile, spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import { DcsWatcherStatus } from '../../shared/types';

const execFileAsync = promisify(execFile);

const RUN_REG_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const RUN_REG_VALUE = 'DCSBetterCameraWatcher';
const WATCHER_MUTEX_NAME = 'Local\\DCSBetterCameraIdleWatcherMutex';

export function escapePowerShellSingleQuoted(value: string): string {
  return value.replace(/'/g, "''");
}

export function buildLaunchCommand(
  execPath: string,
  appPath: string,
  isPackaged: boolean
): { file: string; args: string[] } {
  if (isPackaged) {
    return {
      file: execPath,
      args: ['--launched-by-watcher'],
    };
  }
  return {
    file: execPath,
    args: [appPath, '--launched-by-watcher'],
  };
}

export function buildWatcherPowerShellScript(opts: {
  launchExe: string;
  launchArgs: string[];
  pidFile: string;
  pollMs?: number;
}): string {
  const pollMs = Math.max(1000, Math.round(opts.pollMs ?? 3000));
  const escapedExe = escapePowerShellSingleQuoted(opts.launchExe);
  const escapedPidFile = escapePowerShellSingleQuoted(opts.pidFile);
  // Wrap each argument in double quotes so paths containing spaces survive Start-Process.
  const quotedArgs = opts.launchArgs
    .map((arg) => `'"${escapePowerShellSingleQuoted(arg)}"'`)
    .join(', ');

  return [
    "$ErrorActionPreference = 'SilentlyContinue'",
    '$createdNew = $false',
    `$mutex = New-Object System.Threading.Mutex($true, '${WATCHER_MUTEX_NAME}', [ref]$createdNew)`,
    'if (-not $createdNew) { exit 0 }',
    `$pidFile = '${escapedPidFile}'`,
    `$launchExe = '${escapedExe}'`,
    `$launchArgs = @(${quotedArgs})`,
    'try {',
    '  Set-Content -Path $pidFile -Value $PID -Encoding Ascii -Force',
    "  $wasRunning = ([System.Diagnostics.Process]::GetProcessesByName('DCS')).Count -gt 0",
    '  while ($true) {',
    `    Start-Sleep -Milliseconds ${pollMs}`,
    "    $procs = [System.Diagnostics.Process]::GetProcessesByName('DCS')",
    '    $isRunning = ($procs -ne $null -and $procs.Count -gt 0)',
    '    if ($isRunning -and -not $wasRunning) {',
    '      if ($launchArgs.Count -gt 0) {',
    '        Start-Process -FilePath $launchExe -ArgumentList $launchArgs',
    '      } else {',
    '        Start-Process -FilePath $launchExe',
    '      }',
    '    }',
    '    $wasRunning = $isRunning',
    '  }',
    '} finally {',
    '  Remove-Item -Path $pidFile -Force -ErrorAction SilentlyContinue',
    '  if ($mutex) {',
    '    try { $mutex.ReleaseMutex() } catch {}',
    '    $mutex.Dispose()',
    '  }',
    '}',
    '',
  ].join('\r\n');
}

export function buildWatcherVbsLauncher(psScriptPath: string): string {
  const escaped = psScriptPath.replace(/"/g, '""');
  return [
    'Set shell = CreateObject("WScript.Shell")',
    `cmd = "powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File ""${escaped}"""`,
    'shell.Run cmd, 0, False',
    '',
  ].join('\r\n');
}

export interface WatcherRuntimeTarget {
  execPath: string;
  appPath: string;
  isPackaged: boolean;
}

export class DcsWatcherService {
  private readonly watcherDir: string;
  private readonly psScriptPath: string;
  private readonly vbsPath: string;
  private readonly pidFilePath: string;
  private lastError: string | null = null;

  constructor(
    userDataDir: string,
    private readonly target: WatcherRuntimeTarget
  ) {
    this.watcherDir = path.join(userDataDir, 'watcher');
    this.psScriptPath = path.join(this.watcherDir, 'dcs-watcher.ps1');
    this.vbsPath = path.join(this.watcherDir, 'dcs-watcher.vbs');
    this.pidFilePath = path.join(this.watcherDir, 'dcs-watcher.pid');
  }

  private readPid(): number | null {
    try {
      if (!fs.existsSync(this.pidFilePath)) return null;
      const raw = fs.readFileSync(this.pidFilePath, 'utf8').trim();
      const pid = parseInt(raw, 10);
      return Number.isFinite(pid) && pid > 0 ? pid : null;
    } catch {
      return null;
    }
  }

  private async isWatcherProcessAlive(pid: number): Promise<boolean> {
    if (process.platform !== 'win32') return false;
    try {
      const { stdout } = await execFileAsync(
        'tasklist.exe',
        ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'],
        { windowsHide: true, timeout: 2500 }
      );
      const lower = stdout.toLowerCase();
      return lower.includes('powershell.exe') && lower.includes(`"${pid}"`);
    } catch {
      return false;
    }
  }

  private async stopRunningWatcher(): Promise<void> {
    const pid = this.readPid();
    if (pid && (await this.isWatcherProcessAlive(pid))) {
      try {
        await execFileAsync(
          'taskkill.exe',
          ['/PID', String(pid), '/F'],
          { windowsHide: true, timeout: 3000 }
        );
      } catch {
        // Ignore if already exited
      }
    }
    try {
      if (fs.existsSync(this.pidFilePath)) {
        fs.unlinkSync(this.pidFilePath);
      }
    } catch {
      // Ignore cleanup failures
    }
  }

  private async isStartupEntryRegistered(): Promise<boolean> {
    if (process.platform !== 'win32') return false;
    try {
      await execFileAsync(
        'reg.exe',
        ['query', RUN_REG_KEY, '/v', RUN_REG_VALUE],
        { windowsHide: true, timeout: 2500 }
      );
      return true;
    } catch {
      return false;
    }
  }

  private async registerStartupEntry(): Promise<void> {
    const value = `wscript.exe "${this.vbsPath}"`;
    await execFileAsync(
      'reg.exe',
      ['add', RUN_REG_KEY, '/v', RUN_REG_VALUE, '/t', 'REG_SZ', '/d', value, '/f'],
      { windowsHide: true, timeout: 3000 }
    );
  }

  private async unregisterStartupEntry(): Promise<void> {
    try {
      await execFileAsync(
        'reg.exe',
        ['delete', RUN_REG_KEY, '/v', RUN_REG_VALUE, '/f'],
        { windowsHide: true, timeout: 3000 }
      );
    } catch {
      // Missing value is expected when already removed
    }
  }

  private spawnWatcher(): void {
    const child = spawn('wscript.exe', [this.vbsPath], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
  }

  async sync(enabled: boolean): Promise<DcsWatcherStatus> {
    if (process.platform !== 'win32') {
      this.lastError = 'Zero-Electron Idle Watcher is only supported on Windows.';
      return this.getStatus(enabled);
    }

    this.lastError = null;
    try {
      if (enabled) {
        fs.mkdirSync(this.watcherDir, { recursive: true });
        const launchCmd = buildLaunchCommand(
          this.target.execPath,
          this.target.appPath,
          this.target.isPackaged
        );
        const nextPs = buildWatcherPowerShellScript({
          launchExe: launchCmd.file,
          launchArgs: launchCmd.args,
          pidFile: this.pidFilePath,
        });
        const nextVbs = buildWatcherVbsLauncher(this.psScriptPath);

        const prevPs = fs.existsSync(this.psScriptPath)
          ? fs.readFileSync(this.psScriptPath, 'utf8')
          : '';
        const prevVbs = fs.existsSync(this.vbsPath)
          ? fs.readFileSync(this.vbsPath, 'utf8')
          : '';

        const scriptChanged = prevPs !== nextPs || prevVbs !== nextVbs;
        if (scriptChanged) {
          await this.stopRunningWatcher();
        }

        fs.writeFileSync(this.psScriptPath, nextPs, 'utf8');
        fs.writeFileSync(this.vbsPath, nextVbs, 'utf8');

        await this.registerStartupEntry();

        const currentPid = this.readPid();
        const alreadyAlive =
          !scriptChanged &&
          currentPid !== null &&
          (await this.isWatcherProcessAlive(currentPid));

        if (!alreadyAlive) {
          this.spawnWatcher();
          // Give PowerShell a brief moment to acquire the mutex and write its PID file
          await new Promise((r) => setTimeout(r, 450));
        }
      } else {
        await this.unregisterStartupEntry();
        await this.stopRunningWatcher();
        for (const f of [this.psScriptPath, this.vbsPath, this.pidFilePath]) {
          try {
            if (fs.existsSync(f)) fs.unlinkSync(f);
          } catch {
            // Ignore cleanup failures
          }
        }
      }
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
    }

    return this.getStatus(enabled);
  }

  async getStatus(enabled: boolean): Promise<DcsWatcherStatus> {
    if (process.platform !== 'win32') {
      return {
        supported: false,
        enabled,
        running: false,
        startupRegistered: false,
        pid: null,
        scriptPath: null,
        error: this.lastError,
      };
    }

    const pid = this.readPid();
    const [running, startupRegistered] = await Promise.all([
      pid ? this.isWatcherProcessAlive(pid) : Promise.resolve(false),
      this.isStartupEntryRegistered(),
    ]);

    return {
      supported: true,
      enabled,
      running,
      startupRegistered,
      pid: running ? pid : null,
      scriptPath: fs.existsSync(this.psScriptPath) ? this.psScriptPath : null,
      error: this.lastError,
    };
  }
}
