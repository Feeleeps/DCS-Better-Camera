use dcs_cam_core::time_util::now_epoch_ms;
use dcs_cam_core::types::HeadtrackerSettings;
use serde::{Deserialize, Serialize};
use std::net::{SocketAddr, UdpSocket};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::Duration;

#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeadtrackerPose {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub yaw: f64,
    pub pitch: f64,
    pub roll: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeadtrackerStatus {
    pub enabled: bool,
    pub receiving: bool,
    pub port: u16,
    pub error: Option<String>,
}

/// Raw OpenTrack UDP over network packet: 6 little-endian f64 values (48 bytes):
/// [x_cm (+right), y_cm (+up), z_cm (+back), yaw_deg, pitch_deg, roll_deg].
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct OpenTrackRaw {
    pub x_cm: f64,
    pub y_cm: f64,
    pub z_cm: f64,
    pub yaw: f64,
    pub pitch: f64,
    pub roll: f64,
}

pub fn decode_opentrack_packet(buf: &[u8]) -> Option<OpenTrackRaw> {
    if buf.len() < 48 {
        return None;
    }
    let read_f64 = |idx: usize| -> f64 {
        let start = idx * 8;
        let bytes: [u8; 8] = buf[start..start + 8].try_into().unwrap();
        f64::from_le_bytes(bytes)
    };
    let raw = OpenTrackRaw {
        x_cm: read_f64(0),
        y_cm: read_f64(1),
        z_cm: read_f64(2),
        yaw: read_f64(3),
        pitch: read_f64(4),
        roll: read_f64(5),
    };
    if !raw.x_cm.is_finite()
        || !raw.y_cm.is_finite()
        || !raw.z_cm.is_finite()
        || !raw.yaw.is_finite()
        || !raw.pitch.is_finite()
        || !raw.roll.is_finite()
    {
        return None;
    }
    Some(raw)
}

pub fn map_opentrack_to_dcs_pose(
    raw: OpenTrackRaw,
    origin: OpenTrackRaw,
    cfg: &HeadtrackerSettings,
) -> HeadtrackerPose {
    let ps = cfg.position_scale.clamp(0.0, 4.0);
    let rs = cfg.rotation_scale.clamp(0.0, 4.0);

    // OpenTrack: +x = right (cm), +y = up (cm), +z = backward (cm)
    // DCS Better Camera: +x = forward (m), +y = up (m), +z = right (m)
    let mut x = -((raw.z_cm - origin.z_cm) * 0.01) * ps;
    let mut y = ((raw.y_cm - origin.y_cm) * 0.01) * ps;
    let mut z = ((raw.x_cm - origin.x_cm) * 0.01) * ps;

    let mut yaw = (raw.yaw - origin.yaw) * rs;
    let mut pitch = (raw.pitch - origin.pitch) * rs;
    let mut roll = (raw.roll - origin.roll) * rs;

    if cfg.invert_x {
        x = -x;
    }
    if cfg.invert_y {
        y = -y;
    }
    if cfg.invert_z {
        z = -z;
    }
    if cfg.invert_yaw {
        yaw = -yaw;
    }
    if cfg.invert_pitch {
        pitch = -pitch;
    }
    if cfg.invert_roll {
        roll = -roll;
    }

    HeadtrackerPose {
        x: x.clamp(-0.6, 0.6),
        y: y.clamp(-0.5, 0.5),
        z: z.clamp(-0.6, 0.6),
        yaw: yaw.clamp(-179.9, 179.9),
        pitch: pitch.clamp(-90.0, 90.0),
        roll: roll.clamp(-90.0, 90.0),
    }
}

pub trait HeadtrackerObserver: Send + Sync + 'static {
    fn on_headtracker_pose(&self, pose: HeadtrackerPose);
}

struct HtInner {
    settings: Mutex<HeadtrackerSettings>,
    last_raw: Mutex<Option<OpenTrackRaw>>,
    origin: Mutex<OpenTrackRaw>,
    last_packet_at: Mutex<u64>,
    last_emit_at: Mutex<u64>,
    error: Mutex<Option<String>>,
    rebind_requested: AtomicBool,
    running: AtomicBool,
}

pub struct HeadtrackerBridge {
    inner: Arc<HtInner>,
    join_handle: Option<JoinHandle<()>>,
}

impl HeadtrackerBridge {
    pub fn start<O: HeadtrackerObserver>(
        initial_settings: HeadtrackerSettings,
        observer: Arc<O>,
    ) -> Self {
        let inner = Arc::new(HtInner {
            settings: Mutex::new(initial_settings),
            last_raw: Mutex::new(None),
            origin: Mutex::new(OpenTrackRaw::default()),
            last_packet_at: Mutex::new(0),
            last_emit_at: Mutex::new(0),
            error: Mutex::new(None),
            rebind_requested: AtomicBool::new(true),
            running: AtomicBool::new(true),
        });

        let inner_thread = Arc::clone(&inner);
        let join_handle = thread::Builder::new()
            .name("dcs-headtracker-udp".to_string())
            .spawn(move || run_ht_loop(inner_thread, observer))
            .ok();

        Self { inner, join_handle }
    }

    pub fn update_settings(&self, next: HeadtrackerSettings) {
        let mut cur = self.inner.settings.lock().unwrap();
        let need_rebind = cur.enabled != next.enabled || cur.port != next.port;
        *cur = next;
        if need_rebind {
            self.inner.rebind_requested.store(true, Ordering::Relaxed);
        }
    }

