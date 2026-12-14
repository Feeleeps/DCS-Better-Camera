import { describe, expect, it } from 'vitest';
import { SmartMouseSwitchGate } from '../src/main/input/smartMouseGate';

describe('SmartMouseSwitchGate', () => {
  it('replays a full click on quick release with little or no movement', () => {
    const gate = new SmartMouseSwitchGate(160);
    gate.beginPress('right', 1000);
    expect(gate.feedMove(2, -1, 8)).toBe('none');
    expect(gate.tick(1100)).toBeNull();
    expect(gate.endPress('right')).toBe('click');
    expect(gate.isActive()).toBe(false);
  });

  it('suppresses click and release completely when drag exceeds deadzone before hold threshold', () => {
    const gate = new SmartMouseSwitchGate(160);
    gate.beginPress('right', 1000);
    expect(gate.feedMove(6, 0, 8)).toBe('none');
    expect(gate.feedMove(4, 0, 8)).toBe('drag_engaged');
    expect(gate.tick(1300)).toBeNull();
    expect(gate.endPress('right')).toBe('none');
  });

  it('passes DOWN at hold threshold and replays UP on release for spring-loaded switches / rotaries', () => {
    const gate = new SmartMouseSwitchGate(160);
    gate.beginPress('right', 1000);
    gate.feedMove(1, 1, 8);

    expect(gate.tick(1159)).toBeNull();
    expect(gate.tick(1160)).toBe('right');
    expect(gate.hasPassedToDcs()).toBe(true);

    // Subsequent movement while turning a DCS rotary does not hijack into drag
    expect(gate.feedMove(25, 0, 8)).toBe('none');
    expect(gate.tick(1500)).toBeNull();
    expect(gate.endPress('right')).toBe('release');
  });

  it('releases safely on abort only if DOWN was already passed to DCS', () => {
    const gate = new SmartMouseSwitchGate(160);
    gate.beginPress('right', 1000);
    expect(gate.abort()).toBeNull();

    gate.beginPress('right', 2000);
    expect(gate.tick(2200)).toBe('right');
    expect(gate.abort()).toBe('right');
    expect(gate.isActive()).toBe(false);
  });
});
