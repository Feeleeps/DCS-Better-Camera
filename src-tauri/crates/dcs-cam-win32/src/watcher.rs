use dcs_cam_core::types::DcsWatcherStatus;
use std::ffi::OsStr;
use std::fs;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::thread;
use std::time::Duration;

use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS, HANDLE};
use windows_sys::Win32::System::Registry::{
    RegCloseKey, RegDeleteValueW, RegGetValueW, RegOpenKeyExW, RegSetValueExW, HKEY_CURRENT_USER,
    KEY_SET_VALUE, REG_SZ, RRF_RT_REG_SZ,
};
use windows_sys::Win32::System::Threading::{
    OpenProcess, TerminateProcess, CREATE_NO_WINDOW, DETACHED_PROCESS,
    PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE,
};

#[link(name = "kernel32")]
extern "system" {
    fn CreateMutexW(
        lp_mutex_attributes: *const std::ffi::c_void,
        b_initial_owner: i32,
        lp_name: *const u16,
    ) -> HANDLE;
}

use crate::win32_hook_thread::check_dcs_process_running;

const RUN_REG_SUBKEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const RUN_REG_VALUE: &str = "DCSBetterCameraWatcher";
const WATCHER_MUTEX_NAME: &str = r"Local\DCSBetterCameraIdleWatcherMutex";

fn to_wide(s: &str) -> Vec<u16> {
    OsStr::new(s).encode_wide().chain(Some(0)).collect()
}

pub fn run_idle_watcher_loop() {
    let mutex_w = to_wide(WATCHER_MUTEX_NAME);
    let handle = unsafe { CreateMutexW(std::ptr::null(), 1, mutex_w.as_ptr()) };
    if handle.is_null() {
        return;
    }
    if unsafe { GetLastError() } == ERROR_ALREADY_EXISTS {
        unsafe { CloseHandle(handle) };
        return;
    }

    let Ok(exe_path) = std::env::current_exe() else {
        unsafe { CloseHandle(handle) };
        return;
    };

    if let Some(app_data) = std::env::var_os("APPDATA") {
        let watcher_dir = PathBuf::from(app_data)
            .join("dcs-better-camera")
            .join("watcher");
        let _ = fs::create_dir_all(&watcher_dir);
        let pid_path = watcher_dir.join("dcs-watcher.pid");
        let _ = fs::write(&pid_path, std::process::id().to_string());
    }

    let mut was_running = check_dcs_process_running();
    loop {
        thread::sleep(Duration::from_millis(3000));
        let is_running = check_dcs_process_running();
        if is_running && !was_running {
            let _ = Command::new(&exe_path)
                .arg("--launched-by-watcher")
                .creation_flags(DETACHED_PROCESS)
                .spawn();
        }
        was_running = is_running;
    }
}

pub struct DcsWatcherService {
    watcher_dir: PathBuf,
    pid_file_path: PathBuf,
    exe_path: PathBuf,
    last_error: Option<String>,
}

impl DcsWatcherService {
    pub fn new(user_data_dir: &Path, exe_path: PathBuf) -> Self {
        let watcher_dir = user_data_dir.join("watcher");
        let pid_file_path = watcher_dir.join("dcs-watcher.pid");
        Self {
            watcher_dir,
            pid_file_path,
            exe_path,
            last_error: None,
        }
    }

    fn read_pid(&self) -> Option<u32> {
        let raw = fs::read_to_string(&self.pid_file_path).ok()?;
        let pid = raw.trim().parse::<u32>().ok()?;
        if pid > 0 { Some(pid) } else { None }
    }

