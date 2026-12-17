use regex::Regex;
use std::collections::HashSet;
use std::env;
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

#[derive(Debug, Clone)]
pub struct SavedGamesCandidate {
    pub id: String,
    pub label: String,
    pub dir: PathBuf,
    pub is_custom: bool,
}

fn expand_win_env(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let bytes = raw.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if let Some(end_rel) = raw[i + 1..].find('%') {
                let var = &raw[i + 1..i + 1 + end_rel];
                if !var.is_empty() {
                    if let Ok(val) = env::var(var) {
                        out.push_str(&val);
                    } else {
                        out.push('%');
                        out.push_str(var);
                        out.push('%');
                    }
                    i += end_rel + 2;
                    continue;
                }
            }
        }
        let ch = raw[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

#[cfg(windows)]
fn query_reg_value(root_hkcu: bool, sub_key: &str, value_name: &str) -> Option<String> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::System::Registry::{
        RegGetValueW, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, RRF_RT_REG_EXPAND_SZ, RRF_RT_REG_SZ,
    };

    let hkey = if root_hkcu {
        HKEY_CURRENT_USER
    } else {
        HKEY_LOCAL_MACHINE
    };
    let sub_w: Vec<u16> = OsStr::new(sub_key).encode_wide().chain(Some(0)).collect();
    let val_w: Vec<u16> = OsStr::new(value_name).encode_wide().chain(Some(0)).collect();
    let mut buf = vec![0u16; 1024];
    let mut cb_data = (buf.len() * 2) as u32;
    let status = unsafe {
        RegGetValueW(
            hkey,
            sub_w.as_ptr(),
            val_w.as_ptr(),
            RRF_RT_REG_SZ | RRF_RT_REG_EXPAND_SZ,
            std::ptr::null_mut(),
            buf.as_mut_ptr() as *mut _,
            &mut cb_data,
        )
    };
    if status != 0 {
        return None;
    }
    let len_u16 = (cb_data as usize / 2).min(buf.len());
    let nul_pos = buf[..len_u16]
        .iter()
        .position(|&c| c == 0)
        .unwrap_or(len_u16);
    let s = String::from_utf16_lossy(&buf[..nul_pos]).trim().to_string();
    if s.is_empty() {
        None
    } else {
        Some(expand_win_env(&s))
    }
}

#[cfg(not(windows))]
fn query_reg_value(_root_hkcu: bool, _sub_key: &str, _value_name: &str) -> Option<String> {
    None
}

pub fn default_home_dir() -> PathBuf {
    env::var_os("USERPROFILE")
        .or_else(|| env::var_os("HOME"))
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."))
}

pub fn resolve_saved_games_base(user_home_dir: Option<&Path>) -> PathBuf {
    let default_home = default_home_dir();
    if let Some(custom_home) = user_home_dir {
        if custom_home != default_home {
            return custom_home.join("Saved Games");
        }
    }
    static CACHED: OnceLock<Option<PathBuf>> = OnceLock::new();
    let cached = CACHED.get_or_init(|| {
        let from_reg = query_reg_value(
            true,
            r"Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders",
            "{4C5C32FF-BB9D-43B0-B5B4-2D72E54EAAA4}",
        )?;
        let p = PathBuf::from(from_reg);
        if p.exists() {
            Some(p)
        } else {
            None
        }
    });
    cached
        .clone()
        .unwrap_or_else(|| default_home.join("Saved Games"))
}

fn normalize_path_key(p: &Path) -> String {
    let abs = fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    abs.to_string_lossy().to_ascii_lowercase()
}

pub fn discover_saved_games_candidates(
    user_home_dir: Option<&Path>,
    custom_dcs_path: &str,
) -> Vec<SavedGamesCandidate> {
    let saved_games_base = resolve_saved_games_base(user_home_dir);
    let mut seen = HashSet::new();
    let mut out = Vec::new();

    let mut push_if_new = |item: SavedGamesCandidate| {
        let key = normalize_path_key(&item.dir);
        if seen.insert(key) {
            out.push(item);
        }
    };

    push_if_new(SavedGamesCandidate {
        id: "dcs-release".to_string(),
        label: "DCS World (Saved Games/DCS)".to_string(),
        dir: saved_games_base.join("DCS"),
        is_custom: false,
    });
    push_if_new(SavedGamesCandidate {
        id: "dcs-openbeta".to_string(),
        label: "DCS World OpenBeta (Saved Games/DCS.openbeta)".to_string(),
        dir: saved_games_base.join("DCS.openbeta"),
        is_custom: false,
    });

    if saved_games_base.exists() {
        if let Ok(entries) = fs::read_dir(&saved_games_base) {
            let re = Regex::new(r"(?i)^dcs(\..+)?$").unwrap();
            for entry in entries.flatten() {
                if !entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                    continue;
                }
                let name = entry.file_name().to_string_lossy().to_string();
                if !re.is_match(&name) {
                    continue;
                }
                let full = entry.path();
                if full.join("Scripts").exists()
                    || full.join("Config").exists()
                    || full.join("Logs").exists()
                {
                    push_if_new(SavedGamesCandidate {
                        id: format!("dcs-{}", name.to_ascii_lowercase()),
                        label: format!("DCS World (Saved Games/{name})"),
                        dir: full,
                        is_custom: false,
                    });
                }
            }
        }
    }

    let trimmed_custom = custom_dcs_path.trim();
    if !trimmed_custom.is_empty() {
        push_if_new(SavedGamesCandidate {
            id: "dcs-custom".to_string(),
            label: "Custom DCS Saved Games".to_string(),
            dir: PathBuf::from(trimmed_custom),
            is_custom: true,
        });
    }

    out
}

