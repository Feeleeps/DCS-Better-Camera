use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use base64::Engine;
use flate2::read::DeflateDecoder;
use flate2::write::DeflateEncoder;
use flate2::Compression;
use serde_json::Value;
use std::io::{Read, Write};

use crate::defaults::{infer_internal_view_type, DEFAULT_POSE};
use crate::time_util::{now_epoch_ms, now_iso_utc};
use crate::types::{
    AircraftProfile, CameraMode, CameraPose, CameraPreset, EasingType, ExportedProfileDocument,
    ExternalAttachMode, InputBinding, JoystickControl, ModifierKey, MouseBindButton,
    PreviewPresetSummary, ProfileExportOptions, ProfileImportPreview, ProfileShareMetadata,
};

pub const SHARE_CODE_PREFIX: &str = "DCSBC1:";
const MAX_DECOMPRESSED_BYTES: usize = 2 * 1024 * 1024;

fn finite_or(val: Option<&Value>, fallback: f64) -> f64 {
    match val.and_then(|v| v.as_f64()) {
        Some(n) if n.is_finite() => n,
        _ => fallback,
    }
}

fn sanitize_pose(raw: Option<&Value>) -> CameraPose {
    let obj = raw.and_then(|v| v.as_object());
    CameraPose {
        x: finite_or(obj.and_then(|o| o.get("x")), DEFAULT_POSE.x),
        y: finite_or(obj.and_then(|o| o.get("y")), DEFAULT_POSE.y),
        z: finite_or(obj.and_then(|o| o.get("z")), DEFAULT_POSE.z),
        yaw: finite_or(obj.and_then(|o| o.get("yaw")), DEFAULT_POSE.yaw),
        pitch: finite_or(obj.and_then(|o| o.get("pitch")), DEFAULT_POSE.pitch).clamp(-89.0, 89.0),
        roll: finite_or(obj.and_then(|o| o.get("roll")), DEFAULT_POSE.roll),
        fov: finite_or(obj.and_then(|o| o.get("fov")), DEFAULT_POSE.fov).clamp(5.0, 175.0),
    }
}

fn parse_modifiers(val: Option<&Value>) -> Vec<ModifierKey> {
    let Some(arr) = val.and_then(|v| v.as_array()) else {
        return Vec::new();
    };
    arr.iter()
        .filter_map(|item| match item.as_str() {
            Some("ctrl") => Some(ModifierKey::Ctrl),
            Some("alt") => Some(ModifierKey::Alt),
            Some("shift") => Some(ModifierKey::Shift),
            _ => None,
        })
        .collect()
}

fn sanitize_binding(raw: Option<&Value>) -> Option<InputBinding> {
    let obj = raw?.as_object()?;
    match obj.get("kind")?.as_str()? {
        "keyboard" => {
            let vk_num = obj.get("vkCode")?.as_f64()?;
            if !vk_num.is_finite() || vk_num < 0.0 {
                return None;
            }
            let vk_code = vk_num as u32;
            let modifiers = parse_modifiers(obj.get("modifiers"));
            let display = obj
                .get("display")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .unwrap_or_else(|| format!("VK {vk_code}"));
            Some(InputBinding::Keyboard {
                vk_code,
                modifiers,
                display,
            })
        }
        "mouse" => {
            let button = match obj.get("button")?.as_str()? {
                "middle" => MouseBindButton::Middle,
                "right" => MouseBindButton::Right,
                "x1" => MouseBindButton::X1,
                "x2" => MouseBindButton::X2,
                _ => return None,
            };
            let modifiers = parse_modifiers(obj.get("modifiers"));
            let display = obj
                .get("display")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .unwrap_or_else(|| button.as_str().to_string());
            Some(InputBinding::Mouse {
                button,
                modifiers,
                display,
            })
        }
        "joystick" => {
            let joy_id = obj.get("joyId")?.as_f64()?;
            let index = obj.get("index")?.as_f64()?;
            if !joy_id.is_finite() || !index.is_finite() || joy_id < 0.0 || index < 0.0 {
                return None;
            }
            let control = match obj.get("control")?.as_str()? {
                "button" => JoystickControl::Button,
                "pov" => JoystickControl::Pov,
                _ => return None,
            };
            let joy_u32 = joy_id as u32;
            let idx_u32 = index as u32;
            let device_name = obj
                .get("deviceName")
                .and_then(|v| v.as_str())
                .unwrap_or("Controller")
                .to_string();
            let display = obj
                .get("display")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .unwrap_or_else(|| format!("Joy {joy_u32} {} {idx_u32}", control.as_str()));
            Some(InputBinding::Joystick {
                joy_id: joy_u32,
                device_name,
                control,
                index: idx_u32,
                display,
            })
        }
        _ => None,
    }
}

