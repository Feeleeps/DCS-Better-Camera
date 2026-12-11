import React from 'react';
import { Activity, Gamepad2, Mouse, RotateCcw, ShieldCheck, Sliders } from 'lucide-react';
import { DEFAULT_CAMERA_EFFECTS } from '../../shared/defaults';
import { CameraEffectsSettings } from '../../shared/types';
import {
  describeScale,
  INERTIA_LABELS,
  SENSITIVITY_LABELS,
  SPEED_LABELS,
} from '../utils/metricFormat';
import { useAppStore } from '../store/useAppStore';

const EFFECT_INTENSITY_LABELS = ['Off', 'Subtle', 'Realistic', 'Pronounced', 'Strong'];

export const SettingsPage: React.FC = () => {
  const { settings, inputStatus, updateSettings } = useAppStore();

  const effects = settings.effects ?? DEFAULT_CAMERA_EFFECTS;
  const updateEffect = (patch: Partial<CameraEffectsSettings>) => {
    updateSettings({
      effects: {
        ...effects,
        ...patch,
      },
    });
  };

  return (
    <div className="flex-1 overflow-y-auto p-5">
      <div className="max-w-3xl mx-auto space-y-4">
        {/* Speed & Smoothness */}
        <section className="bg-[#121826] border border-slate-800/80 rounded-xl p-4 space-y-3.5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
            <Sliders className="w-3.5 h-3.5 text-sky-400" />
            Speed & Smoothness
          </div>
          {(
            [
              {
                key: 'moveSpeed',
                label: 'Move Speed',
                min: 0.2,
                max: 20,
                step: 0.1,
                unit: 'm/s',
                low: 'Slow',
                high: 'Fast',
                labels: SPEED_LABELS,
              },
              {
                key: 'rotateSpeed',
                label: 'Look / Roll Speed',
                min: 10,
                max: 180,
                step: 5,
                unit: '°/s',
                low: 'Slow',
                high: 'Fast',
                labels: SPEED_LABELS,
              },
              {
                key: 'zoomSpeed',
                label: 'Zoom Speed',
                min: 5,
                max: 120,
                step: 5,
                unit: '°/s',
                low: 'Slow',
                high: 'Fast',
                labels: SPEED_LABELS,
              },
              {
                key: 'fastMultiplier',
                label: 'Fast Boost',
                min: 1.5,
                max: 10,
                step: 0.5,
                unit: 'x',
                low: 'Gentle',
                high: 'Rapid',
                labels: SPEED_LABELS,
              },
              {
                key: 'slowMultiplier',
                label: 'Precision Mode',
                min: 0.05,
                max: 0.8,
                step: 0.05,
                unit: 'x',
                low: 'Ultra Fine',
                high: 'Mild',
                labels: ['Ultra Fine', 'Fine', 'Balanced', 'Moderate', 'Mild'],
              },
              {
                key: 'inertia',
                label: 'Smoothness / Inertia',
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
                <span className="text-slate-400">{item.label}</span>
                <span className="font-mono-tabular text-slate-200">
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
                className="w-full accent-sky-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
              />
              {!settings.showExactMetrics && (
                <div className="flex justify-between text-[10px] text-slate-500">
                  <span>{item.low}</span>
                  <span>{item.high}</span>
                </div>
              )}
            </div>
          ))}
        </section>

        {/* Camera Effects (Pilot Internal Views) */}
        <section className="bg-[#121826] border border-slate-800/80 rounded-xl p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
              <Activity className="w-3.5 h-3.5 text-emerald-400" />
              Pilot Camera Effects
            </div>
            <div className="flex items-center gap-3">
              <button
                onClick={() => updateSettings({ effects: { ...DEFAULT_CAMERA_EFFECTS } })}
                title="Reset effects to realistic defaults"
                className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
              <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                <span>Enabled</span>
                <input
                  type="checkbox"
                  checked={effects.enabled}
                  onChange={(e) => updateEffect({ enabled: e.target.checked })}
                  className="accent-emerald-400 cursor-pointer"
                />
              </label>
            </div>
          </div>

          <p className="text-[11px] text-slate-500">
            Applies only to <strong className="text-slate-300">Pilot</strong> cockpit views. Hard Mounted instrument views stay completely locked.
          </p>

          {(
            [
              {
                key: 'turnLookAhead',
                label: 'Turn Look-Ahead',
                hint: 'Subtle head anticipation into turns & pitch',
              },
              {
                key: 'gForceMovement',
                label: 'G-Force Head Inertia',
                hint: 'Seat compression & thrust/lateral head lag',
              },
              {
                key: 'touchdownShake',
                label: 'Touchdown Shake',
                hint: 'Damped gear impact thump on landing',
              },
              {
                key: 'groundRollRumble',
                label: 'Ground Roll & Taxi Rumble',
                hint: 'Gentle runway surface vibration with speed',
              },
              {
                key: 'airframeBuffet',
                label: 'Stall, High-G & Transonic Buffet',
                hint: 'High AoA, G-load, and Mach ~0.99 shockwave shudder',
              },
              {
                key: 'engineVibration',
                label: 'Engine & Afterburner Hum',
                hint: 'Subtle RPM & afterburner mechanical resonance',
              },
              {
                key: 'aeroDragRumble',
                label: 'Speedbrake, Flaps & Gear Rumble',
                hint: 'Airflow vibration when drag devices extend at speed',
              },
              {
                key: 'carrierOpsImpulse',
                label: 'Catapult & Arresting Wire Snap',
                hint: 'Headrest & harness impulse on carrier launch/recovery',
              },
              {
                key: 'weaponRecoil',
                label: 'Gun Recoil & Ordnance Release',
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
                  <span className="text-slate-300">
                    {item.label}{' '}
                    <span className="text-[10px] text-slate-500 ml-1">({item.hint})</span>
                  </span>
                  <span className="font-mono-tabular text-slate-200 shrink-0 ml-2">
                    {settings.showExactMetrics
                      ? `${Math.round(val * 100)}%`
                      : val === 0
                        ? 'Off'
                        : describeScale(val, 0.01, 2.0, EFFECT_INTENSITY_LABELS.slice(1))}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.05}
                  value={val}
                  onChange={(e) =>
                    updateEffect({ [item.key]: parseFloat(e.target.value) })
                  }
                  className="w-full accent-emerald-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
                />
                {!settings.showExactMetrics && (
                  <div className="flex justify-between text-[10px] text-slate-500">
                    <span>Off</span>
                    <span>Strong</span>
                  </div>
                )}
              </div>
            );
          })}
        </section>

        {/* Mouse & Wheel */}
        <section className="bg-[#121826] border border-slate-800/80 rounded-xl p-4 space-y-3.5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
            <Mouse className="w-3.5 h-3.5 text-sky-400" />
            Mouse & Wheel
          </div>
          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-slate-400">Mouse Sensitivity</span>
              <span className="font-mono-tabular text-slate-200">
                {settings.showExactMetrics
                  ? settings.mouseSensitivity.toFixed(2)
                  : describeScale(settings.mouseSensitivity, 0.05, 1.0, SENSITIVITY_LABELS)}
              </span>
            </div>
            <input
              type="range"
              min={0.05}
              max={1.0}
              step={0.01}
              value={settings.mouseSensitivity}
              onChange={(e) =>
                updateSettings({ mouseSensitivity: parseFloat(e.target.value) })
              }
              className="w-full accent-sky-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
            />
            {!settings.showExactMetrics && (
              <div className="flex justify-between text-[10px] text-slate-500">
                <span>Low</span>
                <span>High</span>
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-slate-800 grid grid-cols-3 gap-3">
            <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
              <span>Invert Mouse X</span>
              <input
                type="checkbox"
                checked={settings.invertMouseX}
                onChange={(e) =>
                  updateSettings({ invertMouseX: e.target.checked })
                }
                className="accent-sky-400 cursor-pointer"
              />
            </label>
            <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
              <span>Invert Mouse Y</span>
              <input
                type="checkbox"
                checked={settings.invertMouseY}
                onChange={(e) =>
                  updateSettings({ invertMouseY: e.target.checked })
                }
                className="accent-sky-400 cursor-pointer"
              />
            </label>
            <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
              <span>Invert Zoom Scroll</span>
              <input
                type="checkbox"
                checked={settings.invertWheelZoom}
                onChange={(e) =>
                  updateSettings({ invertWheelZoom: e.target.checked })
                }
                className="accent-sky-400 cursor-pointer"
              />
            </label>
          </div>

          <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer pt-1">
            <span>Mouse wheel zooms without holding look button</span>
            <input
              type="checkbox"
              checked={settings.wheelZoomEnabled}
              onChange={(e) =>
                updateSettings({ wheelZoomEnabled: e.target.checked })
              }
              className="accent-sky-400 cursor-pointer"
            />
          </label>
        </section>

        {/* Input & View Behavior */}
        <section className="bg-[#121826] border border-slate-800/80 rounded-xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            Input & View Behavior
          </div>
          <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
            <span>Only active when DCS window is focused</span>
            <input
              type="checkbox"
              checked={settings.onlyWhenDcsFocused}
              onChange={(e) =>
                updateSettings({ onlyWhenDcsFocused: e.target.checked })
              }
              className="accent-sky-400 cursor-pointer"
            />
          </label>
          <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
            <span>Suppress bound keys from reaching DCS</span>
            <input
              type="checkbox"
              checked={settings.suppressBoundKeys}
              onChange={(e) =>
                updateSettings({ suppressBoundKeys: e.target.checked })
              }
              className="accent-sky-400 cursor-pointer"
            />
          </label>
          <label className="flex items-center justify-between gap-3 text-xs text-slate-300 cursor-pointer">
            <div>
              <div>Auto-hide external info bar (once per flight)</div>
              <div className="text-[10px] text-slate-500">
                Sends DCS Info Bar toggle on first external view entry each flight
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.autoHideExternalInfoBar}
              onChange={(e) =>
                updateSettings({ autoHideExternalInfoBar: e.target.checked })
              }
              className="accent-sky-400 cursor-pointer"
            />
          </label>
          <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
            <span>Show exact numeric metrics (m/s, °, ms)</span>
            <input
              type="checkbox"
              checked={settings.showExactMetrics}
              onChange={(e) =>
                updateSettings({ showExactMetrics: e.target.checked })
              }
              className="accent-sky-400 cursor-pointer"
            />
          </label>
          <label className="flex items-center justify-between gap-3 text-xs text-slate-300 cursor-pointer">
            <div>
              <div>Compact UI mode</div>
              <div className="text-[10px] text-slate-500">
                Shrink window to basic camera switching, capture & reset controls
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.compactMode}
              onChange={(e) =>
                updateSettings({ compactMode: e.target.checked })
              }
              className="accent-sky-400 cursor-pointer"
            />
          </label>
          <div className="pt-2 border-t border-slate-800 space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <div>
                <div className="text-slate-300">Startup behavior (after first-time setup)</div>
                <div className="text-[10px] text-slate-500">
                  Choose whether to launch into the system tray or open in the taskbar
                </div>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'tray', label: 'System Tray (Default)' },
                  { id: 'full', label: 'Full UI in Taskbar' },
                  { id: 'compact', label: 'Compact in Taskbar' },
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
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-medium border cursor-pointer transition-colors ${
                    settings.startupMode === opt.id
                      ? 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* HOTAS / Controllers */}
        <section className="bg-[#121826] border border-slate-800/80 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-300">
            <span className="flex items-center gap-2">
              <Gamepad2 className="w-3.5 h-3.5 text-sky-400" />
              HOTAS / Controllers
            </span>
            <span className="text-[11px] font-normal text-slate-400">
              {inputStatus.connectedJoysticks.length} detected
            </span>
          </div>
          {inputStatus.connectedJoysticks.length > 0 ? (
            <div className="grid grid-cols-2 gap-1.5">
              {inputStatus.connectedJoysticks.map((j) => (
                <div
                  key={j.joyId}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-200 truncate"
                >
                  {j.name}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500">No joysticks detected.</p>
          )}
        </section>
      </div>
    </div>
  );
};