    pub fn recenter(&self) {
        if let Some(raw) = *self.inner.last_raw.lock().unwrap() {
            *self.inner.origin.lock().unwrap() = raw;
        } else {
            *self.inner.origin.lock().unwrap() = OpenTrackRaw::default();
        }
    }

    pub fn get_status(&self) -> HeadtrackerStatus {
        let cfg = self.inner.settings.lock().unwrap().clone();
        let last_at = *self.inner.last_packet_at.lock().unwrap();
        let receiving = cfg.enabled && last_at > 0 && now_epoch_ms().saturating_sub(last_at) <= 1000;
        let error = self.inner.error.lock().unwrap().clone();
        HeadtrackerStatus {
            enabled: cfg.enabled,
            receiving,
            port: cfg.port,
            error,
        }
    }

    pub fn stop(&mut self) {
        self.inner.running.store(false, Ordering::Relaxed);
        if let Some(h) = self.join_handle.take() {
            let _ = h.join();
        }
    }
}

impl Drop for HeadtrackerBridge {
    fn drop(&mut self) {
        self.stop();
    }
}

fn bind_ht_socket(port: u16) -> Result<UdpSocket, String> {
    let sock = UdpSocket::bind(SocketAddr::from(([127, 0, 0, 1], port)))
        .map_err(|e| format!("Failed to bind UDP 127.0.0.1:{port}: {e}"))?;
    let _ = sock.set_read_timeout(Some(Duration::from_millis(120)));
    Ok(sock)
}

fn run_ht_loop<O: HeadtrackerObserver>(inner: Arc<HtInner>, observer: Arc<O>) {
    let mut sock: Option<UdpSocket> = None;
    let mut buf = [0u8; 256];

    while inner.running.load(Ordering::Relaxed) {
        let cfg = inner.settings.lock().unwrap().clone();
        if !cfg.enabled {
            if sock.is_some() {
                sock = None;
                *inner.last_packet_at.lock().unwrap() = 0;
                *inner.error.lock().unwrap() = None;
            }
            inner.rebind_requested.store(false, Ordering::Relaxed);
            thread::sleep(Duration::from_millis(150));
            continue;
        }

        if inner.rebind_requested.swap(false, Ordering::Relaxed) || sock.is_none() {
            match bind_ht_socket(cfg.port) {
                Ok(s) => {
                    sock = Some(s);
                    *inner.error.lock().unwrap() = None;
                }
                Err(e) => {
                    sock = None;
                    *inner.error.lock().unwrap() = Some(e);
                    thread::sleep(Duration::from_millis(400));
                    continue;
                }
            }
        }

        let Some(ref s) = sock else {
            continue;
        };

        match s.recv_from(&mut buf) {
            Ok((len, _)) => {
                if let Some(raw) = decode_opentrack_packet(&buf[..len]) {
                    let now = now_epoch_ms();
                    *inner.last_raw.lock().unwrap() = Some(raw);
                    *inner.last_packet_at.lock().unwrap() = now;

                    let should_emit = {
                        let mut last_emit = inner.last_emit_at.lock().unwrap();
                        if now.saturating_sub(*last_emit) >= 10 {
                            *last_emit = now;
                            true
                        } else {
                            false
                        }
                    };
                    if should_emit {
                        let origin = *inner.origin.lock().unwrap();
                        let pose = map_opentrack_to_dcs_pose(raw, origin, &cfg);
                        observer.on_headtracker_pose(pose);
                    }
                }
            }
            Err(_) => {
                // Timeout or transient error; keep looping
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn encode_opentrack(x_cm: f64, y_cm: f64, z_cm: f64, yaw: f64, pitch: f64, roll: f64) -> [u8; 48] {
        let mut out = [0u8; 48];
        for (i, v) in [x_cm, y_cm, z_cm, yaw, pitch, roll].into_iter().enumerate() {
            out[i * 8..(i + 1) * 8].copy_from_slice(&v.to_le_bytes());
        }
        out
    }

    #[test]
    fn decodes_and_maps_opentrack_udp_packet() {
        let bytes = encode_opentrack(10.0, 5.0, -20.0, 30.0, -10.0, 4.0);
        let raw = decode_opentrack_packet(&bytes).unwrap();
        assert_eq!(raw.x_cm, 10.0);
        assert_eq!(raw.z_cm, -20.0);

        let cfg = HeadtrackerSettings {
            enabled: true,
            port: 4242,
            position_scale: 1.0,
            rotation_scale: 1.0,
            invert_yaw: false,
            invert_pitch: false,
            invert_roll: false,
            invert_x: false,
            invert_y: false,
            invert_z: false,
        };
        let pose = map_opentrack_to_dcs_pose(raw, OpenTrackRaw::default(), &cfg);
        assert!((pose.x - 0.20).abs() < 1e-6); // -(-20cm) = +0.20m forward
        assert!((pose.y - 0.05).abs() < 1e-6); // +5cm = +0.05m up
        assert!((pose.z - 0.10).abs() < 1e-6); // +10cm = +0.10m right
        assert!((pose.yaw - 30.0).abs() < 1e-6);
        assert!((pose.pitch - -10.0).abs() < 1e-6);
        assert!((pose.roll - 4.0).abs() < 1e-6);

        // Recentering zeros the current pose.
        let zeroed = map_opentrack_to_dcs_pose(raw, raw, &cfg);
        assert_eq!(zeroed, HeadtrackerPose::default());

        // Rejects truncated or NaN packets.
        assert!(decode_opentrack_packet(&bytes[..47]).is_none());
        let bad = encode_opentrack(f64::NAN, 0.0, 0.0, 0.0, 0.0, 0.0);
        assert!(decode_opentrack_packet(&bad).is_none());
    }
}
