/**
 * FitCast — Electron main process.
 * Handles file I/O, .fit parsing, ANT+ broadcast, and render pipeline.
 */

import { app, BrowserWindow, ipcMain, dialog, session } from 'electron';
import { join, dirname } from 'path';
import { readFile, stat, writeFile, unlink } from 'fs/promises';
import { existsSync } from 'fs';
import { randomUUID } from 'crypto';
import log from 'electron-log/main';
import { parseFitFile } from '../shared/fit-parser';
import type { RideData } from '../shared/ride-data';
import { renderFormatById, validateDimensions, ffmpegEncodeArgs } from '../shared/render-formats';
import type { RenderFormatId, FrameRate } from '../shared/render-formats';
import {
  resolveAntDeviceIds,
  validateAntDeviceIds,
  validateOutputDir,
} from '../shared/settings-validation';
import type { OutputDirProbe } from '../shared/settings-validation';
import type { PlaybackSpeed } from '../shared/playback-clock';
import { AntBroadcaster } from './ant-broadcaster';
import { checkFfmpeg } from './ffmpeg-check';
import { SettingsStore } from './settings';
import { PluginHost, registerPluginScheme } from './plugins/plugin-host';

// Configure logging
log.transports.file.level = 'info';
log.transports.console.level = 'debug';
log.initialize();

