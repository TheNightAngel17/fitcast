/**
 * Settings store — persists user preferences using electron-store.
 */

import Store from 'electron-store';
import { DEFAULT_ANT_DEVICE_IDS } from '../shared/settings-validation';
import { DEFAULT_RENDER_FORMAT_ID, DEFAULT_FRAME_RATE_ID } from '../shared/render-formats';
import {
  DEFAULT_BASE_NAME,
  DEFAULT_RESOLUTION,
  resolveRenderSettings,
  sanitizeRenderSettingsPatch,
} from '../shared/render-settings';
import type { RenderRow, RenderSettings, RenderSettingsPatch } from '../shared/render-settings';

export interface AppSettings {
  outputDir?: string;
  /**
   * Render output format id — see `shared/render-formats`. Read it through
   * `resolveRenderFormat()`: stores written before VP9 was dropped still hold
   * `'vp9'`, which no longer names a format.
   */
  codec?: string;
  /**
   * Default size for a newly added render row (only the width is used). Read the
   * render keys together through `getRenderSettings()`.
   */
  resolution?: { width: number; height: number };
  /** Global filename prefix: output is `<baseName>_<suffix>.<ext>`. */
  baseName?: string;
  /**
   * One entry per render output. Rows whose plugin/component no longer resolves
   * are kept (shown as unresolved by the grid), never dropped on load.
   */
  rows?: RenderRow[];
  /**
   * Frame-rate preset id, e.g. `'29.97'`. Read it through `resolveFrameRate()`,
   * which also accepts the bare number the old free-text fps input stored.
   */
  fps?: string | number;
  antDeviceIds?: {
    power: number;
    heartRate: number;
    cadence: number;
  };
  antSimulated?: boolean;
  /** Functional threshold power in watts — drives timeline zone colouring. */
  ftp?: number;
  obsWebsocketUrl?: string;
  obsWebsocketPassword?: string;
}

export class SettingsStore {
  private store: Store<AppSettings>;

  constructor() {
    this.store = new Store<AppSettings>({
      name: 'fitcast-settings',
      defaults: {
        codec: DEFAULT_RENDER_FORMAT_ID,
        resolution: { ...DEFAULT_RESOLUTION },
        baseName: DEFAULT_BASE_NAME,
        rows: [],
        fps: DEFAULT_FRAME_RATE_ID,
        antDeviceIds: { ...DEFAULT_ANT_DEVICE_IDS },
        antSimulated: true,
        ftp: 250,
      },
    });
  }

  get(key: string): unknown {
    return this.store.get(key as keyof AppSettings);
  }

  set(key: string, value: unknown): void {
    this.store.set(key as keyof AppSettings, value);
  }

  /** Render settings with every bad stored value resolved to a usable one. */
  getRenderSettings(): RenderSettings {
    return resolveRenderSettings({
      baseName: this.store.get('baseName'),
      codec: this.store.get('codec'),
      fps: this.store.get('fps'),
      resolution: this.store.get('resolution'),
      rows: this.store.get('rows'),
    });
  }

  /** Sanitizes the patch, then writes only the keys it carries. */
  setRenderSettings(patch: unknown): RenderSettings {
    const clean: RenderSettingsPatch = sanitizeRenderSettingsPatch(patch);
    for (const [k, v] of Object.entries(clean)) {
      this.store.set(k as keyof AppSettings, v as never);
    }
    return this.getRenderSettings();
  }
}
