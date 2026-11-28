import { describe, it, expect } from 'vitest';
import {
  DEFAULT_BASE_NAME,
  DEFAULT_ROW_WIDTH,
  createRow,
  resolveBaseName,
  resolveRow,
  resolveRows,
  resolveResolution,
  resolveRenderSettings,
  sanitizeOptions,
  sanitizeRenderSettingsPatch,
  validateBaseName,
  validateRowSuffixes,
  validateSuffix,
} from '../render-settings';
import { DEFAULT_FRAME_RATE_ID, DEFAULT_RENDER_FORMAT_ID } from '../render-formats';

const row = {
  pluginId: 'basic',
  componentId: 'power',
  width: 600,
  height: 338,
  suffix: 'power',
  options: { color: '#fff', n: 3, on: true },
};

describe('resolveBaseName / validateBaseName', () => {
  it('keeps a good name', () => expect(resolveBaseName('my-ride')).toBe('my-ride'));
  it.each([undefined, null, 5, '', '   ', '...', 'CON', {}])('defaults for %j', (v) => {
    expect(resolveBaseName(v)).toBe(DEFAULT_BASE_NAME);
  });
  it('replaces illegal characters', () => expect(resolveBaseName('a/b:c')).toBe('a_b_c'));
  it('validates typed input', () => {
    expect(validateBaseName('ok')).toBeNull();
    expect(validateBaseName('')).not.toBeNull();
    expect(validateBaseName('a/b')).not.toBeNull();
    expect(validateBaseName('nul')).not.toBeNull();
    expect(validateBaseName(3)).not.toBeNull();
  });
});

describe('resolveResolution', () => {
  it('keeps valid, falls back per dimension', () => {
    expect(resolveResolution({ width: 1280, height: 720 })).toEqual({ width: 1280, height: 720 });
    expect(resolveResolution({ width: 'x', height: 720 })).toEqual({ width: 1920, height: 720 });
    expect(resolveResolution({ width: -4, height: 1e9 })).toEqual({ width: 1920, height: 1080 });
  });
  it.each([undefined, null, 'big', []])('defaults for %j', (v) => {
    expect(resolveResolution(v)).toEqual({ width: 1920, height: 1080 });
  });
});

describe('sanitizeOptions', () => {
  it('keeps primitives only', () => {
    expect(sanitizeOptions({ a: 1, b: 'x', c: false, d: null, e: {}, f: NaN, g: [1] })).toEqual({
      a: 1,
      b: 'x',
      c: false,
    });
  });
  it('tolerates non-objects', () => {
    expect(sanitizeOptions(undefined)).toEqual({});
    expect(sanitizeOptions([1])).toEqual({});
  });
});

describe('resolveRow(s)', () => {
  it('round-trips a valid row', () => expect(resolveRow(row)).toEqual(row));
  it('preserves rows whatever their ids (unresolved plugins are not dropped)', () => {
    const r = { ...row, pluginId: 'uninstalled-pack', componentId: 'gone' };
    expect(resolveRows([r])).toEqual([r]);
  });
  it('fixes bad numbers and strings without dropping the row', () => {
    const r = resolveRow({ pluginId: 'p', componentId: 'c', width: 'wide', height: -1, suffix: 4, options: 'x' });
    expect(r).toEqual({ pluginId: 'p', componentId: 'c', width: 1920, height: 1080, suffix: '', options: {} });
  });
  it('uses the default width for a bad width and derives an even height', () => {
    const r = resolveRow({ pluginId: 'p', componentId: 'c', width: NaN }, 601)!;
    expect(r.width % 2).toBe(0);
    expect(r.height % 2).toBe(0);
  });
  it('rounds fractional sizes', () => {
    expect(resolveRow({ ...row, width: 600.4 })!.width).toBe(600);
  });
  it.each([null, 3, 'x', [], {}, { pluginId: 'p' }, { pluginId: '', componentId: 'c' }, { pluginId: 1, componentId: 'c' }])(
    'rejects structural junk %j',
    (v) => expect(resolveRow(v)).toBeNull(),
  );
  it('non-array stored rows become []', () => {
    expect(resolveRows(undefined)).toEqual([]);
    expect(resolveRows({})).toEqual([]);
  });
  it('drops only the junk entries, keeping order', () => {
    const out = resolveRows([row, null, { ...row, suffix: 'b' }]);
    expect(out.map((r) => r.suffix)).toEqual(['power', 'b']);
  });
  it('does not alias stored objects', () => {
    const out = resolveRows([row])[0];
    out.options.n = 99;
    expect(row.options.n).toBe(3);
  });
});

