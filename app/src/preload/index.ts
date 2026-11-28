import type { AntBroadcastState } from '../shared/ant-status';
/**
 * Preload script — exposes a narrow, typed API to the renderer via contextBridge.
 * No generic "call any IPC channel" escape hatch.
 */

import { contextBridge, ipcRenderer } from 'electron';
import type { RideData } from '../shared/ride-data';
import type { RenderFormatId, FrameRate } from '../shared/render-formats';
import type { RenderSettings, RenderSettingsPatch } from '../shared/render-settings';
import type { DiscoveryResult } from '../shared/plugin-discovery';
import type { PlaybackSpeed } from '../shared/playback-clock';

export interface FitCastAPI {
  // File operations
  openFitDialog: () => Promise<string | null>;
  parseFitFile: (filePath: string) => Promise<RideData>;

  // Settings
  getSetting: (key: string) => Promise<unknown>;
  setSetting: (key: string, value: unknown) => Promise<void>;

  /** Render settings (baseName, codec, fps, default resolution, rows), bad stored values already resolved. */
  getRenderSettings: () => Promise<RenderSettings>;
  /** Sanitized in main; returns the resolved settings after writing. */
  setRenderSettings: (patch: RenderSettingsPatch) => Promise<RenderSettings>;

  // Render
  checkFfmpeg: () => Promise<{ available: boolean; version?: string; error?: string }>;
  startRender: (options: {
    /** File path for single-file formats; directory path for frame sequences. */
    outputPath: string;
    format: RenderFormatId;
    width: number;
    height: number;
    /** Exact rational — fractional NTSC rates must not be rounded to a decimal. */
    frameRate: FrameRate;
    startOffset: number;
    duration: number;
  }) => Promise<{ status: string; message?: string }>;
  cancelRender: () => Promise<void>;
  chooseOutputDir: () => Promise<string | null>;
  /** Validation problem for an output folder (missing / not writable), or null when usable. */
  checkOutputDir: (dir: string) => Promise<string | null>;

  // ANT+ Broadcasting
  startBroadcast: () => Promise<{ status: string }>;
  stopBroadcast: () => Promise<{ status: string }>;
  /** `endOffset` stops playback partway through the ride; omit to run to the end. */
  startPlayback: (options: { startOffset: number; endOffset?: number; speed?: PlaybackSpeed }) => Promise<{ status: string }>;
  stopPlayback: () => Promise<{ status: string }>;
  getAntStatus: () => Promise<AntBroadcastState>;
  getAntDeviceIds: () => Promise<{ power: number; heartRate: number; cadence: number }>;
  setAntDeviceIds: (ids: { power: number; heartRate: number; cadence: number }) => Promise<void>;

  // Plugin packs (#42): discovered packs incl. invalid ones with reasons
  listPlugins: () => Promise<DiscoveryResult>;
  /** Re-scan both plugin folders and re-read manifests. */
  reloadPlugins: () => Promise<DiscoveryResult>;

  // Drag and drop — renderer sends path, main does the read
  onFileDrop: (callback: (filePath: string) => void) => () => void;
}

const api: FitCastAPI = {
  openFitDialog: () => ipcRenderer.invoke('dialog:openFit'),
  parseFitFile: (filePath) => ipcRenderer.invoke('fit:parse', filePath),

  getSetting: (key) => ipcRenderer.invoke('settings:get', key),
  setSetting: (key, value) => ipcRenderer.invoke('settings:set', key, value),

  getRenderSettings: () => ipcRenderer.invoke('settings:getRender'),
  setRenderSettings: (patch) => ipcRenderer.invoke('settings:setRender', patch),

  checkFfmpeg: () => ipcRenderer.invoke('render:checkFfmpeg'),
  startRender: (options) => ipcRenderer.invoke('render:start', options),
  cancelRender: () => ipcRenderer.invoke('render:cancel'),
  chooseOutputDir: () => ipcRenderer.invoke('dialog:chooseOutputDir'),
  checkOutputDir: (dir) => ipcRenderer.invoke('settings:checkOutputDir', dir),

  startBroadcast: () => ipcRenderer.invoke('ant:startBroadcast'),
  stopBroadcast: () => ipcRenderer.invoke('ant:stopBroadcast'),
  startPlayback: (options) => ipcRenderer.invoke('ant:startPlayback', options),
  stopPlayback: () => ipcRenderer.invoke('ant:stopPlayback'),
  getAntStatus: () => ipcRenderer.invoke('ant:getStatus'),
  getAntDeviceIds: () => ipcRenderer.invoke('ant:getDeviceIds'),
  setAntDeviceIds: (ids) => ipcRenderer.invoke('ant:setDeviceIds', ids),

  listPlugins: () => ipcRenderer.invoke('plugins:list'),
  reloadPlugins: () => ipcRenderer.invoke('plugins:reload'),

  onFileDrop: (callback) => {
    const handler = (_event: unknown, filePath: string): void => {
      callback(filePath);
    };
    ipcRenderer.on('file:dropped', handler);
    return () => {
      ipcRenderer.removeListener('file:dropped', handler);
    };
  },
};

contextBridge.exposeInMainWorld('fitcast', api);
