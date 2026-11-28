import { describe, it, expect } from 'vitest';
import { buildPluginUrl, parsePluginUrl, resolveComponent, evaluateManifestText } from '../plugin-discovery';
import type { DiscoveryResult } from '../plugin-discovery';

describe('parsePluginUrl', () => {
  it('parses a normal URL and round-trips buildPluginUrl', () => {
    expect(parsePluginUrl('fitcast-plugin://my-pack/dir/a%20b.html?x=1#h')).toEqual({
      ok: true,
      packId: 'my-pack',
      relPath: 'dir/a b.html',
    });
    expect(parsePluginUrl(buildPluginUrl('My-Pack', 'dir/a b.html'))).toMatchObject({
      ok: true,
      packId: 'my-pack',
      relPath: 'dir/a b.html',
    });
  });
  it.each([
    'fitcast-plugin://p/../x',
    'fitcast-plugin://p/a/%2e%2e/x',
    'fitcast-plugin://p/a%2F..%2Fx',
    'fitcast-plugin://p/a%5Cb',
    'fitcast-plugin://p/C:/x',
    'fitcast-plugin://p/',
    'fitcast-plugin://p',
    'fitcast-plugin://p/%zz',
    'https://p/x',
  ])('refuses %s', (u) => {
    expect(parsePluginUrl(u).ok).toBe(false);
  });
});

const base = { dirName: 'p', source: 'user' as const, dir: '/u/p' };
const good = JSON.stringify({
  apiVersion: 1,
  id: 'p',
  name: 'P',
  version: '1',
  components: [{ id: 'c', name: 'C', entry: 'c.html', designWidth: 10, designHeight: 10 }],
});

describe('resolveComponent', () => {
  const d: DiscoveryResult = {
    packs: [evaluateManifestText(base, good), evaluateManifestText({ ...base, dirName: 'q', dir: '/u/q' }, '{')],
  };
  it('resolves, and reports unresolved with the wanted ids instead of dropping', () => {
    expect(resolveComponent(d, 'p', 'c').status).toBe('resolved');
    expect(resolveComponent(d, 'p', 'zz')).toMatchObject({ status: 'unresolved', pluginId: 'p', componentId: 'zz' });
    expect(resolveComponent(d, 'gone', 'c')).toMatchObject({ status: 'unresolved', pluginId: 'gone' });
    expect(resolveComponent(d, 'q', 'c').status).toBe('unresolved');
  });
});
