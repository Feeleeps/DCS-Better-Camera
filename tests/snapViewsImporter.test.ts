import { describe, expect, it } from 'vitest';
import { SnapViewsImporter } from '../src/main/services/SnapViewsImporter';

const SAMPLE_SNAP_VIEWS = `
SnapViews = {}
SnapViews["C-130J-30"] = {
[1] = {-- player slot 1
\t[1] = {--LWin + Num0 : Snap View 0
\t\tviewAngle\t\t= 80.000000,--FOV
\t\tviewAngleVertical= 0.000000,--VFOV
\t\thAngle\t\t\t= 20.000000,
\t\tvAngle\t\t\t= -15.500000,
\t\tx_trans\t\t\t= 0.250000,
\t\ty_trans\t\t\t= -0.100000,
\t\tz_trans\t\t\t= 0.050000,
\t\trollAngle\t\t= 1.500000,
\t\tcockpit_version\t= 1,
\t},
\t[13] = {--default view
\t\tviewAngle\t\t= 72.000000,
\t\thAngle\t\t\t= 0.000000,
\t\tvAngle\t\t\t= -10.000000,
\t\tx_trans\t\t\t= 0.000000,
\t\ty_trans\t\t\t= 0.000000,
\t\tz_trans\t\t\t= 0.000000,
\t\trollAngle\t\t= 0.000000,
\t},
\t[14] = {--VR view should be skipped
\t\tviewAngle\t\t= 90.000000,
\t\thAngle\t\t\t= 0.000000,
\t\tvAngle\t\t\t= 0.000000,
\t\tx_trans\t\t\t= 0.000000,
\t\ty_trans\t\t\t= 0.000000,
\t\tz_trans\t\t\t= 0.000000,
\t\trollAngle\t\t= 0.000000,
\t},
},
}
`;

describe('SnapViewsImporter', () => {
  it('parses SnapViews.lua slots [1..13] and converts axes accurately', () => {
    const parsed = SnapViewsImporter.parseAircraftSnapViews(
      SAMPLE_SNAP_VIEWS,
      'C-130J-30'
    );
    expect(parsed).toHaveLength(2);
    expect(parsed[0].slot).toBe(1);
    expect(parsed[1].slot).toBe(13);

    const presets = SnapViewsImporter.toPresets(parsed, 500, 'easeInOut');
    expect(presets[0].id).toBe('snap-1');
    expect(presets[0].name).toBe('Snap View 0');
    expect(presets[0].mode).toBe('internal');
    expect(presets[0].pose).toEqual({
      x: 0.25,
      y: -0.1,
      z: 0.05,
      yaw: -20,
      pitch: -5.5,
      roll: 1.5,
      fov: 80,
    });
    expect(presets[1].name).toBe('Default View (Snap)');
    expect(presets[1].pose).toEqual({
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      pitch: 0,
      roll: 0,
      fov: 72,
    });
  });

  it('rebases translation offsets relative to non-zero Default View [13]', () => {
    const sample = `
      SnapViews = {}
      SnapViews["C-130J-30"] = {
        [1] = {
          [2] = { viewAngle = 95, hAngle = 0, vAngle = -62.5, x_trans = 0.26, y_trans = -0.35, z_trans = 0.0, rollAngle = 0 },
          [13] = { viewAngle = 95, hAngle = 0, vAngle = -7.5, x_trans = 0.20, y_trans = -0.03, z_trans = -0.53, rollAngle = 0 },
        }
      }
    `;
    const parsed = SnapViewsImporter.parseAircraftSnapViews(sample, 'C-130J-30');
    const presets = SnapViewsImporter.toPresets(parsed, 500, 'easeInOut');
    expect(presets[0].pose.x).toBeCloseTo(0.06);
    expect(presets[0].pose.y).toBeCloseTo(-0.32);
    expect(presets[0].pose.z).toBeCloseTo(0.53);
    expect(presets[0].pose.pitch).toBeCloseTo(-55);
  });

  it('returns empty array when aircraft is missing', () => {
    expect(
      SnapViewsImporter.parseAircraftSnapViews(SAMPLE_SNAP_VIEWS, 'F-16C_50')
    ).toEqual([]);
  });
});
