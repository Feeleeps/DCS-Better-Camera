use crate::types::{
    AircraftWorldState, Basis3, CameraMode, CameraPose, EasingType, ExternalAttachMode, Position3,
    Vec3,
};

pub fn deg_to_rad(deg: f64) -> f64 {
    deg.to_radians()
}

pub fn rad_to_deg(rad: f64) -> f64 {
    rad.to_degrees()
}

pub fn clamp(val: f64, min: f64, max: f64) -> f64 {
    val.clamp(min, max)
}

pub fn dot(a: Vec3, b: Vec3) -> f64 {
    a.x * b.x + a.y * b.y + a.z * b.z
}

pub fn cross(a: Vec3, b: Vec3) -> Vec3 {
    Vec3 {
        x: a.y * b.z - a.z * b.y,
        y: a.z * b.x - a.x * b.z,
        z: a.x * b.y - a.y * b.x,
    }
}

pub fn normalize(v: Vec3) -> Vec3 {
    let len = (v.x * v.x + v.y * v.y + v.z * v.z).sqrt();
    if len < 1e-8 {
        Vec3 { x: 1.0, y: 0.0, z: 0.0 }
    } else {
        Vec3 {
            x: v.x / len,
            y: v.y / len,
            z: v.z / len,
        }
    }
}

pub fn aircraft_basis_from_euler(heading_rad: f64, pitch_rad: f64, bank_rad: f64) -> Basis3 {
    let (sh, ch) = heading_rad.sin_cos();
    let (sp, cp) = pitch_rad.sin_cos();
    let (sb, cb) = bank_rad.sin_cos();

    Basis3 {
        x: Vec3 {
            x: cp * ch,
            y: sp,
            z: cp * sh,
        },
        y: Vec3 {
            x: -cb * sp * ch - sb * sh,
            y: cb * cp,
            z: -cb * sp * sh + sb * ch,
        },
        z: Vec3 {
            x: sb * sp * ch - cb * sh,
            y: -sb * cp,
            z: sb * sp * sh + cb * ch,
        },
    }
}

pub fn camera_basis_from_euler(yaw_deg: f64, pitch_deg: f64, roll_deg: f64) -> Basis3 {
    aircraft_basis_from_euler(
        deg_to_rad(yaw_deg),
        deg_to_rad(pitch_deg),
        deg_to_rad(roll_deg),
    )
}

pub fn euler_from_basis(basis: Basis3) -> (f64, f64, f64) {
    let sin_pitch = clamp(basis.x.y, -1.0, 1.0);
    let pitch = sin_pitch.asin();
    let (yaw, roll) = if sin_pitch.abs() < 0.9999 {
        (basis.x.z.atan2(basis.x.x), (-basis.z.y).atan2(basis.y.y))
    } else {
        ((-basis.z.x).atan2(basis.z.z), 0.0)
    };
    (rad_to_deg(yaw), rad_to_deg(pitch), rad_to_deg(roll))
}

pub fn transform_vec_by_basis(basis: Basis3, v: Vec3) -> Vec3 {
    Vec3 {
        x: basis.x.x * v.x + basis.y.x * v.y + basis.z.x * v.z,
        y: basis.x.y * v.x + basis.y.y * v.y + basis.z.y * v.z,
        z: basis.x.z * v.x + basis.y.z * v.y + basis.z.z * v.z,
    }
}

pub fn world_to_local_vec(basis: Basis3, world_delta: Vec3) -> Vec3 {
    Vec3 {
        x: dot(basis.x, world_delta),
        y: dot(basis.y, world_delta),
        z: dot(basis.z, world_delta),
    }
}

pub fn multiply_basis(parent: Basis3, local: Basis3) -> Basis3 {
    Basis3 {
        x: transform_vec_by_basis(parent, local.x),
        y: transform_vec_by_basis(parent, local.y),
        z: transform_vec_by_basis(parent, local.z),
    }
}

pub fn transpose_basis(b: Basis3) -> Basis3 {
    Basis3 {
        x: Vec3 { x: b.x.x, y: b.y.x, z: b.z.x },
        y: Vec3 { x: b.x.y, y: b.y.y, z: b.z.y },
        z: Vec3 { x: b.x.z, y: b.y.z, z: b.z.z },
    }
}