let mainWindow: BrowserWindow | null = null;
let currentRideData: RideData | null = null;
const antBroadcaster = new AntBroadcaster(log);
const settings = new SettingsStore();
const pluginHost = new PluginHost();
registerPluginScheme(); // must run before app ready

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
    },
    title: 'FitCast',
    show: false,
  });

  // Restrictive CSP — only in production; dev server needs eval + inline for Vite HMR
  if (!process.env.ELECTRON_RENDERER_URL) {
    mainWindow.webContents.session.webRequest.onHeadersReceived(
      (details, callback) => {
        // Plugin pages carry their own stricter CSP (plugins/plugin-host.ts).
        if (details.url.startsWith('fitcast-plugin:')) return callback({});
        callback({
          responseHeaders: {
            ...details.responseHeaders,
            'Content-Security-Policy': [
              "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'",
            ],
          },
        });
      }
    );
  }

  // Block new windows / navigation
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (e) => e.preventDefault());

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show();
  });

  // Load renderer
  if (process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

app.whenReady().then(async () => {
  pluginHost.registerProtocol(session.defaultSession);
  await pluginHost.reload();
  registerIpcHandlers();
  createWindow();
});

app.on('window-all-closed', () => {
  antBroadcaster.stopAll();
  app.quit();
});

app.on('before-quit', () => {
  antBroadcaster.stopAll();
});

// ─── IPC Handlers ────────────────────────────────────────────────────

/** Probe a directory and return the validation problem, or null when it is usable. */
async function checkOutputDir(dir: unknown): Promise<string | null> {
  if (typeof dir !== 'string' || dir.trim().length === 0) return validateOutputDir(dir, null);
  const probe: OutputDirProbe = { exists: false, isDirectory: false, writable: false };
  try {
    const s = await stat(dir);
    probe.exists = true;
    probe.isDirectory = s.isDirectory();
    if (probe.isDirectory) {
      // access(W_OK) ignores ACLs on Windows, so prove writability by actually writing.
      const probeFile = join(dir, `.fitcast-write-test-${randomUUID()}.tmp`);
      await writeFile(probeFile, '', { flag: 'wx' });
      probe.writable = true;
      await unlink(probeFile).catch(() => undefined);
    }
  } catch {
    // leave the probe as observed so far
  }
  return validateOutputDir(dir, probe);
}

function registerIpcHandlers(): void {
  ipcMain.handle('plugins:list', () => pluginHost.list());
  ipcMain.handle('plugins:reload', () => pluginHost.reload());

  // Parse a .fit file from a given path
  ipcMain.handle('fit:parse', async (_event, filePath: string) => {
    if (typeof filePath !== 'string' || !filePath.endsWith('.fit')) {
      throw new Error('Invalid file: must be a .fit file');
    }
    // Validate path exists
    if (!existsSync(filePath)) {
      throw new Error(`File not found: ${filePath}`);
    }
    log.info(`Parsing .fit file: ${filePath}`);
    const buffer = await readFile(filePath);
    currentRideData = await parseFitFile(Buffer.from(buffer));
    log.info(
      `Parsed ${currentRideData.sampleCount} samples, duration: ${currentRideData.totalElapsedSeconds}s`
    );
    return currentRideData;
  });

  // Open file dialog
  ipcMain.handle('dialog:openFit', async () => {
    const result = await dialog.showOpenDialog({
      filters: [{ name: 'FIT Files', extensions: ['fit'] }],
      properties: ['openFile'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  // Get settings
  ipcMain.handle('settings:get', (_event, key: string) => {
    return settings.get(key);
  });

  // Set settings
  ipcMain.handle('settings:set', (_event, key: string, value: unknown) => {
    settings.set(key, value);
  });

  // Check ffmpeg availability
  ipcMain.handle('render:checkFfmpeg', async () => {
    return checkFfmpeg();
  });

  // Start render (placeholder — actual implementation requires ffmpeg + canvas pipeline)
  ipcMain.handle(
    'render:start',
    async (
      _event,
      options: {
        outputPath: string;
        format: RenderFormatId;
        width: number;
        height: number;
        frameRate: FrameRate;
        startOffset: number;
        duration: number;
      }
    ) => {
      if (!currentRideData) throw new Error('No ride data loaded');
      // Validate output path
      if (typeof options.outputPath !== 'string' || options.outputPath.length === 0) {
        throw new Error('Invalid output path');
      }
      // Don't trust the renderer: re-check the output folder, format and geometry main-side.
      const dirError = await checkOutputDir(dirname(options.outputPath));
      if (dirError) throw new Error(dirError);
      const format = renderFormatById(options.format);
      if (!format) {
        throw new Error(`Unknown render format: ${options.format}`);
      }
      const dimensionError = validateDimensions(options.width, options.height, format);
      if (dimensionError) {
        throw new Error(dimensionError);
      }
      log.info('Render requested with options:', options);
      if (format.requiresFfmpeg) {
        const args = ffmpegEncodeArgs({
          format,
          frameRate: options.frameRate,
          outputPath: options.outputPath,
        });
        log.info('Encoder invocation:', ['ffmpeg', ...args].join(' '));
      } else {
        log.info('Encoder invocation:', `${format.label} — frames written directly, no ffmpeg`);
      }
      // TODO: Implement actual render pipeline with headless Chromium + ffmpeg
      // For now, return a stub indicating the pipeline location
      return { status: 'not-implemented', message: 'Render pipeline is stubbed — see CLAUDE.md' };
    }
  );

  ipcMain.handle('render:cancel', async () => {
    log.info('Render cancel requested');
    // TODO: Kill child ffmpeg process
  });

  // Choose output directory
  ipcMain.handle('dialog:chooseOutputDir', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  // ─── ANT+ Broadcasting ────────────────────────────────────────────

  ipcMain.handle('ant:startBroadcast', async () => {
    if (!currentRideData) throw new Error('No ride data loaded');
    // A bad stored value falls back to the defaults rather than wedging the UI.
    const deviceIds = resolveAntDeviceIds(settings.get('antDeviceIds'));
    return antBroadcaster.startBroadcasting(currentRideData, deviceIds);
  });

  ipcMain.handle('ant:stopBroadcast', async () => {
    return antBroadcaster.stopBroadcasting();
  });

  ipcMain.handle(
    'ant:startPlayback',
    async (_event, options: { startOffset: number; endOffset?: number; speed?: PlaybackSpeed }) => {
      if (!currentRideData) throw new Error('No ride data loaded');
      return antBroadcaster.startPlayback(options.startOffset, options.endOffset, options.speed);
    }
  );

  ipcMain.handle('ant:stopPlayback', async () => {
    return antBroadcaster.stopPlayback();
  });

  ipcMain.handle('ant:getStatus', async () => {
    return antBroadcaster.getStatus();
  });

  ipcMain.handle('ant:getDeviceIds', async () => {
    return resolveAntDeviceIds(settings.get('antDeviceIds'));
  });

  ipcMain.handle('ant:setDeviceIds', async (_event, ids: unknown) => {
    const error = validateAntDeviceIds(ids);
    if (error) throw new Error(error);
    settings.set('antDeviceIds', ids);
  });

  ipcMain.handle('settings:getRender', () => settings.getRenderSettings());
  ipcMain.handle('settings:setRender', (_event, patch: unknown) => settings.setRenderSettings(patch));

  ipcMain.handle('settings:checkOutputDir', (_event, dir: unknown) => checkOutputDir(dir));
}
