import { describe, it, expect } from 'vitest';
import { join, resolve } from 'path';
import { discoverPacks, resolveInsidePack } from '../plugin-loader';
import type { PluginFs } from '../plugin-loader';

/** In-memory fs: map of absolute path -> contents. */
function memFs(files: Record<string, string>): PluginFs {
  const norm = (p: string): string => p.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '');
  const map = new Map(Object.entries(files).map(([k, v]) => [norm(k), v]));
  return {
    async listDirs(dir) {
      const d = norm(dir) + '/';
      const names = new Set<string>();
      for (const k of map.keys()) if (k.startsWith(d)) names.add(k.slice(d.length).split('/')[0]);
      if (names.size === 0) throw new Error('ENOENT');
      return [...names];
    },
    async readText(f) {
      const v = map.get(norm(f));
      if (v === undefined) throw Object.assign(new Error('nf'), { code: 'ENOENT' });
      return v;
    },
    async isFile(f) {
      return map.has(norm(f));
    },
  };
}

const manifest = (id: string, entry = 'gauge.html'): string =>
  JSON.stringify({
    apiVersion: 1,
    id,
    name: id,
    version: '1.0.0',
    components: [{ id: 'g', name: 'G', entry, designWidth: 100, designHeight: 100 }],
  });

const B = join('/app', 'resources', 'plugins');
const U = join('/ud', 'plugins');
const roots = [
  { source: 'builtin' as const, dir: B },
  { source: 'user' as const, dir: U },
];

describe('discoverPacks', () => {
  it('loads built-in and user packs through the same path', async () => {
    const fs = memFs({
      [join(B, 'a', 'manifest.json')]: manifest('a'),
      [join(B, 'a', 'gauge.html')]: '',
      [join(U, 'b', 'manifest.json')]: manifest('b'),
      [join(U, 'b', 'gauge.html')]: '',
    });
    const { packs } = await discoverPacks(roots, fs);
    expect(packs.map((p) => [p.id, p.source, p.status])).toEqual([
      ['a', 'builtin', 'ok'],
      ['b', 'user', 'ok'],
    ]);
  });

  it('reports malformed, invalid, missing-entry and mismatched packs without throwing', async () => {
    const fs = memFs({
      [join(U, 'bad-json', 'manifest.json')]: '{nope',
      [join(U, 'no-manifest', 'readme.txt')]: 'x',
      [join(U, 'old', 'manifest.json')]: JSON.stringify({ apiVersion: 9, id: 'old' }),
      [join(U, 'noentry', 'manifest.json')]: manifest('noentry'),
      [join(U, 'wrongname', 'manifest.json')]: manifest('other'),
      [join(U, 'escape', 'manifest.json')]: manifest('escape', '../x.html'),
    });
    const { packs } = await discoverPacks(roots, fs);
    expect(packs).toHaveLength(6);
    expect(packs.every((p) => p.status === 'invalid' && p.errors.length > 0)).toBe(true);
    const by = (id: string) => packs.find((p) => p.dirName === id)!;
    expect(by('bad-json').errors[0]).toMatch(/not valid JSON/);
    expect(by('no-manifest').errors[0]).toMatch(/No manifest.json/);
    expect(by('old').errors[0]).toMatch(/9.*1/);
    expect(by('noentry').errors[0]).toMatch(/does not exist/);
    expect(by('wrongname').errors[0]).toMatch(/must match/);
    expect(by('escape').errors.join()).toMatch(/entry/);
  });

  it('rejects a duplicate pack id; built-in wins over user', async () => {
    const fs = memFs({
      [join(B, 'dup', 'manifest.json')]: manifest('dup'),
      [join(B, 'dup', 'gauge.html')]: '',
      [join(U, 'dup', 'manifest.json')]: manifest('dup'),
      [join(U, 'dup', 'gauge.html')]: '',
    });
    const { packs } = await discoverPacks(roots, fs);
    expect(packs[0].status).toBe('ok');
    expect(packs[1].status).toBe('invalid');
    expect(packs[1].errors[0]).toMatch(/Duplicate pack id/);
  });

  it('treats a missing root as empty', async () => {
    expect((await discoverPacks(roots, memFs({}))).packs).toEqual([]);
  });
});

describe('resolveInsidePack', () => {
  it('allows inside paths and refuses escapes', () => {
    const dir = join('/p', 'pack');
    expect(resolveInsidePack(dir, 'a/b.html')).toBe(resolve(dir, 'a', 'b.html'));
    expect(resolveInsidePack(dir, '../x')).toBeNull();
    expect(resolveInsidePack(dir, 'a/../../x')).toBeNull();
    expect(resolveInsidePack(dir, '/etc/passwd')).toBeNull();
    expect(resolveInsidePack(dir, '')).toBeNull();
  });
});
