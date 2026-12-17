use dcs_cam_core::defaults::create_default_update_status;
use dcs_cam_core::time_util::now_iso_utc;
use dcs_cam_core::types::{AppUpdateStatus, UpdatePhase};
use serde_json::Value;
use std::ffi::OsStr;
use std::fs::File;
use std::io::Write;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::thread;

use windows_sys::Win32::System::Threading::CREATE_NO_WINDOW;

use windows_sys::Win32::Networking::WinHttp::{
    WinHttpCloseHandle, WinHttpConnect, WinHttpOpen, WinHttpOpenRequest, WinHttpQueryDataAvailable,
    WinHttpQueryHeaders, WinHttpReadData, WinHttpReceiveResponse, WinHttpSendRequest,
    WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, WINHTTP_FLAG_SECURE, WINHTTP_QUERY_CONTENT_LENGTH,
    WINHTTP_QUERY_FLAG_NUMBER, WINHTTP_QUERY_STATUS_CODE,
};
use windows_sys::Win32::UI::Shell::ShellExecuteW;
use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

pub const GITHUB_RELEASES_URL: &str =
    "https://github.com/Feeleeps/DCS-Better-Camera/releases/latest";
const GITHUB_API_LATEST: &str =
    "https://api.github.com/repos/Feeleeps/DCS-Better-Camera/releases/latest";

pub trait UpdateObserver: Send + Sync + 'static {
    fn on_update_status(&self, status: AppUpdateStatus);
}

fn to_wide(s: &str) -> Vec<u16> {
    OsStr::new(s).encode_wide().chain(Some(0)).collect()
}

pub fn open_external_url(url: &str) {
    let verb = to_wide("open");
    let url_w = to_wide(url);
    unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            verb.as_ptr(),
            url_w.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        );
    }
}