pub fn sanitize_preset(
    raw: &Value,
    idx: usize,
    include_bindings: bool,
) -> Option<CameraPreset> {
    let obj = raw.as_object()?;
    let mode = match obj.get("mode").and_then(|v| v.as_str()) {
        Some("external") => CameraMode::External,
        _ => CameraMode::Internal,
    };
    let attach_mode = match obj.get("attachMode").and_then(|v| v.as_str()) {
        Some("horizon") => ExternalAttachMode::Horizon,
        Some("orbit") => ExternalAttachMode::Orbit,
        Some("free") => ExternalAttachMode::Free,
        _ => ExternalAttachMode::Rigid,
    };
    let easing = match obj.get("easing").and_then(|v| v.as_str()) {
        Some("linear") => EasingType::Linear,
        Some("smoothDamp") => EasingType::SmoothDamp,
        _ => EasingType::EaseInOut,
    };

    let name = obj
        .get("name")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(80).collect::<String>())
        .unwrap_or_else(|| format!("View {}", idx + 1));

    let internal_view_type = if mode == CameraMode::Internal {
        Some(match obj.get("internalViewType").and_then(|v| v.as_str()) {
            Some("pilot") => crate::types::InternalViewType::Pilot,
            Some("instrument") => crate::types::InternalViewType::Instrument,
            _ => infer_internal_view_type(&name),
        })
    } else {
        None
    };

    let id = obj
        .get("id")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("imported-{}-{idx}", now_epoch_ms()));

    let transition_duration_ms = finite_or(obj.get("transitionDurationMs"), 350.0)
        .round()
        .clamp(0.0, 10_000.0) as u32;

    let release_to_headtracker = obj
        .get("releaseToHeadtracker")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    let include_in_cycle = obj
        .get("includeInCycle")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);

    let order = obj
        .get("order")
        .and_then(|v| v.as_f64())
        .filter(|n| n.is_finite())
        .map(|n| n.round() as i32)
        .unwrap_or(idx as i32);

    let extra_bindings = if include_bindings {
        obj.get("extraBindings")
            .and_then(|v| v.as_array())
            .map(|arr| arr.iter().filter_map(|item| sanitize_binding(Some(item))).collect())
            .unwrap_or_default()
    } else {
        Vec::new()
    };

    Some(CameraPreset {
        id,
        name,
        mode,
        internal_view_type,
        attach_mode,
        pose: sanitize_pose(obj.get("pose")),
        transition_duration_ms,
        easing,
        release_to_headtracker,
        include_in_cycle,
        binding: if include_bindings {
            sanitize_binding(obj.get("binding"))
        } else {
            None
        },
        extra_bindings,
        order,
    })
}

