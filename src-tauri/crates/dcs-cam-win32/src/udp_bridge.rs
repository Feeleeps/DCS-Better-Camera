use dcs_cam_core::defaults::create_initial_telemetry;
use dcs_cam_core::time_util::now_epoch_ms;
use dcs_cam_core::types::{
    AircraftWorldState, CameraMode, CameraPose, DcsNativeView, DcsTelemetry, ExternalAttachMode,
};
use serde::Serialize;
use serde_json::Value;
use std::net::{SocketAddr, UdpSocket};
use std::sync::atomic::{AtomicBool, AtomicU16, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::Duration;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AxisRates {
    pub vx: f64,
    pub vy: f64,
    pub vz: f64,
    pub dyaw: f64,
    pub dpitch: f64,
    pub droll: f64,
    pub dzoom: f64,
    pub inertia: f64,
}

pub trait UdpObserver: Send + Sync + 'static {
    fn on_telemetry(&self, telemetry: DcsTelemetry);
    fn on_captured_pose(&self, pose: CameraPose);
}

struct UdpInner {
    telemetry: Mutex<DcsTelemetry>,
    tx_port: AtomicU16,
    rx_port: AtomicU16,
    rebind_requested: AtomicBool,
    running: AtomicBool,
    tx_socket: Mutex<Option<UdpSocket>>,
}

pub struct UdpBridge {
    inner: Arc<UdpInner>,
    rx_thread: Option<JoinHandle<()>>,
    hb_thread: Option<JoinHandle<()>>,
}

impl UdpBridge {
    pub fn start<O: UdpObserver>(tx_port: u16, rx_port: u16, observer: Arc<O>) -> Self {
        let tx_socket = UdpSocket::bind("127.0.0.1:0").ok();
        let inner = Arc::new(UdpInner {
            telemetry: Mutex::new(create_initial_telemetry()),
            tx_port: AtomicU16::new(tx_port),
            rx_port: AtomicU16::new(rx_port),
            rebind_requested: AtomicBool::new(false),
            running: AtomicBool::new(true),
            tx_socket: Mutex::new(tx_socket),
        });

        let rx_inner = Arc::clone(&inner);
        let rx_obs = Arc::clone(&observer);
        let rx_thread = thread::Builder::new()
            .name("dcs-udp-rx".to_string())
            .spawn(move || run_rx_loop(rx_inner, rx_obs))
            .ok();

        let hb_inner = Arc::clone(&inner);
        let hb_obs = observer;
        let hb_thread = thread::Builder::new()
            .name("dcs-udp-hb".to_string())
            .spawn(move || run_heartbeat_loop(hb_inner, hb_obs))
            .ok();

        Self {
            inner,
            rx_thread,
            hb_thread,
        }
    }

    pub fn update_ports(&self, tx_port: u16, rx_port: u16) {
        self.inner.tx_port.store(tx_port, Ordering::Relaxed);
        let prev_rx = self.inner.rx_port.swap(rx_port, Ordering::Relaxed);
        if prev_rx != rx_port {
            self.inner.rebind_requested.store(true, Ordering::Relaxed);
        }
    }

    pub fn get_telemetry(&self) -> DcsTelemetry {
        self.inner.telemetry.lock().unwrap().clone()
    }

    pub fn send_command(&self, payload: &Value) {
        let Ok(bytes) = serde_json::to_vec(payload) else {
            return;
        };
        let port = self.inner.tx_port.load(Ordering::Relaxed);
        let addr = SocketAddr::from(([127, 0, 0, 1], port));
        if let Ok(guard) = self.inner.tx_socket.lock() {
            if let Some(sock) = guard.as_ref() {
                let _ = sock.send_to(&bytes, addr);
            }
        }
    }

    pub fn stop(&mut self) {
        self.inner.running.store(false, Ordering::Relaxed);
        if let Some(h) = self.rx_thread.take() {
            let _ = h.join();
        }
        if let Some(h) = self.hb_thread.take() {
            let _ = h.join();
        }
    }
}

impl Drop for UdpBridge {
    fn drop(&mut self) {
        self.stop();
    }
}

fn bind_rx(port: u16) -> Option<UdpSocket> {
    let sock = UdpSocket::bind(SocketAddr::from(([127, 0, 0, 1], port))).ok()?;
    let _ = sock.set_read_timeout(Some(Duration::from_millis(200)));
    Some(sock)
}