pub fn world_to_local_basis(parent: Basis3, world_basis: Basis3) -> Basis3 {
    multiply_basis(transpose_basis(parent), world_basis)
}

fn get_parent_basis(
    ac: AircraftWorldState,
    mode: CameraMode,
    attach_mode: ExternalAttachMode,
) -> Basis3 {
    if mode == CameraMode::Internal || attach_mode == ExternalAttachMode::Rigid {
        return aircraft_basis_from_euler(ac.heading, ac.pitch, ac.bank);
    }
    if attach_mode == ExternalAttachMode::Horizon || attach_mode == ExternalAttachMode::Orbit {
        return aircraft_basis_from_euler(ac.heading, 0.0, 0.0);
    }
    Basis3 {
        x: Vec3 { x: 1.0, y: 0.0, z: 0.0 },
        y: Vec3 { x: 0.0, y: 1.0, z: 0.0 },
        z: Vec3 { x: 0.0, y: 0.0, z: 1.0 },
    }
}

fn compute_orbit_look_base(local_pos: Vec3) -> (f64, f64) {
    let dir = normalize(Vec3 {
        x: -local_pos.x,
        y: -local_pos.y,
        z: -local_pos.z,
    });
    let pitch = rad_to_deg(clamp(dir.y, -1.0, 1.0).asin());
    let yaw = rad_to_deg(dir.z.atan2(dir.x));
    (yaw, pitch)
}

pub fn local_to_world_pose(
    ac: AircraftWorldState,
    pose: CameraPose,
    mode: CameraMode,
    attach_mode: ExternalAttachMode,
) -> Position3 {
    if mode == CameraMode::External && attach_mode == ExternalAttachMode::Free {
        let cam_basis = camera_basis_from_euler(pose.yaw, pose.pitch, pose.roll);
        return Position3 {
            p: Vec3 { x: pose.x, y: pose.y, z: pose.z },
            x: cam_basis.x,
            y: cam_basis.y,
            z: cam_basis.z,
        };
    }

    let parent = get_parent_basis(ac, mode, attach_mode);
    let world_offset = transform_vec_by_basis(
        parent,
        Vec3 { x: pose.x, y: pose.y, z: pose.z },
    );
    let p = Vec3 {
        x: ac.x + world_offset.x,
        y: ac.y + world_offset.y,
        z: ac.z + world_offset.z,
    };

    let mut yaw = pose.yaw;
    let mut pitch = pose.pitch;
    if mode == CameraMode::External && attach_mode == ExternalAttachMode::Orbit {
        let (base_yaw, base_pitch) = compute_orbit_look_base(Vec3 {
            x: pose.x,
            y: pose.y,
            z: pose.z,
        });
        yaw += base_yaw;
        pitch += base_pitch;
    }

    let local_cam = camera_basis_from_euler(yaw, pitch, pose.roll);
    let world_cam = multiply_basis(parent, local_cam);
    Position3 {
        p,
        x: world_cam.x,
        y: world_cam.y,
        z: world_cam.z,
    }
}

pub fn world_to_local_pose(
    ac: AircraftWorldState,
    world_cam: Position3,
    mode: CameraMode,
    attach_mode: ExternalAttachMode,
    fov: f64,
) -> CameraPose {
    if mode == CameraMode::External && attach_mode == ExternalAttachMode::Free {
        let (yaw, pitch, roll) = euler_from_basis(Basis3 {
            x: world_cam.x,
            y: world_cam.y,
            z: world_cam.z,
        });
        return CameraPose {
            x: world_cam.p.x,
            y: world_cam.p.y,
            z: world_cam.p.z,
            yaw,
            pitch,
            roll,
            fov,
        };
    }

    let parent = get_parent_basis(ac, mode, attach_mode);
    let local_pos = world_to_local_vec(
        parent,
        Vec3 {
            x: world_cam.p.x - ac.x,
            y: world_cam.p.y - ac.y,
            z: world_cam.p.z - ac.z,
        },
    );
    let local_basis = world_to_local_basis(
        parent,
        Basis3 {
            x: world_cam.x,
            y: world_cam.y,
            z: world_cam.z,
        },
    );
    let (yaw, pitch, roll) = euler_from_basis(local_basis);

    if mode == CameraMode::External && attach_mode == ExternalAttachMode::Orbit {
        let (base_yaw, base_pitch) = compute_orbit_look_base(local_pos);
        return CameraPose {
            x: local_pos.x,
            y: local_pos.y,
            z: local_pos.z,
            yaw: shortest_angle_delta(base_yaw, yaw),
            pitch: shortest_angle_delta(base_pitch, pitch),
            roll,
            fov,
        };
    }

    CameraPose {
        x: local_pos.x,
        y: local_pos.y,
        z: local_pos.z,
        yaw,
        pitch,
        roll,
        fov,
    }
}

