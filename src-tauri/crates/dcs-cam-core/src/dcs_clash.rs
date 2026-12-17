use regex::Regex;
use std::collections::{BTreeSet, HashMap};
use std::fs;
use std::path::Path;

use crate::dcs_discovery::discover_dcs_root_candidates;
use crate::dcs_view_limits::{find_matching_brace, get_saved_games_candidates};
use crate::defaults::action_label;
use crate::types::{
    CameraPreset, ClashTargetKind, DcsKeyClash, InputBinding, KeybindMap, ModifierKey,
    MouseBindButton,
};

fn vk_to_dcs_key(vk: u32) -> Option<&'static str> {
    match vk {
        0x08 => Some("Back"),
        0x09 => Some("Tab"),
        0x0d => Some("Return"),
        0x13 => Some("Pause"),
        0x1b => Some("Escape"),
        0x20 => Some("Space"),
        0x21 => Some("PageUp"),
        0x22 => Some("PageDown"),
        0x23 => Some("End"),
        0x24 => Some("Home"),
        0x25 => Some("Left"),
        0x26 => Some("Up"),
        0x27 => Some("Right"),
        0x28 => Some("Down"),
        0x2d => Some("Insert"),
        0x2e => Some("Delete"),
        0x30 => Some("0"),
        0x31 => Some("1"),
        0x32 => Some("2"),
        0x33 => Some("3"),
        0x34 => Some("4"),
        0x35 => Some("5"),
        0x36 => Some("6"),
        0x37 => Some("7"),
        0x38 => Some("8"),
        0x39 => Some("9"),
        0x41 => Some("A"),
        0x42 => Some("B"),
        0x43 => Some("C"),
        0x44 => Some("D"),
        0x45 => Some("E"),
        0x46 => Some("F"),
        0x47 => Some("G"),
        0x48 => Some("H"),
        0x49 => Some("I"),
        0x4a => Some("J"),
        0x4b => Some("K"),
        0x4c => Some("L"),
        0x4d => Some("M"),
        0x4e => Some("N"),
        0x4f => Some("O"),
        0x50 => Some("P"),
        0x51 => Some("Q"),
        0x52 => Some("R"),
        0x53 => Some("S"),
        0x54 => Some("T"),
        0x55 => Some("U"),
        0x56 => Some("V"),
        0x57 => Some("W"),
        0x58 => Some("X"),
        0x59 => Some("Y"),
        0x5a => Some("Z"),
        0x60 => Some("Num0"),
        0x61 => Some("Num1"),
        0x62 => Some("Num2"),
        0x63 => Some("Num3"),
        0x64 => Some("Num4"),
        0x65 => Some("Num5"),
        0x66 => Some("Num6"),
        0x67 => Some("Num7"),
        0x68 => Some("Num8"),
        0x69 => Some("Num9"),
        0x6a => Some("Num*"),
        0x6b => Some("Num+"),
        0x6d => Some("Num-"),
        0x6e => Some("Num."),
        0x6f => Some("Num/"),
        0x70 => Some("F1"),
        0x71 => Some("F2"),
        0x72 => Some("F3"),
        0x73 => Some("F4"),
        0x74 => Some("F5"),
        0x75 => Some("F6"),
        0x76 => Some("F7"),
        0x77 => Some("F8"),
        0x78 => Some("F9"),
        0x79 => Some("F10"),
        0x7a => Some("F11"),
        0x7b => Some("F12"),
        0xba => Some(";"),
        0xbb => Some("="),
        0xbc => Some(","),
        0xbd => Some("-"),
        0xbe => Some("."),
        0xbf => Some("/"),
        0xc0 => Some("`"),
        0xdb => Some("["),
        0xdc => Some("\\"),
        0xdd => Some("]"),
        0xde => Some("'"),
        _ => None,
    }
}

fn mouse_to_dcs_key(btn: MouseBindButton) -> &'static str {
    match btn {
        MouseBindButton::Right => "MOUSE_BTN2",
        MouseBindButton::Middle => "MOUSE_BTN3",
        MouseBindButton::X1 => "MOUSE_BTN4",
        MouseBindButton::X2 => "MOUSE_BTN5",
    }
}

fn normalize_dcs_reformer(r: &str) -> String {
    match r.trim().to_ascii_lowercase().as_str() {
        "lctrl" | "rctrl" | "ctrl" => "ctrl".to_string(),
        "lalt" | "ralt" | "alt" => "alt".to_string(),
        "lshift" | "rshift" | "shift" => "shift".to_string(),
        "lwin" | "rwin" | "win" => "win".to_string(),
        other => other.to_string(),
    }
}

