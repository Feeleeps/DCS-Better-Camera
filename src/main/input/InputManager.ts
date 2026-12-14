import { Worker } from 'worker_threads';
import fs from 'fs';
import path from 'path';
import { EventEmitter } from 'events';
import {
  AppSettings,
  CameraPreset,
  DcsNativeView,
  InputBinding,
  InputStatus,
  KeybindMap,
  ManipulationAction,
  ModifierKey,
  MouseBindButton,
  RecordingTarget,
} from '../../shared/types';

const NATIVE_DCS_VIEW_VK: Record<number, DcsNativeView> = {
  0x72: 'f3',
  0x74: 'f5',
  0x75: 'f6',
  0x76: 'f7',
  0x78: 'f9',
  0x79: 'f10',
  0x7a: 'f11',
  0x7b: 'f12',
};
import {
  bindingSignature,
  formatModifiersPrefix,
  modifiersEqual,
  sortModifiers,
} from '../../shared/inputMatcher';
import { isModifierVk, normalizeVkCode, vkToModifier, vkToName } from './vkCodes';

export interface AxisRates {
  vx: number;
  vy: number;
  vz: number;
  dyaw: number;
  dpitch: number;
  droll: number;
  dzoom: number;
  inertia: number;
}

const POV_NAMES = ['Up', 'Right', 'Down', 'Left'];

export class MouseLookDragFilter {
  private active = false;
  private engaged = false;
  private accumDx = 0;
  private accumDy = 0;

  reset(): void {
    this.active = false;
    this.engaged = false;
    this.accumDx = 0;
    this.accumDy = 0;
  }

  feed(
    held: boolean,
    dx: number,
    dy: number,
    deadzonePx: number
  ): { dx: number; dy: number } {
    if (!held) {
      this.reset();
      return { dx: 0, dy: 0 };
    }
    const threshold = Math.max(0, deadzonePx);
    if (!this.active) {
      this.active = true;
      this.engaged = threshold <= 0;
      this.accumDx = 0;
      this.accumDy = 0;
    }
    if (this.engaged) {
      return { dx, dy };
    }
    this.accumDx += dx;
    this.accumDy += dy;
    if (Math.hypot(this.accumDx, this.accumDy) >= threshold) {
      this.engaged = true;
      return { dx: 0, dy: 0 };
    }
    return { dx: 0, dy: 0 };
  }
}

export class InputManager extends EventEmitter {
  private worker: Worker | null = null;
  private heldVks = new Set<number>();
  private heldMouseButtons = new Set<MouseBindButton>();
  private heldJoyControls = new Set<string>(); // "joy:<id>:<control>:<idx>"
  private pendingMouseDx = 0;
  private pendingMouseDy = 0;
  private pendingWheelDelta = 0;
  private mouseLookFilter = new MouseLookDragFilter();

  private keybinds: KeybindMap;
  private presets: CameraPreset[] = [];
  private settings: AppSettings;

  private recordingTarget: RecordingTarget | null = null;
  private appFocused = false;
  private typingInInput = false;
  private nativeViewPaused = false;
  private status: InputStatus = {
    hooksActive: false,
    dcsFocused: false,
    dcsRunning: false,
    connectedJoysticks: [],
    error: null,
  };

  private axisLoop: NodeJS.Timeout | null = null;
  private sentZeroLastTick = true;

  constructor(keybinds: KeybindMap, settings: AppSettings) {
    super();
    this.keybinds = keybinds;
    this.settings = settings;
  }

