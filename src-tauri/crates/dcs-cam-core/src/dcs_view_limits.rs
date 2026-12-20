use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use crate::dcs_discovery::{discover_dcs_root_candidates, discover_saved_games_candidates};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AircraftViewLimits {
    pub x_min: f64,
    pub x_max: f64,
    pub y_min: f64,
    pub y_max: f64,
    pub z_min: f64,
    pub z_max: f64,
    pub yaw_max: f64,
    pub pitch_min: f64,
    pub pitch_max: f64,
    pub roll_max: f64,
    pub fov_min: f64,
    pub fov_max: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub track_ir_gain_x: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub track_ir_gain_y: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub track_ir_gain_z: Option<f64>,
}

pub const DEFAULT_VIEW_LIMITS: AircraftViewLimits = AircraftViewLimits {
    x_min: -0.5,
    x_max: 0.5,
    y_min: -0.5,
    y_max: 0.5,
    z_min: -0.5,
    z_max: 0.5,
    yaw_max: 180.0,
    pitch_min: -90.0,
    pitch_max: 90.0,
    roll_max: 90.0,
    fov_min: 20.0,
    fov_max: 140.0,
    track_ir_gain_x: None,
    track_ir_gain_y: None,
    track_ir_gain_z: None,
};

const DEFAULT_FIGHTER_PLAYER_LIMITS: AircraftViewLimits = AircraftViewLimits {
    x_min: -0.05,
    x_max: 0.45,
    y_min: -0.3,
    y_max: 0.1,
    z_min: -0.22,
    z_max: 0.22,
    yaw_max: 200.0,
    pitch_min: -80.0,
    pitch_max: 110.0,
    roll_max: 90.0,
    fov_min: 20.0,
    fov_max: 140.0,
    track_ir_gain_x: None,
    track_ir_gain_y: None,
    track_ir_gain_z: None,
};

pub fn find_matching_brace(text: &str, open_idx: usize) -> Option<usize> {
    let bytes = text.as_bytes();
    let mut depth = 0usize;
    let mut in_string: Option<u8> = None;
    let mut i = open_idx;
    while i < bytes.len() {
        let ch = bytes[i];
        if let Some(q) = in_string {
            if ch == b'\\' {
                i += 2;
                continue;
            }
            if ch == q {
                in_string = None;
            }
            i += 1;
            continue;
        }
        if ch == b'"' || ch == b'\'' {
            in_string = Some(ch);
        } else if ch == b'-' && i + 1 < bytes.len() && bytes[i + 1] == b'-' {
            let Some(nl_rel) = text[i..].find('\n') else {
                return None;
            };
            i += nl_rel + 1;
            continue;
        } else if ch == b'{' {
            depth += 1;
        } else if ch == b'}' {
            depth = depth.saturating_sub(1);
            if depth == 0 {
                return Some(i);
            }
        }
        i += 1;
    }
    None
}

pub fn strip_lua_comments(text: &str) -> String {
    let block_re = Regex::new(r"--\[\[[\s\S]*?\]\]").unwrap();
    let line_re = Regex::new(r"--[^\r\n]*").unwrap();
    let no_block = block_re.replace_all(text, "");
    line_re.replace_all(&no_block, "").into_owned()
}

fn parse_simple_num_expr(expr: &str) -> Option<f64> {
    let adj_re = Regex::new(r"\badj\b").unwrap();
    let cleaned = adj_re.replace_all(expr, "0").trim().to_string();
    if cleaned.is_empty()
        || !cleaned
            .chars()
            .all(|c| c.is_ascii_digit() || matches!(c, '+' | '-' | '*' | '/' | '(' | ')' | '.' | ' ' | '\t'))
    {
        return None;
    }
    let tok_re = Regex::new(r"[+-]?\d+(?:\.\d+)?|[+-]").unwrap();
    let mut sum = 0.0;
    let mut sign = 1.0;
    let mut expect_num = true;
    let mut any = false;
    for m in tok_re.find_iter(&cleaned) {
        any = true;
        let tok = m.as_str();
        if tok == "+" && !expect_num {
            sign = 1.0;
            expect_num = true;
        } else if tok == "-" && !expect_num {
            sign = -1.0;
            expect_num = true;
        } else {
            let n: f64 = tok.parse().ok()?;
            if !n.is_finite() {
                return None;
            }
            sum += sign * n;
            sign = 1.0;
            expect_num = false;
        }
    }
    if any && sum.is_finite() {
        Some(sum)
    } else {
        None
    }
}

