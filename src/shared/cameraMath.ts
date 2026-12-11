import {
  AircraftWorldState,
  Basis3,
  CameraMode,
  CameraPose,
  EasingType,
  ExternalAttachMode,
  Position3,
  Vec3,
} from './types';

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function degToRad(deg: number): number {
  return deg * DEG_TO_RAD;
}

export function radToDeg(rad: number): number {
  return rad * RAD_TO_DEG;
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function normalize(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z);
  if (len < 1e-8) {
    return { x: 1, y: 0, z: 0 };
  }
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/**
 * Builds DCS World's right-handed orthonormal Position3 basis from Euler angles
 * (heading/yaw, pitch, bank/roll in radians).
 * +X = Forward (North), +Y = Up, +Z = Right (East).
 */
export function aircraftBasisFromEuler(
  headingRad: number,
  pitchRad: number,
  bankRad: number
): Basis3 {
  const ch = Math.cos(headingRad);
  const sh = Math.sin(headingRad);
  const cp = Math.cos(pitchRad);
  const sp = Math.sin(pitchRad);
  const cb = Math.cos(bankRad);
  const sb = Math.sin(bankRad);

  return {
    x: { x: cp * ch, y: sp, z: cp * sh },
    y: {
      x: -cb * sp * ch - sb * sh,
      y: cb * cp,
      z: -cb * sp * sh + sb * ch,
    },
    z: {
      x: sb * sp * ch - cb * sh,
      y: -sb * cp,
      z: sb * sp * sh + cb * ch,
    },
  };
}

export function cameraBasisFromEuler(
  yawDeg: number,
  pitchDeg: number,
  rollDeg: number
): Basis3 {
  return aircraftBasisFromEuler(
    degToRad(yawDeg),
    degToRad(pitchDeg),
    degToRad(rollDeg)
  );
}

/**
 * Extracts yaw, pitch, roll (in degrees) from an orthonormal DCS Basis3.
 */
export function eulerFromBasis(basis: Basis3): {
  yaw: number;
  pitch: number;
  roll: number;
} {
  const sinPitch = clamp(basis.x.y, -1, 1);
  const pitch = Math.asin(sinPitch);
  let yaw = 0;
  let roll = 0;

  if (Math.abs(sinPitch) < 0.9999) {
    yaw = Math.atan2(basis.x.z, basis.x.x);
    roll = Math.atan2(-basis.z.y, basis.y.y);
  } else {
    yaw = Math.atan2(-basis.z.x, basis.z.z);
    roll = 0;
  }

  return {
    yaw: radToDeg(yaw),
    pitch: radToDeg(pitch),
    roll: radToDeg(roll),
  };
}

export function transformVecByBasis(basis: Basis3, v: Vec3): Vec3 {
  return {
    x: basis.x.x * v.x + basis.y.x * v.y + basis.z.x * v.z,
    y: basis.x.y * v.x + basis.y.y * v.y + basis.z.y * v.z,
    z: basis.x.z * v.x + basis.y.z * v.y + basis.z.z * v.z,
  };
}

export function worldToLocalVec(basis: Basis3, worldDelta: Vec3): Vec3 {
  return {
    x: dot(basis.x, worldDelta),
    y: dot(basis.y, worldDelta),
    z: dot(basis.z, worldDelta),
  };
}

export function multiplyBasis(parent: Basis3, local: Basis3): Basis3 {
  return {
    x: transformVecByBasis(parent, local.x),
    y: transformVecByBasis(parent, local.y),
    z: transformVecByBasis(parent, local.z),
  };
}

export function transposeBasis(b: Basis3): Basis3 {
  return {
    x: { x: b.x.x, y: b.y.x, z: b.z.x },
    y: { x: b.x.y, y: b.y.y, z: b.z.y },
    z: { x: b.x.z, y: b.y.z, z: b.z.z },
  };
}

export function worldToLocalBasis(parent: Basis3, worldBasis: Basis3): Basis3 {
  return multiplyBasis(transposeBasis(parent), worldBasis);
}

function getParentBasis(
  ac: AircraftWorldState,
  mode: CameraMode,
  attachMode: ExternalAttachMode
): Basis3 {
  if (mode === 'internal' || attachMode === 'rigid') {
    return aircraftBasisFromEuler(ac.heading, ac.pitch, ac.bank);
  }
  if (attachMode === 'horizon' || attachMode === 'orbit') {
    return aircraftBasisFromEuler(ac.heading, 0, 0);
  }
  // Free drone: world-aligned identity
  return {
    x: { x: 1, y: 0, z: 0 },
    y: { x: 0, y: 1, z: 0 },
    z: { x: 0, y: 0, z: 1 },
  };
}

function computeOrbitLookBase(localPos: Vec3): { yaw: number; pitch: number } {
  const dir = normalize({
    x: -localPos.x,
    y: -localPos.y,
    z: -localPos.z,
  });
  const pitch = radToDeg(Math.asin(clamp(dir.y, -1, 1)));
  const yaw = radToDeg(Math.atan2(dir.z, dir.x));
  return { yaw, pitch };
}

export function localToWorldPose(
  ac: AircraftWorldState,
  pose: CameraPose,
  mode: CameraMode,
  attachMode: ExternalAttachMode
): Position3 {
  if (mode === 'external' && attachMode === 'free') {
    const camBasis = cameraBasisFromEuler(pose.yaw, pose.pitch, pose.roll);
    return {
      p: { x: pose.x, y: pose.y, z: pose.z },
      ...camBasis,
    };
  }

  const parent = getParentBasis(ac, mode, attachMode);
  const worldOffset = transformVecByBasis(parent, {
    x: pose.x,
    y: pose.y,
    z: pose.z,
  });
  const p = {
    x: ac.x + worldOffset.x,
    y: ac.y + worldOffset.y,
    z: ac.z + worldOffset.z,
  };

  let yaw = pose.yaw;
  let pitch = pose.pitch;
  if (mode === 'external' && attachMode === 'orbit') {
    const base = computeOrbitLookBase({ x: pose.x, y: pose.y, z: pose.z });
    yaw += base.yaw;
    pitch += base.pitch;
  }

  const localCam = cameraBasisFromEuler(yaw, pitch, pose.roll);
  const worldCam = multiplyBasis(parent, localCam);
  return { p, ...worldCam };
}

export function worldToLocalPose(
  ac: AircraftWorldState,
  worldCam: Position3,
  mode: CameraMode,
  attachMode: ExternalAttachMode,
  fov: number
): CameraPose {
  if (mode === 'external' && attachMode === 'free') {
    const angles = eulerFromBasis({ x: worldCam.x, y: worldCam.y, z: worldCam.z });
    return {
      x: worldCam.p.x,
      y: worldCam.p.y,
      z: worldCam.p.z,
      yaw: angles.yaw,
      pitch: angles.pitch,
      roll: angles.roll,
      fov,
    };
  }

  const parent = getParentBasis(ac, mode, attachMode);
  const localPos = worldToLocalVec(parent, {
    x: worldCam.p.x - ac.x,
    y: worldCam.p.y - ac.y,
    z: worldCam.p.z - ac.z,
  });

  const localBasis = worldToLocalBasis(parent, {
    x: worldCam.x,
    y: worldCam.y,
    z: worldCam.z,
  });
  const angles = eulerFromBasis(localBasis);

  if (mode === 'external' && attachMode === 'orbit') {
    const base = computeOrbitLookBase(localPos);
    return {
      x: localPos.x,
      y: localPos.y,
      z: localPos.z,
      yaw: shortestAngleDelta(base.yaw, angles.yaw),
      pitch: shortestAngleDelta(base.pitch, angles.pitch),
      roll: angles.roll,
      fov,
    };
  }

  return {
    x: localPos.x,
    y: localPos.y,
    z: localPos.z,
    yaw: angles.yaw,
    pitch: angles.pitch,
    roll: angles.roll,
    fov,
  };
}

export function shortestAngleDelta(fromDeg: number, toDeg: number): number {
  let diff = ((toDeg - fromDeg + 180) % 360 + 360) % 360 - 180;
  if (diff < -180) diff += 360;
  return diff;
}

export function lerpAngle(fromDeg: number, toDeg: number, t: number): number {
  return fromDeg + shortestAngleDelta(fromDeg, toDeg) * t;
}

export function applyEasing(t: number, easing: EasingType): number {
  const c = clamp(t, 0, 1);
  if (easing === 'linear') return c;
  if (easing === 'easeInOut') {
    return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
  }
  // smoothDamp (quintic ease-out feel)
  return 1 - Math.pow(1 - c, 4);
}

export function interpolatePose(
  from: CameraPose,
  to: CameraPose,
  t: number,
  easing: EasingType
): CameraPose {
  const k = applyEasing(t, easing);
  return {
    x: from.x + (to.x - from.x) * k,
    y: from.y + (to.y - from.y) * k,
    z: from.z + (to.z - from.z) * k,
    yaw: lerpAngle(from.yaw, to.yaw, k),
    pitch: lerpAngle(from.pitch, to.pitch, k),
    roll: lerpAngle(from.roll, to.roll, k),
    fov: from.fov + (to.fov - from.fov) * k,
  };
}

/**
 * Maps FOV in degrees [minFov, maxFov] to DCS LoSetCommand(2012, val) in [-1, 1].
 * In DCS: -1.0 = maxFov (zoomed out), +1.0 = minFov (zoomed in).
 */
export function fovToDcsZoomAxis(
  fov: number,
  minFov = 20,
  maxFov = 140
): number {
  if (maxFov <= minFov) return 0;
  const normalized = (maxFov - fov) / (maxFov - minFov);
  return clamp(normalized * 2 - 1, -1, 1);
}