  start(): void {
    if (this.worker) return;
    try {
      const candidates = [
        path.join(__dirname, 'win32Worker.js'),
        path.join(__dirname, 'input', 'win32Worker.js'),
      ];
      const workerPath = candidates.find((p) => fs.existsSync(p)) ?? candidates[0];
      this.worker = new Worker(workerPath);
      this.worker.on('message', (msg) => this.handleWorkerMessage(msg));
      this.worker.on('error', (err) => {
        this.status.hooksActive = false;
        this.status.error = err.message;
        this.emit('status', this.getStatus());
      });
      this.syncWorkerConfig();
    } catch (err) {
      this.status.hooksActive = false;
      this.status.error =
        err instanceof Error ? err.message : 'Failed to start Win32 input worker';
    }

    this.axisLoop = setInterval(() => this.tickAxisLoop(), 16);
  }

  stop(): void {
    if (this.axisLoop) {
      clearInterval(this.axisLoop);
      this.axisLoop = null;
    }
    if (this.worker) {
      this.worker.postMessage({ type: 'shutdown' });
      this.worker = null;
    }
  }

  getStatus(): InputStatus {
    return { ...this.status };
  }

  updateConfig(
    keybinds: KeybindMap,
    presets: CameraPreset[],
    settings: AppSettings
  ): void {
    this.keybinds = keybinds;
    this.presets = presets;
    this.settings = settings;
    this.syncWorkerConfig();
  }

  startRecording(target: RecordingTarget): void {
    this.recordingTarget = target;
    this.worker?.postMessage({ type: 'recording', active: true });
  }

  cancelRecording(): void {
    if (!this.recordingTarget) return;
    const target = this.recordingTarget;
    this.recordingTarget = null;
    this.worker?.postMessage({ type: 'recording', active: false });
    this.emit('recording_result', {
      cancelled: true,
      binding: null,
      target,
    });
  }

  private syncWorkerConfig(): void {
    if (!this.worker) return;
    const suppressedKeys: { vkCode: number; modifiers: ModifierKey[] }[] = [];
    const suppressedMouse: { button: MouseBindButton; modifiers: ModifierKey[] }[] = [];

    const collect = (binding: InputBinding | null) => {
      if (!binding) return;
      if (binding.kind === 'keyboard' && !isModifierVk(binding.vkCode)) {
        suppressedKeys.push({
          vkCode: binding.vkCode,
          modifiers: sortModifiers(binding.modifiers),
        });
      } else if (binding.kind === 'mouse') {
        suppressedMouse.push({
          button: binding.button,
          modifiers: sortModifiers(binding.modifiers),
        });
      }
    };

    for (const binding of Object.values(this.keybinds)) {
      collect(binding);
    }
    for (const preset of this.presets) {
      collect(preset.binding);
    }

    const mouseLookBinding = this.keybinds.mouseLookHold;
    const mouseLookButton =
      mouseLookBinding?.kind === 'mouse' && mouseLookBinding.modifiers.length === 0
        ? mouseLookBinding.button
        : null;

    this.worker.postMessage({
      type: 'config',
      config: {
        suppressBoundKeys: this.settings.suppressBoundKeys,
        wheelZoomEnabled: this.settings.wheelZoomEnabled,
        onlyWhenDcsFocused: this.settings.onlyWhenDcsFocused,
        nativeViewPaused: this.nativeViewPaused,
        mouseLookButton,
        mouseLookDeadzonePx: this.settings.mouseLookDeadzonePx ?? 8,
        suppressedKeys,
        suppressedMouse,
      },
    });
  }

  setNativeViewPaused(paused: boolean): void {
    if (this.nativeViewPaused === paused) return;
    this.nativeViewPaused = paused;
    if (paused) {
      this.pendingMouseDx = 0;
      this.pendingMouseDy = 0;
      this.pendingWheelDelta = 0;
    }
    this.syncWorkerConfig();
  }

  private getCurrentModifiers(): ModifierKey[] {
    const mods: ModifierKey[] = [];
    if (this.heldVks.has(0x11)) mods.push('ctrl');
    if (this.heldVks.has(0x12)) mods.push('alt');
    if (this.heldVks.has(0x10)) mods.push('shift');
    return sortModifiers(mods);
  }

  setAppFocused(focused: boolean): void {
    this.appFocused = focused;
    if (!focused) {
      this.typingInInput = false;
    }
  }

