export type SmartMouseButton = 'middle' | 'right' | 'x1' | 'x2';

export interface SmartMouseState {
  button: SmartMouseButton;
  downAt: number;
  accumDist: number;
  dragEngaged: boolean;
  passedToDcs: boolean;
}

export const DEFAULT_HOLD_PASSTHROUGH_MS = 160;

/**
 * Distinguishes quick clicks and sustained holds (cockpit switches / rotaries)
 * from camera-look drags when a mouse button is bound to mouse-look hold.
 */
export class SmartMouseSwitchGate {
  private active: SmartMouseState | null = null;

  constructor(private readonly holdThresholdMs = DEFAULT_HOLD_PASSTHROUGH_MS) {}

  isActive(): boolean {
    return this.active !== null;
  }

  getActiveButton(): SmartMouseButton | null {
    return this.active?.button ?? null;
  }

  hasPassedToDcs(): boolean {
    return Boolean(this.active?.passedToDcs);
  }

  beginPress(button: SmartMouseButton, nowMs: number): void {
    this.active = {
      button,
      downAt: nowMs,
      accumDist: 0,
      dragEngaged: false,
      passedToDcs: false,
    };
  }

  /**
   * Feeds pointer movement while button is held.
   * Returns 'drag_engaged' on the transition where movement exceeds deadzone.
   */
  feedMove(
    dx: number,
    dy: number,
    deadzonePx: number
  ): 'none' | 'drag_engaged' {
    if (!this.active || this.active.dragEngaged || this.active.passedToDcs) {
      return 'none';
    }
    this.active.accumDist += Math.hypot(dx, dy);
    if (this.active.accumDist >= Math.max(1, deadzonePx)) {
      this.active.dragEngaged = true;
      return 'drag_engaged';
    }
    return 'none';
  }

  /**
   * Periodic check for sustained still holds (spring-loaded switches / rotary knobs).
   * Returns the button to replay DOWN to DCS when the hold threshold elapses.
   */
  tick(nowMs: number): SmartMouseButton | null {
    if (!this.active || this.active.dragEngaged || this.active.passedToDcs) {
      return null;
    }
    if (nowMs - this.active.downAt >= this.holdThresholdMs) {
      this.active.passedToDcs = true;
      return this.active.button;
    }
    return null;
  }

  /**
   * Completes the press when the user releases the mouse button.
   * Returns what synthetic events should be sent to DCS:
   * - 'click': replay full DOWN + UP (quick cockpit switch click)
   * - 'release': replay UP only (hold had already sent DOWN to DCS)
   * - 'none': camera-look drag occurred; suppress UP from DCS too
   */
  endPress(button: SmartMouseButton): 'click' | 'release' | 'none' {
    if (!this.active || this.active.button !== button) {
      return 'none';
    }
    const state = this.active;
    this.active = null;
    if (state.dragEngaged) {
      return 'none';
    }
    if (state.passedToDcs) {
      return 'release';
    }
    return 'click';
  }

  /**
   * Resets state safely on focus loss, recording, or shutdown.
   * Returns button requiring a synthetic UP if DOWN was already passed to DCS.
   */
  abort(): SmartMouseButton | null {
    const state = this.active;
    this.active = null;
    if (state?.passedToDcs) {
      return state.button;
    }
    return null;
  }
}
