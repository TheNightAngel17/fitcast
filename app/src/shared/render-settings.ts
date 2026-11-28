/**
 * Pure sanitize/resolve/validate rules for the persisted render settings (#17,
 * consumed by the render grid in #43). Same philosophy as `resolveRenderFormat()`
 * and `resolveFrameRate()`: whatever is in the store, resolving it yields a
 * usable value and never throws, so a stale or hand-edited file can't wedge the UI.
 *
 * Shape: `codec` and `fps` stay global; `baseName` is the global filename prefix
 * (`<base>_<suffix>.<ext>`); `rows` is one entry per output; `resolution` is only
 * the default width for a newly added row.
 *
 * Rows are deliberately NOT checked against installed plugins here: this module
 * has no plugin registry. A row whose pluginId/componentId no longer resolves is
 * kept verbatim so the grid can show it as unresolved (#42) instead of silently
 * losing the user's configuration.
 */

import { roundToEven, resolveOutputSize } from './plugin-contract';
import type { ComponentManifest, OptionValue } from './plugin-contract';
import { resolveFrameRate, resolveRenderFormat } from './render-formats';

export const DEFAULT_BASE_NAME = 'fitcast_overlay';
export const DEFAULT_ROW_WIDTH = 1920;
export const MIN_ROW_DIMENSION = 2;
export const MAX_ROW_DIMENSION = 16384;
/** Height assumed when a stored height is unusable and the component is unknown (16:9). */
const FALLBACK_ASPECT = 9 / 16;

