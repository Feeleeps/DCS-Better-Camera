use dcs_cam_core::time_util::now_iso_utc;
use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::thread;
use std::time::Duration;

const MAX_LOG_BYTES: u64 = 512 * 1024; // 512 KB active + 512 KB .prev = 1 MB max total

struct LogState {
    dir: PathBuf,
    active_path: PathBuf,
    prev_path: PathBuf,
    file: Option<File>,
    size: u64,
}

impl LogState {
    fn open(dir: &Path) -> Self {
        let _ = fs::create_dir_all(dir);
        let active_path = dir.join("app.log");
        let prev_path = dir.join("app.prev.log");
        let size = fs::metadata(&active_path).map(|m| m.len()).unwrap_or(0);
        let file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&active_path)
            .ok();
        Self {
            dir: dir.to_path_buf(),
            active_path,
            prev_path,
            file,
            size,
        }
    }

    fn rotate_if_needed(&mut self, incoming_len: u64) {
        if self.size.saturating_add(incoming_len) <= MAX_LOG_BYTES {
            return;
        }
        self.file = None;
        let _ = fs::remove_file(&self.prev_path);
        let _ = fs::rename(&self.active_path, &self.prev_path);
        self.file = OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(&self.active_path)
            .ok();
        self.size = 0;
    }

    fn write_line(&mut self, level: &str, scope: &str, msg: &str) {
        let ts = now_iso_utc();
        let pid = std::process::id();
        let clean = msg.replace('\r', " ").replace('\n', " | ");
        let line = format!("{ts} [{level}] [pid:{pid}] [{scope}] {clean}\n");
        let bytes = line.as_bytes();
        self.rotate_if_needed(bytes.len() as u64);
        if self.file.is_none() {
            self.file = OpenOptions::new()
                .create(true)
                .append(true)
                .open(&self.active_path)
                .ok();
        }
        if let Some(f) = self.file.as_mut() {
            if f.write_all(bytes).is_ok() {
                self.size = self.size.saturating_add(bytes.len() as u64);
                let _ = f.flush();
            }
        }
    }
}

static LOGGER: OnceLock<Mutex<LogState>> = OnceLock::new();
static LAST_MAIN_OP: OnceLock<Mutex<&'static str>> = OnceLock::new();
static LAST_BG_OP: OnceLock<Mutex<&'static str>> = OnceLock::new();
static MAIN_HEARTBEAT_SEQ: AtomicU64 = AtomicU64::new(0);
static MAIN_HEARTBEAT_ACK: AtomicU64 = AtomicU64::new(0);
static WATCHDOG_STARTED: AtomicBool = AtomicBool::new(false);

pub fn set_main_op(op: &'static str) {
    if let Ok(mut g) = LAST_MAIN_OP.get_or_init(|| Mutex::new("init")).lock() {
        *g = op;
    }
}

pub fn set_bg_op(op: &'static str) {
    if let Ok(mut g) = LAST_BG_OP.get_or_init(|| Mutex::new("init")).lock() {
        *g = op;
    }
}

fn get_op(slot: &OnceLock<Mutex<&'static str>>) -> &'static str {
    slot.get()
        .and_then(|m| m.lock().ok().map(|g| *g))
        .unwrap_or("none")
}

pub fn start_main_thread_watchdog(app: tauri::AppHandle) {
    if WATCHDOG_STARTED.swap(true, Ordering::SeqCst) {
        return;
    }
    let _ = thread::Builder::new()
        .name("dcs-watchdog".to_string())
        .spawn(move || {
            let mut reported_stall_seq: u64 = 0;
            loop {
                let seq = MAIN_HEARTBEAT_SEQ.fetch_add(1, Ordering::SeqCst) + 1;
                let _ = app.run_on_main_thread(move || {
                    MAIN_HEARTBEAT_ACK.store(seq, Ordering::SeqCst);
                });
                thread::sleep(Duration::from_millis(2500));
                let ack = MAIN_HEARTBEAT_ACK.load(Ordering::SeqCst);
                if ack < seq && reported_stall_seq != seq {
                    reported_stall_seq = seq;
                    warn(
                        "watchdog",
                        &format!(
                            "Main thread unresponsive >2.5s (seq={seq}, ack={ack}, last_main_op={}, last_bg_op={})",
                            get_op(&LAST_MAIN_OP),
                            get_op(&LAST_BG_OP)
                        ),
                    );
                }
            }
        });
}

pub fn init(data_dir: &Path, version: &str, args: &[String]) {
    let dir = data_dir.join("logs");
    let state = LOGGER.get_or_init(|| Mutex::new(LogState::open(&dir)));
    if let Ok(mut guard) = state.lock() {
        guard.write_line(
            "INFO",
            "startup",
            &format!("DCS Better Camera v{version} started (args: {:?})", args),
        );
    }

    let prev_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let thread_name = std::thread::current()
            .name()
            .unwrap_or("unnamed")
            .to_string();
        let location = info
            .location()
            .map(|l| format!("{}:{}:{}", l.file(), l.line(), l.column()))
            .unwrap_or_else(|| "unknown".to_string());
        let payload = if let Some(s) = info.payload().downcast_ref::<&str>() {
            (*s).to_string()
        } else if let Some(s) = info.payload().downcast_ref::<String>() {
            s.clone()
        } else {
            "non-string panic payload".to_string()
        };
        let bt = std::backtrace::Backtrace::force_capture();
        log_line(
            "PANIC",
            &thread_name,
            &format!("{payload} at {location} :: {bt}"),
        );
        prev_hook(info);
    }));
}

pub fn log_line(level: &str, scope: &str, msg: &str) {
    if let Some(state) = LOGGER.get() {
        if let Ok(mut guard) = state.lock() {
            guard.write_line(level, scope, msg);
        }
    }
}

pub fn info(scope: &str, msg: &str) {
    log_line("INFO", scope, msg);
}

pub fn warn(scope: &str, msg: &str) {
    log_line("WARN", scope, msg);
}

pub fn error(scope: &str, msg: &str) {
    log_line("ERROR", scope, msg);
}

pub fn log_dir() -> Option<PathBuf> {
    LOGGER.get().and_then(|s| s.lock().ok().map(|g| g.dir.clone()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use dcs_cam_core::time_util::now_epoch_ms;

    #[test]
    fn rotates_log_when_exceeding_max_size() {
        let dir = std::env::temp_dir().join(format!("dcs-cam-log-test-{}", now_epoch_ms()));
        let mut st = LogState::open(&dir);
        let chunk = "x".repeat(64 * 1024);
        for _ in 0..10 {
            st.write_line("INFO", "test", &chunk);
        }
        assert!(st.prev_path.exists());
        assert!(st.active_path.exists());
        let active_len = fs::metadata(&st.active_path).unwrap().len();
        let prev_len = fs::metadata(&st.prev_path).unwrap().len();
        assert!(active_len <= MAX_LOG_BYTES);
        assert!(prev_len <= MAX_LOG_BYTES);
        let _ = fs::remove_dir_all(&dir);
    }
}