fn normalize_dcs_key_name(key: &str) -> String {
    let trimmed = key.trim();
    let upper = trimmed.to_ascii_uppercase();
    if upper.starts_with("NUM") {
        let rest = upper[3..].trim();
        if rest.len() == 1 && rest.chars().all(|c| c.is_ascii_digit()) {
            return format!("Num{rest}");
        }
    }
    if upper == "SPACE" || upper == " " {
        return "Space".to_string();
    }
    if upper == "ENTER" || upper == "RETURN" {
        return "Return".to_string();
    }
    if upper == "NUMENTER" {
        return "NumEnter".to_string();
    }
    if trimmed.len() == 1 && trimmed.chars().next().is_some_and(|c| c.is_ascii_lowercase()) {
        return trimmed.to_ascii_uppercase();
    }
    trimmed.to_string()
}

fn make_combo_signature(key: &str, reformers: &[String]) -> String {
    let norm_key = normalize_dcs_key_name(key);
    let norm_mods: BTreeSet<String> = reformers.iter().map(|r| normalize_dcs_reformer(r)).collect();
    let joined = norm_mods.into_iter().collect::<Vec<_>>().join(",");
    format!("{norm_key}|{joined}")
}

pub fn binding_to_dcs_signature(binding: Option<&InputBinding>) -> Option<String> {
    let b = binding?;
    match b {
        InputBinding::Keyboard {
            vk_code, modifiers, ..
        } => {
            let dcs_key = vk_to_dcs_key(*vk_code)?;
            let mods: BTreeSet<&'static str> = modifiers
                .iter()
                .map(|m| match m {
                    ModifierKey::Ctrl => "ctrl",
                    ModifierKey::Alt => "alt",
                    ModifierKey::Shift => "shift",
                })
                .collect();
            Some(format!("{dcs_key}|{}", mods.into_iter().collect::<Vec<_>>().join(",")))
        }
        InputBinding::Mouse {
            button, modifiers, ..
        } => {
            let dcs_key = mouse_to_dcs_key(*button);
            let mods: BTreeSet<&'static str> = modifiers
                .iter()
                .map(|m| match m {
                    ModifierKey::Ctrl => "ctrl",
                    ModifierKey::Alt => "alt",
                    ModifierKey::Shift => "shift",
                })
                .collect();
            Some(format!("{dcs_key}|{}", mods.into_iter().collect::<Vec<_>>().join(",")))
        }
        InputBinding::Joystick { .. } => None,
    }
}

