import dgram from 'dgram';
import { EventEmitter } from 'events';
import { createInitialTelemetry } from '../../shared/defaults';
import {
  AppSettings,
  CameraMode,
  CameraPose,
  DcsTelemetry,
  ExternalAttachMode,
} from '../../shared/types';

export class UdpBridge extends EventEmitter {
  private rxSocket: dgram.Socket | null = null;
  private txSocket: dgram.Socket | null = null;
  private txPort: number;
  private rxPort: number;

  private telemetry: DcsTelemetry = createInitialTelemetry();
  private heartbeatTimer: NodeJS.Timeout | null = null;

  constructor(settings: AppSettings) {
    super();
    this.txPort = settings.txPort;
    this.rxPort = settings.rxPort;
  }

  start(): void {
    this.startUdp();
  }

  stop(): void {
    this.stopUdp();
  }

  updateSettings(settings: AppSettings): void {
    const portsChanged =
      settings.txPort !== this.txPort || settings.rxPort !== this.rxPort;

    this.txPort = settings.txPort;
    this.rxPort = settings.rxPort;

    if (portsChanged) {
      this.stopUdp();
      this.startUdp();
    }
  }

  getTelemetry(): DcsTelemetry {
    return { ...this.telemetry, livePose: { ...this.telemetry.livePose } };
  }

  sendCommand(payload: Record<string, unknown>): void {
    if (!this.txSocket) return;
    const buf = Buffer.from(JSON.stringify(payload), 'utf8');
    this.txSocket.send(buf, 0, buf.length, this.txPort, '127.0.0.1');
  }

  private startUdp(): void {
    if (this.rxSocket) return;
    this.txSocket = dgram.createSocket('udp4');
    this.rxSocket = dgram.createSocket('udp4');

    this.rxSocket.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
        if (msg.type === 'telemetry') {
          const now = Date.now();
          this.telemetry = {
            connected: true,
            source: 'dcs',
            dcsTime: (msg.dcsTime as number) ?? 0,
            paused: Boolean(msg.paused),
            aircraftName: (msg.aircraftName as string) || 'Unknown',
            activeMode: (msg.activeMode as CameraMode) ?? 'internal',
            attachMode: (msg.attachMode as ExternalAttachMode) ?? 'rigid',
            overrideActive: Boolean(msg.overrideActive),
            headtrackerHandoff: Boolean(msg.headtrackerHandoff),
            commandsLoaded: Boolean(msg.commandsLoaded),
            activePresetId: (msg.activePresetId as string | null) ?? null,
            nativeView: (msg.nativeView as DcsTelemetry['nativeView']) ?? null,
            livePose: (msg.livePose as CameraPose) ?? this.telemetry.livePose,
            aircraftWorld:
              (msg.aircraftWorld as DcsTelemetry['aircraftWorld']) ??
              this.telemetry.aircraftWorld,
            packetsReceived: this.telemetry.packetsReceived + 1,
            lastPacketAt: now,
          };
          this.emit('telemetry', this.getTelemetry());
        } else if (msg.type === 'session_stopped') {
          if (this.telemetry.connected && this.telemetry.source === 'dcs') {
            this.telemetry.connected = false;
            this.telemetry.source = 'none';
            this.emit('telemetry', this.getTelemetry());
          }
        } else if (msg.type === 'captured_pose') {
          this.emit('captured_pose', {
            mode: (msg.mode as CameraMode) ?? 'internal',
            attachMode: (msg.attachMode as ExternalAttachMode) ?? 'rigid',
            pose: msg.pose as CameraPose,
          });
        }
      } catch {
        // Ignore malformed UDP packets
      }
    });

    this.rxSocket.on('error', () => {
      // Keep running gracefully if port is temporarily busy
    });

    this.rxSocket.bind(this.rxPort, '127.0.0.1');

    this.heartbeatTimer = setInterval(() => {
      if (
        this.telemetry.connected &&
        this.telemetry.source === 'dcs' &&
        Date.now() - this.telemetry.lastPacketAt > 1500
      ) {
        this.telemetry.connected = false;
        this.telemetry.source = 'none';
        this.emit('telemetry', this.getTelemetry());
      }
    }, 500);
  }

  private stopUdp(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.rxSocket) {
      try {
        this.rxSocket.close();
      } catch {
        // ignore
      }
      this.rxSocket = null;
    }
    if (this.txSocket) {
      try {
        this.txSocket.close();
      } catch {
        // ignore
      }
      this.txSocket = null;
    }
  }
}
