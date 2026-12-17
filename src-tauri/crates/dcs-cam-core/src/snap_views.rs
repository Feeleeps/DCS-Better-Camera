use regex::Regex;
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

use crate::dcs_discovery::{discover_dcs_root_candidates, discover_saved_games_candidates};
use crate::dcs_view_limits::find_matching_brace;
use crate::defaults::infer_internal_view_type;
use crate::types::{CameraMode, CameraPose, CameraPreset, EasingType, ExternalAttachMode};

#[derive(Debug, Clone)]
pub struct ParsedSnapView {
    pub slot: u32,
    pub name: String,
    pub view_angle: f64,
    pub h_angle: f64,
    pub v_angle: f64,
    pub x_trans: f64,
    pub y_trans: f64,
    pub z_trans: f64,
    pub roll_angle: f64,
}

fn slot_name(slot: u32) -> String {
    match slot {
        1..=10 => format!("Snap View {}", slot - 1),
        11 => "Left Mirror (Snap)".to_string(),
        12 => "Right Mirror (Snap)".to_string(),
        13 => "Default View (Snap)".to_string(),
        _ => format!("Snap View {slot}"),
    }
}

fn extract_number_field(block: &str, field: &str, fallback: f64) -> f64 {
    let re = Regex::new(&format!(r"\b{field}\s*=\s*(-?\d+(?:\.\d+)?)")).unwrap();
    re.captures(block)
        .and_then(|c| c[1].parse::<f64>().ok())
        .filter(|n| n.is_finite())
        .unwrap_or(fallback)
}

pub fn find_snap_views_files(
    user_home_dir: Option<&Path>,
    custom_dcs_path: &str,
) -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    let trimmed = custom_dcs_path.trim();
    if !trimmed.is_empty() {
        candidates.push(
            PathBuf::from(trimmed)
                .join("Config")
                .join("View")
                .join("SnapViews.lua"),
        );
    }
    for c in discover_saved_games_candidates(user_home_dir, custom_dcs_path) {
        candidates.push(c.dir.join("Config").join("View").join("SnapViews.lua"));
    }
    for root in discover_dcs_root_candidates(user_home_dir, custom_dcs_path) {
        candidates.push(
            root.join("Config")
                .join("View")
                .join("SnapViewsDefault.lua"),
        );
    }

    let mut seen = HashSet::new();
    candidates
        .into_iter()
        .filter(|p| {
            let abs = fs::canonicalize(p).unwrap_or_else(|_| p.clone());
            let key = abs.to_string_lossy().to_ascii_lowercase();
            seen.insert(key) && p.exists()
        })
        .collect()
}

