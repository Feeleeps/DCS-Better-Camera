use serde::Serialize;
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use crate::defaults::{create_starter_presets, default_keybinds, default_settings};
use crate::profile_codec::{
    build_export_document, decode_and_validate_profile, encode_profile_share_code,
};
use crate::time_util::{now_epoch_ms, now_iso_utc};
use crate::types::{
    apply_binding_slot, AircraftProfile, AppSettings, CameraMode, CameraPreset, InputBinding,
    KeybindMap, ManipulationAction, ProfileExportOptions, ProfileImportOptions,
    ProfileImportResult, ProfileImportStrategy,
};

fn atomic_write_json<T: Serialize>(file_path: &Path, data: &T) {
    if let Some(parent) = file_path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let tmp_path = PathBuf::from(format!("{}.tmp", file_path.display()));
    if let Ok(json) = serde_json::to_string_pretty(data) {
        if fs::write(&tmp_path, json).is_ok() {
            let _ = fs::rename(&tmp_path, file_path);
        }
    }
}

fn merge_json_objects(base: &mut Value, overlay: &Value) {
    if let (Some(base_map), Some(overlay_map)) = (base.as_object_mut(), overlay.as_object()) {
        for (k, v) in overlay_map {
            match base_map.get_mut(k) {
                Some(existing) if existing.is_object() && v.is_object() => {
                    merge_json_objects(existing, v);
                }
                _ => {
                    base_map.insert(k.clone(), v.clone());
                }
            }
        }
    }
}

fn safe_read_json_value(file_path: &Path) -> Option<Value> {
    let raw = fs::read_to_string(file_path).ok()?;
    serde_json::from_str::<Value>(&raw).ok()
}

pub struct ProfileStore {
    profiles_path: PathBuf,
    keybinds_path: PathBuf,
    settings_path: PathBuf,
    profiles: BTreeMap<String, AircraftProfile>,
    keybinds: KeybindMap,
    settings: AppSettings,
    unique_seq: u64,
}

impl ProfileStore {
    pub fn new(data_dir: &Path) -> Self {
        let profiles_path = data_dir.join("profiles.json");
        let keybinds_path = data_dir.join("keybinds.json");
        let settings_path = data_dir.join("settings.json");

        let profiles: BTreeMap<String, AircraftProfile> = fs::read_to_string(&profiles_path)
            .ok()
            .and_then(|raw| serde_json::from_str(&raw).ok())
            .unwrap_or_default();

        let mut keybinds = default_keybinds();
        if let Some(saved_map) =
            safe_read_json_value(&keybinds_path).and_then(|v| v.as_object().cloned())
        {
            for (k_str, val) in saved_map {
                let Ok(action) =
                    serde_json::from_value::<ManipulationAction>(Value::String(k_str))
                else {
                    continue;
                };
                let parsed = match val {
                    Value::Null => Vec::new(),
                    Value::Array(arr) => arr
                        .into_iter()
                        .filter_map(|item| serde_json::from_value::<InputBinding>(item).ok())
                        .collect(),
                    Value::Object(_) => serde_json::from_value::<InputBinding>(val)
                        .ok()
                        .into_iter()
                        .collect(),
                    _ => continue,
                };
                keybinds.insert(action, parsed);
            }
        }

        let settings = {
            let mut merged = serde_json::to_value(default_settings()).unwrap_or(Value::Null);
            if let Some(saved_val) = safe_read_json_value(&settings_path) {
                merge_json_objects(&mut merged, &saved_val);
            }
            serde_json::from_value(merged).unwrap_or_else(|_| default_settings())
        };

        let mut store = Self {
            profiles_path,
            keybinds_path,
            settings_path,
            profiles,
            keybinds,
            settings,
            unique_seq: 0,
        };

        if store.profiles.is_empty() {
            store.get_or_create_profile("FA-18C_hornet", Some("F/A-18C Hornet"));
        }

        store
    }

    fn next_id(&mut self, prefix: &str) -> String {
        self.unique_seq = self.unique_seq.wrapping_add(1);
        format!("{prefix}-{}-{}", now_epoch_ms(), self.unique_seq)
    }

    pub fn get_profiles(&self) -> &BTreeMap<String, AircraftProfile> {
        &self.profiles
    }

    pub fn get_or_create_profile(
        &mut self,
        aircraft_id: &str,
        display_name: Option<&str>,
    ) -> AircraftProfile {
        let trimmed = aircraft_id.trim();
        let clean_id = if trimmed.is_empty() {
            "FA-18C_hornet"
        } else {
            trimmed
        };
        if !self.profiles.contains_key(clean_id) {
            let profile = AircraftProfile {
                aircraft_id: clean_id.to_string(),
                display_name: display_name
                    .map(str::to_string)
                    .unwrap_or_else(|| clean_id.replace('_', " ")),
                presets: create_starter_presets(),
                updated_at: now_iso_utc(),
            };
            self.profiles.insert(clean_id.to_string(), profile);
            self.save_profiles();
        }
        self.profiles.get(clean_id).unwrap().clone()
    }

