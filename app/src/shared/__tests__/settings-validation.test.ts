import { describe, it, expect } from 'vitest';
import {
  DEFAULT_ANT_DEVICE_IDS,
  isValidAntDeviceId,
  validateAntDeviceIds,
  resolveAntDeviceIds,
  parseDeviceIdInput,
  validateOutputDir,
  ID_FIELDS,
  idsToText,
  parseIdTexts,
} from '../settings-validation';

describe('ANT+ device IDs', () => {
  it('accepts the defaults', () => {
    expect(validateAntDeviceIds(DEFAULT_ANT_DEVICE_IDS)).toBeNull();
  });

  it('enforces integer 1-65535', () => {
    expect(isValidAntDeviceId(1)).toBe(true);
    expect(isValidAntDeviceId(65535)).toBe(true);
    for (const bad of [0, 65536, -1, 1.5, NaN, '5', null, undefined]) {
      expect(isValidAntDeviceId(bad)).toBe(false);
    }
  });

  it('rejects out-of-range and names the offending field', () => {
    expect(validateAntDeviceIds({ ...DEFAULT_ANT_DEVICE_IDS, heartRate: 0 })).toMatch(/Heart rate/);
  });

  it('rejects collisions between any two sensors', () => {
    expect(validateAntDeviceIds({ power: 5, heartRate: 5, cadence: 6 })).toMatch(/different/);
    expect(validateAntDeviceIds({ power: 5, heartRate: 6, cadence: 5 })).toMatch(/different/);
    expect(validateAntDeviceIds({ power: 4, heartRate: 6, cadence: 6 })).toMatch(/different/);
  });

  it('rejects non-objects', () => {
    expect(validateAntDeviceIds(undefined)).not.toBeNull();
    expect(validateAntDeviceIds(null)).not.toBeNull();
    expect(validateAntDeviceIds('x')).not.toBeNull();
  });

  it('resolve falls back to defaults for any bad stored value', () => {
    expect(resolveAntDeviceIds(undefined)).toEqual(DEFAULT_ANT_DEVICE_IDS);
    expect(resolveAntDeviceIds({ power: 1, heartRate: 1, cadence: 2 })).toEqual(
      DEFAULT_ANT_DEVICE_IDS
    );
    expect(resolveAntDeviceIds({ power: 1, heartRate: 2, cadence: 3 })).toEqual({
      power: 1,
      heartRate: 2,
      cadence: 3,
    });
  });

  it('parses input text strictly', () => {
    expect(parseDeviceIdInput(' 123 ')).toBe(123);
    expect(Number.isNaN(parseDeviceIdInput(''))).toBe(true);
    expect(Number.isNaN(parseDeviceIdInput('1.5'))).toBe(true);
    expect(Number.isNaN(parseDeviceIdInput('abc'))).toBe(true);
  });
});

describe('validateOutputDir', () => {
  const ok = { exists: true, isDirectory: true, writable: true };
  it('accepts a writable directory', () => {
    expect(validateOutputDir('/out', ok)).toBeNull();
  });
  it('rejects empty / non-string', () => {
    expect(validateOutputDir('', ok)).not.toBeNull();
    expect(validateOutputDir(undefined, ok)).not.toBeNull();
  });
  it('rejects missing, non-directory and unwritable', () => {
    expect(validateOutputDir('/x', { ...ok, exists: false })).toMatch(/does not exist/);
    expect(validateOutputDir('/x', null)).toMatch(/does not exist/);
    expect(validateOutputDir('/x', { ...ok, isDirectory: false })).toMatch(/not a folder/);
    expect(validateOutputDir('/x', { ...ok, writable: false })).toMatch(/not writable/);
  });
});

describe('ID text helpers', () => {
  it('lists the three fields in order', () => {
    expect(ID_FIELDS.map((f) => f.key)).toEqual(['power', 'heartRate', 'cadence']);
  });
  it('round-trips ids through text', () => {
    expect(idsToText(DEFAULT_ANT_DEVICE_IDS)).toEqual({
      power: '12345',
      heartRate: '12346',
      cadence: '12347',
    });
    expect(parseIdTexts(idsToText(DEFAULT_ANT_DEVICE_IDS))).toEqual(DEFAULT_ANT_DEVICE_IDS);
  });
  it('maps bad text to NaN', () => {
    const r = parseIdTexts({ power: '', heartRate: 'x1', cadence: ' 7 ' });
    expect(r.power).toBeNaN();
    expect(r.heartRate).toBeNaN();
    expect(r.cadence).toBe(7);
  });
});
