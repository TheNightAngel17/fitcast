import { describe, it, expect } from 'vitest';
import {
  generateSyntheticRide,
  expectedAt,
  coastingWindows,
  stepBoundaries,
  isCoasting,
  SYNTHETIC_DEFAULT_DURATION_SECONDS,
} from '../synthetic-ride';
import { sampleAtElapsedSeconds } from '../ride-data';

describe('synthetic ride', () => {
  const ride = generateSyntheticRide();

  it('is deterministic', () => {
    expect(generateSyntheticRide()).toEqual(ride);
  });

  it('runs at least 2 h at 1 Hz with all three channels', () => {
    expect(ride.totalElapsedSeconds).toBe(SYNTHETIC_DEFAULT_DURATION_SECONDS);
    expect(ride.totalElapsedSeconds).toBeGreaterThanOrEqual(7200);
    expect(ride.sampleCount).toBe(ride.totalElapsedSeconds + 1);
    expect(ride.channels).toMatchObject({ power: true, cadence: true, heartRate: true });
    ride.samples.forEach((s, i) => expect(s.elapsedSeconds).toBe(i));
  });

  it('matches expectedAt at every sample, with integer values', () => {
    for (const s of ride.samples) {
      const e = expectedAt(s.elapsedSeconds);
      expect([s.power, s.cadence, s.heartRate]).toEqual([e.power, e.cadence, e.heartRate]);
      expect(Number.isInteger(s.power)).toBe(true);
      expect(Number.isInteger(s.cadence)).toBe(true);
      expect(Number.isInteger(s.heartRate)).toBe(true);
    }
  });

  it('coasts at 0 W / 0 rpm exactly in the scheduled windows, including past 90 min', () => {
    const windows = coastingWindows(ride.totalElapsedSeconds);
    expect(windows[0]).toEqual([570, 600]);
    expect(windows.some(([s]) => s > 90 * 60)).toBe(true);
    for (const s of ride.samples) {
      const inWindow = windows.some(([a, b]) => s.elapsedSeconds >= a && s.elapsedSeconds < b);
      expect(isCoasting(s.elapsedSeconds)).toBe(inWindow);
      if (inWindow) expect([s.power, s.cadence]).toEqual([0, 0]);
      else expect(s.power).toBeGreaterThan(0);
      expect(s.heartRate).toBeGreaterThan(0);
    }
  });

  it('steps power in 5 minute plateaus and varies cadence and HR', () => {
    expect(stepBoundaries(ride.totalElapsedSeconds)[0]).toBe(300);
    expect(expectedAt(0).power).toBe(150);
    expect(expectedAt(299).power).toBe(150);
    expect(expectedAt(300).power).toBe(180);
    expect(new Set(ride.samples.map((s) => s.power)).size).toBeGreaterThan(8);
    expect(new Set(ride.samples.map((s) => s.cadence)).size).toBeGreaterThan(15);
    expect(ride.samples[ride.samples.length - 1].heartRate!).toBeGreaterThan(ride.samples[0].heartRate!);
    expect(ride.summary.maxHeartRate!).toBeLessThanOrEqual(185);
  });

  it('works with the shared sampler and honours options', () => {
    expect(sampleAtElapsedSeconds(ride, 100)?.power).toBe(150);
    const short = generateSyntheticRide({ durationSeconds: 60, sampleIntervalSeconds: 5 });
    expect(short.sampleCount).toBe(13);
    expect(() => generateSyntheticRide({ durationSeconds: 0 })).toThrow();
  });
});