    pub fn upsert_preset(&mut self, aircraft_id: &str, preset: CameraPreset) -> AircraftProfile {
        let clean_id = self.get_or_create_profile(aircraft_id, None).aircraft_id;
        let profile = self.profiles.get_mut(&clean_id).unwrap();
        if let Some(existing) = profile.presets.iter_mut().find(|p| p.id == preset.id) {
            *existing = preset;
        } else {
            let same_mode_count = profile
                .presets
                .iter()
                .filter(|p| p.mode == preset.mode)
                .count() as i32;
            let mut next = preset;
            next.order = same_mode_count;
            profile.presets.push(next);
        }
        profile.updated_at = now_iso_utc();
        let out = profile.clone();
        self.save_profiles();
        out
    }

    pub fn delete_preset(&mut self, aircraft_id: &str, preset_id: &str) -> AircraftProfile {
        let clean_id = self.get_or_create_profile(aircraft_id, None).aircraft_id;
        let profile = self.profiles.get_mut(&clean_id).unwrap();
        profile.presets.retain(|p| p.id != preset_id);
        profile.updated_at = now_iso_utc();
        let out = profile.clone();
        self.save_profiles();
        out
    }

    pub fn duplicate_preset(
        &mut self,
        aircraft_id: &str,
        preset_id: &str,
    ) -> (AircraftProfile, Option<CameraPreset>) {
        let clean_id = self.get_or_create_profile(aircraft_id, None).aircraft_id;
        let src_opt = self
            .profiles
            .get(&clean_id)
            .and_then(|p| p.presets.iter().find(|pr| pr.id == preset_id))
            .cloned();
        let Some(src) = src_opt else {
            return (self.profiles.get(&clean_id).unwrap().clone(), None);
        };
        let new_id = self.next_id("preset");
        let profile = self.profiles.get_mut(&clean_id).unwrap();
        let order = profile
            .presets
            .iter()
            .filter(|p| p.mode == src.mode)
            .count() as i32;
        let copy = CameraPreset {
            id: new_id,
            name: format!("{} Copy", src.name),
            mode: src.mode,
            internal_view_type: src.internal_view_type,
            attach_mode: src.attach_mode,
            pose: src.pose,
            transition_duration_ms: src.transition_duration_ms,
            easing: src.easing,
            release_to_headtracker: src.release_to_headtracker,
            include_in_cycle: src.include_in_cycle,
            binding: None,
            extra_bindings: Vec::new(),
            order,
        };
        profile.presets.push(copy.clone());
        profile.updated_at = now_iso_utc();
        let out = profile.clone();
        self.save_profiles();
        (out, Some(copy))
    }

    pub fn reorder_presets(
        &mut self,
        aircraft_id: &str,
        mode: CameraMode,
        ordered_ids: &[String],
    ) -> AircraftProfile {
        let clean_id = self.get_or_create_profile(aircraft_id, None).aircraft_id;
        let profile = self.profiles.get_mut(&clean_id).unwrap();
        for preset in &mut profile.presets {
            if preset.mode == mode {
                if let Some(pos) = ordered_ids.iter().position(|id| id == &preset.id) {
                    preset.order = pos as i32;
                }
            }
        }
        profile.presets.sort_by_key(|p| p.order);
        profile.updated_at = now_iso_utc();
        let out = profile.clone();
        self.save_profiles();
        out
    }

    pub fn import_starter_presets(&mut self, aircraft_id: &str) -> AircraftProfile {
        let clean_id = self.get_or_create_profile(aircraft_id, None).aircraft_id;
        let starters = create_starter_presets();
        let mut new_starters = Vec::with_capacity(starters.len());
        for mut s in starters {
            s.id = self.next_id("starter");
            new_starters.push(s);
        }
        let profile = self.profiles.get_mut(&clean_id).unwrap();
        let existing_names: HashSet<String> =
            profile.presets.iter().map(|p| p.name.clone()).collect();
        for s in new_starters {
            if !existing_names.contains(&s.name) {
                profile.presets.push(s);
            }
        }
        profile.updated_at = now_iso_utc();
        let out = profile.clone();
        self.save_profiles();
        out
    }