  setTypingInInput(typing: boolean): void {
    this.typingInInput = typing;
  }

  private isInputAllowed(): boolean {
    if (!this.settings.onlyWhenDcsFocused) {
      return true;
    }
    return this.status.dcsFocused;
  }

  private handleWorkerMessage(msg: { type: string; [key: string]: unknown }): void {
    switch (msg.type) {
      case 'status':
        this.status.hooksActive = Boolean(msg.hooksActive);
        this.status.error = (msg.error as string | null) ?? null;
        this.emit('status', this.getStatus());
        break;

      case 'dcs_focus':
        this.status.dcsFocused = Boolean(msg.focused);
        this.emit('status', this.getStatus());
        break;

      case 'dcs_running':
        this.status.dcsRunning = Boolean(msg.running);
        this.emit('status', this.getStatus());
        break;

      case 'joy_devices':
        this.status.connectedJoysticks = msg.devices as {
          joyId: number;
          name: string;
        }[];
        this.emit('status', this.getStatus());
        break;

      case 'key_down': {
        const rawVk = msg.vkCode as number;
        const vk = normalizeVkCode(rawVk);
        const wasHeld = this.heldVks.has(vk);
        this.heldVks.add(vk);

        if (this.recordingTarget) {
          if (vk === 0x1b) {
            this.cancelRecording();
            return;
          }
          if (!isModifierVk(vk)) {
            const mods = this.getCurrentModifiers();
            const prefix = formatModifiersPrefix(mods);
            const keyName = vkToName(vk);
            const binding: InputBinding = {
              kind: 'keyboard',
              vkCode: vk,
              modifiers: mods,
              display: prefix ? `${prefix}+${keyName}` : keyName,
            };
            this.finishRecording(binding);
          }
          return;
        }

        if (!wasHeld) {
          if (this.isInputAllowed()) {
            const triggered = this.checkDiscreteTriggers('keyboard', { vk });
            const nativeView = NATIVE_DCS_VIEW_VK[vk];
            if (!triggered && nativeView && this.getCurrentModifiers().length === 0) {
              this.setNativeViewPaused(true);
              this.emit('native_dcs_view_key', nativeView);
            } else if (
              !triggered &&
              !nativeView &&
              this.getCurrentModifiers().length === 0 &&
              vk >= 0x31 &&
              vk <= 0x35
            ) {
              this.emit('seat_key_pressed', vk - 0x30);
            }
          } else {
            this.checkOverlayTrigger('keyboard', { vk });
          }
        }
        break;
      }

      case 'key_up': {
        const vk = normalizeVkCode(msg.vkCode as number);
        this.heldVks.delete(vk);
        break;
      }

      case 'mouse_down': {
        const button = msg.button as MouseBindButton;
        const wasHeld = this.heldMouseButtons.has(button);
        this.heldMouseButtons.add(button);

        if (this.recordingTarget) {
          const mods = this.getCurrentModifiers();
          const prefix = formatModifiersPrefix(mods);
          const labels: Record<MouseBindButton, string> = {
            middle: 'Middle Mouse',
            right: 'Right Mouse',
            x1: 'Mouse 4',
            x2: 'Mouse 5',
          };
          const binding: InputBinding = {
            kind: 'mouse',
            button,
            modifiers: mods,
            display: prefix ? `${prefix}+${labels[button]}` : labels[button],
          };
          this.finishRecording(binding);
          return;
        }

        if (!wasHeld) {
          if (this.isInputAllowed()) {
            this.checkDiscreteTriggers('mouse', { button });
          } else {
            this.checkOverlayTrigger('mouse', { button });
          }
        }
        break;
      }

      case 'mouse_up': {
        const button = msg.button as MouseBindButton;
        this.heldMouseButtons.delete(button);
        if (!this.isActionHeld('mouseLookHold')) {
          this.mouseLookFilter.reset();
        }
        break;
      }

      case 'mouse_move': {
        if (!this.recordingTarget && !this.nativeViewPaused && this.isInputAllowed()) {
          const held = this.isActionHeld('mouseLookHold');
          const deadzone = this.settings.mouseLookDeadzonePx ?? 8;
          const filtered = this.mouseLookFilter.feed(
            held,
            msg.dx as number,
            msg.dy as number,
            deadzone
          );
          if (filtered.dx !== 0 || filtered.dy !== 0) {
            this.pendingMouseDx += filtered.dx;
            this.pendingMouseDy += filtered.dy;
          }
        } else {
          this.mouseLookFilter.reset();
        }
        break;
      }

      case 'mouse_wheel': {
        if (!this.recordingTarget && !this.nativeViewPaused && this.isInputAllowed()) {
          if (this.settings.wheelZoomEnabled || this.isActionHeld('mouseLookHold')) {
            this.pendingWheelDelta += msg.delta as number;
          }
        }
        break;
      }

      case 'joy_button_down': {
        const joyId = msg.joyId as number;
        const deviceName = msg.deviceName as string;
        const button = msg.button as number;
        const key = `joy:${joyId}:button:${button}`;
        const wasHeld = this.heldJoyControls.has(key);
        this.heldJoyControls.add(key);

        if (this.recordingTarget) {
          const binding: InputBinding = {
            kind: 'joystick',
            joyId,
            deviceName,
            control: 'button',
            index: button,
            display: `${deviceName} Btn ${button}`,
          };
          this.finishRecording(binding);
          return;
        }

        if (!wasHeld) {
          if (this.isInputAllowed()) {
            this.checkDiscreteTriggers('joystick', { joyId, control: 'button', index: button });
          } else {
            this.checkOverlayTrigger('joystick', { joyId, control: 'button', index: button });
          }
        }
        break;
      }

      case 'joy_button_up': {
        const key = `joy:${msg.joyId}:button:${msg.button}`;
        this.heldJoyControls.delete(key);
        break;
      }

      case 'joy_pov_down': {
        const joyId = msg.joyId as number;
        const deviceName = msg.deviceName as string;
        const dir = msg.dir as number;
        const key = `joy:${joyId}:pov:${dir}`;
        this.heldJoyControls.add(key);

        if (this.recordingTarget) {
          const binding: InputBinding = {
            kind: 'joystick',
            joyId,
            deviceName,
            control: 'pov',
            index: dir,
            display: `${deviceName} POV ${POV_NAMES[dir] ?? dir}`,
          };
          this.finishRecording(binding);
          return;
        }

        if (this.isInputAllowed()) {
          this.checkDiscreteTriggers('joystick', { joyId, control: 'pov', index: dir });
        } else {
          this.checkOverlayTrigger('joystick', { joyId, control: 'pov', index: dir });
        }
        break;
      }

      case 'joy_pov_up': {
        const key = `joy:${msg.joyId}:pov:${msg.dir}`;
        this.heldJoyControls.delete(key);
        break;
      }
    }
  }