fn detect_is_portable() -> bool {
    if let Ok(exe) = std::env::current_exe() {
        let lower = exe.to_string_lossy().to_ascii_lowercase();
        if lower.contains(r"\appdata\local\dcs better camera\")
            || lower.contains(r"\appdata\local\programs\")
            || lower.contains(r"\program files\")
            || lower.contains(r"\program files (x86)\")
        {
            return false;
        }
        if let Some(dir) = exe.parent() {
            if dir.join("uninstall.exe").exists() {
                return false;
            }
        }
    }
    true
}

fn parse_semver(v: &str) -> Option<(u64, u64, u64)> {
    let clean = v.trim().trim_start_matches(['v', 'V']);
    let core = clean.split('-').next()?;
    let mut parts = core.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    let patch = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    Some((major, minor, patch))
}

fn is_newer_version(latest: &str, current: &str) -> bool {
    match (parse_semver(latest), parse_semver(current)) {
        (Some(l), Some(c)) => l > c,
        _ => false,
    }
}

struct ParsedUrl {
    host: String,
    port: u16,
    path: String,
    https: bool,
}

fn split_url(url: &str) -> Option<ParsedUrl> {
    let (https, rest) = if let Some(r) = url.strip_prefix("https://") {
        (true, r)
    } else if let Some(r) = url.strip_prefix("http://") {
        (false, r)
    } else {
        return None;
    };
    let (host_port, path) = match rest.find('/') {
        Some(idx) => (&rest[..idx], &rest[idx..]),
        None => (rest, "/"),
    };
    let (host, port) = match host_port.split_once(':') {
        Some((h, p)) => (h.to_string(), p.parse::<u16>().ok()?),
        None => (host_port.to_string(), if https { 443 } else { 80 }),
    };
    Some(ParsedUrl {
        host,
        port,
        path: path.to_string(),
        https,
    })
}

fn winhttp_get_bytes<F>(url: &str, mut on_progress: F) -> Result<Vec<u8>, String>
where
    F: FnMut(u64, u64),
{
    let parsed = split_url(url).ok_or_else(|| "Invalid URL".to_string())?;
    let ua = to_wide("DCS-Better-Camera-Updater");
    let host_w = to_wide(&parsed.host);
    let path_w = to_wide(&parsed.path);
    let method_w = to_wide("GET");

    unsafe {
        let session = WinHttpOpen(
            ua.as_ptr(),
            WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
            std::ptr::null(),
            std::ptr::null(),
            0,
        );
        if session.is_null() {
            return Err("Unable to initialize WinHTTP session.".to_string());
        }

        let conn = WinHttpConnect(session, host_w.as_ptr(), parsed.port, 0);
        if conn.is_null() {
            WinHttpCloseHandle(session);
            return Err("Unable to reach GitHub. Check your internet connection.".to_string());
        }

        let flags = if parsed.https { WINHTTP_FLAG_SECURE } else { 0 };
        let req = WinHttpOpenRequest(
            conn,
            method_w.as_ptr(),
            path_w.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null_mut(),
            flags,
        );
        if req.is_null() {
            WinHttpCloseHandle(conn);
            WinHttpCloseHandle(session);
            return Err("Failed to open HTTP request.".to_string());
        }

        let headers = to_wide("Accept: application/vnd.github+json\r\n");
        let (hdr_ptr, hdr_len) = if parsed.host.eq_ignore_ascii_case("api.github.com") {
            (headers.as_ptr(), headers.len().saturating_sub(1) as u32)
        } else {
            (std::ptr::null(), 0u32)
        };
        let sent = WinHttpSendRequest(
            req,
            hdr_ptr,
            hdr_len,
            std::ptr::null(),
            0,
            0,
            0,
        );
        if sent == 0 || WinHttpReceiveResponse(req, std::ptr::null_mut()) == 0 {
            WinHttpCloseHandle(req);
            WinHttpCloseHandle(conn);
            WinHttpCloseHandle(session);
            return Err("Unable to reach GitHub. Check your internet connection.".to_string());
        }

        let mut status_code = 0u32;
        let mut status_len = std::mem::size_of::<u32>() as u32;
        WinHttpQueryHeaders(
            req,
            WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            std::ptr::null(),
            &mut status_code as *mut u32 as *mut _,
            &mut status_len,
            std::ptr::null_mut(),
        );
        if status_code >= 400 {
            WinHttpCloseHandle(req);
            WinHttpCloseHandle(conn);
            WinHttpCloseHandle(session);
            return Err(format!("GitHub returned HTTP {status_code}."));
        }

        let mut content_len = 0u32;
        let mut cl_len = std::mem::size_of::<u32>() as u32;
        let has_cl = WinHttpQueryHeaders(
            req,
            WINHTTP_QUERY_CONTENT_LENGTH | WINHTTP_QUERY_FLAG_NUMBER,
            std::ptr::null(),
            &mut content_len as *mut u32 as *mut _,
            &mut cl_len,
            std::ptr::null_mut(),
        ) != 0;
        let total = if has_cl { content_len as u64 } else { 0 };

        let mut out = Vec::new();
        loop {
            let mut avail = 0u32;
            if WinHttpQueryDataAvailable(req, &mut avail) == 0 {
                break;
            }
            if avail == 0 {
                break;
            }
            let mut chunk = vec![0u8; avail as usize];
            let mut read = 0u32;
            if WinHttpReadData(req, chunk.as_mut_ptr() as *mut _, avail, &mut read) == 0 {
                WinHttpCloseHandle(req);
                WinHttpCloseHandle(conn);
                WinHttpCloseHandle(session);
                return Err("Network error while downloading update.".to_string());
            }
            if read == 0 {
                break;
            }
            out.extend_from_slice(&chunk[..read as usize]);
            on_progress(out.len() as u64, total);
        }

        WinHttpCloseHandle(req);
        WinHttpCloseHandle(conn);
        WinHttpCloseHandle(session);
        Ok(out)
    }
}

struct UpdaterInner {
    status: AppUpdateStatus,
    installer_url: Option<String>,
    downloaded_installer_path: Option<PathBuf>,
    check_in_flight: bool,
}

pub struct AppUpdaterService {
    inner: Arc<Mutex<UpdaterInner>>,
}

impl AppUpdaterService {
    pub fn new(current_version: &str) -> Self {
        let mut status = create_default_update_status(current_version);
        status.is_portable = detect_is_portable();
        status.release_url = GITHUB_RELEASES_URL.to_string();
        Self {
            inner: Arc::new(Mutex::new(UpdaterInner {
                status,
                installer_url: None,
                downloaded_installer_path: None,
                check_in_flight: false,
            })),
        }
    }

    pub fn get_status(&self) -> AppUpdateStatus {
        self.inner.lock().unwrap().status.clone()
    }

    pub fn check_for_updates<O: UpdateObserver>(&self, manual: bool, observer: Arc<O>) -> AppUpdateStatus {
        {
            let mut guard = self.inner.lock().unwrap();
            if guard.check_in_flight || guard.status.phase == UpdatePhase::Downloading {
                return guard.status.clone();
            }
            guard.check_in_flight = true;
            guard.status.phase = UpdatePhase::Checking;
            guard.status.error = None;
            guard.status.download_percent = None;
            observer.on_update_status(guard.status.clone());
        }

        let current_version = self.inner.lock().unwrap().status.current_version.clone();
        let inner = Arc::clone(&self.inner);
        thread::spawn(move || {
            let result = fetch_latest_release(&current_version);
            let mut guard = inner.lock().unwrap();
            guard.check_in_flight = false;
            match result {
                Ok(Some((latest_ver, notes, dl_url))) => {
                    guard.installer_url = dl_url;
                    guard.status.phase = UpdatePhase::Available;
                    guard.status.latest_version = Some(latest_ver);
                    guard.status.release_notes = notes;
                    guard.status.download_percent = None;
                    guard.status.last_checked_at = Some(now_iso_utc());
                    guard.status.error = None;
                }
                Ok(None) => {
                    guard.status.phase = if manual {
                        UpdatePhase::UpToDate
                    } else {
                        UpdatePhase::Idle
                    };
                    guard.status.latest_version = Some(guard.status.current_version.clone());
                    guard.status.release_notes = None;
                    guard.status.download_percent = None;
                    guard.status.last_checked_at = Some(now_iso_utc());
                    guard.status.error = None;
                }
                Err(err) => {
                    if !manual {
                        guard.status.phase = UpdatePhase::Idle;
                        guard.status.error = None;
                        guard.status.download_percent = None;
                    } else {
                        guard.status.phase = UpdatePhase::Error;
                        guard.status.download_percent = None;
                        guard.status.error = Some(err);
                    }
                }
            }
            observer.on_update_status(guard.status.clone());
        });

        self.get_status()
    }

    pub fn download_update<O: UpdateObserver>(&self, observer: Arc<O>) {
        let (is_portable, release_url, dl_url, latest_ver) = {
            let mut guard = self.inner.lock().unwrap();
            if guard.status.is_portable {
                open_external_url(&guard.status.release_url);
                return;
            }
            if guard.status.phase != UpdatePhase::Available && guard.status.phase != UpdatePhase::Error
            {
                return;
            }
            let Some(url) = guard.installer_url.clone() else {
                open_external_url(&guard.status.release_url);
                return;
            };
            guard.status.phase = UpdatePhase::Downloading;
            guard.status.download_percent = Some(0);
            guard.status.error = None;
            observer.on_update_status(guard.status.clone());
            (
                guard.status.is_portable,
                guard.status.release_url.clone(),
                url,
                guard.status.latest_version.clone().unwrap_or_else(|| "latest".to_string()),
            )
        };
        if is_portable {
            open_external_url(&release_url);
            return;
        }

        let inner = Arc::clone(&self.inner);
        thread::spawn(move || {
            let mut last_pct = 0u8;
            let bytes_res = winhttp_get_bytes(&dl_url, |received, total| {
                if total > 0 {
                    let pct = ((received * 100) / total).min(100) as u8;
                    if pct != last_pct {
                        last_pct = pct;
                        let mut g = inner.lock().unwrap();
                        g.status.phase = UpdatePhase::Downloading;
                        g.status.download_percent = Some(pct);
                        observer.on_update_status(g.status.clone());
                    }
                }
            });

            match bytes_res {
                Ok(bytes) => {
                    let dest = std::env::temp_dir()
                        .join(format!("DCS-Better-Camera-Setup-{latest_ver}.exe"));
                    let write_ok = File::create(&dest).and_then(|mut f| f.write_all(&bytes));
                    let mut g = inner.lock().unwrap();
                    match write_ok {
                        Ok(()) => {
                            g.downloaded_installer_path = Some(dest);
                            g.status.phase = UpdatePhase::Downloaded;
                            g.status.download_percent = Some(100);
                            g.status.error = None;
                        }
                        Err(e) => {
                            g.status.phase = UpdatePhase::Error;
                            g.status.download_percent = None;
                            g.status.error = Some(e.to_string());
                        }
                    }
                    observer.on_update_status(g.status.clone());
                }
                Err(err) => {
                    let mut g = inner.lock().unwrap();
                    g.status.phase = UpdatePhase::Error;
                    g.status.download_percent = None;
                    g.status.error = Some(err);
                    observer.on_update_status(g.status.clone());
                }
            }
        });
    }

    pub fn quit_and_install(&self) -> bool {
        let guard = self.inner.lock().unwrap();
        if guard.status.phase != UpdatePhase::Downloaded {
            return false;
        }
        let Some(ref path) = guard.downloaded_installer_path else {
            return false;
        };
        let cmdline = format!("timeout /T 1 /NOBREAK > NUL & \"{}\" /S /R", path.display());
        Command::new("cmd.exe")
            .raw_arg(format!("/C \"{cmdline}\""))
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .is_ok()
    }

    pub fn open_release_page(&self) {
        let url = self.inner.lock().unwrap().status.release_url.clone();
        open_external_url(&url);
    }
}

fn fetch_latest_release(
    current_version: &str,
) -> Result<Option<(String, Option<String>, Option<String>)>, String> {
    let raw = winhttp_get_bytes(GITHUB_API_LATEST, |_, _| {})?;
    let json: Value = serde_json::from_slice(&raw)
        .map_err(|_| "Invalid release response from GitHub.".to_string())?;
    let tag = json
        .get("tag_name")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim_start_matches(['v', 'V'])
        .to_string();
    if tag.is_empty() || !is_newer_version(&tag, current_version) {
        return Ok(None);
    }

    let notes = json
        .get("body")
        .and_then(|v| v.as_str())
        .map(|s| s.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(320).collect::<String>());

    let installer_url = extract_installer_url(&json);

    Ok(Some((tag, notes, installer_url)))
}

fn extract_installer_url(json: &Value) -> Option<String> {
    json.get("assets")
        .and_then(|v| v.as_array())
        .and_then(|arr| {
            arr.iter().find_map(|asset| {
                let name = asset.get("name")?.as_str()?;
                let lower = name.to_ascii_lowercase();
                if lower.contains("setup") && lower.ends_with(".exe") {
                    asset
                        .get("browser_download_url")?
                        .as_str()
                        .map(str::to_string)
                } else {
                    None
                }
            })
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn semver_comparison_and_asset_matching() {
        assert!(is_newer_version("1.0.1", "1.0.0"));
        assert!(is_newer_version("v1.1.0", "1.0.0"));
        assert!(!is_newer_version("v1.0.0", "1.0.0"));
        assert!(!is_newer_version("0.9.9", "1.0.0"));

        let sample = serde_json::json!({
            "assets": [
                {
                    "name": "DCS-Better-Camera-1.0.1-portable.exe",
                    "browser_download_url": "https://example.com/portable.exe"
                },
                {
                    "name": "DCS-Better-Camera-1.0.1-setup.exe",
                    "browser_download_url": "https://example.com/setup.exe"
                }
            ]
        });
        assert_eq!(
            extract_installer_url(&sample).as_deref(),
            Some("https://example.com/setup.exe")
        );
    }
}
