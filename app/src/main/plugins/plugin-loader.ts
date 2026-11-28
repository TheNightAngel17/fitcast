/**
 * Plugin pack loading (#42). Electron-free so it is unit-testable: all disk
 * access goes through the injected `PluginFs`. Built-in and user roots are
 * scanned by the identical code path — only the `source` label differs.
 */

import { isAbsolute, join, relative, resolve, sep } from 'path';
import {
  enforceUniquePackIds,
  evaluateManifestText,
  failPack,
  unreadablePack,
} from '../../shared/plugin-discovery';
import type { DiscoveredPack, DiscoveryResult, PackSource } from '../../shared/plugin-discovery';

export interface PluginFs {
  /** Names of sub-folders of `dir`; throws if `dir` is missing. */
  listDirs(dir: string): Promise<string[]>;
  readText(file: string): Promise<string>;
  isFile(file: string): Promise<boolean>;
}

export interface PluginRoot {
  source: PackSource;
  dir: string;
}

/** Absolute path of `relPath` inside `packDir`, or null if it would escape it. */
export function resolveInsidePack(packDir: string, relPath: string): string | null {
  if (isAbsolute(relPath)) return null;
  const base = resolve(packDir);
  const target = resolve(base, relPath);
  const rel = relative(base, target);
  if (rel === '' || isAbsolute(rel) || rel.split(sep).includes('..')) return null;
  return target;
}

/** Scan every root (in order — put built-ins first) and validate each pack. Never throws. */
export async function discoverPacks(roots: PluginRoot[], fs: PluginFs): Promise<DiscoveryResult> {
  const found: DiscoveredPack[] = [];
  for (const root of roots) {
    let dirNames: string[];
    try {
      dirNames = (await fs.listDirs(root.dir)).sort((a, b) => a.localeCompare(b));
    } catch {
      continue; // root does not exist yet: no packs, not an error
    }
    for (const dirName of dirNames) {
      found.push(
        await loadPack({ source: root.source, dirName, dir: join(root.dir, dirName) }, fs),
      );
    }
  }
  return { packs: enforceUniquePackIds(found) };
}

async function loadPack(
  base: Pick<DiscoveredPack, 'dirName' | 'source' | 'dir'>,
  fs: PluginFs,
): Promise<DiscoveredPack> {
  let text: string;
  try {
    text = await fs.readText(join(base.dir, 'manifest.json'));
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    return unreadablePack(
      base,
      code === 'ENOENT'
        ? 'No manifest.json found in this folder'
        : `Could not read manifest.json: ${(e as Error).message}`,
    );
  }
  const pack = evaluateManifestText(base, text);
  if (pack.status !== 'ok' || !pack.manifest) return pack;

  const problems: string[] = [];
  for (const c of pack.manifest.components) {
    const file = resolveInsidePack(base.dir, c.entry);
    if (!file) problems.push(`Component "${c.id}": entry "${c.entry}" is outside the pack folder`);
    else if (!(await fs.isFile(file)))
      problems.push(`Component "${c.id}": entry "${c.entry}" does not exist`);
  }
  return failPack(pack, problems);
}