describe('createRow', () => {
  it('derives height with the contract and pre-fills suffix', () => {
    const r = createRow(
      'basic',
      { id: 'power', sizing: 'scale', designWidth: 400, designHeight: 300, defaultSuffix: 'pwr' },
      601,
    );
    expect(r).toMatchObject({ pluginId: 'basic', componentId: 'power', width: 602, height: 452, suffix: 'pwr', options: {} });
  });
  it('responsive uses the design aspect and defaults to an empty suffix', () => {
    const r = createRow('p', { id: 'c', sizing: 'responsive', designWidth: 200, designHeight: 100 });
    expect(r.width).toBe(DEFAULT_ROW_WIDTH);
    expect(r.height).toBe(960);
    expect(r.suffix).toBe('');
  });
});

describe('resolveRenderSettings', () => {
  it('maps an empty/legacy store to defaults', () => {
    expect(resolveRenderSettings({})).toEqual({
      baseName: DEFAULT_BASE_NAME,
      codec: DEFAULT_RENDER_FORMAT_ID,
      fps: DEFAULT_FRAME_RATE_ID,
      resolution: { width: 1920, height: 1080 },
      rows: [],
    });
  });
  it("resolves a stored 'vp9' codec and a bare-number fps", () => {
    const s = resolveRenderSettings({ codec: 'vp9', fps: 30 });
    expect(s.codec).toBe('prores4444');
    expect(s.fps).toBe('30');
  });
  it('uses the stored resolution width for rows with a bad width', () => {
    const s = resolveRenderSettings({
      resolution: { width: 800, height: 600 },
      rows: [{ pluginId: 'p', componentId: 'c' }],
    });
    expect(s.rows[0].width).toBe(800);
  });
  it('survives garbage everywhere', () => {
    expect(() =>
      resolveRenderSettings({ baseName: {}, codec: [], fps: 'x', resolution: 7, rows: 'no' }),
    ).not.toThrow();
  });
});

describe('sanitizeRenderSettingsPatch', () => {
  it('only carries keys that were present, each resolved', () => {
    expect(sanitizeRenderSettingsPatch({ codec: 'vp9', evil: 1 })).toEqual({ codec: 'prores4444' });
    expect(sanitizeRenderSettingsPatch({ baseName: 'a/b' })).toEqual({ baseName: 'a_b' });
  });
  it('sanitizes rows', () => {
    expect(sanitizeRenderSettingsPatch({ rows: [row, 5] }).rows).toEqual([row]);
  });
  it('ignores non-objects', () => {
    expect(sanitizeRenderSettingsPatch(null)).toEqual({});
    expect(sanitizeRenderSettingsPatch('x')).toEqual({});
  });
});

describe('suffix validation', () => {
  it('flags empty and illegal suffixes', () => {
    expect(validateSuffix('power')).toBeNull();
    expect(validateSuffix('')).not.toBeNull();
    expect(validateSuffix('  ')).not.toBeNull();
    expect(validateSuffix('a\\b')).not.toBeNull();
    expect(validateSuffix(undefined)).not.toBeNull();
  });
  it('flags both rows of a duplicate, case-insensitively', () => {
    const res = validateRowSuffixes([{ suffix: 'Power' }, { suffix: 'hr' }, { suffix: 'power ' }]);
    expect(res[0]).not.toBeNull();
    expect(res[1]).toBeNull();
    expect(res[2]).not.toBeNull();
  });
  it('is clean when unique', () => {
    expect(validateRowSuffixes([{ suffix: 'a' }, { suffix: 'b' }])).toEqual([null, null]);
    expect(validateRowSuffixes([])).toEqual([]);
  });
});