fn extract_brace_block_after<'a>(text: &'a str, re: &Regex) -> Option<&'a str> {
    let m = re.find(text)?;
    let open_rel = text[m.start()..].find('{')?;
    let open_idx = m.start() + open_rel;
    let close_idx = find_matching_brace(text, open_idx)?;
    Some(&text[open_idx + 1..close_idx])
}

fn parse_number_list(inner: &str) -> Vec<f64> {
    inner
        .split(',')
        .filter_map(parse_simple_num_expr)
        .collect()
}

pub fn parse_cockpit_view_block(block: &str, base: AircraftViewLimits) -> AircraftViewLimits {
    let clean = strip_lua_comments(block);
    let mut res = base;

    let fov_re = Regex::new(r"\bCameraViewAngleLimits\s*=\s*\{").unwrap();
    if let Some(fov_block) = extract_brace_block_after(&clean, &fov_re) {
        let nums = parse_number_list(fov_block);
        if nums.len() >= 2 && nums[1] > nums[0] {
            res.fov_min = nums[0];
            res.fov_max = nums[1];
        }
    }

    let ang_re = Regex::new(r"\bCameraAngleLimits\s*=\s*\{").unwrap();
    if let Some(ang_block) = extract_brace_block_after(&clean, &ang_re) {
        let nums = parse_number_list(ang_block);
        if nums.len() >= 3 {
            res.yaw_max = nums[0].abs().max(10.0);
            res.pitch_min = nums[1];
            res.pitch_max = nums[2];
        }
    }

    let dof_re = Regex::new(r"\blimits_6DOF\s*=\s*\{").unwrap();
    if let Some(dof_block) = extract_brace_block_after(&clean, &dof_re) {
        if let Some(x_pair) = extract_brace_block_after(dof_block, &Regex::new(r"\bx\s*=\s*\{").unwrap()) {
            let nums = parse_number_list(x_pair);
            if nums.len() >= 2 {
                res.x_min = nums[0];
                res.x_max = nums[1];
            }
        }
        if let Some(y_pair) = extract_brace_block_after(dof_block, &Regex::new(r"\by\s*=\s*\{").unwrap()) {
            let nums = parse_number_list(y_pair);
            if nums.len() >= 2 {
                res.y_min = nums[0];
                res.y_max = nums[1];
            }
        }
        if let Some(z_pair) = extract_brace_block_after(dof_block, &Regex::new(r"\bz\s*=\s*\{").unwrap()) {
            let nums = parse_number_list(z_pair);
            if nums.len() >= 2 {
                res.z_min = nums[0];
                res.z_max = nums[1];
            }
        }
        let roll_re = Regex::new(r"\broll\s*=\s*([^,\r\n}]+)").unwrap();
        if let Some(cap) = roll_re.captures(dof_block) {
            if let Some(r) = parse_simple_num_expr(&cap[1]) {
                if r > 0.0 {
                    res.roll_max = r;
                }
            }
        }
    }

    res
}

fn parse_cockpit_slot1_from_view_table(table_body: &str) -> AircraftViewLimits {
    let cockpit_re = Regex::new(r"\bCockpit\s*=\s*\{").unwrap();
    let target_body = extract_brace_block_after(table_body, &cockpit_re).unwrap_or(table_body);
    let uses_fighter = Regex::new(r"\bdefault_fighter_player\s*\(")
        .unwrap()
        .is_match(target_body);
    let base = if uses_fighter {
        DEFAULT_FIGHTER_PLAYER_LIMITS
    } else {
        DEFAULT_VIEW_LIMITS
    };
    let slot1_re = Regex::new(r"\[1\]\s*=\s*(?:default_fighter_player\s*\(\s*)?\{").unwrap();
    if let Some(slot1) = extract_brace_block_after(target_body, &slot1_re) {
        return parse_cockpit_view_block(slot1, base);
    }
    parse_cockpit_view_block(target_body, base)
}

fn cache() -> &'static Mutex<HashMap<String, AircraftViewLimits>> {
    static CACHE: OnceLock<Mutex<HashMap<String, AircraftViewLimits>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

