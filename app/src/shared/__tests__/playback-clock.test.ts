import { describe, it, expect } from 'vitest';
import { normalizeSpeed, rideTimeAt, wallSecondsFor } from '../playback-clock';

describe('playback clock', () => {
  it('advances ride time at N x wall time', () => {
    expect(rideTimeAt(100, 1000, 1)).toBe(101);
    expect(rideTimeAt(100, 1000, 10)).toBe(110);
    expect(rideTimeAt(0, 250, 5)).toBeCloseTo(1.25);
  });
  it('steps 4 Hz ticks by speed/4 ride seconds', () => {
    expect(rideTimeAt(0, 500, 10) - rideTimeAt(0, 250, 10)).toBeCloseTo(2.5);
  });
  it('never goes before the start offset', () => {
    expect(rideTimeAt(50, -100, 2)).toBe(50);
  });
  it('computes wall duration', () => {
    expect(wallSecondsFor(600, 5)).toBe(120);
  });
  it('normalizes unsupported speeds to 1', () => {
    expect(normalizeSpeed(5)).toBe(5);
    expect(normalizeSpeed(3)).toBe(1);
    expect(normalizeSpeed('2')).toBe(1);
    expect(normalizeSpeed(undefined)).toBe(1);
  });
});
