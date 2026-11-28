/**
 * Plugin pack discovery model (#42) — pure logic shared by the main process
 * (which scans disk and serves pages) and the renderer (which lists packs).
 * No fs, no Electron. The contract itself lives in plugin-contract.ts.
 */

import { isSafeRelativePath, validateManifest } from './plugin-contract';
import type { ComponentManifest, PackManifest } from './plugin-contract';

/** Privileged custom scheme that serves plugin pages: `fitcast-plugin://<pack-id>/<path>`. */
export const PLUGIN_SCHEME = 'fitcast-plugin';

export type PackSource = 'builtin' | 'user';

export interface DiscoveredPack {
  /** Folder name under the root; also the URL host, so it must equal the manifest id. */
  dirName: string;
  source: PackSource;
  /** Absolute pack folder. */
  dir: string;
  /** Manifest id when readable, otherwise the folder name. */
  id: string;
  name: string;
  status: 'ok' | 'invalid';
  /** Why the pack was rejected; empty when `status` is `ok`. */
  errors: string[];
  /** Present only when `status` is `ok`. */
  manifest?: PackManifest;
}

export interface DiscoveryResult {
  packs: DiscoveredPack[];
}

type PackBase = Pick<DiscoveredPack, 'dirName' | 'source' | 'dir'>;

/** URL a renderer window loads for a component page. */
export function buildPluginUrl(packId: string, entry: string): string {
  return `${PLUGIN_SCHEME}://${packId.toLowerCase()}/${entry
    .split('/')
    .map(encodeURIComponent)
    .join('/')}`;
}

export type ParsedPluginUrl =
  | { ok: true; packId: string; relPath: string }
  | { ok: false; reason: string };

/**
 * Split a `fitcast-plugin://<pack-id>/<path>` URL. Refuses anything whose
 * decoded path is not a plain relative path (`..`, encoded separators, drive
 * letters, backslashes, empty segments). Hosts are lowercased by Chromium for
 * standard schemes, so `packId` is always lowercase.
 */
export function parsePluginUrl(url: string): ParsedPluginUrl {
  const prefix = `${PLUGIN_SCHEME}://`;
  if (!url.toLowerCase().startsWith(prefix)) return { ok: false, reason: 'Wrong scheme' };
  const rest = url.slice(prefix.length).replace(/[?#].*$/s, '');
  const slash = rest.indexOf('/');
  if (slash <= 0) return { ok: false, reason: 'URL has no pack id or path' };
  const packId = rest.slice(0, slash).toLowerCase();
  let segments: string[];
  try {
    segments = rest
      .slice(slash + 1)
      .split('/')
      .map(decodeURIComponent);
  } catch {
    return { ok: false, reason: 'Malformed percent-encoding' };
  }
  // An encoded %2F or %5C would smuggle a separator past the per-segment split.
  if (segments.some((s) => s.includes('/') || s.includes('\\')))
    return { ok: false, reason: 'Encoded path separator' };
  const relPath = segments.join('/');
  if (!isSafeRelativePath(relPath)) return { ok: false, reason: 'Path escapes the pack folder' };
  return { ok: true, packId, relPath };
}

/** A pack that could not even be read from disk. */
export function unreadablePack(base: PackBase, error: string): DiscoveredPack {
  return { ...base, id: base.dirName, name: base.dirName, status: 'invalid', errors: [error] };
}

/**
 * Parse and validate one pack's manifest text. Malformed JSON and contract
 * violations become an `invalid` pack carrying the reasons; nothing throws.
 */
export function evaluateManifestText(base: PackBase, manifestText: string): DiscoveredPack {
  let raw: unknown;
  try {
    raw = JSON.parse(manifestText.replace(/^﻿/, ''));
  } catch (e) {
    return unreadablePack(base, `manifest.json is not valid JSON: ${(e as Error).message}`);
  }
  const result = validateManifest(raw);
  if (!result.ok) {
    const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as {
      id?: unknown;
      name?: unknown;
    };
    const id = typeof rec.id === 'string' && rec.id ? rec.id : base.dirName;
    const name = typeof rec.name === 'string' && rec.name ? rec.name : id;
    return { ...base, id, name, status: 'invalid', errors: result.errors };
  }
  const { manifest } = result;
  if (manifest.id.toLowerCase() !== base.dirName.toLowerCase()) {
    return {
      ...base,
      id: manifest.id,
      name: manifest.name,
      status: 'invalid',
      errors: [`Folder name "${base.dirName}" must match the manifest id "${manifest.id}"`],
    };
  }
  return { ...base, id: manifest.id, name: manifest.name, status: 'ok', errors: [], manifest };
}

/** Mark a pack invalid with extra errors (e.g. a missing entry file). */
export function failPack(pack: DiscoveredPack, errors: string[]): DiscoveredPack {
  if (errors.length === 0) return pack;
  return {
    dirName: pack.dirName,
    source: pack.source,
    dir: pack.dir,
    id: pack.id,
    name: pack.name,
    status: 'invalid',
    errors: [...pack.errors, ...errors],
  };
}

/**
 * Enforce pack id uniqueness across all roots (case-insensitive, matching the
 * URL host). The first pack in input order keeps the id — callers pass built-ins
 * first so a user pack cannot shadow one; later duplicates are reported.
 */
export function enforceUniquePackIds(packs: DiscoveredPack[]): DiscoveredPack[] {
  const owner = new Map<string, DiscoveredPack>();
  return packs.map((p) => {
    if (p.status !== 'ok') return p;
    const key = p.id.toLowerCase();
    const first = owner.get(key);
    if (!first) {
      owner.set(key, p);
      return p;
    }
    return failPack(p, [
      `Duplicate pack id "${p.id}": already provided by the ${first.source} pack at ${first.dir}`,
    ]);
  });
}

export type ComponentResolution =
  | { status: 'resolved'; pack: DiscoveredPack; component: ComponentManifest }
  | { status: 'unresolved'; pluginId: string; componentId: string; reason: string };

/**
 * Resolve a grid row's persisted `pluginId` + `componentId`. Never drops the
 * row: when the pack or component is gone it returns the wanted ids and why,
 * so the UI can show the row in an unresolved state.
 */
export function resolveComponent(
  discovery: DiscoveryResult,
  pluginId: string,
  componentId: string,
): ComponentResolution {
  const unresolved = (reason: string): ComponentResolution => ({
    status: 'unresolved',
    pluginId,
    componentId,
    reason,
  });
  const pack = discovery.packs.find((p) => p.id.toLowerCase() === pluginId.toLowerCase());
  if (!pack) return unresolved(`Plugin pack "${pluginId}" was not found`);
  if (pack.status !== 'ok' || !pack.manifest)
    return unresolved(`Plugin pack "${pluginId}" is invalid: ${pack.errors.join('; ')}`);
  const component = pack.manifest.components.find((c) => c.id === componentId);
  if (!component) return unresolved(`Plugin pack "${pluginId}" has no component "${componentId}"`);
  return { status: 'resolved', pack, component };
}
