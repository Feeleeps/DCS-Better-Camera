import { describe, expect, it } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  DcsViewLimitsResolver,
  DEFAULT_VIEW_LIMITS,
  parseCockpitViewBlock,
} from '../src/main/services/DcsViewLimitsResolver';

describe('DcsViewLimitsResolver', () => {
  it('parses limits_6DOF, CameraAngleLimits, and CameraViewAngleLimits with adj expressions', () => {
    const snippet = `
      CockpitLocalPoint      = {13.26, -0.61, 0.0},
      CameraViewAngleLimits  = { 30.0, 140.0 },
      CameraAngleLimits      = { 180, -65.000000, 90.000000 },
      limits_6DOF            = {
        x = {-0.5-adj, 0.6+adj},
        y = {-1.3-adj, 1.3+adj},
        z = {-1.2-adj, 1.2+adj},
        roll = 90.0
      },
    `;
    const limits = parseCockpitViewBlock(snippet, DEFAULT_VIEW_LIMITS);
    expect(limits.xMin).toBeCloseTo(-0.5);
    expect(limits.xMax).toBeCloseTo(0.6);
    expect(limits.yMin).toBeCloseTo(-1.3);
    expect(limits.yMax).toBeCloseTo(1.3);
    expect(limits.zMin).toBeCloseTo(-1.2);
    expect(limits.zMax).toBeCloseTo(1.2);
    expect(limits.yawMax).toBe(180);
    expect(limits.pitchMin).toBe(-65);
    expect(limits.pitchMax).toBe(90);
    expect(limits.rollMax).toBe(90);
    expect(limits.fovMin).toBe(30);
    expect(limits.fovMax).toBe(140);
  });

  it('parses Server.lua default_fighter_player overrides and function references', () => {
    const serverLua = `
      function fulcrum()
        return {
          Cockpit = {
            default_fighter_player({CockpitLocalPoint = {4.71, 1.28, 0.0}})
          }
        }
      end
      ViewSettings = {}
      ViewSettings["A-10A"] = {
        Cockpit = {
          [1] = default_fighter_player({
            limits_6DOF = { x = {-0.05, 0.60}, y = {-0.30, 0.10}, z = {-0.25, 0.25}, roll = 90.0 }
          })
        }
      }
      ViewSettings["MiG-29A"] = fulcrum()
    `;

    const a10 = DcsViewLimitsResolver.tryParseFromServerLua(serverLua, 'A-10A');
    expect(a10).not.toBeNull();
    expect(a10!.xMin).toBeCloseTo(-0.05);
    expect(a10!.xMax).toBeCloseTo(0.6);
    expect(a10!.yawMax).toBe(200);
    expect(a10!.pitchMin).toBe(-80);
    expect(a10!.pitchMax).toBe(110);

    const mig = DcsViewLimitsResolver.tryParseFromServerLua(serverLua, 'MiG-29A');
    expect(mig).not.toBeNull();
    expect(mig!.xMin).toBeCloseTo(-0.05);
    expect(mig!.xMax).toBeCloseTo(0.45);
  });

  it('resolves C-130J-30 limits when DCS World is installed on disk', () => {
    if (!fs.existsSync('E:\\DCS World\\Mods\\aircraft\\C130J\\Views-30.lua')) {
      return;
    }
    DcsViewLimitsResolver.clearCache();
    const limits = DcsViewLimitsResolver.resolveForAircraft('C-130J-30');
    expect(limits.xMin).toBeCloseTo(-0.5);
    expect(limits.xMax).toBeCloseTo(0.6);
    expect(limits.yMin).toBeCloseTo(-1.3);
    expect(limits.yMax).toBeCloseTo(1.3);
    expect(limits.zMin).toBeCloseTo(-1.2);
    expect(limits.zMax).toBeCloseTo(1.2);
    expect(limits.pitchMin).toBe(-65);
    expect(limits.fovMin).toBe(30);
    expect(limits.fovMax).toBe(140);
  });

  it('expands and restores View.lua TrackIR gains cleanly in a Saved Games folder', () => {
    if (!fs.existsSync('E:\\DCS World\\Config\\View\\View.lua')) {
      return;
    }
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-cam-view-'));
    try {
      expect(DcsViewLimitsResolver.getViewRangeStatus(tmpDir).expanded).toBe(false);
      DcsViewLimitsResolver.expandCockpitRange(tmpDir);
      expect(DcsViewLimitsResolver.getViewRangeStatus(tmpDir).expanded).toBe(true);

      const gains = DcsViewLimitsResolver.resolveTrackIrGains(os.homedir(), tmpDir);
      expect(gains.x).toBeCloseTo(1.5);
      expect(gains.y).toBeCloseTo(1.5);
      expect(gains.z).toBeCloseTo(2.0);

      DcsViewLimitsResolver.restoreCockpitRange(tmpDir);
      expect(DcsViewLimitsResolver.getViewRangeStatus(tmpDir).expanded).toBe(false);
      expect(fs.existsSync(path.join(tmpDir, 'Config', 'View', 'View.lua'))).toBe(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