    pub fn export_profile_json(
        &mut self,
        aircraft_id: &str,
        options: Option<&ProfileExportOptions>,
    ) -> Result<String, String> {
        let profile = self.get_or_create_profile(aircraft_id, None);
        let doc = build_export_document(&profile, options);
        serde_json::to_string_pretty(&doc).map_err(|e| e.to_string())
    }

    pub fn export_profile_code(
        &mut self,
        aircraft_id: &str,
        options: Option<&ProfileExportOptions>,
    ) -> Result<String, String> {
        let profile = self.get_or_create_profile(aircraft_id, None);
        let doc = build_export_document(&profile, options);
        encode_profile_share_code(&doc)
    }

    pub fn import_profile(
        &mut self,
        raw_input: &str,
        options: Option<&ProfileImportOptions>,
    ) -> Result<ProfileImportResult, String> {
        let doc = decode_and_validate_profile(raw_input)?;
        let target_id = options
            .and_then(|o| o.target_aircraft_id.as_deref())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&doc.aircraft_id)
            .to_string();
        let strategy = options
            .and_then(|o| o.strategy)
            .unwrap_or(ProfileImportStrategy::Merge);
        let include_bindings = options.and_then(|o| o.include_bindings).unwrap_or(false);

        let is_new = !self.profiles.contains_key(&target_id);
        let mut target = if is_new {
            AircraftProfile {
                aircraft_id: target_id.clone(),
                display_name: if target_id == doc.aircraft_id {
                    doc.display_name.clone()
                } else {
                    target_id.replace('_', " ")
                },
                presets: Vec::new(),
                updated_at: now_iso_utc(),
            }
        } else {
            self.profiles.get(&target_id).unwrap().clone()
        };

        let mut incoming: Vec<CameraPreset> = doc
            .presets
            .into_iter()
            .map(|mut p| {
                if !include_bindings {
                    p.clear_all_bindings();
                }
                p
            })
            .collect();

        let mut imported_count = 0usize;
        let mut updated_count = 0usize;

        if strategy == ProfileImportStrategy::Replace || is_new {
            incoming.sort_by_key(|p| p.order);
            let mut int_order = 0i32;
            let mut ext_order = 0i32;
            let mut replaced = Vec::with_capacity(incoming.len());
            for mut p in incoming {
                p.id = self.next_id("preset");
                p.order = match p.mode {
                    CameraMode::Internal => {
                        let o = int_order;
                        int_order += 1;
                        o
                    }
                    CameraMode::External => {
                        let o = ext_order;
                        ext_order += 1;
                        o
                    }
                };
                replaced.push(p);
            }
            imported_count = replaced.len();
            target.presets = replaced;
        } else {
            for mut inc in incoming {
                let key_name = inc.name.trim().to_ascii_lowercase();
                if let Some(existing) = target
                    .presets
                    .iter_mut()
                    .find(|e| e.mode == inc.mode && e.name.trim().to_ascii_lowercase() == key_name)
                {
                    existing.attach_mode = inc.attach_mode;
                    existing.internal_view_type = inc.internal_view_type;
                    existing.pose = inc.pose;
                    existing.transition_duration_ms = inc.transition_duration_ms;
                    existing.easing = inc.easing;
                    existing.release_to_headtracker = inc.release_to_headtracker;
                    existing.include_in_cycle = inc.include_in_cycle;
                    if include_bindings && !inc.all_bindings().is_empty() {
                        existing.binding = inc.binding;
                        existing.extra_bindings = inc.extra_bindings;
                    }
                    updated_count += 1;
                } else {
                    let same_mode_count = target
                        .presets
                        .iter()
                        .filter(|e| e.mode == inc.mode)
                        .count() as i32;
                    inc.id = self.next_id("preset");
                    inc.order = same_mode_count;
                    target.presets.push(inc);
                    imported_count += 1;
                }
            }
        }

