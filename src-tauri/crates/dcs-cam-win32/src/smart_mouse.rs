use dcs_cam_core::types::MouseBindButton;

pub const DEFAULT_HOLD_PASSTHROUGH_MS: u64 = 160;

#[derive(Debug, Clone)]
struct SmartMouseState {
    button: MouseBindButton,
    down_at: u64,
    accum_dist: f64,
    drag_engaged: bool,
    passed_to_dcs: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SmartMouseEndAction {
    Click,
    Release,
    None,
}

pub struct SmartMouseSwitchGate {
    hold_threshold_ms: u64,
    active: Option<SmartMouseState>,
}

impl Default for SmartMouseSwitchGate {
    fn default() -> Self {
        Self::new(DEFAULT_HOLD_PASSTHROUGH_MS)
    }
}

impl SmartMouseSwitchGate {
    pub fn new(hold_threshold_ms: u64) -> Self {
        Self {
            hold_threshold_ms,
            active: None,
        }
    }

    pub fn is_active(&self) -> bool {
        self.active.is_some()
    }

    pub fn active_button(&self) -> Option<MouseBindButton> {
        self.active.as_ref().map(|s| s.button)
    }

    pub fn begin_press(&mut self, button: MouseBindButton, now_ms: u64) {
        self.active = Some(SmartMouseState {
            button,
            down_at: now_ms,
            accum_dist: 0.0,
            drag_engaged: false,
            passed_to_dcs: false,
        });
    }

    pub fn feed_move(&mut self, dx: f64, dy: f64, deadzone_px: f64) -> bool {
        let Some(state) = self.active.as_mut() else {
            return false;
        };
        if state.drag_engaged || state.passed_to_dcs {
            return false;
        }
        state.accum_dist += dx.hypot(dy);
        if state.accum_dist >= deadzone_px.max(1.0) {
            state.drag_engaged = true;
            return true;
        }
        false
    }

    pub fn tick(&mut self, now_ms: u64) -> Option<MouseBindButton> {
        let state = self.active.as_mut()?;
        if state.drag_engaged || state.passed_to_dcs {
            return None;
        }
        if now_ms.saturating_sub(state.down_at) >= self.hold_threshold_ms {
            state.passed_to_dcs = true;
            return Some(state.button);
        }
        None
    }

    pub fn end_press(&mut self, button: MouseBindButton) -> SmartMouseEndAction {
        let Some(state) = self.active.as_ref() else {
            return SmartMouseEndAction::None;
        };
        if state.button != button {
            return SmartMouseEndAction::None;
        }
        let state = self.active.take().unwrap();
        if state.drag_engaged {
            SmartMouseEndAction::None
        } else if state.passed_to_dcs {
            SmartMouseEndAction::Release
        } else {
            SmartMouseEndAction::Click
        }
    }

    pub fn abort(&mut self) -> Option<MouseBindButton> {
        let state = self.active.take()?;
        if state.passed_to_dcs {
            Some(state.button)
        } else {
            None
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quick_click_replays_click() {
        let mut g = SmartMouseSwitchGate::default();
        g.begin_press(MouseBindButton::Right, 100);
        assert_eq!(g.tick(200), None);
        assert_eq!(g.end_press(MouseBindButton::Right), SmartMouseEndAction::Click);
    }

    #[test]
    fn hold_past_threshold_replays_down_then_release() {
        let mut g = SmartMouseSwitchGate::default();
        g.begin_press(MouseBindButton::Right, 100);
        assert_eq!(g.tick(270), Some(MouseBindButton::Right));
        assert_eq!(g.end_press(MouseBindButton::Right), SmartMouseEndAction::Release);
    }

    #[test]
    fn drag_beyond_deadzone_suppresses_click() {
        let mut g = SmartMouseSwitchGate::default();
        g.begin_press(MouseBindButton::Right, 100);
        assert!(g.feed_move(10.0, 0.0, 8.0));
        assert_eq!(g.tick(400), None);
        assert_eq!(g.end_press(MouseBindButton::Right), SmartMouseEndAction::None);
    }
}