pub fn parse_aircraft_snap_views(lua_content: &str, aircraft_id: &str) -> Vec<ParsedSnapView> {
    let escaped = regex::escape(aircraft_id);
    let ac_re = Regex::new(&format!(r#"SnapViews\[["']{escaped}["']\]\s*=\s*\{{"#)).unwrap();
    let Some(m) = ac_re.find(lua_content) else {
        return Vec::new();
    };
    let ac_open = m.end() - 1;
    let Some(ac_close) = find_matching_brace(lua_content, ac_open) else {
        return Vec::new();
    };
    let ac_block = &lua_content[ac_open + 1..ac_close];

    let seat_re = Regex::new(r"\[1\]\s*=\s*\{").unwrap();
    let Some(sm) = seat_re.find(ac_block) else {
        return Vec::new();
    };
    let seat_open = sm.end() - 1;
    let Some(seat_close) = find_matching_brace(ac_block, seat_open) else {
        return Vec::new();
    };
    let seat_block = &ac_block[seat_open + 1..seat_close];

    let slot_re = Regex::new(r"\[(\d+)\]\s*=\s*\{").unwrap();
    let mut results = Vec::new();
    let mut pos = 0usize;
    while pos < seat_block.len() {
        let Some(cap) = slot_re.captures(&seat_block[pos..]) else {
            break;
        };
        let full = cap.get(0).unwrap();
        let slot: u32 = cap[1].parse().unwrap_or(0);
        let s_open = pos + full.end() - 1;
        let Some(s_close) = find_matching_brace(seat_block, s_open) else {
            break;
        };
        pos = s_close + 1;
        if !(1..=13).contains(&slot) {
            continue;
        }
        let body = &seat_block[s_open + 1..s_close];
        results.push(ParsedSnapView {
            slot,
            name: slot_name(slot),
            view_angle: extract_number_field(body, "viewAngle", 75.0),
            h_angle: extract_number_field(body, "hAngle", 0.0),
            v_angle: extract_number_field(body, "vAngle", 0.0),
            x_trans: extract_number_field(body, "x_trans", 0.0),
            y_trans: extract_number_field(body, "y_trans", 0.0),
            z_trans: extract_number_field(body, "z_trans", 0.0),
            roll_angle: extract_number_field(body, "rollAngle", 0.0),
        });
    }
    results
}

pub fn snap_views_to_presets(
    parsed: &[ParsedSnapView],
    transition_duration_ms: u32,
    easing: EasingType,
    starting_order: i32,
) -> Vec<CameraPreset> {
    let base = parsed.iter().find(|sv| sv.slot == 13);
    let base_x = base.map(|b| b.x_trans).unwrap_or(0.0);
    let base_y = base.map(|b| b.y_trans).unwrap_or(0.0);
    let base_z = base.map(|b| b.z_trans).unwrap_or(0.0);
    let base_yaw = base.map(|b| -b.h_angle).unwrap_or(0.0);
    let base_pitch = base.map(|b| b.v_angle).unwrap_or(0.0);
    let base_roll = base.map(|b| b.roll_angle).unwrap_or(0.0);

    parsed
        .iter()
        .enumerate()
        .map(|(idx, sv)| {
            let mut yaw = -sv.h_angle - base_yaw;
            while yaw > 180.0 {
                yaw -= 360.0;
            }
            while yaw < -180.0 {
                yaw += 360.0;
            }
            CameraPreset {
                id: format!("snap-{}", sv.slot),
                name: sv.name.clone(),
                mode: CameraMode::Internal,
                internal_view_type: Some(infer_internal_view_type(&sv.name)),
                attach_mode: ExternalAttachMode::Rigid,
                pose: CameraPose {
                    x: sv.x_trans - base_x,
                    y: sv.y_trans - base_y,
                    z: sv.z_trans - base_z,
                    yaw,
                    pitch: sv.v_angle - base_pitch,
                    roll: sv.roll_angle - base_roll,
                    fov: sv.view_angle,
                },
                transition_duration_ms,
                easing,
                release_to_headtracker: false,
                include_in_cycle: true,
                binding: None,
                extra_bindings: Vec::new(),
                order: starting_order + idx as i32,
            }
        })
        .collect()
}

pub fn import_snap_views_for_aircraft(
    aircraft_id: &str,
    transition_duration_ms: u32,
    easing: EasingType,
    starting_order: i32,
    user_home_dir: Option<&Path>,
    custom_dcs_path: &str,
) -> (Vec<CameraPreset>, Option<String>) {
    let files = find_snap_views_files(user_home_dir, custom_dcs_path);
    for file_path in &files {
        let Ok(content) = fs::read_to_string(file_path) else {
            continue;
        };
        let parsed = parse_aircraft_snap_views(&content, aircraft_id);
        if !parsed.is_empty() {
            return (
                snap_views_to_presets(&parsed, transition_duration_ms, easing, starting_order),
                Some(file_path.to_string_lossy().to_string()),
            );
        }
    }
    (
        Vec::new(),
        files.first().map(|p| p.to_string_lossy().to_string()),
    )
}


#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_snap_views_and_rebases_to_slot_13() {
        let sample = r#"
SnapViews = {}
SnapViews["C-130J-30"] = {
[1] = {
  [2] = { viewAngle = 95, hAngle = 20, vAngle = -62.5, x_trans = 0.26, y_trans = -0.35, z_trans = 0.0, rollAngle = 1.5 },
  [13] = { viewAngle = 95, hAngle = 0, vAngle = -7.5, x_trans = 0.20, y_trans = -0.03, z_trans = -0.53, rollAngle = 0 },
  [14] = { viewAngle = 90, hAngle = 0, vAngle = 0, x_trans = 0, y_trans = 0, z_trans = 0, rollAngle = 0 },
}
}
"#;
        let parsed = parse_aircraft_snap_views(sample, "C-130J-30");
        assert_eq!(parsed.len(), 2);
        let presets = snap_views_to_presets(&parsed, 500, EasingType::EaseInOut, 0);
        assert!((presets[0].pose.x - 0.06).abs() < 1e-6);
        assert!((presets[0].pose.y - -0.32).abs() < 1e-6);
        assert!((presets[0].pose.z - 0.53).abs() < 1e-6);
        assert!((presets[0].pose.yaw - -20.0).abs() < 1e-6);
        assert!((presets[0].pose.pitch - -55.0).abs() < 1e-6);
        assert!(parse_aircraft_snap_views(sample, "F-16C_50").is_empty());
    }
}