pub fn clear_view_limits_cache() {
    if let Ok(mut guard) = cache().lock() {
        guard.clear();
    }
}

pub fn get_saved_games_candidates(user_home_dir: Option<&Path>, custom_dcs_path: &str) -> Vec<PathBuf> {
    discover_saved_games_candidates(user_home_dir, custom_dcs_path)
        .into_iter()
        .map(|c| c.dir)
        .filter(|p| p.exists())
        .collect()
}

pub fn resolve_track_ir_gains(user_home_dir: Option<&Path>, custom_dcs_path: &str) -> (f64, f64, f64) {
    let mut search_bases = get_saved_games_candidates(user_home_dir, custom_dcs_path);
    search_bases.extend(discover_dcs_root_candidates(user_home_dir, custom_dcs_path));
    let rx = Regex::new(r"\bTrackIR_gain_x\s*=\s*([+-]?\d+(?:\.\d+)?)").unwrap();
    let ry = Regex::new(r"\bTrackIR_gain_y\s*=\s*([+-]?\d+(?:\.\d+)?)").unwrap();
    let rz = Regex::new(r"\bTrackIR_gain_z\s*=\s*([+-]?\d+(?:\.\d+)?)").unwrap();

    for base in search_bases {
        let view_lua = base.join("Config").join("View").join("View.lua");
        let Ok(raw) = fs::read_to_string(&view_lua) else {
            continue;
        };
        let content = strip_lua_comments(&raw);
        if let (Some(cx), Some(cy), Some(cz)) = (rx.captures(&content), ry.captures(&content), rz.captures(&content)) {
            if let (Ok(vx), Ok(vy), Ok(vz)) = (cx[1].parse::<f64>(), cy[1].parse::<f64>(), cz[1].parse::<f64>()) {
                return (vz.abs().max(0.1), vy.abs().max(0.1), vx.abs().max(0.1));
            }
        }
    }
    (0.25, 0.3, 0.6)
}