fn parse_default_lua_bindings(content: &str, combo_map: &mut HashMap<String, BTreeSet<String>>) {
    let name_re = Regex::new(r#"\bname\s*=\s*_\(\s*(?:"([^"]*)"|'([^']*)')\s*\)"#).unwrap();
    let combos_re = Regex::new(r"\bcombos\s*=\s*\{").unwrap();
    let key_re = Regex::new(r#"\bkey\s*=\s*(?:"([^"]+)"|'([^']+)')"#).unwrap();
    let ref_re = Regex::new(r"\breformers\s*=\s*\{([^}]*)\}").unwrap();
    let str_re = Regex::new(r#"(?:"([^"]+)"|'([^']+)')"#).unwrap();

    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with("--") || !trimmed.contains("combos") {
            continue;
        }
        let Some(nm) = name_re.captures(trimmed) else {
            continue;
        };
        let action_name = nm
            .get(1)
            .or_else(|| nm.get(2))
            .map(|m| m.as_str().trim())
            .unwrap_or("");
        if action_name.is_empty() {
            continue;
        }
        let Some(cm) = combos_re.find(trimmed) else {
            continue;
        };
        let c_open = cm.end() - 1;
        let Some(c_close) = find_matching_brace(trimmed, c_open) else {
            continue;
        };
        let combos_body = &trimmed[c_open + 1..c_close];
        let mut pos = 0usize;
        while pos < combos_body.len() {
            let Some(rel_open) = combos_body[pos..].find('{') else {
                break;
            };
            let next_open = pos + rel_open;
            let Some(next_close) = find_matching_brace(combos_body, next_open) else {
                break;
            };
            pos = next_close + 1;
            let combo_block = &combos_body[next_open + 1..next_close];
            let Some(km) = key_re.captures(combo_block) else {
                continue;
            };
            let key = km.get(1).or_else(|| km.get(2)).unwrap().as_str();
            let mut refs = Vec::new();
            if let Some(rm) = ref_re.captures(combo_block) {
                for sc in str_re.captures_iter(&rm[1]) {
                    if let Some(val) = sc.get(1).or_else(|| sc.get(2)) {
                        refs.push(val.as_str().to_string());
                    }
                }
            }
            let sig = make_combo_signature(key, &refs);
            combo_map
                .entry(sig)
                .or_default()
                .insert(action_name.to_string());
        }
    }
}

fn extract_diff_combos(sub_block: &str) -> Vec<(String, Vec<String>)> {
    let mut out = Vec::new();
    let item_re = Regex::new(r"\[\d+\]\s*=\s*\{").unwrap();
    let key_re = Regex::new(r#"\["key"\]\s*=\s*(?:"([^"]+)"|'([^']+)')"#).unwrap();
    let ref_re = Regex::new(r#"\["reformers"\]\s*=\s*\{([^}]*)\}"#).unwrap();
    let str_re = Regex::new(r#"(?:"([^"]+)"|'([^']+)')"#).unwrap();

    let mut pos = 0usize;
    while pos < sub_block.len() {
        let Some(m) = item_re.find(&sub_block[pos..]) else {
            break;
        };
        let open = pos + m.end() - 1;
        let Some(close) = find_matching_brace(sub_block, open) else {
            break;
        };
        pos = close + 1;
        let body = &sub_block[open + 1..close];
        let Some(km) = key_re.captures(body) else {
            continue;
        };
        let key = km.get(1).or_else(|| km.get(2)).unwrap().as_str().to_string();
        let mut refs = Vec::new();
        if let Some(rm) = ref_re.captures(body) {
            for sc in str_re.captures_iter(&rm[1]) {
                if let Some(val) = sc.get(1).or_else(|| sc.get(2)) {
                    refs.push(val.as_str().to_string());
                }
            }
        }
        out.push((key, refs));
    }
    out
}

pub fn apply_diff_lua_to_map(
    diff_content: &str,
    combo_map: &mut HashMap<String, BTreeSet<String>>,
) {
    let kd_re = Regex::new(r#"\["keyDiffs"\]\s*=\s*\{"#).unwrap();
    let Some(kd_match) = kd_re.find(diff_content) else {
        return;
    };
    let kd_open = kd_match.end() - 1;
    let Some(kd_close) = find_matching_brace(diff_content, kd_open) else {
        return;
    };
    let body = &diff_content[kd_open + 1..kd_close];

    let entry_re = Regex::new(r#"\["[^"]+"\]\s*=\s*\{"#).unwrap();
    let name_re = Regex::new(r#"\["name"\]\s*=\s*(?:"([\s\S]*?)"|'([\s\S]*?)')"#).unwrap();
    let removed_re = Regex::new(r#"\["removed"\]\s*=\s*\{"#).unwrap();
    let added_re = Regex::new(r#"\["added"\]\s*=\s*\{"#).unwrap();
    let ws_re = Regex::new(r"\s+").unwrap();

    let mut pos = 0usize;
    while pos < body.len() {
        let Some(em) = entry_re.find(&body[pos..]) else {
            break;
        };
        let open = pos + em.end() - 1;
        let Some(close) = find_matching_brace(body, open) else {
            break;
        };
        pos = close + 1;
        let entry_block = &body[open + 1..close];
        let raw_name = name_re
            .captures(entry_block)
            .and_then(|c| c.get(1).or_else(|| c.get(2)))
            .map(|m| ws_re.replace_all(m.as_str(), " ").trim().to_string())
            .unwrap_or_default();
        let action_name = if !raw_name.is_empty() && raw_name != "'" {
            raw_name.clone()
        } else {
            "DCS Action".to_string()
        };

        if let Some(rm) = removed_re.find(entry_block) {
            let r_open = rm.end() - 1;
            if let Some(r_close) = find_matching_brace(entry_block, r_open) {
                for (k, refs) in extract_diff_combos(&entry_block[r_open + 1..r_close]) {
                    let sig = make_combo_signature(&k, &refs);
                    let remove_entry = if let Some(set) = combo_map.get_mut(&sig) {
                        if raw_name.is_empty() || raw_name == "'" {
                            set.clear();
                        } else {
                            set.remove(&raw_name);
                        }
                        set.is_empty()
                    } else {
                        false
                    };
                    if remove_entry {
                        combo_map.remove(&sig);
                    }
                }
            }
        }

        if let Some(am) = added_re.find(entry_block) {
            let a_open = am.end() - 1;
            if let Some(a_close) = find_matching_brace(entry_block, a_open) {
                for (k, refs) in extract_diff_combos(&entry_block[a_open + 1..a_close]) {
                    let sig = make_combo_signature(&k, &refs);
                    combo_map.entry(sig).or_default().insert(action_name.clone());
                }
            }
        }
    }
}

fn aircraft_input_folder_candidates(aircraft_id: &str) -> Vec<String> {
    let mut list = vec![aircraft_id.to_string()];
    let base_re = Regex::new(r"-\d+$").unwrap();
    let base = base_re.replace(aircraft_id, "").into_owned();
    if !base.is_empty() && base != aircraft_id {
        list.push(base);
    }
    let suffix_re = Regex::new(r"(?i)_[a-z0-9]+$").unwrap();
    let no_suffix = suffix_re.replace(aircraft_id, "").into_owned();
    if !no_suffix.is_empty() && !list.contains(&no_suffix) {
        list.push(no_suffix);
    }
    list
}

pub fn build_effective_dcs_bindings(
    aircraft_id: &str,
    user_home_dir: Option<&Path>,
    custom_dcs_path: &str,
) -> HashMap<String, BTreeSet<String>> {
    let mut combo_map = HashMap::new();
    let dcs_roots = discover_dcs_root_candidates(user_home_dir, custom_dcs_path);
    let saved_games = get_saved_games_candidates(user_home_dir, custom_dcs_path);
    let ac_folders = aircraft_input_folder_candidates(aircraft_id);

    for root in dcs_roots {
        for rel in [
            r"Config\Input\Aircrafts\common_keyboard_binding.lua",
            r"Config\Input\Aircrafts\Default\keyboard\default.lua",
            r"Config\Input\Aircrafts\Default\mouse\default.lua",
        ] {
            if let Ok(raw) = fs::read_to_string(root.join(rel)) {
                parse_default_lua_bindings(&raw, &mut combo_map);
            }
        }

        for mods_sub in [r"Mods\aircraft", r"CoreMods\aircraft"] {
            let mods_dir = root.join(mods_sub);
            let Ok(entries) = fs::read_dir(&mods_dir) else {
                continue;
            };
            for ent in entries.flatten() {
                if !ent.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                    continue;
                }
                for folder in &ac_folders {
                    let kb_def = ent.path().join("Input").join(folder).join("keyboard").join("default.lua");
                    if let Ok(raw) = fs::read_to_string(&kb_def) {
                        parse_default_lua_bindings(&raw, &mut combo_map);
                    }
                    let ms_def = ent.path().join("Input").join(folder).join("mouse").join("default.lua");
                    if let Ok(raw) = fs::read_to_string(&ms_def) {
                        parse_default_lua_bindings(&raw, &mut combo_map);
                    }
                }
            }
        }
    }

    for sg in saved_games {
        let def_kb = sg.join("Config").join("Input").join("Default").join("keyboard").join("Keyboard.diff.lua");
        if let Ok(raw) = fs::read_to_string(&def_kb) {
            apply_diff_lua_to_map(&raw, &mut combo_map);
        }
        let def_ms = sg.join("Config").join("Input").join("Default").join("mouse").join("Mouse.diff.lua");
        if let Ok(raw) = fs::read_to_string(&def_ms) {
            apply_diff_lua_to_map(&raw, &mut combo_map);
        }
        for folder in &ac_folders {
            let ac_kb = sg.join("Config").join("Input").join(folder).join("keyboard").join("Keyboard.diff.lua");
            if let Ok(raw) = fs::read_to_string(&ac_kb) {
                apply_diff_lua_to_map(&raw, &mut combo_map);
            }
            let ac_ms = sg.join("Config").join("Input").join(folder).join("mouse").join("Mouse.diff.lua");
            if let Ok(raw) = fs::read_to_string(&ac_ms) {
                apply_diff_lua_to_map(&raw, &mut combo_map);
            }
        }
    }

    combo_map
}

pub fn find_dcs_clashes(
    aircraft_id: &str,
    keybinds: &KeybindMap,
    presets: &[CameraPreset],
    user_home_dir: Option<&Path>,
    custom_dcs_path: &str,
) -> Vec<DcsKeyClash> {
    let combo_map = build_effective_dcs_bindings(aircraft_id, user_home_dir, custom_dcs_path);
    match_bindings_against_map(keybinds, presets, &combo_map)
}

pub fn match_bindings_against_map(
    keybinds: &KeybindMap,
    presets: &[CameraPreset],
    combo_map: &HashMap<String, BTreeSet<String>>,
) -> Vec<DcsKeyClash> {
    let mut clashes = Vec::new();

    for (action, bindings) in keybinds {
        for binding in bindings {
            let Some(sig) = binding_to_dcs_signature(Some(binding)) else {
                continue;
            };
            if let Some(dcs_set) = combo_map.get(&sig) {
                if !dcs_set.is_empty() {
                    let display = match binding {
                        InputBinding::Keyboard { display, .. }
                        | InputBinding::Mouse { display, .. }
                        | InputBinding::Joystick { display, .. } => display.clone(),
                    };
                    clashes.push(DcsKeyClash {
                        target_id: action.as_str().to_string(),
                        target_kind: ClashTargetKind::Action,
                        target_label: action_label(*action).to_string(),
                        binding_display: display,
                        dcs_actions: dcs_set.iter().cloned().collect(),
                    });
                }
            }
        }
    }

    for preset in presets {
        for binding in preset.all_bindings() {
            let Some(sig) = binding_to_dcs_signature(Some(binding)) else {
                continue;
            };
            if let Some(dcs_set) = combo_map.get(&sig) {
                if !dcs_set.is_empty() {
                    let display = match binding {
                        InputBinding::Keyboard { display, .. }
                        | InputBinding::Mouse { display, .. }
                        | InputBinding::Joystick { display, .. } => display.clone(),
                    };
                    clashes.push(DcsKeyClash {
                        target_id: preset.id.clone(),
                        target_kind: ClashTargetKind::Preset,
                        target_label: preset.name.clone(),
                        binding_display: display,
                        dcs_actions: dcs_set.iter().cloned().collect(),
                    });
                }
            }
        }
    }

    clashes
}


#[cfg(test)]
mod tests {
    use super::*;
    use crate::defaults::{create_starter_presets, default_keybinds};

    #[test]
    fn converts_bindings_and_detects_diff_clashes() {
        let kb = InputBinding::Keyboard {
            vk_code: 0x69,
            modifiers: vec![],
            display: "Num 9".to_string(),
        };
        assert_eq!(binding_to_dcs_signature(Some(&kb)).as_deref(), Some("Num9|"));
        let ms = InputBinding::Mouse {
            button: MouseBindButton::Right,
            modifiers: vec![],
            display: "Right Mouse".to_string(),
        };
        assert_eq!(binding_to_dcs_signature(Some(&ms)).as_deref(), Some("MOUSE_BTN2|"));

        let mut combo_map = HashMap::new();
        combo_map.insert("Num9|".to_string(), BTreeSet::from(["View Up Right slow".to_string()]));
        combo_map.insert("Num9|win".to_string(), BTreeSet::from(["Custom Snap View 9".to_string()]));

        let diff_lua = r#"
          local diff = {
            ["keyDiffs"] = {
              ["dnilp210u214cdnilvdnilvpnilvunil"] = {
                ["name"] = "View Up Right slow",
                ["removed"] = { [1] = { ["key"] = "Num9" } },
              },
              ["d405pnilu406cdnilvdnilvpnilvunil"] = {
                ["added"] = { [1] = { ["key"] = "Num9" } },
                ["name"] = "Custom Snap View  9",
                ["removed"] = { [1] = { ["key"] = "Num9", ["reformers"] = { [1] = "LWin" } } },
              },
            },
          }
          return diff
        "#;
        apply_diff_lua_to_map(diff_lua, &mut combo_map);
        assert!(!combo_map.contains_key("Num9|win"));
        assert_eq!(
            combo_map.get("Num9|").unwrap().iter().cloned().collect::<Vec<_>>(),
            vec!["Custom Snap View 9".to_string()]
        );

        let mut presets = create_starter_presets();
        presets[0].binding = Some(kb);
        let clashes = match_bindings_against_map(&default_keybinds(), &presets, &combo_map);
        assert_eq!(clashes.len(), 1);
        assert_eq!(clashes[0].target_kind, ClashTargetKind::Preset);
        assert!(clashes[0].dcs_actions.contains(&"Custom Snap View 9".to_string()));
    }
}