  private finishRecording(binding: InputBinding): void {
    const target = this.recordingTarget;
    this.recordingTarget = null;
    this.worker?.postMessage({ type: 'recording', active: false });
    if (target) {
      this.emit('recording_result', {
        cancelled: false,
        binding,
        target,
      });
    }
  }

  private matchesBindingEdge(
    binding: InputBinding | null,
    kind: 'keyboard' | 'mouse' | 'joystick',
    payload: { vk?: number; button?: MouseBindButton; joyId?: number; control?: 'button' | 'pov'; index?: number }
  ): boolean {
    if (!binding || binding.kind !== kind) return false;
    const mods = this.getCurrentModifiers();
    if (binding.kind === 'keyboard' && kind === 'keyboard') {
      return binding.vkCode === payload.vk && modifiersEqual(binding.modifiers, mods);
    }
    if (binding.kind === 'mouse' && kind === 'mouse') {
      return binding.button === payload.button && modifiersEqual(binding.modifiers, mods);
    }
    if (binding.kind === 'joystick' && kind === 'joystick') {
      return (
        binding.joyId === payload.joyId &&
        binding.control === payload.control &&
        binding.index === payload.index
      );
    }
    return false;
  }

  private checkOverlayTrigger(
    kind: 'keyboard' | 'mouse' | 'joystick',
    payload: { vk?: number; button?: MouseBindButton; joyId?: number; control?: 'button' | 'pov'; index?: number }
  ): boolean {
    if (this.typingInInput) return false;
    if (this.settings.onlyWhenDcsFocused && !this.status.dcsFocused && !this.appFocused) {
      return false;
    }
    if (this.matchesBindingEdge(this.keybinds.toggleOverlay, kind, payload)) {
      this.emit('trigger_action', 'toggleOverlay');
      return true;
    }
    return false;
  }

