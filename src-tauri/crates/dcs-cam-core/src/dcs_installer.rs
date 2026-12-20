use regex::Regex;
use std::fs;
use std::path::Path;

use crate::dcs_discovery::discover_saved_games_candidates;
use crate::dcs_key_unbinder::{get_key_unbind_status, restore_camera_keys};
use crate::dcs_view_limits::{
    get_bookmarks_bar_patch_status, get_view_range_status, restore_cockpit_range,
};
use crate::time_util::now_filename_stamp;
use crate::types::{DcsInstallation, InstallStatus};

pub const BUNDLED_DCS_LUA: &str = include_str!("../../../../lua/DCSBetterCamera.lua");
pub const BUNDLED_DCS_HOOK_LUA: &str = include_str!("../../../../lua/DCSBetterCameraHook.lua");

const BEGIN_MARKER: &str = "-- BEGIN DCS BETTER CAMERA";
const END_MARKER: &str = "-- END DCS BETTER CAMERA";
const HOOK_BLOCK: &str = "-- BEGIN DCS BETTER CAMERA\npcall(function() local lfs = require('lfs'); dofile(lfs.writedir()..[[Scripts\\DCSBetterCamera\\DCSBetterCamera.lua]]) end)\n-- END DCS BETTER CAMERA";

pub fn remove_marker_block(content: &str) -> String {
    let re = Regex::new(
        r"(?s)\r?\n?-- BEGIN DCS BETTER CAMERA.*?-- END DCS BETTER CAMERA\r?\n?",
    )
    .unwrap();
    let stripped = re.replace_all(content, "\n");
    let leading_nl = Regex::new(r"^\n+").unwrap();
    let multi_nl = Regex::new(r"\n{3,}").unwrap();
    let s1 = leading_nl.replace(&stripped, "");
    multi_nl.replace_all(&s1, "\n\n").into_owned()
}

pub fn detect_installations(
    user_home_dir: Option<&Path>,
    custom_path: &str,
) -> Vec<DcsInstallation> {
    let candidates = discover_saved_games_candidates(user_home_dir, custom_path);
    let mut results = Vec::new();

    for c in candidates {
        if !c.dir.exists() {
            continue;
        }
        let scripts_dir = c.dir.join("Scripts");
        let export_path = scripts_dir.join("Export.lua");
        let target_lua = scripts_dir.join("DCSBetterCamera").join("DCSBetterCamera.lua");
        let target_hook = scripts_dir.join("Hooks").join("DCSBetterCameraHook.lua");

        let export_lua_exists = export_path.exists();
        let export_content = fs::read_to_string(&export_path).unwrap_or_default();
        let has_marker = export_content.contains(BEGIN_MARKER);

        let status = if has_marker && target_lua.exists() {
            let lua_matches = fs::read_to_string(&target_lua)
                .map(|s| s == BUNDLED_DCS_LUA)
                .unwrap_or(false);
            let hook_matches = fs::read_to_string(&target_hook)
                .map(|s| s == BUNDLED_DCS_HOOK_LUA)
                .unwrap_or(false);
            if lua_matches && hook_matches {
                InstallStatus::Installed
            } else {
                InstallStatus::UpdateAvailable
            }
        } else {
            InstallStatus::NotInstalled
        };

        let (ready, unbound, backup_exists) = get_key_unbind_status(&c.dir);
        let (expanded, _) = get_view_range_status(&c.dir);
        let (bookmarks_hidden, bookmarks_available) = get_bookmarks_bar_patch_status(&c.dir);

        results.push(DcsInstallation {
            id: c.id,
            label: c.label,
            path: c.dir.to_string_lossy().to_string(),
            status,
            export_lua_exists,
            camera_keys_unbound: unbound,
            camera_keys_backup_exists: backup_exists,
            camera_keys_ready: ready,
            cockpit_range_expanded: expanded,
            bookmarks_bar_hidden: bookmarks_hidden,
            bookmarks_bar_patch_available: bookmarks_available,
        });
    }

    results
}

pub fn sync_installed(custom_path: &str) {
    for inst in detect_installations(None, custom_path) {
        if inst.status == InstallStatus::UpdateAvailable {
            let _ = install_dcs_script(Path::new(&inst.path));
        }
    }
}

pub fn install_dcs_script(dcs_saved_games_dir: &Path) -> Result<Option<String>, String> {
    let scripts_dir = dcs_saved_games_dir.join("Scripts");
    let mod_dir = scripts_dir.join("DCSBetterCamera");
    fs::create_dir_all(&mod_dir).map_err(|e| e.to_string())?;
    fs::write(mod_dir.join("DCSBetterCamera.lua"), BUNDLED_DCS_LUA).map_err(|e| e.to_string())?;

    let hooks_dir = scripts_dir.join("Hooks");
    fs::create_dir_all(&hooks_dir).map_err(|e| e.to_string())?;
    fs::write(hooks_dir.join("DCSBetterCameraHook.lua"), BUNDLED_DCS_HOOK_LUA)
        .map_err(|e| e.to_string())?;

    let export_path = scripts_dir.join("Export.lua");
    let mut backup_path: Option<String> = None;
    let mut existing = String::new();
    if export_path.exists() {
        existing = fs::read_to_string(&export_path).map_err(|e| e.to_string())?;
        let stamp = now_filename_stamp();
        let bak = scripts_dir.join(format!("Export.lua.bak.{stamp}"));
        fs::write(&bak, &existing).map_err(|e| e.to_string())?;
        backup_path = Some(bak.to_string_lossy().to_string());
    }

    let cleaned = remove_marker_block(&existing).trim_end().to_string();
    let updated = if cleaned.is_empty() {
        format!("{HOOK_BLOCK}\n")
    } else {
        format!("{cleaned}\n\n{HOOK_BLOCK}\n")
    };
    fs::write(&export_path, updated).map_err(|e| e.to_string())?;
    let _ = END_MARKER;
    Ok(backup_path)
}

pub fn uninstall_dcs_script(dcs_saved_games_dir: &Path) {
    let _ = restore_camera_keys(dcs_saved_games_dir);
    let _ = restore_cockpit_range(dcs_saved_games_dir);

    let scripts_dir = dcs_saved_games_dir.join("Scripts");
    let export_path = scripts_dir.join("Export.lua");
    if let Ok(existing) = fs::read_to_string(&export_path) {
        let cleaned = remove_marker_block(&existing);
        let _ = fs::write(&export_path, cleaned);
    }

    let mod_dir = scripts_dir.join("DCSBetterCamera");
    if mod_dir.exists() {
        let _ = fs::remove_dir_all(&mod_dir);
    }

    let hook_file = scripts_dir.join("Hooks").join("DCSBetterCameraHook.lua");
    if hook_file.exists() {
        let _ = fs::remove_file(&hook_file);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn marker_removal_preserves_other_exports() {
        let content = "dofile('Tacview.lua')\n\n-- BEGIN DCS BETTER CAMERA\npcall(test)\n-- END DCS BETTER CAMERA\n\ndofile('SRS.lua')\n";
        let cleaned = remove_marker_block(content);
        assert!(cleaned.contains("Tacview.lua"));
        assert!(cleaned.contains("SRS.lua"));
        assert!(!cleaned.contains("DCS BETTER CAMERA"));
    }
}