fn run_rx_loop<O: UdpObserver>(inner: Arc<UdpInner>, observer: Arc<O>) {
    let mut sock = bind_rx(inner.rx_port.load(Ordering::Relaxed));
    let mut buf = [0u8; 65_535];

    while inner.running.load(Ordering::Relaxed) {
        if inner.rebind_requested.swap(false, Ordering::Relaxed) || sock.is_none() {
            sock = bind_rx(inner.rx_port.load(Ordering::Relaxed));
            if sock.is_none() {
                thread::sleep(Duration::from_millis(300));
                continue;
            }
        }

        let Some(ref s) = sock else {
            continue;
        };
        match s.recv_from(&mut buf) {
            Ok((len, _)) => {
                if let Ok(msg) = serde_json::from_slice::<Value>(&buf[..len]) {
                    handle_udp_packet(&inner, &*observer, &msg);
                }
            }
            Err(_) => {
                // Timeout or transient error; continue loop
            }
        }
    }
}

fn run_heartbeat_loop<O: UdpObserver>(inner: Arc<UdpInner>, observer: Arc<O>) {
    while inner.running.load(Ordering::Relaxed) {
        thread::sleep(Duration::from_millis(500));
        if !inner.running.load(Ordering::Relaxed) {
            break;
        }
        let mut emit_opt: Option<DcsTelemetry> = None;
        {
            let mut t = inner.telemetry.lock().unwrap();
            if t.connected
                && t.source == "dcs"
                && now_epoch_ms().saturating_sub(t.last_packet_at) > 1500
            {
                t.connected = false;
                t.source = "none".to_string();
                emit_opt = Some(t.clone());
            }
        }
        if let Some(t) = emit_opt {
            observer.on_telemetry(t);
        }
    }
}

fn handle_udp_packet<O: UdpObserver>(inner: &UdpInner, observer: &O, msg: &Value) {
    let Some(msg_type) = msg.get("type").and_then(|v| v.as_str()) else {
        return;
    };
    match msg_type {
        "telemetry" => {
            let now = now_epoch_ms();
            let snapshot = {
                let mut t = inner.telemetry.lock().unwrap();
                t.connected = true;
                t.source = "dcs".to_string();
                t.dcs_time = msg
                    .get("dcsTime")
                    .and_then(|v| v.as_f64())
                    .unwrap_or(0.0);
                t.paused = msg.get("paused").and_then(|v| v.as_bool()).unwrap_or(false);
                t.aircraft_name = msg
                    .get("aircraftName")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty())
                    .unwrap_or("Unknown")
                    .to_string();
                t.active_mode = msg
                    .get("activeMode")
                    .and_then(|v| serde_json::from_value::<CameraMode>(v.clone()).ok())
                    .unwrap_or(CameraMode::Internal);
                t.attach_mode = msg
                    .get("attachMode")
                    .and_then(|v| serde_json::from_value::<ExternalAttachMode>(v.clone()).ok())
                    .unwrap_or(ExternalAttachMode::Rigid);
                t.override_active = msg
                    .get("overrideActive")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                t.headtracker_handoff = msg
                    .get("headtrackerHandoff")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                t.commands_loaded = msg
                    .get("commandsLoaded")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                t.active_preset_id = msg
                    .get("activePresetId")
                    .and_then(|v| v.as_str())
                    .map(str::to_string);
                t.native_view = msg
                    .get("nativeView")
                    .and_then(|v| serde_json::from_value::<DcsNativeView>(v.clone()).ok());
                if let Some(lp) = msg
                    .get("livePose")
                    .and_then(|v| serde_json::from_value::<CameraPose>(v.clone()).ok())
                {
                    t.live_pose = lp;
                }
                if let Some(aw) = msg
                    .get("aircraftWorld")
                    .and_then(|v| serde_json::from_value::<AircraftWorldState>(v.clone()).ok())
                {
                    t.aircraft_world = aw;
                }
                t.packets_received = t.packets_received.saturating_add(1);
                t.last_packet_at = now;
                t.clone()
            };
            observer.on_telemetry(snapshot);
        }
        "session_stopped" => {
            let emit_opt = {
                let mut t = inner.telemetry.lock().unwrap();
                if t.connected && t.source == "dcs" {
                    t.connected = false;
                    t.source = "none".to_string();
                    Some(t.clone())
                } else {
                    None
                }
            };
            if let Some(t) = emit_opt {
                observer.on_telemetry(t);
            }
        }
        "captured_pose" => {
            if let Some(pose) = msg
                .get("pose")
                .and_then(|v| serde_json::from_value::<CameraPose>(v.clone()).ok())
            {
                observer.on_captured_pose(pose);
            }
        }
        _ => {}
    }
}
