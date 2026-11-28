/**
 * Deterministic synthetic ride for the ANT+ long-run hardware validation
 * (docs/findings/ant-validated-broadcast.md).
 *
 * Pure: no randomness, no clock, no I/O. The same options always produce the
 * same ride, so every expected value is known at every moment and a human can
 * compare a receiver against `expectedAt()` (or just the generated samples).
 *
 * Shape (defaults): 1 Hz samples for 2 h 5 min.
 *  - Power steps through a fixed level table every SYNTHETIC_STEP_SECONDS (5 min).
 *  - Cadence is a per-step base plus a slow +-3 rpm triangle wave.
 *  - Heart rate climbs slowly with elapsed time and follows the power level.
 *  - A 0 W coasting window (cadence 0, HR keeps going) starts every
 *    SYNTHETIC_COAST_PERIOD_SECONDS and lasts SYNTHETIC_COAST_SECONDS.
 * All channel values are integers, so receiver comparisons are unambiguous.
 */

import type { RideData, RideSample } from './ride-data';

export const SYNTHETIC_STEP_SECONDS = 300;
export const SYNTHETIC_COAST_PERIOD_SECONDS = 600;
/** Coast starts 30 s before each 10 min mark. */
export const SYNTHETIC_COAST_OFFSET_SECONDS = 570;
export const SYNTHETIC_COAST_SECONDS = 30;
/** Default length: comfortably past the 90 min mark Known Gap 4 is about, and >= 2 h. */
export const SYNTHETIC_DEFAULT_DURATION_SECONDS = 7500;
/** Fixed start so output is identical across runs and machines (2025-01-01T08:00:00Z). */
export const SYNTHETIC_START_TIMESTAMP = Date.UTC(2025, 0, 1, 8, 0, 0);

const POWER_LEVELS = [150, 180, 210, 240, 270, 200, 320, 160, 230, 260, 190, 300] as const;
const CADENCE_BASE = [82, 85, 88, 90, 93, 86, 98, 80, 89, 92, 84, 96] as const;

export interface SyntheticRideOptions {
  durationSeconds?: number;
  /** Sample spacing; 1 s matches the real fixture's recording rate. */
  sampleIntervalSeconds?: number;
  startTimestamp?: number;
}

export interface ExpectedValues {
  power: number;
  cadence: number;
  heartRate: number;
  coasting: boolean;
}

/** True while the scheduled 0 W coasting window covers `t`. */
export function isCoasting(t: number): boolean {
  const phase = t % SYNTHETIC_COAST_PERIOD_SECONDS;
  return (
    phase >= SYNTHETIC_COAST_OFFSET_SECONDS &&
    phase < SYNTHETIC_COAST_OFFSET_SECONDS + SYNTHETIC_COAST_SECONDS
  );
}

/** The scheduled coasting windows `[start, end)` that fall inside `durationSeconds`. */
export function coastingWindows(durationSeconds: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let k = 0; ; k++) {
    const start = k * SYNTHETIC_COAST_PERIOD_SECONDS + SYNTHETIC_COAST_OFFSET_SECONDS;
    if (start >= durationSeconds) break;
    out.push([start, Math.min(start + SYNTHETIC_COAST_SECONDS, durationSeconds)]);
  }
  return out;
}

/** Times of every power step change inside the ride (excluding t=0). */
export function stepBoundaries(durationSeconds: number): number[] {
  const out: number[] = [];
  for (let t = SYNTHETIC_STEP_SECONDS; t < durationSeconds; t += SYNTHETIC_STEP_SECONDS) out.push(t);
  return out;
}

/** The exact value the ride holds at second `t` (fractions floor to the whole second). */
export function expectedAt(t: number): ExpectedValues {
  const second = Math.floor(t);
  const level = Math.floor(second / SYNTHETIC_STEP_SECONDS) % POWER_LEVELS.length;
  const coasting = isCoasting(second);
  // Triangle wave, period 120 s, range -1..1.
  const tri = Math.abs(((second % 120) / 120) * 4 - 2) - 1;
  const heartRate = Math.min(
    185,
    110 + Math.floor(second / 150) + Math.floor((POWER_LEVELS[level] - 150) / 10)
  );
  return {
    power: coasting ? 0 : POWER_LEVELS[level],
    cadence: coasting ? 0 : CADENCE_BASE[level] + Math.round(tri * 3),
    heartRate,
    coasting,
  };
}

export function generateSyntheticRide(options: SyntheticRideOptions = {}): RideData {
  const duration = options.durationSeconds ?? SYNTHETIC_DEFAULT_DURATION_SECONDS;
  const interval = options.sampleIntervalSeconds ?? 1;
  const startTimestamp = options.startTimestamp ?? SYNTHETIC_START_TIMESTAMP;
  if (!(duration > 0) || !(interval > 0)) {
    throw new Error('durationSeconds and sampleIntervalSeconds must be positive');
  }

  const samples: RideSample[] = [];
  let powerSum = 0;
  let maxPower = 0;
  let hrSum = 0;
  let maxHr = 0;
  let cadSum = 0;
  let cadCount = 0;
  let maxCad = 0;
  const count = Math.floor(duration / interval) + 1;
  for (let i = 0; i < count; i++) {
    const t = i * interval;
    const v = expectedAt(t);
    samples.push({
      elapsedSeconds: t,
      timestamp: startTimestamp + t * 1000,
      power: v.power,
      cadence: v.cadence,
      heartRate: v.heartRate,
      speed: null,
      altitude: null,
      distance: null,
      temperature: null,
    });
    powerSum += v.power;
    maxPower = Math.max(maxPower, v.power);
    hrSum += v.heartRate;
    maxHr = Math.max(maxHr, v.heartRate);
    if (v.cadence > 0) {
      cadSum += v.cadence;
      cadCount++;
    }
    maxCad = Math.max(maxCad, v.cadence);
  }
  const lastT = samples[samples.length - 1].elapsedSeconds;

  return {
    startTimestamp,
    totalElapsedSeconds: lastT,
    movingTimeSeconds: lastT,
    sampleCount: samples.length,
    channels: {
      power: true,
      cadence: true,
      heartRate: true,
      speed: false,
      altitude: false,
      distance: false,
      temperature: false,
    },
    summary: {
      avgPower: powerSum / samples.length,
      maxPower,
      normalizedPower: null,
      avgHeartRate: hrSum / samples.length,
      maxHeartRate: maxHr,
      avgCadence: cadCount ? cadSum / cadCount : null,
      maxCadence: maxCad,
      avgSpeed: null,
      maxSpeed: null,
      totalDistance: null,
      totalElevationGain: null,
    },
    samples,
  };
}
