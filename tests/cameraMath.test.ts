import { describe, expect, it } from 'vitest';
import {
  aircraftBasisFromEuler,
  applyEasing,
  cross,
  dot,
  fovToDcsZoomAxis,
  localToWorldPose,
  shortestAngleDelta,
  worldToLocalPose,
} from '../src/shared/cameraMath';
import { AircraftWorldState, CameraPose } from '../src/shared/types';

function expectBasisOrthonormalRightHanded(
  h: number,
  p: number,
  b: number
): void {
  const basis = aircraftBasisFromEuler(h, p, b);
  expect(Math.hypot(basis.x.x, basis.x.y, basis.x.z)).toBeCloseTo(1, 6);
  expect(Math.hypot(basis.y.x, basis.y.y, basis.y.z)).toBeCloseTo(1, 6);
  expect(Math.hypot(basis.z.x, basis.z.y, basis.z.z)).toBeCloseTo(1, 6);

  expect(dot(basis.x, basis.y)).toBeCloseTo(0, 6);
  expect(dot(basis.y, basis.z)).toBeCloseTo(0, 6);
  expect(dot(basis.x, basis.z)).toBeCloseTo(0, 6);

  // Right-handed: x cross y == z
  const xy = cross(basis.x, basis.y);
  expect(xy.x).toBeCloseTo(basis.z.x, 6);
  expect(xy.y).toBeCloseTo(basis.z.y, 6);
  expect(xy.z).toBeCloseTo(basis.z.z, 6);
}

describe('cameraMath', () => {
  it('constructs orthonormal right-handed DCS Position3 bases across attitudes', () => {
    expectBasisOrthonormalRightHanded(0, 0, 0);
    expectBasisOrthonormalRightHanded(Math.PI / 2, 0.3, -0.4);
    expectBasisOrthonormalRightHanded(-Math.PI / 4, -0.5, 1.2);
    expectBasisOrthonormalRightHanded(Math.PI, 0.1, Math.PI);
  });

  it('round-trips localToWorldPose and worldToLocalPose across all modes', () => {
    const ac: AircraftWorldState = {
      x: 12000,
      y: 3400,
      z: -8500,
      heading: 1.15,
      pitch: 0.22,
      bank: -0.45,
    };

    const pose: CameraPose = {
      x: -4.2,
      y: 1.8,
      z: 6.5,
      yaw: -35,
      pitch: 12,
      roll: 8,
      fov: 68,
    };

    const cases: Array<{ mode: 'internal' | 'external'; attach: 'rigid' | 'horizon' | 'orbit' | 'free' }> = [
      { mode: 'internal', attach: 'rigid' },
      { mode: 'external', attach: 'rigid' },
      { mode: 'external', attach: 'horizon' },
      { mode: 'external', attach: 'orbit' },
      { mode: 'external', attach: 'free' },
    ];

    for (const c of cases) {
      const world = localToWorldPose(ac, pose, c.mode, c.attach);
      const recovered = worldToLocalPose(ac, world, c.mode, c.attach, pose.fov);
      expect(recovered.x).toBeCloseTo(pose.x, 4);
      expect(recovered.y).toBeCloseTo(pose.y, 4);
      expect(recovered.z).toBeCloseTo(pose.z, 4);
      expect(shortestAngleDelta(recovered.yaw, pose.yaw)).toBeCloseTo(0, 3);
      expect(shortestAngleDelta(recovered.pitch, pose.pitch)).toBeCloseTo(0, 3);
      expect(shortestAngleDelta(recovered.roll, pose.roll)).toBeCloseTo(0, 3);
      expect(recovered.fov).toBeCloseTo(pose.fov, 6);
    }
  });

  it('handles shortestAngleDelta wraparound cleanly', () => {
    expect(shortestAngleDelta(350, 10)).toBeCloseTo(20, 6);
    expect(shortestAngleDelta(10, 350)).toBeCloseTo(-20, 6);
    expect(shortestAngleDelta(-170, 170)).toBeCloseTo(-20, 6);
  });

  it('maps easing curves and DCS FOV zoom axis correctly', () => {
    expect(applyEasing(0, 'easeInOut')).toBe(0);
    expect(applyEasing(1, 'easeInOut')).toBe(1);
    expect(applyEasing(0.5, 'linear')).toBe(0.5);

    expect(fovToDcsZoomAxis(140, 20, 140)).toBeCloseTo(-1, 6);
    expect(fovToDcsZoomAxis(20, 20, 140)).toBeCloseTo(1, 6);
    expect(fovToDcsZoomAxis(80, 20, 140)).toBeCloseTo(0, 6);
  });
});