  private checkDiscreteTriggers(
    kind: 'keyboard' | 'mouse' | 'joystick',
    payload: { vk?: number; button?: MouseBindButton; joyId?: number; control?: 'button' | 'pov'; index?: number }
  ): boolean {
    const matchingPresets = this.presets
      .filter((preset) => this.matchesBindingEdge(preset.binding, kind, payload))
      .sort((a, b) => {
        if (a.mode !== b.mode) return a.mode === 'internal' ? -1 : 1;
        return a.order - b.order;
      });
    if (matchingPresets.length > 0) {
      this.setNativeViewPaused(false);
      this.emit(
        'trigger_preset_cycle',
        matchingPresets.map((p) => p.id)
      );
      return true;
    }

    const discreteActions: ManipulationAction[] = [
      'resetCamera',
      'toggleHeadtracker',
      'toggleOverlay',
      'capturePreset',
      'dropStaticCam',
      'nextInternal',
      'prevInternal',
      'nextExternal',
      'prevExternal',
      'speedIncrease',
      'speedDecrease',
    ];
    let matchedAny = false;
    for (const action of discreteActions) {
      if (action === 'toggleOverlay' && this.typingInInput) continue;
      if (this.matchesBindingEdge(this.keybinds[action], kind, payload)) {
        matchedAny = true;
        this.emit('trigger_action', action);
      }
    }
    return matchedAny;
  }

  private isActionHeld(action: ManipulationAction): boolean {
    const binding = this.keybinds[action];
    if (!binding) return false;

    if (binding.kind === 'keyboard') {
      if (!this.heldVks.has(binding.vkCode)) return false;
      // For modifier-only binds (Shift/Ctrl/Alt), don't require extra modifiers
      if (isModifierVk(binding.vkCode)) return true;
      const curMods = this.getCurrentModifiers();
      // Allow speedFast/speedSlow modifiers to also be held concurrently without breaking movement
      const fastMod =
        this.keybinds.speedFast?.kind === 'keyboard'
          ? vkToModifier(this.keybinds.speedFast.vkCode)
          : null;
      const slowMod =
        this.keybinds.speedSlow?.kind === 'keyboard'
          ? vkToModifier(this.keybinds.speedSlow.vkCode)
          : null;

      for (const reqMod of binding.modifiers) {
        if (!curMods.includes(reqMod)) return false;
      }
      for (const heldMod of curMods) {
        if (!binding.modifiers.includes(heldMod)) {
          if (heldMod !== fastMod && heldMod !== slowMod) {
            return false;
          }
        }
      }
      return true;
    }

    if (binding.kind === 'mouse') {
      return this.heldMouseButtons.has(binding.button);
    }

    if (binding.kind === 'joystick') {
      return this.heldJoyControls.has(
        `joy:${binding.joyId}:${binding.control}:${binding.index}`
      );
    }

    return false;
  }