pub fn try_parse_from_server_lua(content: &str, aircraft_id: &str) -> Option<AircraftViewLimits> {
    let escaped = regex::escape(aircraft_id);
    let eq_re = Regex::new(&format!(r#"ViewSettings\[["']{escaped}["']\]\s*=\s*\{{"#)).unwrap();
    if let Some(eq_body) = extract_brace_block_after(content, &eq_re) {
        return Some(parse_cockpit_slot1_from_view_table(eq_body));
    }

    let fn_call_re = Regex::new(&format!(r#"ViewSettings\[["']{escaped}["']\]\s*=\s*(\w+)\s*\("#)).unwrap();
    if let Some(cap) = fn_call_re.captures(content) {
        let fn_name = regex::escape(&cap[1]);
        let fn_re = Regex::new(&format!(r"function\s+{fn_name}\s*\([^)]*\)[\s\S]*?return\s*\{{")).unwrap();
        if let Some(fn_body) = extract_brace_block_after(content, &fn_re) {
            return Some(parse_cockpit_slot1_from_view_table(fn_body));
        }
    }
    None
}

fn collect_view_lua_files(mod_root: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    if depth > 3 {
        return;
    }
    let Ok(items) = fs::read_dir(mod_root) else {
        return;
    };
    let view_re = Regex::new(r"(?i)^view.*\.lua$").unwrap();
    for item in items.flatten() {
        let full = item.path();
        if item.file_type().map(|t| t.is_dir()).unwrap_or(false) {
            collect_view_lua_files(&full, depth + 1, out);
        } else if item.file_type().map(|t| t.is_file()).unwrap_or(false) {
            let name = item.file_name().to_string_lossy().to_string();
            if view_re.is_match(&name) || name == "entry.lua" {
                out.push(full);
            }
        }
    }
}

fn try_scan_mods_dir(mods_dir: &Path, aircraft_id: &str) -> Option<AircraftViewLimits> {
    let entries = fs::read_dir(mods_dir).ok()?;
    let escaped = regex::escape(aircraft_id);
    let make_view_re =
        Regex::new(&format!(r#"make_view_settings\s*\(\s*["']{escaped}["']\s*,\s*([\w]+)"#))
            .unwrap();

    for ent in entries.flatten() {
        if !ent.file_type().map(|t| t.is_dir()).unwrap_or(false) {
            continue;
        }
        let mod_root = ent.path();
        let entry_lua = mod_root.join("entry.lua");
        let Ok(entry_content) = fs::read_to_string(&entry_lua) else {
            continue;
        };
        let Some(cap) = make_view_re.captures(&entry_content) else {
            continue;
        };
        let view_var = regex::escape(&cap[1]);
        let var_re = Regex::new(&format!(r"\b{view_var}\s*=\s*\{{")).unwrap();
        let mut lua_files = Vec::new();
        collect_view_lua_files(&mod_root, 0, &mut lua_files);
        for file in lua_files {
            let Ok(content) = fs::read_to_string(&file) else {
                continue;
            };
            if let Some(table_block) = extract_brace_block_after(&content, &var_re) {
                return Some(parse_cockpit_slot1_from_view_table(table_block));
            }
        }
    }
    None
}

pub fn resolve_for_aircraft(
    aircraft_id: &str,
    user_home_dir: Option<&Path>,
    custom_dcs_path: &str,
) -> AircraftViewLimits {
    let clean_id = aircraft_id.trim();
    if clean_id.is_empty() || clean_id == "Unknown" {
        return DEFAULT_VIEW_LIMITS;
    }

    let cache_key = format!("{clean_id}|{custom_dcs_path}");
    if let Ok(guard) = cache().lock() {
        if let Some(cached) = guard.get(&cache_key) {
            return cached.clone();
        }
    }

    let mut search_bases = get_saved_games_candidates(user_home_dir, custom_dcs_path);
    search_bases.extend(discover_dcs_root_candidates(user_home_dir, custom_dcs_path));

    let mut limits = DEFAULT_VIEW_LIMITS;
    'search: for base in search_bases {
        let server_lua = base.join("Config").join("View").join("Server.lua");
        if let Ok(raw) = fs::read_to_string(&server_lua) {
            if let Some(parsed) = try_parse_from_server_lua(&raw, clean_id) {
                limits = parsed;
                break 'search;
            }
        }
        for mods_sub in [r"Mods\aircraft", r"CoreMods\aircraft"] {
            let mods_dir = base.join(mods_sub);
            if mods_dir.exists() {
                if let Some(parsed) = try_scan_mods_dir(&mods_dir, clean_id) {
                    limits = parsed;
                    break 'search;
                }
            }
        }
    }

    let (gx, gy, gz) = resolve_track_ir_gains(user_home_dir, custom_dcs_path);
    limits.track_ir_gain_x = Some(gx);
    limits.track_ir_gain_y = Some(gy);
    limits.track_ir_gain_z = Some(gz);

    if let Ok(mut guard) = cache().lock() {
        guard.insert(cache_key, limits.clone());
    }
    limits
}

pub fn get_view_range_status(dcs_saved_games_dir: &Path) -> (bool, bool) {
    let view_path = dcs_saved_games_dir.join("Config").join("View").join("View.lua");
    let bak_path = dcs_saved_games_dir
        .join("Config")
        .join("View")
        .join("View.lua.dcs-better-camera.bak");
    let expanded = fs::read_to_string(&view_path)
        .map(|s| s.contains("-- DCSBetterCamera Expanded 6DOF"))
        .unwrap_or(false);
    (expanded, bak_path.exists())
}

pub fn expand_cockpit_range(dcs_saved_games_dir: &Path) -> Result<bool, String> {
    let roots = discover_dcs_root_candidates(None, &dcs_saved_games_dir.to_string_lossy());
    let mut base_content = String::new();
    for r in roots {
        let stock_view = r.join("Config").join("View").join("View.lua");
        if let Ok(raw) = fs::read_to_string(&stock_view) {
            base_content = raw;
            break;
        }
    }
    if base_content.is_empty() {
        return Err("Could not locate stock DCS Config/View/View.lua".to_string());
    }

    let view_dir = dcs_saved_games_dir.join("Config").join("View");
    fs::create_dir_all(&view_dir).map_err(|e| e.to_string())?;
    let dest_view = view_dir.join("View.lua");
    let bak_path = view_dir.join("View.lua.dcs-better-camera.bak");

    if let Ok(existing) = fs::read_to_string(&dest_view) {
        if !existing.contains("-- DCSBetterCamera Expanded 6DOF") && !bak_path.exists() {
            fs::write(&bak_path, &existing).map_err(|e| e.to_string())?;
        }
    }

    let rx = Regex::new(r"(\bTrackIR_gain_x\s*=\s*)[+-]?\d+(?:\.\d+)?").unwrap();
    let ry = Regex::new(r"(\bTrackIR_gain_y\s*=\s*)[+-]?\d+(?:\.\d+)?").unwrap();
    let rz = Regex::new(r"(\bTrackIR_gain_z\s*=\s*)[+-]?\d+(?:\.\d+)?").unwrap();

    let s1 = rx.replace(&base_content, "${1}-2.0");
    let s2 = ry.replace(&s1, "${1}1.5");
    let s3 = rz.replace(&s2, "${1}-1.5");
    let updated = format!("-- DCSBetterCamera Expanded 6DOF\n{s3}");

    fs::write(&dest_view, updated).map_err(|e| e.to_string())?;
    clear_view_limits_cache();
    Ok(true)
}

pub fn restore_cockpit_range(dcs_saved_games_dir: &Path) -> Result<bool, String> {
    let view_dir = dcs_saved_games_dir.join("Config").join("View");
    let dest_view = view_dir.join("View.lua");
    let bak_path = view_dir.join("View.lua.dcs-better-camera.bak");
    let mut restored = false;

    if bak_path.exists() {
        fs::copy(&bak_path, &dest_view).map_err(|e| e.to_string())?;
        let _ = fs::remove_file(&bak_path);
        restored = true;
    } else if fs::read_to_string(&dest_view)
        .map(|s| s.contains("-- DCSBetterCamera Expanded 6DOF"))
        .unwrap_or(false)
    {
        let _ = fs::remove_file(&dest_view);
        restored = true;
    }
    clear_view_limits_cache();
    Ok(restored)
}

const BOOKMARKS_BAR_MARKER: &str = "-- DCSBetterCamera Hidden Bookmarks Bar";

fn find_bookmarks_dialog_path(dcs_saved_games_dir: &Path) -> Option<PathBuf> {
    let roots = discover_dcs_root_candidates(None, &dcs_saved_games_dir.to_string_lossy());
    for r in roots {
        let p = r
            .join("Scripts")
            .join("UI")
            .join("View")
            .join("MenuBarBookmarksDialog.lua");
        if p.exists() {
            return Some(p);
        }
    }
    None
}

fn bookmarks_backup_path(dcs_saved_games_dir: &Path) -> PathBuf {
    dcs_saved_games_dir
        .join("Scripts")
        .join("DCSBetterCamera")
        .join("backups")
        .join("MenuBarBookmarksDialog.lua.bak")
}

fn is_bookmarks_bar_content_patched(content: &str) -> bool {
    if content.contains(BOOKMARKS_BAR_MARKER) {
        return true;
    }
    let re_show = Regex::new(
        r"local\s+function\s+show\s*\(\s*\)\s+window_:setVisible\s*\(\s*false\s*\)\s+end",
    )
    .unwrap();
    let re_set = Regex::new(
        r"local\s+function\s+setVisible\s*\(\s*state\s*\)\s+window_:setVisible\s*\(\s*false\s*\)\s+end",
    )
    .unwrap();
    re_show.is_match(content) && re_set.is_match(content)
}

fn apply_bookmarks_bar_patch_to_file(dialog_path: &Path, backup_path: &Path) -> Result<bool, String> {
    let raw = fs::read_to_string(dialog_path)
        .map_err(|e| format!("Failed to read {}: {e}", dialog_path.display()))?;
    if is_bookmarks_bar_content_patched(&raw) {
        return Ok(true);
    }

    if let Some(parent) = backup_path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    // Always refresh backup with the latest unpatched stock copy (e.g. after a DCS update).
    fs::write(backup_path, &raw)
        .map_err(|e| format!("Failed to back up MenuBarBookmarksDialog.lua: {e}"))?;

    let re_show =
        Regex::new(r"(local\s+function\s+show\s*\(\s*\)\s+window_:setVisible\s*\(\s*)true(\s*\))")
            .unwrap();
    let re_set = Regex::new(
        r"(local\s+function\s+setVisible\s*\(\s*state\s*\)\s+window_:setVisible\s*\(\s*)state(\s*\))",
    )
    .unwrap();

    if !re_show.is_match(&raw) || !re_set.is_match(&raw) {
        return Err(
            "MenuBarBookmarksDialog.lua format was not recognized (DCS may have changed it)."
                .to_string(),
        );
    }

    let s1 = re_show.replace(&raw, "${1}false${2}");
    let s2 = re_set.replace(&s1, "${1}false${2}");
    let updated = format!("{BOOKMARKS_BAR_MARKER}\n{s2}");
    fs::write(dialog_path, updated).map_err(|e| {
        format!(
            "Failed to write {} (close DCS or check folder permissions): {e}",
            dialog_path.display()
        )
    })?;
    Ok(true)
}

fn revert_bookmarks_bar_patch_on_file(dialog_path: &Path, backup_path: &Path) -> Result<bool, String> {
    if backup_path.exists() {
        let bak = fs::read_to_string(backup_path).map_err(|e| e.to_string())?;
        fs::write(dialog_path, bak).map_err(|e| {
            format!(
                "Failed to restore {} (close DCS or check folder permissions): {e}",
                dialog_path.display()
            )
        })?;
        let _ = fs::remove_file(backup_path);
        return Ok(true);
    }

    let raw = fs::read_to_string(dialog_path)
        .map_err(|e| format!("Failed to read {}: {e}", dialog_path.display()))?;
    if !is_bookmarks_bar_content_patched(&raw) {
        return Ok(false);
    }

    let stripped = raw
        .strip_prefix(&format!("{BOOKMARKS_BAR_MARKER}\r\n"))
        .or_else(|| raw.strip_prefix(&format!("{BOOKMARKS_BAR_MARKER}\n")))
        .unwrap_or(&raw);
    let re_show =
        Regex::new(r"(local\s+function\s+show\s*\(\s*\)\s+window_:setVisible\s*\(\s*)false(\s*\))")
            .unwrap();
    let re_set = Regex::new(
        r"(local\s+function\s+setVisible\s*\(\s*state\s*\)\s+window_:setVisible\s*\(\s*)false(\s*\))",
    )
    .unwrap();
    let s1 = re_show.replace(stripped, "${1}true${2}");
    let s2 = re_set.replace(&s1, "${1}state${2}");
    fs::write(dialog_path, s2.as_ref()).map_err(|e| {
        format!(
            "Failed to restore {} (close DCS or check folder permissions): {e}",
            dialog_path.display()
        )
    })?;
    Ok(true)
}

pub fn get_bookmarks_bar_patch_status(dcs_saved_games_dir: &Path) -> (bool, bool) {
    let Some(dialog_path) = find_bookmarks_dialog_path(dcs_saved_games_dir) else {
        return (false, false);
    };
    let hidden = fs::read_to_string(&dialog_path)
        .map(|s| is_bookmarks_bar_content_patched(&s))
        .unwrap_or(false);
    (hidden, true)
}

pub fn hide_bookmarks_bar(dcs_saved_games_dir: &Path) -> Result<bool, String> {
    let dialog_path = find_bookmarks_dialog_path(dcs_saved_games_dir).ok_or_else(|| {
        "Could not locate DCS Scripts/UI/View/MenuBarBookmarksDialog.lua".to_string()
    })?;
    let backup_path = bookmarks_backup_path(dcs_saved_games_dir);
    apply_bookmarks_bar_patch_to_file(&dialog_path, &backup_path)
}

pub fn restore_bookmarks_bar(dcs_saved_games_dir: &Path) -> Result<bool, String> {
    let dialog_path = find_bookmarks_dialog_path(dcs_saved_games_dir).ok_or_else(|| {
        "Could not locate DCS Scripts/UI/View/MenuBarBookmarksDialog.lua".to_string()
    })?;
    let backup_path = bookmarks_backup_path(dcs_saved_games_dir);
    revert_bookmarks_bar_patch_on_file(&dialog_path, &backup_path)
}


#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_cockpit_limits_with_adj_and_server_lua() {
        let snippet = r#"
          CockpitLocalPoint = {13.26, -0.61, 0.0},
          CameraViewAngleLimits = { 30.0, 140.0 },
          CameraAngleLimits = { 180, -65.000000, 90.000000 },
          limits_6DOF = {
            x = {-0.5-adj, 0.6+adj},
            y = {-1.3-adj, 1.3+adj},
            z = {-1.2-adj, 1.2+adj},
            roll = 90.0
          },
        "#;
        let limits = parse_cockpit_view_block(snippet, DEFAULT_VIEW_LIMITS);
        assert!((limits.x_min - -0.5).abs() < 1e-6);
        assert!((limits.x_max - 0.6).abs() < 1e-6);
        assert!((limits.y_min - -1.3).abs() < 1e-6);
        assert!((limits.z_max - 1.2).abs() < 1e-6);
        assert_eq!(limits.yaw_max, 180.0);
        assert_eq!(limits.pitch_min, -65.0);
        assert_eq!(limits.fov_min, 30.0);
        assert_eq!(limits.fov_max, 140.0);

        let server_lua = r#"
          function fulcrum()
            return {
              Cockpit = {
                default_fighter_player({CockpitLocalPoint = {4.71, 1.28, 0.0}})
              }
            }
          end
          ViewSettings = {}
          ViewSettings["A-10A"] = {
            Cockpit = {
              [1] = default_fighter_player({
                limits_6DOF = { x = {-0.05, 0.60}, y = {-0.30, 0.10}, z = {-0.25, 0.25}, roll = 90.0 }
              })
            }
          }
          ViewSettings["MiG-29A"] = fulcrum()
        "#;
        let a10 = try_parse_from_server_lua(server_lua, "A-10A").unwrap();
        assert!((a10.x_max - 0.6).abs() < 1e-6);
        assert_eq!(a10.yaw_max, 200.0);
        let mig = try_parse_from_server_lua(server_lua, "MiG-29A").unwrap();
        assert!((mig.x_max - 0.45).abs() < 1e-6);
    }

    #[test]
    fn patches_reapplies_after_update_and_restores_bookmarks_bar() {
        let dir = std::env::temp_dir().join(format!(
            "dcs_bc_bm_test_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        let dialog = dir.join("MenuBarBookmarksDialog.lua");
        let backup = dir.join("MenuBarBookmarksDialog.lua.bak");
        let stock = "local function show()\n\twindow_:setVisible(true)\nend\n\nlocal function hide()\n\twindow_:setVisible(false)\nend\n\nlocal function setVisible(state)\n\twindow_:setVisible(state)\nend\n";
        fs::write(&dialog, stock).unwrap();

        assert!(!is_bookmarks_bar_content_patched(&fs::read_to_string(&dialog).unwrap()));
        assert!(apply_bookmarks_bar_patch_to_file(&dialog, &backup).unwrap());
        let patched = fs::read_to_string(&dialog).unwrap();
        assert!(is_bookmarks_bar_content_patched(&patched));
        assert!(backup.exists());

        // Simulate a DCS update overwriting the file with a slightly newer stock version.
        let stock_v2 = format!("-- DCS v2\n{stock}");
        fs::write(&dialog, &stock_v2).unwrap();
        assert!(!is_bookmarks_bar_content_patched(&fs::read_to_string(&dialog).unwrap()));
        assert!(apply_bookmarks_bar_patch_to_file(&dialog, &backup).unwrap());
        assert!(is_bookmarks_bar_content_patched(&fs::read_to_string(&dialog).unwrap()));
        assert_eq!(fs::read_to_string(&backup).unwrap(), stock_v2);

        // Restoring puts the v2 stock file back and deletes the backup.
        assert!(revert_bookmarks_bar_patch_on_file(&dialog, &backup).unwrap());
        assert_eq!(fs::read_to_string(&dialog).unwrap(), stock_v2);
        assert!(!backup.exists());

        // Reverting a manually patched file without a backup also restores cleanly.
        let manual_patched = stock
            .replace("window_:setVisible(true)", "window_:setVisible(false)")
            .replace("window_:setVisible(state)", "window_:setVisible(false)");
        fs::write(&dialog, &manual_patched).unwrap();
        assert!(is_bookmarks_bar_content_patched(&manual_patched));
        assert!(revert_bookmarks_bar_patch_on_file(&dialog, &backup).unwrap());
        assert_eq!(fs::read_to_string(&dialog).unwrap(), stock);

        let _ = fs::remove_dir_all(&dir);
    }
}