pub fn shortest_angle_delta(from_deg: f64, to_deg: f64) -> f64 {
    let mut diff = ((to_deg - from_deg + 180.0) % 360.0 + 360.0) % 360.0 - 180.0;
    if diff < -180.0 {
        diff += 360.0;
    }
    diff
}

pub fn lerp_angle(from_deg: f64, to_deg: f64, t: f64) -> f64 {
    from_deg + shortest_angle_delta(from_deg, to_deg) * t
}

pub fn apply_easing(t: f64, easing: EasingType) -> f64 {
    let c = clamp(t, 0.0, 1.0);
    match easing {
        EasingType::Linear => c,
        EasingType::EaseInOut => {
            if c < 0.5 {
                4.0 * c * c * c
            } else {
                1.0 - (-2.0 * c + 2.0).powi(3) / 2.0
            }
        }
        EasingType::SmoothDamp => 1.0 - (1.0 - c).powi(4),
    }
}

pub fn interpolate_pose(
    from: CameraPose,
    to: CameraPose,
    t: f64,
    easing: EasingType,
) -> CameraPose {
    let k = apply_easing(t, easing);
    CameraPose {
        x: from.x + (to.x - from.x) * k,
        y: from.y + (to.y - from.y) * k,
        z: from.z + (to.z - from.z) * k,
        yaw: lerp_angle(from.yaw, to.yaw, k),
        pitch: lerp_angle(from.pitch, to.pitch, k),
        roll: lerp_angle(from.roll, to.roll, k),
        fov: from.fov + (to.fov - from.fov) * k,
    }
}

pub fn fov_to_dcs_zoom_axis(fov: f64, min_fov: f64, max_fov: f64) -> f64 {
    if max_fov <= min_fov {
        return 0.0;
    }
    let normalized = (max_fov - fov) / (max_fov - min_fov);
    clamp(normalized * 2.0 - 1.0, -1.0, 1.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_local_world_pose() {
        let ac = AircraftWorldState {
            x: 100.0,
            y: 2500.0,
            z: -300.0,
            heading: 0.7,
            pitch: 0.15,
            bank: -0.25,
        };
        let pose = CameraPose {
            x: -12.0,
            y: 3.5,
            z: 6.0,
            yaw: 32.0,
            pitch: -14.0,
            roll: 5.0,
            fov: 65.0,
        };
        for (mode, attach) in [
            (CameraMode::Internal, ExternalAttachMode::Rigid),
            (CameraMode::External, ExternalAttachMode::Rigid),
            (CameraMode::External, ExternalAttachMode::Horizon),
            (CameraMode::External, ExternalAttachMode::Orbit),
            (CameraMode::External, ExternalAttachMode::Free),
        ] {
            let world = local_to_world_pose(ac, pose, mode, attach);
            let back = world_to_local_pose(ac, world, mode, attach, pose.fov);
            assert!((back.x - pose.x).abs() < 1e-6);
            assert!((back.y - pose.y).abs() < 1e-6);
            assert!((back.z - pose.z).abs() < 1e-6);
            assert!(shortest_angle_delta(back.yaw, pose.yaw).abs() < 1e-5);
            assert!(shortest_angle_delta(back.pitch, pose.pitch).abs() < 1e-5);
            assert!(shortest_angle_delta(back.roll, pose.roll).abs() < 1e-5);
        }
    }
}