  private tickAxisLoop(): void {
    if (this.recordingTarget || !this.isInputAllowed()) {
      this.pendingMouseDx = 0;
      this.pendingMouseDy = 0;
      this.pendingWheelDelta = 0;
      this.heldVks.clear();
      this.heldMouseButtons.clear();
      this.heldJoyControls.clear();
      if (!this.sentZeroLastTick) {
        this.sentZeroLastTick = true;
        this.emit('axis_input', {
          vx: 0,
          vy: 0,
          vz: 0,
          dyaw: 0,
          dpitch: 0,
          droll: 0,
          dzoom: 0,
          inertia: this.settings.inertia,
        } satisfies AxisRates);
      }
      return;
    }

    let mult = 1.0;
    if (this.isActionHeld('speedFast')) mult = this.settings.fastMultiplier;
    else if (this.isActionHeld('speedSlow')) mult = this.settings.slowMultiplier;

    let vx = 0;
    let vy = 0;
    let vz = 0;
    if (this.isActionHeld('moveForward')) vx += 1;
    if (this.isActionHeld('moveBackward')) vx -= 1;
    if (this.isActionHeld('moveUp')) vy += 1;
    if (this.isActionHeld('moveDown')) vy -= 1;
    if (this.isActionHeld('moveRight')) vz += 1;
    if (this.isActionHeld('moveLeft')) vz -= 1;

    vx *= this.settings.moveSpeed * mult;
    vy *= this.settings.moveSpeed * mult;
    vz *= this.settings.moveSpeed * mult;

    let dyaw = 0;
    let dpitch = 0;
    let droll = 0;
    let dzoom = 0;

    if (this.isActionHeld('panRight')) dyaw += 1;
    if (this.isActionHeld('panLeft')) dyaw -= 1;
    if (this.isActionHeld('tiltUp')) dpitch += 1;
    if (this.isActionHeld('tiltDown')) dpitch -= 1;
    if (this.isActionHeld('rollRight')) droll += 1;
    if (this.isActionHeld('rollLeft')) droll -= 1;

    dyaw *= this.settings.rotateSpeed * mult;
    dpitch *= this.settings.rotateSpeed * mult;
    droll *= this.settings.rotateSpeed * mult;

    if (this.isActionHeld('zoomIn')) dzoom -= this.settings.zoomSpeed * mult;
    if (this.isActionHeld('zoomOut')) dzoom += this.settings.zoomSpeed * mult;

    if (this.pendingMouseDx !== 0 || this.pendingMouseDy !== 0) {
      const signX = this.settings.invertMouseX ? -1 : 1;
      const signY = this.settings.invertMouseY ? 1 : -1;
      // Convert mouse pixel delta over 16ms tick into deg/sec rate
      dyaw += this.pendingMouseDx * this.settings.mouseSensitivity * 60 * signX;
      dpitch += this.pendingMouseDy * this.settings.mouseSensitivity * 60 * signY;
      this.pendingMouseDx = 0;
      this.pendingMouseDy = 0;
    }

    if (this.pendingWheelDelta !== 0) {
      const wheelSign = this.settings.invertWheelZoom ? -1 : 1;
      dzoom -= (this.pendingWheelDelta / 120) * 180 * wheelSign;
      this.pendingWheelDelta = 0;
    }

    const isZero =
      vx === 0 &&
      vy === 0 &&
      vz === 0 &&
      dyaw === 0 &&
      dpitch === 0 &&
      droll === 0 &&
      dzoom === 0;

    if (!isZero || !this.sentZeroLastTick) {
      if (!isZero && this.nativeViewPaused) {
        this.setNativeViewPaused(false);
      }
      this.sentZeroLastTick = isZero;
      this.emit('axis_input', {
        vx,
        vy,
        vz,
        dyaw,
        dpitch,
        droll,
        dzoom,
        inertia: this.settings.inertia,
      } satisfies AxisRates);
    }
  }
}

export { bindingSignature };