        target.updated_at = now_iso_utc();
        let res = ProfileImportResult {
            aircraft_id: target.aircraft_id.clone(),
            display_name: target.display_name.clone(),
            imported_count,
            updated_count,
            total_count: target.presets.len(),
            strategy,
        };
        self.profiles.insert(target_id, target);
        self.save_profiles();
        Ok(res)
    }

    pub fn get_keybinds(&self) -> &KeybindMap {
        &self.keybinds
    }

    pub fn set_keybind(
        &mut self,
        action: ManipulationAction,
        slot_index: Option<usize>,
        binding: Option<InputBinding>,
    ) -> KeybindMap {
        let entry = self.keybinds.entry(action).or_default();
        apply_binding_slot(entry, slot_index, binding);
        atomic_write_json(&self.keybinds_path, &self.keybinds);
        self.keybinds.clone()
    }

    pub fn reset_default_keybinds(&mut self) -> KeybindMap {
        self.keybinds = default_keybinds();
        atomic_write_json(&self.keybinds_path, &self.keybinds);
        self.keybinds.clone()
    }

    pub fn get_settings(&self) -> &AppSettings {
        &self.settings
    }

    pub fn update_settings_partial(&mut self, partial: &Value) -> AppSettings {
        let mut merged = serde_json::to_value(&self.settings).unwrap_or(Value::Null);
        merge_json_objects(&mut merged, partial);
        if let Ok(updated) = serde_json::from_value::<AppSettings>(merged) {
            self.settings = updated;
            atomic_write_json(&self.settings_path, &self.settings);
        }
        self.settings.clone()
    }

    pub fn update_settings(&mut self, settings: AppSettings) -> AppSettings {
        self.settings = settings;
        atomic_write_json(&self.settings_path, &self.settings);
        self.settings.clone()
    }

    fn save_profiles(&self) {
        atomic_write_json(&self.profiles_path, &self.profiles);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn initializes_default_hornet_and_persists() {
        let dir = std::env::temp_dir().join(format!("dcs-cam-store-test-{}", now_epoch_ms()));
        let mut store = ProfileStore::new(&dir);
        assert!(store.get_profiles().contains_key("FA-18C_hornet"));
        let partial = serde_json::json!({
            "moveSpeed": 4.0,
            "moveSpeedExternal": 8.5,
            "moveSpeedStatic": 22.0,
            "effects": { "turnLookAhead": 0.9 }
        });
        let updated = store.update_settings_partial(&partial);
        assert_eq!(updated.move_speed, 4.0);
        assert_eq!(updated.move_speed_external, 8.5);
        assert_eq!(updated.move_speed_static, 22.0);
        assert_eq!(
            updated.move_speed_for(CameraMode::Internal, crate::types::ExternalAttachMode::Rigid),
            4.0
        );
        assert_eq!(
            updated.move_speed_for(CameraMode::External, crate::types::ExternalAttachMode::Rigid),
            8.5
        );
        assert_eq!(
            updated.move_speed_for(CameraMode::External, crate::types::ExternalAttachMode::Free),
            22.0
        );
        assert_eq!(updated.effects.turn_look_ahead, 0.9);
        assert_eq!(updated.effects.g_force_movement, 0.55);

        let reloaded = ProfileStore::new(&dir);
        assert_eq!(reloaded.get_settings().move_speed, 4.0);
        assert_eq!(reloaded.get_settings().move_speed_external, 8.5);
        assert_eq!(reloaded.get_settings().move_speed_static, 22.0);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn loads_legacy_single_and_multi_keybinds_and_manages_slots() {
        let dir = std::env::temp_dir().join(format!("dcs-cam-kb-test-{}", now_epoch_ms()));
        let _ = fs::create_dir_all(&dir);
        let legacy_json = serde_json::json!({
            "moveForward": { "kind": "keyboard", "vkCode": 87, "modifiers": ["alt"], "display": "Alt+W" },
            "dropStaticCam": null
        });
        fs::write(
            dir.join("keybinds.json"),
            serde_json::to_string_pretty(&legacy_json).unwrap(),
        )
        .unwrap();

        let mut store = ProfileStore::new(&dir);
        assert_eq!(
            store.get_keybinds()[&ManipulationAction::MoveForward].len(),
            1
        );
        assert!(store.get_keybinds()[&ManipulationAction::DropStaticCam].is_empty());

        let extra = InputBinding::Keyboard {
            vk_code: 0x26,
            modifiers: vec![],
            display: "Up".to_string(),
        };
        store.set_keybind(ManipulationAction::DropStaticCam, Some(0), Some(extra.clone()));
        store.set_keybind(
            ManipulationAction::DropStaticCam,
            Some(1),
            Some(InputBinding::Keyboard {
                vk_code: 0x77,
                modifiers: vec![],
                display: "F8".to_string(),
            }),
        );
        assert_eq!(
            store.get_keybinds()[&ManipulationAction::DropStaticCam].len(),
            2
        );

        // Remove first slot -> second promotes cleanly
        store.set_keybind(ManipulationAction::DropStaticCam, Some(0), None);
        assert_eq!(
            store.get_keybinds()[&ManipulationAction::DropStaticCam].len(),
            1
        );
        assert_eq!(
            store.get_keybinds()[&ManipulationAction::DropStaticCam][0],
            InputBinding::Keyboard {
                vk_code: 0x77,
                modifiers: vec![],
                display: "F8".to_string(),
            }
        );

        let reloaded = ProfileStore::new(&dir);
        assert_eq!(
            reloaded.get_keybinds()[&ManipulationAction::DropStaticCam].len(),
            1
        );
        let _ = fs::remove_dir_all(&dir);
    }
}
