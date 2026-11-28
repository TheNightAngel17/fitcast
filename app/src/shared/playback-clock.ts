/**
 * Pure time mapping for ANT+ playback.
 *
 * Broadcast cadence stays at spec (4 Hz, wall-clock); only ride time scales.
 * Each tick samples the ride at `startOffset + wallSeconds * speed`.
 */

export const PLAYBACK_SPEEDS = [1, 2, 5, 10] as const;
export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];

/** Coerce untrusted input to a supported speed; anything else becomes 1. */
export function normalizeSpeed(speed: unknown): PlaybackSpeed {
  return (PLAYBACK_SPEEDS as readonly unknown[]).includes(speed) ? (speed as PlaybackSpeed) : 1;
}

/** Ride-time position (seconds) after `wallMs` of wall-clock playback. */
export function rideTimeAt(startOffset: number, wallMs: number, speed: number): number {
  return startOffset + (Math.max(0, wallMs) / 1000) * speed;
}

/** Wall-clock seconds needed to play `rideSeconds` of ride at `speed`. */
export function wallSecondsFor(rideSeconds: number, speed: number): number {
  return rideSeconds / speed;
}