fn get_registry_install_roots() -> &'static [PathBuf] {
    static CACHED: OnceLock<Vec<PathBuf>> = OnceLock::new();
    CACHED.get_or_init(|| {
        let mut found = Vec::new();
        let queries = [
            (true, r"Software\Eagle Dynamics\DCS World", "Path"),
            (true, r"Software\Eagle Dynamics\DCS World OpenBeta", "Path"),
            (false, r"SOFTWARE\Eagle Dynamics\DCS World", "Path"),
            (false, r"SOFTWARE\Eagle Dynamics\DCS World OpenBeta", "Path"),
            (
                false,
                r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\Steam App 223750",
                "InstallLocation",
            ),
        ];
        for (hkcu, key, val_name) in queries {
            if let Some(val) = query_reg_value(hkcu, key, val_name) {
                let p = PathBuf::from(val);
                if p.exists() {
                    found.push(p);
                }
            }
        }

        let steam_path = query_reg_value(true, r"Software\Valve\Steam", "SteamPath")
            .or_else(|| query_reg_value(false, r"SOFTWARE\WOW6432Node\Valve\Steam", "InstallPath"));
        if let Some(sp) = steam_path {
            let steam_base = PathBuf::from(&sp);
            let steam_default = steam_base.join("steamapps").join("common").join("DCSWorld");
            if steam_default.exists() {
                found.push(steam_default);
            }
            let lib_vdf = steam_base.join("steamapps").join("libraryfolders.vdf");
            if let Ok(text) = fs::read_to_string(&lib_vdf) {
                let re = Regex::new(r#""path"\s+"([^"]+)""#).unwrap();
                for cap in re.captures_iter(&text) {
                    let lib_dir = cap[1].replace("\\\\", "\\");
                    let dcs_steam = PathBuf::from(lib_dir)
                        .join("steamapps")
                        .join("common")
                        .join("DCSWorld");
                    if dcs_steam.exists() {
                        found.push(dcs_steam);
                    }
                }
            }
        }
        found
    })
}

fn get_log_install_roots(saved_games_dirs: &[PathBuf]) -> Vec<PathBuf> {
    let mut roots = Vec::new();
    let re = Regex::new(r#"(?i)Command line:\s*"([^"]+\\bin(?:-mt)?\\DCS\.exe)""#).unwrap();
    for sg in saved_games_dirs {
        let log_path = sg.join("Logs").join("dcs.log");
        let Ok(mut file) = File::open(&log_path) else {
            continue;
        };
        let mut buf = vec![0u8; 4096];
        let Ok(n) = file.read(&mut buf) else {
            continue;
        };
        let head = String::from_utf8_lossy(&buf[..n]);
        if let Some(cap) = re.captures(&head) {
            let exe_path = Path::new(&cap[1]);
            if let Some(root) = exe_path.parent().and_then(|p| p.parent()) {
                if root.exists() {
                    roots.push(root.to_path_buf());
                }
            }
        }
    }
    roots
}

pub fn discover_dcs_root_candidates(
    user_home_dir: Option<&Path>,
    custom_dcs_path: &str,
) -> Vec<PathBuf> {
    let saved_games: Vec<PathBuf> = discover_saved_games_candidates(user_home_dir, custom_dcs_path)
        .into_iter()
        .map(|c| c.dir)
        .filter(|d| d.exists())
        .collect();

    let mut candidates: Vec<PathBuf> = Vec::new();
    candidates.extend(get_registry_install_roots().iter().cloned());
    candidates.extend(get_log_install_roots(&saved_games));
    candidates.push(PathBuf::from(r"C:\Program Files\Eagle Dynamics\DCS World"));
    candidates.push(PathBuf::from(
        r"C:\Program Files\Eagle Dynamics\DCS World OpenBeta",
    ));
    candidates.push(PathBuf::from(
        r"C:\Program Files (x86)\Steam\steamapps\common\DCSWorld",
    ));

    for drive in ['C', 'D', 'E', 'F', 'G', 'H'] {
        candidates.push(PathBuf::from(format!(r"{drive}:\DCS World")));
        candidates.push(PathBuf::from(format!(r"{drive}:\DCS World OpenBeta")));
        candidates.push(PathBuf::from(format!(r"{drive}:\DCSWorld")));
        candidates.push(PathBuf::from(format!(r"{drive}:\Eagle Dynamics\DCS World")));
        candidates.push(PathBuf::from(format!(r"{drive}:\Games\DCS World")));
        candidates.push(PathBuf::from(format!(
            r"{drive}:\SteamLibrary\steamapps\common\DCSWorld"
        )));
    }

    let mut seen = HashSet::new();
    let mut existing = Vec::new();
    for raw in candidates {
        let key = normalize_path_key(&raw);
        if seen.insert(key) && raw.exists() {
            existing.push(raw);
        }
    }
    existing
}
