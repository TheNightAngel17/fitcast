/**
 * Plugin hosting (#42): scans the built-in and user pack roots and serves their
 * files over the privileged `fitcast-plugin://` scheme. The protocol handler is
 * the single place path traversal is refused.
 */

import { app, protocol } from 'electron';
import type { Session } from 'electron';
import { promises as fsp } from 'fs';
import { extname, isAbsolute, join, relative } from 'path';
import { PLUGIN_SCHEME, parsePluginUrl } from '../../shared/plugin-discovery';
import type { DiscoveryResult } from '../../shared/plugin-discovery';
import { discoverPacks, resolveInsidePack } from './plugin-loader';
import type { PluginFs } from './plugin-loader';

/**
 * Policy for served pages: no network (connect-src 'self' reaches only the
 * plugin's own files), no frames/forms/base, scripts only from the pack — no
 * inline script or eval. Plugin windows must also run with no preload,
 * nodeIntegration off and sandbox on, so they get no Node or filesystem.
 */
export const PLUGIN_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' data: blob:",
  "connect-src 'self'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
};

// Electron's patched fs reads through asar transparently, so built-ins need no special case.
const nodeFs: PluginFs = {
  async listDirs(dir) {
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory()).map((e) => e.name);
  },
  readText: (file) => fsp.readFile(file, 'utf8'),
  async isFile(file) {
    try {
      return (await fsp.stat(file)).isFile();
    } catch {
      return false;
    }
  },
};

/** Must run before `app` is ready. */
export function registerPluginScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: PLUGIN_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true },
    },
  ]);
}

export class PluginHost {
  private discovery: DiscoveryResult = { packs: [] };

  /** Built-ins live in the app bundle (inside the asar when packaged), user packs in userData. */
  private roots(): Array<{ source: 'builtin' | 'user'; dir: string }> {
    return [
      { source: 'builtin', dir: join(app.getAppPath(), 'resources', 'plugins') },
      { source: 'user', dir: join(app.getPath('userData'), 'plugins') },
    ];
  }

  /** Re-scan both roots and re-read every manifest. */
  async reload(): Promise<DiscoveryResult> {
    this.discovery = await discoverPacks(this.roots(), nodeFs);
    return this.discovery;
  }

  list(): DiscoveryResult {
    return this.discovery;
  }

  /** Install the scheme handler; call after app ready. */
  registerProtocol(session: Session): void {
    session.protocol.handle(PLUGIN_SCHEME, (request) => this.serve(request.url));
  }

  private async serve(url: string): Promise<Response> {
    const fail = (status: number, msg: string): Response =>
      new Response(msg, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

    const parsed = parsePluginUrl(url);
    if (!parsed.ok) return fail(403, parsed.reason);
    const pack = this.discovery.packs.find(
      (p) => p.status === 'ok' && p.id.toLowerCase() === parsed.packId,
    );
    if (!pack) return fail(404, `Unknown plugin pack "${parsed.packId}"`);
    const file = resolveInsidePack(pack.dir, parsed.relPath);
    if (!file) return fail(403, 'Path escapes the pack folder');
    try {
      // A symlink inside a user pack could point outside it; check the real path too.
      const [realPack, realFile] = await Promise.all([fsp.realpath(pack.dir), fsp.realpath(file)]);
      const rel = relative(realPack, realFile);
      if (rel === '' || rel.startsWith('..') || isAbsolute(rel))
        return fail(403, 'Path escapes the pack folder');
      const body = await fsp.readFile(realFile);
      return new Response(body, {
        headers: {
          'Content-Type': MIME[extname(realFile).toLowerCase()] ?? 'application/octet-stream',
          'Content-Security-Policy': PLUGIN_CSP,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
        },
      });
    } catch {
      return fail(404, 'Not found');
    }
  }
}
