import { describe, it, expect } from 'vitest';
import {
  CliError,
  broadcastChannelOf,
  checkHardwareGuard,
  computeTickDrift,
  isFallbackMessage,
  parseCliArgs,
  receiverChecklist,
  scenarioRanges,
} from '../hardware-validation';

describe('computeTickDrift', () => {
  it('reports zero drift on a perfect schedule', () => {
    const t = Array.from({ length: 100 }, (_, i) => 1000 + i * 250);
    expect(computeTickDrift(t)).toMatchObject({ ticks: 100, missedTicks: 0, maxAbsDriftMs: 0, endDriftMs: 0, withinOneInterval: true });
  });
  it('measures accumulating drift and flags it past one interval', () => {
    const t = Array.from({ length: 1000 }, (_, i) => i * 250 + Math.floor(i * 0.5));
    expect(computeTickDrift(t).endDriftMs).toBeCloseTo(499, 0);
    expect(computeTickDrift(t).withinOneInterval).toBe(false);
    const small = Array.from({ length: 1000 }, (_, i) => i * 250 + Math.floor(i * 0.1));
    expect(computeTickDrift(small).withinOneInterval).toBe(true);
  });
  it('counts missed ticks', () => {
    const t = [0, 250, 500, 1000, 1250];
    expect(computeTickDrift(t)).toMatchObject({ ticks: 5, missedTicks: 1, maxGapMs: 500 });
    expect(computeTickDrift([0, 250, 750, 1000]).missedTicks).toBe(1);
  });
  it('handles empty input', () => {
    expect(computeTickDrift([]).withinOneInterval).toBe(false);
  });
});

describe('hardware guard and CLI', () => {
  it('skips without FITCAST_HARDWARE=1 but not for dry runs', () => {
    expect(checkHardwareGuard({}, false).ok).toBe(false);
    expect(checkHardwareGuard({ FITCAST_HARDWARE: '0' }, false).ok).toBe(false);
    expect(checkHardwareGuard({ FITCAST_HARDWARE: '1' }, false).ok).toBe(true);
    expect(checkHardwareGuard({}, true).ok).toBe(true);
  });
  it('parses options and rejects bad ones', () => {
    expect(parseCliArgs([])).toMatchObject({ run: 'smoke', dryRun: false, scenarios: ['pairing', 'restart', 'subrange'] });
    expect(parseCliArgs(['--run', 'long', '--scenario', 'restart', '--dry-run', '--max-seconds', '5'])).toMatchObject({
      run: 'long', scenarios: ['restart'], dryRun: true, maxSeconds: 5,
    });
    expect(() => parseCliArgs(['--run', 'x'])).toThrow(CliError);
    expect(() => parseCliArgs(['--scenario', 'nope'])).toThrow(CliError);
    expect(() => parseCliArgs(['--max-seconds', '0'])).toThrow(CliError);
    expect(() => parseCliArgs(['--run'])).toThrow(CliError);
    expect(() => parseCliArgs(['--wat'])).toThrow(CliError);
  });
});

describe('helpers', () => {
  it('detects fallback log messages', () => {
    expect(isFallbackMessage(['[ANT+] Hardware error, falling back to simulation:', new Error('x')])).toBe(true);
    expect(isFallbackMessage(['[ANT+] Device.open() returned false — falling back to simulation'])).toBe(true);
    expect(isFallbackMessage(['[ANT+] Hardware write failed, falling back to simulation:'])).toBe(true);
    expect(isFallbackMessage(['[ANT+] Hardware broadcasting started'])).toBe(false);
  });
  it('reads the channel of a broadcast-data message', () => {
    expect(broadcastChannelOf(Buffer.from([0xa4, 0x03, 0x4e, 0x02, 0x10, 0x01, 0x00]))).toBe(2);
    expect(broadcastChannelOf(Buffer.from([0xa4, 0x01, 0x4a, 0x00]))).toBeNull();
  });
  it('keeps every scenario range inside the run range', () => {
    for (const run of [{ start: 5622, end: 6606 }, { start: 0, end: 7500 }, { start: 0, end: 100 }]) {
      for (const r of Object.values(scenarioRanges(run))) {
        expect(r.start).toBeGreaterThanOrEqual(run.start);
        expect(r.end).toBeLessThanOrEqual(run.end);
        expect(r.end).toBeGreaterThan(r.start);
      }
    }
    expect(scenarioRanges({ start: 0, end: 7500 }).pairing).toEqual({ start: 0, end: 7500 });
  });
  it('lists receiver checks per scenario', () => {
    const ids = { power: 1, heartRate: 2, cadence: 3 };
    expect(receiverChecklist('pairing', ids)[0]).toMatch(/BEFORE playback/);
    expect(receiverChecklist('subrange', ids).join()).toMatch(/sub-range/);
  });
});