pub fn build_export_document(
    profile: &AircraftProfile,
    options: Option<&ProfileExportOptions>,
) -> ExportedProfileDocument {
    let include_bindings = options.map(|o| o.include_bindings).unwrap_or(false);
    let author = options
        .and_then(|o| o.author.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let notes = options
        .and_then(|o| o.notes.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    ExportedProfileDocument {
        share_meta: Some(ProfileShareMetadata {
            version: 1,
            app: "DCS Better Camera".to_string(),
            exported_at: now_iso_utc(),
            author,
            notes,
            bindings_included: include_bindings,
        }),
        aircraft_id: profile.aircraft_id.clone(),
        display_name: profile.display_name.clone(),
        presets: profile
            .presets
            .iter()
            .map(|p| {
                let mut cloned = p.clone();
                if !include_bindings {
                    cloned.clear_all_bindings();
                }
                cloned
            })
            .collect(),
        updated_at: profile.updated_at.clone(),
    }
}

pub fn encode_profile_share_code(doc: &ExportedProfileDocument) -> Result<String, String> {
    let compact_json = serde_json::to_string(doc).map_err(|e| e.to_string())?;
    let mut encoder = DeflateEncoder::new(Vec::new(), Compression::best());
    encoder
        .write_all(compact_json.as_bytes())
        .map_err(|e| e.to_string())?;
    let deflated = encoder.finish().map_err(|e| e.to_string())?;
    let b64 = URL_SAFE_NO_PAD.encode(deflated);
    Ok(format!("{SHARE_CODE_PREFIX}{b64}"))
}

pub fn decode_and_validate_profile(raw_input: &str) -> Result<ExportedProfileDocument, String> {
    let trimmed = raw_input.trim();
    if trimmed.is_empty() {
        return Err("Paste a DCS Better Camera share code or profile JSON first.".to_string());
    }

    let json_text = if let Some(rest) = trimmed.strip_prefix(SHARE_CODE_PREFIX) {
        let body: String = rest.chars().filter(|c| !c.is_whitespace()).collect();
        if body.is_empty() {
            return Err("Invalid share code: empty payload.".to_string());
        }
        let standard_b64 = body.replace('-', "+").replace('_', "/");
        let pad_len = (4 - (standard_b64.len() % 4)) % 4;
        let padded = format!("{standard_b64}{}", "=".repeat(pad_len));
        let compressed = STANDARD
            .decode(padded.as_bytes())
            .map_err(|_| "Invalid or corrupted DCS Better Camera share code.".to_string())?;
        let decoder = DeflateDecoder::new(&compressed[..]);
        let mut limited = decoder.take((MAX_DECOMPRESSED_BYTES + 1) as u64);
        let mut buf = Vec::new();
        limited
            .read_to_end(&mut buf)
            .map_err(|_| "Invalid or corrupted DCS Better Camera share code.".to_string())?;
        if buf.len() > MAX_DECOMPRESSED_BYTES {
            return Err("Invalid or corrupted DCS Better Camera share code.".to_string());
        }
        String::from_utf8(buf)
            .map_err(|_| "Invalid or corrupted DCS Better Camera share code.".to_string())?
    } else {
        trimmed.to_string()
    };

    let parsed: Value = serde_json::from_str(&json_text)
        .map_err(|_| "Invalid DCS Better Camera profile JSON.".to_string())?;
    let obj = parsed
        .as_object()
        .ok_or_else(|| "Invalid DCS Better Camera profile JSON.".to_string())?;

    let aircraft_id = obj
        .get("aircraftId")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            "Invalid DCS Better Camera profile: missing aircraftId or presets.".to_string()
        })?
        .to_string();

    let raw_presets = obj
        .get("presets")
        .and_then(|v| v.as_array())
        .ok_or_else(|| {
            "Invalid DCS Better Camera profile: missing aircraftId or presets.".to_string()
        })?;

    let presets: Vec<CameraPreset> = raw_presets
        .iter()
        .enumerate()
        .filter_map(|(idx, p)| sanitize_preset(p, idx, true))
        .collect();

    if presets.is_empty() {
        return Err("Profile contains no valid camera presets.".to_string());
    }

    let share_meta = obj
        .get("shareMeta")
        .and_then(|v| v.as_object())
        .map(|sm| ProfileShareMetadata {
            version: 1,
            app: "DCS Better Camera".to_string(),
            exported_at: sm
                .get("exportedAt")
                .and_then(|v| v.as_str())
                .map(str::to_string)
                .unwrap_or_else(now_iso_utc),
            author: sm
                .get("author")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string),
            notes: sm
                .get("notes")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string),
            bindings_included: sm
                .get("bindingsIncluded")
                .and_then(|v| v.as_bool())
                .unwrap_or(false),
        });

    let display_name = obj
        .get("displayName")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| aircraft_id.replace('_', " "));

    let updated_at = obj
        .get("updatedAt")
        .and_then(|v| v.as_str())
        .map(str::to_string)
        .unwrap_or_else(now_iso_utc);

    Ok(ExportedProfileDocument {
        share_meta,
        aircraft_id,
        display_name,
        presets,
        updated_at,
    })
}

pub fn preview_imported_profile(raw_input: &str) -> Result<ProfileImportPreview, String> {
    let doc = decode_and_validate_profile(raw_input)?;
    let internal_count = doc
        .presets
        .iter()
        .filter(|p| p.mode == CameraMode::Internal)
        .count();
    let external_count = doc
        .presets
        .iter()
        .filter(|p| p.mode == CameraMode::External)
        .count();
    let bindings_count = doc
        .presets
        .iter()
        .filter(|p| !p.all_bindings().is_empty())
        .count();

    Ok(ProfileImportPreview {
        aircraft_id: doc.aircraft_id,
        display_name: doc.display_name,
        preset_count: doc.presets.len(),
        internal_count,
        external_count,
        bindings_count,
        author: doc.share_meta.as_ref().and_then(|s| s.author.clone()),
        notes: doc.share_meta.as_ref().and_then(|s| s.notes.clone()),
        preset_names: doc
            .presets
            .iter()
            .map(|p| PreviewPresetSummary {
                name: p.name.clone(),
                mode: p.mode,
                attach_mode: p.attach_mode,
            })
            .collect(),
        raw_text: raw_input.trim().to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::defaults::create_starter_presets;

    #[test]
    fn roundtrip_share_code_strips_bindings_by_default() {
        let profile = AircraftProfile {
            aircraft_id: "FA-18C_hornet".to_string(),
            display_name: "F/A-18C Hornet".to_string(),
            presets: create_starter_presets(),
            updated_at: "2026-01-01T00:00:00.000Z".to_string(),
        };
        let doc = build_export_document(
            &profile,
            Some(&ProfileExportOptions {
                include_bindings: false,
                author: Some("Viper".to_string()),
                notes: Some("Test notes".to_string()),
            }),
        );
        let code = encode_profile_share_code(&doc).unwrap();
        assert!(code.starts_with(SHARE_CODE_PREFIX));
        let preview = preview_imported_profile(&code).unwrap();
        assert_eq!(preview.aircraft_id, "FA-18C_hornet");
        assert_eq!(preview.preset_count, profile.presets.len());
        assert_eq!(preview.author.as_deref(), Some("Viper"));
        assert_eq!(preview.bindings_count, 0);
    }
}
