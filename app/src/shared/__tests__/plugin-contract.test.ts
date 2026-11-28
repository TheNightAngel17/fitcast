import { describe, it, expect } from 'vitest';
import {
  PLUGIN_API_VERSION,
  validateManifest,
  roundToEven,
  resolveOutputSize,
  resolveOptions,
  isSafeRelativePath,
} from '../plugin-contract';

/* eslint-disable @typescript-eslint/no-explicit-any */
function manifest(): Record<string, any> {
  return {
    apiVersion: 1,
    id: 'fitcast.basic-set-1',
    name: 'Basic Set 1',
    version: '1.0.0',
    components: [
      {
        id: 'power-gauge',
        name: 'Power Gauge',
        entry: 'power-gauge/index.html',
        designWidth: 400,
        designHeight: 400,
        sizing: 'scale',
        defaultSuffix: 'power',
        options: [
          { key: 'maxWatts', type: 'number', label: 'Dial maximum (W)', default: 800 },
          { key: 'accent', type: 'color', label: 'Accent', default: '#00d4ff' },
        ],
      },
    ],
  };
}

function errorsOf(m: unknown): string[] {
  const r = validateManifest(m);
  if (r.ok) throw new Error('expected failure');
  return r.errors;
}

describe('validateManifest', () => {
  it('accepts the example manifest', () => {
    expect(validateManifest(manifest()).ok).toBe(true);
  });

  it('defaults sizing to scale and options to empty', () => {
    const m = manifest();
    delete m.components[0].sizing;
    delete m.components[0].options;
    const r = validateManifest(m);
    if (!r.ok) throw new Error(r.errors.join('; '));
    expect(r.manifest.components[0].sizing).toBe('scale');
    expect(r.manifest.components[0].options).toEqual([]);
  });

  it('names both versions on apiVersion mismatch and reports nothing else', () => {
    const m = manifest();
    m.apiVersion = 2;
    m.components = 'garbage';
    const errors = errorsOf(m);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('apiVersion 2');
    expect(errors[0]).toContain(`apiVersion ${PLUGIN_API_VERSION}`);
  });

  it('rejects a missing apiVersion', () => {
    const m = manifest();
    delete m.apiVersion;
    expect(errorsOf(m)[0]).toContain('no "apiVersion"');
  });

  it('rejects non-objects', () => {
    expect(errorsOf(null)).toHaveLength(1);
    expect(errorsOf([])).toHaveLength(1);
  });

  it('requires components, unique ids and sane design sizes', () => {
    const m = manifest();
    m.components = [];
    expect(errorsOf(m).join()).toContain('"components"');

    const d = manifest();
    d.components.push({ ...d.components[0] });
    expect(errorsOf(d).join()).toContain('duplicate component id');

    const z = manifest();
    z.components[0].designWidth = 0;
    expect(errorsOf(z).join()).toContain('designWidth');
  });

  it('rejects unknown sizing and escaping entry paths', () => {
    const s = manifest();
    s.components[0].sizing = 'stretch';
    expect(errorsOf(s).join()).toContain('"sizing"');
    for (const entry of [
      '../x.html',
      '/abs.html',
      'C:\\x.html',
      'a/../../x.html',
      'http://evil/x.html',
      'file:///etc/x.html',
      'data:text/html,hi',
      'javascript:alert(1)',
      'a//b.html',
      'a/b/',
      './x.html',
      'a\\..\\x.html',
      '..\\x.html',
      'a/b\0.html',
    ]) {
      const m = manifest();
      m.components[0].entry = entry;
      expect(errorsOf(m).join()).toContain('"entry"');
    }
  });

  it('collects several errors in one pass', () => {
    const m = manifest();
    m.name = '';
    m.components[0].designHeight = -1;
    expect(errorsOf(m).length).toBeGreaterThanOrEqual(2);
  });

  describe('options', () => {
    const withOption = (o: unknown) => {
      const m = manifest();
      m.components[0].options = [o];
      return m;
    };
    it('accepts all five types', () => {
      const m = manifest();
      m.components[0].options = [
        { key: 'a', type: 'number', label: 'A', default: 1 },
        { key: 'b', type: 'enum', label: 'B', choices: ['x', 'y'], default: 'y' },
        { key: 'c', type: 'boolean', label: 'C', default: false },
        { key: 'd', type: 'color', label: 'D', default: '#fff' },
        { key: 'e', type: 'text', label: 'E', default: '' },
      ];
      expect(validateManifest(m).ok).toBe(true);
    });
    it('rejects unknown types', () => {
      expect(
        errorsOf(withOption({ key: 'a', type: 'range', label: 'A', default: 1 })).join(),
      ).toContain('"type" must be one of');
    });
    it('rejects defaults of the wrong type', () => {
      expect(
        errorsOf(withOption({ key: 'a', type: 'number', label: 'A', default: '1' })).join(),
      ).toContain('finite number');
      expect(
        errorsOf(withOption({ key: 'a', type: 'boolean', label: 'A', default: 1 })).join(),
      ).toContain('boolean');
      expect(
        errorsOf(withOption({ key: 'a', type: 'color', label: 'A', default: 'red' })).join(),
      ).toContain('hex colour');
    });
    it('requires enum default among choices', () => {
      expect(
        errorsOf(
          withOption({ key: 'a', type: 'enum', label: 'A', choices: ['x'], default: 'z' }),
        ).join(),
      ).toContain('one of the choices');
      expect(
        errorsOf(withOption({ key: 'a', type: 'enum', label: 'A', default: 'z' })).join(),
      ).toContain('"choices"');
    });
    it('rejects duplicate keys', () => {
      const m = manifest();
      m.components[0].options = [
        { key: 'a', type: 'text', label: 'A', default: '' },
        { key: 'a', type: 'text', label: 'A2', default: '' },
      ];
      expect(errorsOf(m).join()).toContain('duplicate key');
    });
  });
});

