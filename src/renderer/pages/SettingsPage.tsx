import React from 'react';
import { Activity, Cpu, Download, ExternalLink, Gamepad2, Monitor, Mouse, RotateCcw, ShieldCheck, Sliders } from 'lucide-react';
import { DEFAULT_CAMERA_EFFECTS, DEFAULT_SETTINGS } from '../../shared/defaults';
import { CameraEffectsSettings, HeadtrackerSettings } from '../../shared/types';
import {
  describeScale,
  INERTIA_LABELS,
  SENSITIVITY_LABELS,
  SPEED_LABELS,
} from '../utils/metricFormat';
import { ReleaseNotesBody } from '../utils/releaseNotesMarkdown';
import { useAppStore } from '../store/useAppStore';

const EFFECT_INTENSITY_LABELS = ['Off', 'Subtle', 'Realistic', 'Pronounced', 'Strong'];

export const SettingsPage: React.FC = () => {
  const {
    settings,
    headtrackerStatus: htStatus,
    inputStatus,
    watcherStatus,
    updateStatus,
    updateSettings,
    checkForUpdates,
    downloadUpdate,
    installUpdate,
    openReleasePage,
  } = useAppStore();

  const effects = settings.effects ?? DEFAULT_CAMERA_EFFECTS;
  const headtracker = settings.headtracker ?? DEFAULT_SETTINGS.headtracker;

  const updateHeadtracker = (patch: Partial<HeadtrackerSettings>) => {
    updateSettings({
      headtracker: {
        ...headtracker,
        ...patch,
      },
    });
  };
  const updateEffect = (patch: Partial<CameraEffectsSettings>) => {
    updateSettings({
      effects: {
        ...effects,
        ...patch,
      },
    });
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 bg-[#141415]">
      <div className="max-w-3xl mx-auto space-y-4">
        {/* Speed & Smoothness */}
        <section className="bg-[#19191B] border border-[#EDEDED]/[0.08] rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2 text-xs font-medium text-[#EDEDED]">
            <Sliders className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
            Camera speed and smoothing
          </div>
          {(
            [
              {
                key: 'moveSpeed',
                label: 'Move speed (Internal / cockpit)',
                min: 0.1,
                max: 6,
                step: 0.1,
                unit: 'm/s',
                low: 'Slow',
                high: 'Fast',
                labels: SPEED_LABELS,
              },
              {
                key: 'moveSpeedExternal',
                label: 'Move speed (External)',
                min: 0.5,
                max: 20,
                step: 0.25,
                unit: 'm/s',
                low: 'Slow',
                high: 'Fast',
                labels: SPEED_LABELS,
              },
              {
                key: 'moveSpeedStatic',
                label: 'Move speed (Static camera)',
                min: 1,
                max: 50,
                step: 0.5,
                unit: 'm/s',
                low: 'Slow',
                high: 'Fast',
                labels: SPEED_LABELS,
              },
              {
                key: 'rotateSpeed',
                label: 'Look / roll speed',
                min: 10,
                max: 120,
                step: 5,
                unit: '°/s',
                low: 'Slow',
                high: 'Fast',
                labels: SPEED_LABELS,
              },
              {
                key: 'zoomSpeed',
                label: 'Zoom speed',
                min: 5,
                max: 80,
                step: 5,
                unit: '°/s',
                low: 'Slow',
                high: 'Fast',
                labels: SPEED_LABELS,
              },
              {
                key: 'fastMultiplier',
                label: 'Fast speed multiplier',
                min: 1.5,
                max: 5,
                step: 0.25,
                unit: 'x',
                low: 'Gentle',
                high: 'Rapid',
                labels: SPEED_LABELS,
              },
              {
                key: 'slowMultiplier',
                label: 'Fine speed multiplier',
                min: 0.05,
                max: 0.8,
                step: 0.05,
                unit: 'x',
                low: 'Ultra fine',
                high: 'Mild',
                labels: ['Ultra fine', 'Fine', 'Balanced', 'Moderate', 'Mild'],
              },
              {
                key: 'inertia',
                label: 'Movement smoothing',
                min: 0.01,
                max: 0.5,
                step: 0.01,
                unit: 's',
                low: 'Instant',
                high: 'Floaty',
                labels: INERTIA_LABELS,
              },
            ] as const
          ).map((item) => (
            <div key={item.key} className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[#A1A1A6]">{item.label}</span>
                <span className="font-mono-tabular text-[#EDEDED]">
                  {settings.showExactMetrics
                    ? `${settings[item.key].toFixed(2)}${item.unit}`
                    : describeScale(settings[item.key], item.min, item.max, item.labels)}
                </span>
              </div>
              <input
                type="range"
                min={item.min}
                max={item.max}
                step={item.step}
                value={settings[item.key]}
                onChange={(e) =>
                  updateSettings({ [item.key]: parseFloat(e.target.value) })
                }
                className="w-full accent-sky-400 h-1.5 bg-[#232325] rounded-lg cursor-pointer"
              />
              {!settings.showExactMetrics && (
                <div className="flex justify-between text-[11px] text-[#85858B]">
                  <span>{item.low}</span>
                  <span>{item.high}</span>
                </div>
              )}
            </div>
          ))}
        </section>

        {/* Camera Effects (Pilot Internal Views) */}
        <section className="bg-[#19191B] border border-[#EDEDED]/[0.08] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-medium text-[#EDEDED]">
              <Activity className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
              Pilot head effects
            </div>
            <div className="flex items-center gap-3">
              <button
                onClick={() => updateSettings({ effects: { ...DEFAULT_CAMERA_EFFECTS } })}
                title="Reset effects to realistic defaults"
                className="flex items-center gap-1.5 text-xs text-[#85858B] hover:text-[#EDEDED] transition-colors duration-150 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
                Reset
              </button>
              <label className="flex items-center gap-2 text-xs text-[#EDEDED] cursor-pointer">
                <span>Enabled</span>
                <input
                  type="checkbox"
                  checked={effects.enabled}
                  onChange={(e) => updateEffect({ enabled: e.target.checked })}
                  className="accent-sky-400 cursor-pointer"
                />
              </label>
            </div>
          </div>

          <p className="text-[11px] text-[#85858B]">
            Applies only to <strong className="text-[#A1A1A6] font-medium">Pilot head</strong> cockpit views. <strong className="text-[#A1A1A6] font-medium">Fixed panel</strong> views stay completely steady.
          </p>

          {(
            [
              {
                key: 'turnLookAhead',
                label: 'Turn look-ahead',
                hint: 'Subtle head anticipation into turns and pitch',
              },
              {
                key: 'gForceMovement',
                label: 'G-force head inertia',
                hint: 'Seat compression and thrust/lateral head lag',
              },
              {
                key: 'touchdownShake',
                label: 'Touchdown shake',
                hint: 'Damped gear impact thump on landing',
              },
              {
                key: 'groundRollRumble',
                label: 'Ground roll and taxi rumble',
                hint: 'Gentle runway surface vibration with speed',
              },
              {
                key: 'airframeBuffet',
                label: 'Stall, high-G and transonic buffet',
                hint: 'High AoA, G-load, and Mach 0.99 shockwave shudder',
              },
              {
                key: 'engineVibration',
                label: 'Engine and afterburner hum',
                hint: 'Subtle RPM and afterburner mechanical resonance',
              },
              {
                key: 'aeroDragRumble',
                label: 'Speedbrake, flaps and gear rumble',
                hint: 'Airflow vibration when drag devices extend at speed',
              },
              {
                key: 'carrierOpsImpulse',
                label: 'Catapult and arresting wire snap',
                hint: 'Headrest and harness impulse on carrier launch and recovery',
              },
              {
                key: 'weaponRecoil',
                label: 'Gun recoil and ordnance release',
                hint: 'Subtle cannon rattle and weapon drop thump',
              },
            ] as const
          ).map((item) => {
            const val = effects[item.key];
            return (
              <div
                key={item.key}
                className={`space-y-1 ${!effects.enabled ? 'opacity-45 pointer-events-none' : ''}`}
              >
                <div className="flex justify-between text-xs">
                  <span className="text-[#EDEDED]">
                    {item.label}{' '}
                    <span className="text-[11px] text-[#85858B] ml-1">({item.hint})</span>
                  </span>
                  <span className="font-mono-tabular text-[#EDEDED] shrink-0 ml-2">
                    {settings.showExactMetrics
                      ? `${Math.round(val * 100)}%`
                      : val === 0
                        ? 'Off'
                        : describeScale(val, 0.01, 1.5, EFFECT_INTENSITY_LABELS.slice(1))}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.05}
                  value={Math.min(1.5, val)}
                  onChange={(e) =>
                    updateEffect({ [item.key]: parseFloat(e.target.value) })
                  }
                  className="w-full accent-sky-400 h-1.5 bg-[#232325] rounded-lg cursor-pointer"
                />
                {!settings.showExactMetrics && (
                  <div className="flex justify-between text-[11px] text-[#85858B]">
                    <span>Off</span>
                    <span>Strong</span>
                  </div>
                )}
              </div>
            );
          })}
        </section>

        {/* Mouse & Wheel */}
        <section className="bg-[#19191B] border border-[#EDEDED]/[0.08] rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2 text-xs font-medium text-[#EDEDED]">
            <Mouse className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
            Mouse and scroll wheel
          </div>
          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[#A1A1A6]">Mouse sensitivity</span>
              <span className="font-mono-tabular text-[#EDEDED]">
                {settings.showExactMetrics
                  ? settings.mouseSensitivity.toFixed(2)
                  : describeScale(settings.mouseSensitivity, 0.05, 0.6, SENSITIVITY_LABELS)}
              </span>
            </div>
            <input
              type="range"
              min={0.05}
              max={0.6}
              step={0.01}
              value={Math.min(0.6, settings.mouseSensitivity)}
              onChange={(e) =>
                updateSettings({ mouseSensitivity: parseFloat(e.target.value) })
              }
              className="w-full accent-sky-400 h-1.5 bg-[#232325] rounded-lg cursor-pointer"
            />
            {!settings.showExactMetrics && (
              <div className="flex justify-between text-[11px] text-[#85858B]">
                <span>Low</span>
                <span>High</span>
              </div>
            )}
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[#A1A1A6]">
                Cockpit switch click guard{' '}
                <span className="text-[11px] text-[#85858B] ml-1">
                  (ignores tiny movement when right-clicking cockpit switches)
                </span>
              </span>
              <span className="font-mono-tabular text-[#EDEDED]">
                {(settings.mouseLookDeadzonePx ?? 8) === 0
                  ? 'Off'
                  : settings.showExactMetrics
                    ? `${settings.mouseLookDeadzonePx ?? 8} px`
                    : (settings.mouseLookDeadzonePx ?? 8) <= 5
                      ? 'Light'
                      : (settings.mouseLookDeadzonePx ?? 8) <= 12
                        ? 'Balanced'
                        : 'Strong'}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={25}
              step={1}
              value={settings.mouseLookDeadzonePx ?? 8}
              onChange={(e) =>
                updateSettings({ mouseLookDeadzonePx: parseInt(e.target.value, 10) })
              }
              className="w-full accent-sky-400 h-1.5 bg-[#232325] rounded-lg cursor-pointer"
            />
            {!settings.showExactMetrics && (
              <div className="flex justify-between text-[11px] text-[#85858B]">
                <span>Instant (off)</span>
                <span>Heavy filter</span>
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-[#EDEDED]/[0.08] grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-2.5">
            <label className="flex items-center gap-2 text-xs text-[#A1A1A6] cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={settings.invertMouseX}
                onChange={(e) =>
                  updateSettings({ invertMouseX: e.target.checked })
                }
                className="accent-sky-400 cursor-pointer shrink-0"
              />
              <span>Invert mouse X</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-[#A1A1A6] cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={settings.invertMouseY}
                onChange={(e) =>
                  updateSettings({ invertMouseY: e.target.checked })
                }
                className="accent-sky-400 cursor-pointer shrink-0"
              />
              <span>Invert mouse Y</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-[#A1A1A6] cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={settings.invertWheelZoom}
                onChange={(e) =>
                  updateSettings({ invertWheelZoom: e.target.checked })
                }
                className="accent-sky-400 cursor-pointer shrink-0"
              />
              <span>Invert zoom scroll</span>
            </label>
          </div>

          <label className="flex items-center justify-between gap-3 text-xs text-[#A1A1A6] cursor-pointer pt-1">
            <div>
              <div className="text-[#EDEDED]">Scroll wheel always zooms</div>
              <div className="text-[11px] text-[#85858B]">
                When off, hold your Mouse-Look button while scrolling. When on, hold your Pause Scroll Zoom key to turn cockpit knobs.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.wheelZoomEnabled}
              onChange={(e) =>
                updateSettings({ wheelZoomEnabled: e.target.checked })
              }
              className="accent-sky-400 cursor-pointer shrink-0"
            />
          </label>
        </section>

        {/* Head Tracking (OpenTrack UDP) */}
        <section className="bg-[#19191B] border border-[#EDEDED]/[0.08] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-medium text-[#EDEDED]">
              <Gamepad2 className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
              Head tracking (OpenTrack UDP)
            </div>
            <label className="flex items-center gap-2 text-xs text-[#A1A1A6] cursor-pointer">
              <span>Enable</span>
              <input
                type="checkbox"
                checked={headtracker.enabled}
                onChange={(e) => updateHeadtracker({ enabled: e.target.checked })}
                className="accent-sky-400 cursor-pointer"
              />
            </label>
          </div>
          <p className="text-[11px] text-[#85858B] leading-relaxed">
            In OpenTrack, set <strong className="text-[#EDEDED] font-medium">Output</strong> to{' '}
            <strong className="text-[#EDEDED] font-medium">UDP over network</strong> (IP{' '}
            <code className="font-mono-tabular text-[#EDEDED]">127.0.0.1</code>, port{' '}
            <code className="font-mono-tabular text-[#EDEDED]">{headtracker.port}</code>).
            Better Camera layers your head movement on top of <strong className="text-[#EDEDED] font-medium">Pilot</strong> views and automatically pauses it on <strong className="text-[#EDEDED] font-medium">Fixed panel</strong> and <strong className="text-[#EDEDED] font-medium">External</strong> views.
          </p>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 text-xs text-[#A1A1A6]">
                <span>UDP port</span>
                <input
                  type="number"
                  min={1024}
                  max={65535}
                  value={headtracker.port}
                  onChange={(e) => {
                    const p = parseInt(e.target.value, 10);
                    if (Number.isFinite(p) && p >= 1024 && p <= 65535) {
                      updateHeadtracker({ port: p });
                    }
                  }}
                  className="w-20 bg-[#141415] border border-[#EDEDED]/[0.08] rounded-lg px-2 py-1 text-xs font-mono-tabular text-[#EDEDED] focus:outline-none focus:border-[#EDEDED]/[0.24]"
                />
              </label>
              <span className="flex items-center gap-1.5 text-[11px] font-mono-tabular text-[#A1A1A6]">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    !headtracker.enabled
                      ? 'bg-[#52525B]'
                      : htStatus.error
                        ? 'bg-[#E5484D]'
                        : htStatus.receiving
                          ? 'bg-[#4CC38A]'
                          : 'bg-[#F59E0B]'
                  }`}
                />
                {!headtracker.enabled
                  ? 'Disabled'
                  : htStatus.error
                    ? htStatus.error
                    : htStatus.receiving
                      ? `Receiving on UDP ${htStatus.port}`
                      : `Waiting on UDP ${htStatus.port}`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => window.dcsCam.recenterHeadtracker()}
              disabled={!headtracker.enabled}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#232325] hover:bg-[#2C2C30] border border-[#EDEDED]/[0.1] text-xs font-medium text-[#EDEDED] transition-colors duration-150 cursor-pointer disabled:opacity-45"
            >
              <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
              Re-center
            </button>
          </div>

          <div className={`space-y-3 ${headtracker.enabled ? '' : 'opacity-45 pointer-events-none'}`}>
            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[#A1A1A6]">Position scale</span>
                <span className="font-mono-tabular text-[#EDEDED]">
                  {Math.round(headtracker.positionScale * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={2.0}
                step={0.05}
                value={headtracker.positionScale}
                onChange={(e) =>
                  updateHeadtracker({ positionScale: parseFloat(e.target.value) })
                }
                className="w-full accent-sky-400 h-1.5 bg-[#232325] rounded-lg cursor-pointer"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[#A1A1A6]">Rotation scale</span>
                <span className="font-mono-tabular text-[#EDEDED]">
                  {Math.round(headtracker.rotationScale * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={2.0}
                step={0.05}
                value={headtracker.rotationScale}
                onChange={(e) =>
                  updateHeadtracker({ rotationScale: parseFloat(e.target.value) })
                }
                className="w-full accent-sky-400 h-1.5 bg-[#232325] rounded-lg cursor-pointer"
              />
            </div>

            <div className="pt-2 border-t border-[#EDEDED]/[0.08] grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2.5">
              {(
                [
                  { key: 'invertYaw', label: 'Invert yaw' },
                  { key: 'invertPitch', label: 'Invert pitch' },
                  { key: 'invertRoll', label: 'Invert roll' },
                  { key: 'invertX', label: 'Invert fwd/back' },
                  { key: 'invertY', label: 'Invert up/down' },
                  { key: 'invertZ', label: 'Invert left/right' },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex items-center gap-2 text-xs text-[#A1A1A6] cursor-pointer whitespace-nowrap"
                >
                  <input
                    type="checkbox"
                    checked={headtracker[item.key]}
                    onChange={(e) => updateHeadtracker({ [item.key]: e.target.checked })}
                    className="accent-sky-400 cursor-pointer shrink-0"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
          </div>
        </section>

        {/* In-Sim Behavior */}
        <section className="bg-[#19191B] border border-[#EDEDED]/[0.08] rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-medium text-[#EDEDED]">
            <ShieldCheck className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
            In-sim behavior
          </div>
          <label className="flex items-center justify-between text-xs text-[#A1A1A6] cursor-pointer">
            <span>Only control camera when DCS window is focused</span>
            <input
              type="checkbox"
              checked={settings.onlyWhenDcsFocused}
              onChange={(e) =>
                updateSettings({ onlyWhenDcsFocused: e.target.checked })
              }
              className="accent-sky-400 cursor-pointer"
            />
          </label>
          <label className="flex items-center justify-between gap-3 text-xs text-[#A1A1A6] cursor-pointer">
            <div>
              <div className="text-[#EDEDED]">Auto-pause for C-130J walkaround and crew seats (3–5)</div>
              <div className="text-[11px] text-[#85858B]">
                Pauses Better Camera on keys 3–5 in C-130J and resumes on key 1 or preset selection
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.autoPauseWalkaroundSeats ?? true}
              onChange={(e) =>
                updateSettings({ autoPauseWalkaroundSeats: e.target.checked })
              }
              className="accent-sky-400 cursor-pointer shrink-0"
            />
          </label>
          <label className="flex items-center justify-between text-xs text-[#A1A1A6] cursor-pointer">
            <span>Block bound Better Camera keys from also triggering DCS</span>
            <input
              type="checkbox"
              checked={settings.suppressBoundKeys}
              onChange={(e) =>
                updateSettings({ suppressBoundKeys: e.target.checked })
              }
              className="accent-sky-400 cursor-pointer"
            />
          </label>
          <label className="flex items-center justify-between gap-3 text-xs text-[#A1A1A6] cursor-pointer">
            <div>
              <div className="text-[#EDEDED]">Auto-hide DCS bottom info bar in external views</div>
              <div className="text-[11px] text-[#85858B]">
                Automatically toggles off DCS's status bar once per flight when switching to an external view
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.autoHideExternalInfoBar}
              onChange={(e) =>
                updateSettings({ autoHideExternalInfoBar: e.target.checked })
              }
              className="accent-sky-400 cursor-pointer shrink-0"
            />
          </label>
        </section>

        {/* App Window & Startup */}
        <section className="bg-[#19191B] border border-[#EDEDED]/[0.08] rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-medium text-[#EDEDED]">
            <Monitor className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
            App window and startup
          </div>
          <label className="flex items-center justify-between text-xs text-[#A1A1A6] cursor-pointer">
            <span>Show exact numbers (m/s, °, ms)</span>
            <input
              type="checkbox"
              checked={settings.showExactMetrics}
              onChange={(e) =>
                updateSettings({ showExactMetrics: e.target.checked })
              }
              className="accent-sky-400 cursor-pointer"
            />
          </label>
          <label className="flex items-center justify-between gap-3 text-xs text-[#A1A1A6] cursor-pointer">
            <div>
              <div className="text-[#EDEDED]">Compact in-sim overlay mode</div>
              <div className="text-[11px] text-[#85858B]">
                Shrink the window to quick view switching, saving, and reset controls
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.compactMode}
              onChange={(e) =>
                updateSettings({ compactMode: e.target.checked })
              }
              className="accent-sky-400 cursor-pointer shrink-0"
            />
          </label>
          <div className="pt-3 border-t border-[#EDEDED]/[0.08] space-y-2">
            <div className="text-xs">
              <div className="text-[#EDEDED]">When app opens normally</div>
              <div className="text-[11px] text-[#85858B]">
                Choose whether to start quietly in the system tray or open in the taskbar
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'tray', label: 'System tray (default)' },
                  { id: 'full', label: 'Full window' },
                  { id: 'compact', label: 'Compact overlay' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  onClick={() =>
                    updateSettings({
                      startupMode: opt.id,
                      ...(opt.id === 'full' ? { compactMode: false } : {}),
                    })
                  }
                  className={`py-2 px-3 rounded-lg text-[11px] font-medium border transition-colors duration-150 cursor-pointer ${
                    settings.startupMode === opt.id
                      ? 'bg-[#232325] border-sky-400/50 text-[#EDEDED]'
                      : 'bg-[#141415] border-[#EDEDED]/[0.08] text-[#85858B] hover:text-[#EDEDED]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Background & DCS Lifecycle (Idle Watcher) */}
        <section className="bg-[#19191B] border border-[#EDEDED]/[0.08] rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-medium text-[#EDEDED]">
              <Cpu className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
              DCS auto-start and auto-close
            </div>
            <span className="flex items-center gap-2 text-[11px] font-mono-tabular text-[#85858B]">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  !watcherStatus.supported
                    ? 'bg-[#52525B]'
                    : watcherStatus.running
                      ? 'bg-[#4CC38A]'
                      : settings.autoLaunchWithDcs
                        ? 'bg-[#F59E0B]'
                        : 'bg-[#52525B]'
                }`}
              />
              {!watcherStatus.supported
                ? 'Windows only'
                : watcherStatus.running
                  ? `Watcher active${watcherStatus.pid ? ` (${watcherStatus.pid})` : ''}`
                  : settings.autoLaunchWithDcs
                    ? 'Watcher registered'
                    : 'Watcher off'}
            </span>
          </div>

          <label className="flex items-center justify-between gap-3 text-xs text-[#A1A1A6] cursor-pointer">
            <div>
              <div className="text-[#EDEDED]">DCS idle watcher (auto-open into tray when DCS launches)</div>
              <div className="text-[11px] text-[#85858B]">
                Registers a lightweight Windows sign-in watcher so the app stays closed between flights and starts in the tray when DCS.exe opens
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.autoLaunchWithDcs ?? true}
              disabled={!watcherStatus.supported}
              onChange={(e) =>
                updateSettings({ autoLaunchWithDcs: e.target.checked })
              }
              className="accent-sky-400 cursor-pointer shrink-0 disabled:opacity-40"
            />
          </label>

          <label className="flex items-center justify-between gap-3 text-xs text-[#A1A1A6] cursor-pointer">
            <div>
              <div className="text-[#EDEDED]">Auto-close app when DCS exits</div>
              <div className="text-[11px] text-[#85858B]">
                Cleanly quits DCS Better Camera 5 seconds after DCS.exe closes
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.autoCloseWithDcs ?? false}
              onChange={(e) =>
                updateSettings({ autoCloseWithDcs: e.target.checked })
              }
              className="accent-sky-400 cursor-pointer shrink-0"
            />
          </label>

          {settings.autoLaunchWithDcs && watcherStatus.supported && (
            <div className="text-[11px] text-[#A1A1A6] bg-[#141415] border border-[#EDEDED]/[0.08] rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2">
              <span>
                Windows sign-in startup:{' '}
                <strong className={watcherStatus.startupRegistered ? 'text-[#4CC38A] font-medium' : 'text-amber-300 font-medium'}>
                  {watcherStatus.startupRegistered ? 'Registered' : 'Pending'}
                </strong>
              </span>
              {!(settings.autoCloseWithDcs ?? false) && (
                <button
                  onClick={() => updateSettings({ autoCloseWithDcs: true })}
                  className="text-[11px] text-[#EDEDED] hover:text-white underline cursor-pointer"
                >
                  Also enable auto-close on DCS exit
                </button>
              )}
            </div>
          )}

          {watcherStatus.error && (
            <p className="text-[11px] text-[#E5484D] bg-[#E5484D]/10 border border-[#E5484D]/25 rounded-lg px-3 py-2">
              {watcherStatus.error}
            </p>
          )}
        </section>

        {/* App Updates (GitHub Releases) */}
        <section className="bg-[#19191B] border border-[#EDEDED]/[0.08] rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-medium text-[#EDEDED]">
              <Download className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
              App updates
            </div>
            <span className="font-mono-tabular text-[11px] px-2 py-0.5 rounded-[4px] bg-[#141415] border border-[#EDEDED]/[0.08] text-[#A1A1A6]">
              v{updateStatus.currentVersion}
              {updateStatus.isPortable ? ' · Portable' : ''}
            </span>
          </div>

          <label className="flex items-center justify-between gap-3 text-xs text-[#A1A1A6] cursor-pointer">
            <div>
              <div className="text-[#EDEDED]">Check for updates on launch</div>
              <div className="text-[11px] text-[#85858B]">
                Checks Feeleeps/DCS-Better-Camera on GitHub Releases in the background
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.autoCheckUpdates ?? true}
              onChange={(e) =>
                updateSettings({ autoCheckUpdates: e.target.checked })
              }
              className="accent-sky-400 cursor-pointer shrink-0"
            />
          </label>

          <div className="p-3 rounded-lg bg-[#141415] border border-[#EDEDED]/[0.08] flex items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="text-xs text-[#EDEDED]">
                {updateStatus.phase === 'checking' && 'Checking GitHub Releases'}
                {updateStatus.phase === 'available' &&
                  `Version ${updateStatus.latestVersion} is available`}
                {updateStatus.phase === 'downloading' &&
                  `Downloading update (${updateStatus.downloadPercent ?? 0}%)`}
                {updateStatus.phase === 'downloaded' &&
                  `Version ${updateStatus.latestVersion} is ready to install`}
                {updateStatus.phase === 'up_to_date' &&
                  `Up to date (v${updateStatus.currentVersion})`}
                {updateStatus.phase === 'unsupported' &&
                  'Auto-update checks run in packaged builds'}
                {updateStatus.phase === 'error' && (
                  <span className="text-[#E5484D]">
                    {updateStatus.error ?? 'Update check failed'}
                  </span>
                )}
                {updateStatus.phase === 'idle' &&
                  'Click Check for updates to look for a new release'}
              </div>
              {updateStatus.phase === 'downloading' && (
                <div className="w-48 h-1 rounded-full bg-[#232325] overflow-hidden">
                  <div
                    className="h-full bg-sky-400 transition-[width] duration-150"
                    style={{ width: `${updateStatus.downloadPercent ?? 0}%` }}
                  />
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {updateStatus.phase === 'downloaded' ? (
                <button
                  onClick={installUpdate}
                  className="px-3 py-1.5 rounded-lg bg-[#EDEDED] hover:bg-white text-[#0F0F10] text-xs font-medium transition-colors duration-150 cursor-pointer"
                >
                  Restart and install
                </button>
              ) : updateStatus.phase === 'available' ? (
                updateStatus.isPortable ? (
                  <button
                    onClick={openReleasePage}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EDEDED] hover:bg-white text-[#0F0F10] text-xs font-medium transition-colors duration-150 cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.5} />
                    Download on GitHub
                  </button>
                ) : (
                  <button
                    onClick={downloadUpdate}
                    className="px-3 py-1.5 rounded-lg bg-[#EDEDED] hover:bg-white text-[#0F0F10] text-xs font-medium transition-colors duration-150 cursor-pointer"
                  >
                    Download v{updateStatus.latestVersion}
                  </button>
                )
              ) : (
                <button
                  disabled={
                    updateStatus.phase === 'checking' ||
                    updateStatus.phase === 'downloading'
                  }
                  onClick={checkForUpdates}
                  className="px-3 py-1.5 rounded-lg bg-[#232325] hover:bg-[#2C2C30] border border-[#EDEDED]/[0.1] text-xs font-medium text-[#EDEDED] transition-colors duration-150 cursor-pointer disabled:opacity-45"
                >
                  {updateStatus.phase === 'checking'
                    ? 'Checking'
                    : updateStatus.phase === 'downloading'
                      ? `${updateStatus.downloadPercent ?? 0}%`
                      : 'Check for updates'}
                </button>
              )}
            </div>
          </div>

          {updateStatus.releaseNotes &&
            (updateStatus.phase === 'available' ||
              updateStatus.phase === 'downloaded') && (
              <div className="bg-[#141415] border border-[#EDEDED]/[0.08] rounded-lg px-4 py-3">
                <ReleaseNotesBody markdown={updateStatus.releaseNotes} />
              </div>
            )}
        </section>

        {/* HOTAS / Controllers */}
        <section className="bg-[#19191B] border border-[#EDEDED]/[0.08] rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-[#EDEDED]">
            <span className="flex items-center gap-2">
              <Gamepad2 className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
              HOTAS and controllers
            </span>
            <span className="text-[11px] font-mono-tabular text-[#85858B]">
              {inputStatus.connectedJoysticks.length} detected
            </span>
          </div>
          {inputStatus.connectedJoysticks.length > 0 ? (
            <div className="grid grid-cols-2 gap-2">
              {inputStatus.connectedJoysticks.map((j) => (
                <div
                  key={j.joyId}
                  className="px-3 py-2 rounded-lg bg-[#141415] border border-[#EDEDED]/[0.08] flex items-center justify-between gap-2 text-xs text-[#EDEDED]"
                >
                  <span className="truncate">{j.name}</span>
                  <span className="font-mono-tabular text-[11px] text-[#85858B] shrink-0">
                    #{j.joyId + 1}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[#85858B]">No joysticks detected</p>
          )}
        </section>
      </div>
    </div>
  );
};