    fn is_watcher_alive(&self, pid: u32) -> bool {
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if h.is_null() {
                return false;
            }
            let mut exit_code = 0u32;
            let ok = windows_sys::Win32::System::Threading::GetExitCodeProcess(h, &mut exit_code);
            CloseHandle(h);
            ok != 0 && exit_code == 259 // STILL_ACTIVE
        }
    }

    pub fn stop_for_update(&self) {
        self.stop_running_watcher();
    }

    fn stop_running_watcher(&self) {
        if let Some(pid) = self.read_pid() {
            unsafe {
                let h = OpenProcess(PROCESS_TERMINATE, 0, pid);
                if !h.is_null() {
                    TerminateProcess(h, 0);
                    CloseHandle(h);
                }
            }
        }
        let _ = fs::remove_file(&self.pid_file_path);
    }

    fn is_startup_registered(&self) -> bool {
        let sub_w = to_wide(RUN_REG_SUBKEY);
        let val_w = to_wide(RUN_REG_VALUE);
        let mut buf = [0u16; 512];
        let mut cb = (buf.len() * 2) as u32;
        let rc = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                sub_w.as_ptr(),
                val_w.as_ptr(),
                RRF_RT_REG_SZ,
                std::ptr::null_mut(),
                buf.as_mut_ptr() as *mut _,
                &mut cb,
            )
        };
        rc == 0
    }

    fn register_startup_entry(&self) -> Result<(), String> {
        let cmd = format!("\"{}\" --watcher", self.exe_path.display());
        let sub_w = to_wide(RUN_REG_SUBKEY);
        let val_w = to_wide(RUN_REG_VALUE);
        let data_w = to_wide(&cmd);
        unsafe {
            let mut hkey = std::ptr::null_mut();
            let rc = RegOpenKeyExW(HKEY_CURRENT_USER, sub_w.as_ptr(), 0, KEY_SET_VALUE, &mut hkey);
            if rc != 0 {
                return Err(format!("Failed to open HKCU Run registry key (err {rc})"));
            }
            let set_rc = RegSetValueExW(
                hkey,
                val_w.as_ptr(),
                0,
                REG_SZ,
                data_w.as_ptr() as *const u8,
                (data_w.len() * 2) as u32,
            );
            RegCloseKey(hkey);
            if set_rc != 0 {
                return Err(format!("Failed to register startup entry (err {set_rc})"));
            }
        }
        Ok(())
    }

    fn unregister_startup_entry(&self) {
        let sub_w = to_wide(RUN_REG_SUBKEY);
        let val_w = to_wide(RUN_REG_VALUE);
        unsafe {
            let mut hkey = std::ptr::null_mut();
            if RegOpenKeyExW(HKEY_CURRENT_USER, sub_w.as_ptr(), 0, KEY_SET_VALUE, &mut hkey) == 0 {
                RegDeleteValueW(hkey, val_w.as_ptr());
                RegCloseKey(hkey);
            }
        }
    }

    fn spawn_watcher(&self) -> Result<(), String> {
        Command::new(&self.exe_path)
            .arg("--watcher")
            .creation_flags(CREATE_NO_WINDOW | DETACHED_PROCESS)
            .spawn()
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn sync(&mut self, enabled: bool) -> DcsWatcherStatus {
        self.last_error = None;
        if enabled {
            if let Err(e) = fs::create_dir_all(&self.watcher_dir) {
                self.last_error = Some(e.to_string());
                return self.get_status(enabled);
            }
            if let Err(e) = self.register_startup_entry() {
                self.last_error = Some(e);
                return self.get_status(enabled);
            }
            let already_alive = self.read_pid().is_some_and(|p| self.is_watcher_alive(p));
            if !already_alive {
                if let Err(e) = self.spawn_watcher() {
                    self.last_error = Some(e);
                } else {
                    thread::sleep(Duration::from_millis(250));
                }
            }
        } else {
            self.unregister_startup_entry();
            self.stop_running_watcher();
        }
        self.get_status(enabled)
    }

    pub fn get_status(&self, enabled: bool) -> DcsWatcherStatus {
        let pid = self.read_pid();
        let running = pid.is_some_and(|p| self.is_watcher_alive(p));
        let startup_registered = self.is_startup_registered();
        DcsWatcherStatus {
            supported: true,
            enabled,
            running,
            startup_registered,
            pid: if running { pid } else { None },
            script_path: Some(format!("{} --watcher", self.exe_path.display())),
            error: self.last_error.clone(),
        }
    }
}