describe('roundToEven', () => {
  it('leaves even integers alone', () => {
    expect(roundToEven(400)).toEqual({ value: 400, requested: 400, adjusted: false });
  });
  it('reports rounding of odd and fractional values', () => {
    expect(roundToEven(401)).toEqual({ value: 402, requested: 401, adjusted: true });
    expect(roundToEven(300.4)).toMatchObject({ value: 300, adjusted: true });
  });
  it('never goes below 2', () => {
    expect(roundToEven(0).value).toBe(2);
  });
});

describe('resolveOutputSize', () => {
  const scale = { sizing: 'scale' as const, designWidth: 400, designHeight: 300 };
  it('scale derives height from aspect and sets deviceScaleFactor', () => {
    expect(resolveOutputSize(scale, 800)).toMatchObject({
      width: 800,
      height: 600,
      layoutWidth: 400,
      layoutHeight: 300,
      deviceScaleFactor: 2,
      adjusted: false,
    });
  });
  it('scale reports a rounded derived height', () => {
    const r = resolveOutputSize({ ...scale, designHeight: 301 }, 400);
    expect(r.height).toBe(302);
    expect(r.heightRounding).toMatchObject({ requested: 301, adjusted: true });
    expect(r.adjusted).toBe(true);
  });
  it('scale rounds an odd width and derives from the rounded width', () => {
    const r = resolveOutputSize(scale, 801);
    expect(r.width).toBe(802);
    expect(r.widthRounding.adjusted).toBe(true);
    expect(r.deviceScaleFactor).toBeCloseTo(802 / 400);
  });
  it('responsive uses both dimensions as the layout box', () => {
    expect(resolveOutputSize({ ...scale, sizing: 'responsive' }, 640, 359)).toMatchObject({
      width: 640,
      height: 360,
      layoutWidth: 640,
      layoutHeight: 360,
      deviceScaleFactor: 1,
      adjusted: true,
    });
  });
});

describe('isSafeRelativePath', () => {
  it('accepts plain relative paths', () => {
    expect(isSafeRelativePath('index.html')).toBe(true);
    expect(isSafeRelativePath('power-gauge/index.html')).toBe(true);
  });
  it('rejects schemes, backslashes and empty segments', () => {
    for (const p of ['', 'a:b', 'a\\b.html', 'a//b', '/a', 'a/', '.']) {
      expect(isSafeRelativePath(p)).toBe(false);
    }
  });
});

describe('resolveOptions', () => {
  const component = {
    options: [
      { key: 'max', label: 'Max', type: 'number' as const, default: 400 },
      { key: 'mode', label: 'Mode', type: 'enum' as const, choices: ['a', 'b'], default: 'a' },
      { key: 'show', label: 'Show', type: 'boolean' as const, default: true },
      { key: 'tint', label: 'Tint', type: 'color' as const, default: '#fff' },
      { key: 'title', label: 'Title', type: 'text' as const, default: 'Hi' },
    ],
  };
  it('returns defaults with no overrides', () => {
    expect(resolveOptions(component, undefined)).toEqual({
      max: 400,
      mode: 'a',
      show: true,
      tint: '#fff',
      title: 'Hi',
    });
  });
  it('overlays valid overrides', () => {
    const r = resolveOptions(component, {
      max: 250,
      mode: 'b',
      show: false,
      tint: '#000000',
      title: 'X',
    });
    expect(r).toEqual({ max: 250, mode: 'b', show: false, tint: '#000000', title: 'X' });
  });
  it('ignores unknown keys and falls back on wrong-typed values', () => {
    const r = resolveOptions(component, {
      nope: 1,
      max: '9',
      mode: 'zzz',
      show: 'yes',
      tint: 'red',
      title: 5,
    });
    expect(r).toEqual({ max: 400, mode: 'a', show: true, tint: '#fff', title: 'Hi' });
    expect('nope' in r).toBe(false);
    expect(resolveOptions(component, { max: NaN }).max).toBe(400);
  });
});