/** Characters that cannot appear in a Windows file name (a superset of other platforms). */
// eslint-disable-next-line no-control-regex
const ILLEGAL_NAME_CHARS = /[<>:"/\\|?*\x00-\x1f]/g;
const RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

export interface RenderRow {
  pluginId: string;
  componentId: string;
  width: number;
  height: number;
  suffix: string;
  options: Record<string, OptionValue>;
}

export interface RenderSettings {
  baseName: string;
  /** Format id, always one `resolveRenderFormat()` accepts. */
  codec: string;
  /** Frame-rate preset id, always one `resolveFrameRate()` accepts. */
  fps: string;
  /** Default size for a newly added row (only the width is used). */
  resolution: { width: number; height: number };
  rows: RenderRow[];
}

/** Partial update accepted over IPC; absent keys are left alone. */
export type RenderSettingsPatch = Partial<RenderSettings>;

export const DEFAULT_RESOLUTION = { width: DEFAULT_ROW_WIDTH, height: 1080 } as const;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function resolveDimension(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  const n = Math.round(v);
  return n >= MIN_ROW_DIMENSION && n <= MAX_ROW_DIMENSION ? n : null;
}

/** Replace characters a file name can't hold. Does not decide whether the result is empty. */
function cleanName(v: string): string {
  return v.replace(ILLEGAL_NAME_CHARS, '_').trim().replace(/[. ]+$/, '');
}

/** Stored base name if usable, otherwise the default; illegal characters become `_`. */
export function resolveBaseName(stored: unknown): string {
  if (typeof stored !== 'string') return DEFAULT_BASE_NAME;
  const cleaned = cleanName(stored);
  return cleaned.length > 0 && !RESERVED_NAMES.test(cleaned) ? cleaned : DEFAULT_BASE_NAME;
}

/** Inline validation for text being typed into the base-name field. */
export function validateBaseName(name: unknown): string | null {
  if (typeof name !== 'string' || name.trim().length === 0) return 'Enter a base name';
  if (cleanName(name) !== name.trim()) {
    return 'Base name contains characters that are not allowed in file names';
  }
  if (RESERVED_NAMES.test(name.trim())) return 'Base name is a reserved file name';
  return null;
}

/** Stored default size (the `resolution` key), falling back per dimension. */
export function resolveResolution(stored: unknown): { width: number; height: number } {
  const rec = isRecord(stored) ? stored : {};
  return {
    width: resolveDimension(rec.width) ?? DEFAULT_RESOLUTION.width,
    height: resolveDimension(rec.height) ?? DEFAULT_RESOLUTION.height,
  };
}

/** Option bag: keep only string-keyed primitives (the contract's OptionValue). */
export function sanitizeOptions(v: unknown): Record<string, OptionValue> {
  const out: Record<string, OptionValue> = {};
  if (!isRecord(v)) return out;
  for (const [k, val] of Object.entries(v)) {
    if (k === '__proto__') continue;
    if (
      typeof val === 'string' ||
      typeof val === 'boolean' ||
      (typeof val === 'number' && Number.isFinite(val))
    ) {
      out[k] = val;
    }
  }
  return out;
}

/**
 * Sanitize one stored row, or `null` when it is not an object with non-empty
 * string pluginId/componentId (nothing to preserve or show). Whether those ids
 * resolve to an installed component is intentionally not checked.
 */
export function resolveRow(
  stored: unknown,
  defaultWidth: number = DEFAULT_ROW_WIDTH,
): RenderRow | null {
  if (!isRecord(stored)) return null;
  const { pluginId, componentId } = stored;
  if (typeof pluginId !== 'string' || typeof componentId !== 'string') return null;
  if (pluginId.length === 0 || componentId.length === 0) return null;

  const width = resolveDimension(stored.width) ?? roundToEven(defaultWidth).value;
  const height = resolveDimension(stored.height) ?? roundToEven(width * FALLBACK_ASPECT).value;
  return {
    pluginId,
    componentId,
    width,
    height,
    suffix: typeof stored.suffix === 'string' ? stored.suffix : '',
    options: sanitizeOptions(stored.options),
  };
}

/** Stored rows, dropping only entries that are structurally not rows. Never throws. */
export function resolveRows(
  stored: unknown,
  defaultWidth: number = DEFAULT_ROW_WIDTH,
): RenderRow[] {
  if (!Array.isArray(stored)) return [];
  const rows: RenderRow[] = [];
  for (const item of stored) {
    const row = resolveRow(item, defaultWidth);
    if (row) rows.push(row);
  }
  return rows;
}

/**
 * A fresh row for a component: width from the `resolution` default, height
 * derived by the contract (even-rounded), suffix from the component's default.
 */
export function createRow(
  pluginId: string,
  component: Pick<
    ComponentManifest,
    'id' | 'sizing' | 'designWidth' | 'designHeight' | 'defaultSuffix'
  >,
  defaultWidth: number = DEFAULT_ROW_WIDTH,
): RenderRow {
  const size = resolveOutputSize(component, defaultWidth);
  return {
    pluginId,
    componentId: component.id,
    width: size.width,
    height: size.height,
    suffix: component.defaultSuffix ?? '',
    options: {},
  };
}

/** Resolve a whole stored settings blob (e.g. straight from the store). */
export function resolveRenderSettings(raw: {
  baseName?: unknown;
  codec?: unknown;
  fps?: unknown;
  resolution?: unknown;
  rows?: unknown;
}): RenderSettings {
  const resolution = resolveResolution(raw.resolution);
  return {
    baseName: resolveBaseName(raw.baseName),
    codec: resolveRenderFormat(raw.codec).id,
    fps: resolveFrameRate(raw.fps).id,
    resolution,
    rows: resolveRows(raw.rows, resolution.width),
  };
}

/**
 * Sanitize an IPC patch: only recognised keys, each run through its resolver,
 * so a bad value is replaced by its default rather than stored. Row widths in a
 * patch fall back to the patch's own `resolution`, else the default.
 */
export function sanitizeRenderSettingsPatch(patch: unknown): RenderSettingsPatch {
  const out: RenderSettingsPatch = {};
  if (!isRecord(patch)) return out;
  if ('baseName' in patch) out.baseName = resolveBaseName(patch.baseName);
  if ('codec' in patch) out.codec = resolveRenderFormat(patch.codec).id;
  if ('fps' in patch) out.fps = resolveFrameRate(patch.fps).id;
  if ('resolution' in patch) out.resolution = resolveResolution(patch.resolution);
  if ('rows' in patch) {
    out.rows = resolveRows(patch.rows, resolveResolution(patch.resolution).width);
  }
  return out;
}

/** Inline validation of one suffix (not uniqueness; see `validateRowSuffixes`). */
export function validateSuffix(suffix: unknown): string | null {
  if (typeof suffix !== 'string' || suffix.trim().length === 0) return 'Enter a suffix';
  if (cleanName(suffix) !== suffix.trim()) {
    return 'Suffix contains characters that are not allowed in file names';
  }
  return null;
}

/**
 * Per-row suffix problems, index-aligned with `rows`: empty, illegal, or
 * duplicate (case-insensitive, since Windows paths are, so `Power` and `power`
 * would collide). Both rows of a duplicate pair are flagged.
 */
export function validateRowSuffixes(
  rows: ReadonlyArray<Pick<RenderRow, 'suffix'>>,
): Array<string | null> {
  const keys = rows.map((r) => (typeof r.suffix === 'string' ? r.suffix.trim().toLowerCase() : ''));
  return rows.map((r, i) => {
    const own = validateSuffix(r.suffix);
    if (own) return own;
    return keys.some((k, j) => j !== i && k === keys[i]) ? 'Suffix is used by another row' : null;
  });
}
