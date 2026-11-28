/**
 * Overlay plugin contract (#41) — the public API between the host and the
 * sandboxed web pages that draw overlay components.
 *
 * Pure and dependency-free (types + validation + sizing math) so the main
 * process, the renderer UI and the plugin loader can all share it. Author-facing
 * docs live in docs/plugin-api.md; keep the two in step.
 *
 * Changing anything here after plugins exist costs authors a rewrite. Bump
 * PLUGIN_API_VERSION for any breaking change.
 */

import type { AvailableChannels, RideData, RideSample, RideSummary } from './ride-data';

/** The contract version this build of the host implements. */
export const PLUGIN_API_VERSION = 1;

// ---------------------------------------------------------------------------
// Manifest types
// ---------------------------------------------------------------------------

export type OptionType = 'number' | 'enum' | 'boolean' | 'color' | 'text';
export const OPTION_TYPES: readonly OptionType[] = ['number', 'enum', 'boolean', 'color', 'text'];

interface OptionBase {
  /** Key under which the value arrives in `context.options`. */
  key: string;
  /** Label shown in the grid's option editor. */
  label: string;
}
export interface NumberOption extends OptionBase {
  type: 'number';
  default: number;
}
export interface EnumOption extends OptionBase {
  type: 'enum';
  /** Allowed values; `default` must be one of them. */
  choices: string[];
  default: string;
}
export interface BooleanOption extends OptionBase {
  type: 'boolean';
  default: boolean;
}
export interface ColorOption extends OptionBase {
  type: 'color';
  /** `#rgb`, `#rrggbb` or `#rrggbbaa`. */
  default: string;
}
export interface TextOption extends OptionBase {
  type: 'text';
  default: string;
}

/** Flat list of scalar options. No nesting, conditional visibility or cross-field rules. */
export type OptionDef = NumberOption | EnumOption | BooleanOption | ColorOption | TextOption;
export type OptionValue = number | string | boolean;

export type Sizing = 'scale' | 'responsive';
export const DEFAULT_SIZING: Sizing = 'scale';

export interface ComponentManifest {
  /** Unique within the pack. */
  id: string;
  name: string;
  /** Path to the component's HTML page, relative to the pack folder. */
  entry: string;
  /** Layout box the page is authored at, in CSS pixels. */
  designWidth: number;
  designHeight: number;
  /** Defaults to `"scale"`. */
  sizing: Sizing;
  /** Pre-fills the grid row's output suffix. */
  defaultSuffix?: string;
  options: OptionDef[];
}

export interface PackManifest {
  apiVersion: number;
  id: string;
  name: string;
  version: string;
  components: ComponentManifest[];
}

// ---------------------------------------------------------------------------
// Runtime contract (what a component page implements / receives)
// ---------------------------------------------------------------------------

/** Same interpolating lookup the playback pipeline uses (`sampleAtElapsedSeconds` in ride-data.ts). */
export type SampleAtElapsedSeconds = (
  samples: RideSample[],
  elapsedSeconds: number,
) => RideSample | null;

/** Everything handed to `init()`. Carries the whole ride, not one sample. */
export interface PluginContext {
  /** Every sample of the ride, sorted by `elapsedSeconds`. */
  samples: RideSample[];
  summary: RideSummary;
  channels: AvailableChannels;
  /** The selected range, in elapsed seconds. `t` passed to `renderFrame` is relative to `selection.start`. */
  selection: { start: number; end: number };
  /** Functional threshold power in watts. */
  ftp: number;
  /** Resolved option values: build with `resolveOptions()` (defaults overlaid with the row's overrides). Passed through untouched. */
  options: Record<string, OptionValue>;
  /** The component's pixel box: the design size for `scale`, the real output size for `responsive`. */
  box: { width: number; height: number };
  /** Interpolating sample lookup, identical to playback's. */
  sampleAtElapsedSeconds: SampleAtElapsedSeconds;
}

/**
 * What a component page exposes. `renderFrame` must be a pure function of `t`
 * and resolve once the frame is painted. How the page registers this object
 * with the host is the loader ticket's decision, not this contract's.
 */
export interface OverlayComponent {
  init(context: PluginContext): void | Promise<void>;
  /** `t` is seconds since the start of the selection. */
  renderFrame(t: number): void | Promise<void>;
}

/** The RideData fields a context is built from. */
export type ContextRideFields = Pick<RideData, 'samples' | 'summary' | 'channels'>;

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export type ManifestValidation =
  | { ok: true; manifest: PackManifest }
  | { ok: false; errors: string[] };

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const ID_PATTERN = /^[a-z0-9][a-z0-9._-]*$/i;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
const isNonEmptyString = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const isPositiveFinite = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0;

/** Message for a manifest whose apiVersion the host does not implement. */
export function apiVersionMismatchMessage(found: unknown, supported: number): string {
  return `Plugin manifest declares apiVersion ${String(found)}, but this version of FitCast implements apiVersion ${supported}.`;
}

/**
 * Entry must be a plain forward-slash relative path that stays inside the pack
 * folder: no URL scheme or drive letter (any colon), no backslashes, no NUL or
 * control characters, and no empty, `.` or `..` segments.
 */
export function isSafeRelativePath(p: string): boolean {
  if (p.includes(':') || p.includes('\\')) return false;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f]/.test(p)) return false;
  return p.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..');
}

function validateOption(raw: unknown, where: string, errors: string[]): OptionDef | null {
  if (!isRecord(raw)) {
    errors.push(`${where}: must be an object`);
    return null;
  }
  const n = errors.length;
  if (!isNonEmptyString(raw.key)) errors.push(`${where}: "key" must be a non-empty string`);
  if (!isNonEmptyString(raw.label)) errors.push(`${where}: "label" must be a non-empty string`);
  const type = raw.type;
  if (!OPTION_TYPES.includes(type as OptionType)) {
    errors.push(`${where}: "type" must be one of ${OPTION_TYPES.join(', ')}`);
    return null;
  }
  switch (type as OptionType) {
    case 'number':
      if (typeof raw.default !== 'number' || !Number.isFinite(raw.default))
        errors.push(`${where}: "default" must be a finite number`);
      break;
    case 'boolean':
      if (typeof raw.default !== 'boolean') errors.push(`${where}: "default" must be a boolean`);
      break;
    case 'text':
      if (typeof raw.default !== 'string') errors.push(`${where}: "default" must be a string`);
      break;
    case 'color':
      if (typeof raw.default !== 'string' || !HEX_COLOR.test(raw.default))
        errors.push(`${where}: "default" must be a hex colour (#rgb, #rrggbb or #rrggbbaa)`);
      break;
    case 'enum': {
      const choices = raw.choices;
      if (
        !Array.isArray(choices) ||
        choices.length === 0 ||
        !choices.every((c) => typeof c === 'string')
      ) {
        errors.push(`${where}: "choices" must be a non-empty array of strings`);
      } else if (typeof raw.default !== 'string' || !choices.includes(raw.default)) {
        errors.push(`${where}: "default" must be one of the choices`);
      }
      break;
    }
  }
  return errors.length === n ? (raw as unknown as OptionDef) : null;
}

function validateComponent(
  raw: unknown,
  where: string,
  errors: string[],
): ComponentManifest | null {
  if (!isRecord(raw)) {
    errors.push(`${where}: must be an object`);
    return null;
  }
  const n = errors.length;
  if (!isNonEmptyString(raw.id) || !ID_PATTERN.test(raw.id))
    errors.push(`${where}: "id" must be a non-empty identifier (letters, digits, . _ -)`);
  if (!isNonEmptyString(raw.name)) errors.push(`${where}: "name" must be a non-empty string`);
  if (!isNonEmptyString(raw.entry) || !isSafeRelativePath(raw.entry))
    errors.push(`${where}: "entry" must be a relative path inside the pack folder`);
  if (!isPositiveFinite(raw.designWidth))
    errors.push(`${where}: "designWidth" must be a positive number`);
  if (!isPositiveFinite(raw.designHeight))
    errors.push(`${where}: "designHeight" must be a positive number`);
  if (raw.sizing !== undefined && raw.sizing !== 'scale' && raw.sizing !== 'responsive')
    errors.push(`${where}: "sizing" must be "scale" or "responsive"`);
  if (raw.defaultSuffix !== undefined && typeof raw.defaultSuffix !== 'string')
    errors.push(`${where}: "defaultSuffix" must be a string`);

  const options: OptionDef[] = [];
  if (raw.options !== undefined) {
    if (!Array.isArray(raw.options)) {
      errors.push(`${where}: "options" must be an array`);
    } else {
      const seen = new Set<string>();
      raw.options.forEach((o, i) => {
        const opt = validateOption(o, `${where}.options[${i}]`, errors);
        if (opt) {
          if (seen.has(opt.key)) errors.push(`${where}.options[${i}]: duplicate key "${opt.key}"`);
          seen.add(opt.key);
          options.push(opt);
        }
      });
    }
  }
  if (errors.length !== n) return null;
  return {
    id: raw.id as string,
    name: raw.name as string,
    entry: raw.entry as string,
    designWidth: raw.designWidth as number,
    designHeight: raw.designHeight as number,
    sizing: (raw.sizing as Sizing | undefined) ?? DEFAULT_SIZING,
    ...(raw.defaultSuffix !== undefined ? { defaultSuffix: raw.defaultSuffix as string } : {}),
    options,
  };
}

/**
 * Validate parsed `manifest.json` contents. Checks `apiVersion` first and, on a
 * mismatch, reports only that (the rest of the schema may legitimately differ).
 * Otherwise collects every problem so an author can fix them in one pass.
 */
export function validateManifest(
  raw: unknown,
  supportedApiVersion: number = PLUGIN_API_VERSION,
): ManifestValidation {
  if (!isRecord(raw)) return { ok: false, errors: ['Manifest must be a JSON object'] };
  if (raw.apiVersion !== supportedApiVersion) {
    return {
      ok: false,
      errors: [
        raw.apiVersion === undefined
          ? `Plugin manifest has no "apiVersion"; this version of FitCast implements apiVersion ${supportedApiVersion}.`
          : apiVersionMismatchMessage(raw.apiVersion, supportedApiVersion),
      ],
    };
  }

  const errors: string[] = [];
  if (!isNonEmptyString(raw.id) || !ID_PATTERN.test(raw.id))
    errors.push('"id" must be a non-empty identifier (letters, digits, . _ -)');
  if (!isNonEmptyString(raw.name)) errors.push('"name" must be a non-empty string');
  if (!isNonEmptyString(raw.version)) errors.push('"version" must be a non-empty string');

  const components: ComponentManifest[] = [];
  if (!Array.isArray(raw.components) || raw.components.length === 0) {
    errors.push('"components" must be a non-empty array');
  } else {
    const seen = new Set<string>();
    raw.components.forEach((c, i) => {
      const comp = validateComponent(c, `components[${i}]`, errors);
      if (comp) {
        if (seen.has(comp.id)) errors.push(`components[${i}]: duplicate component id "${comp.id}"`);
        seen.add(comp.id);
        components.push(comp);
      }
    });
  }

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    manifest: {
      apiVersion: raw.apiVersion as number,
      id: raw.id as string,
      name: raw.name as string,
      version: raw.version as string,
      components,
    },
  };
}

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

function matchesOptionType(def: OptionDef, value: unknown): value is OptionValue {
  switch (def.type) {
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'text':
      return typeof value === 'string';
    case 'color':
      return typeof value === 'string' && HEX_COLOR.test(value);
    case 'enum':
      return typeof value === 'string' && def.choices.includes(value);
  }
}

/**
 * Resolve a component's option values: each declared option's default,
 * overlaid with the row's override when it has the right type. Unknown keys are
 * ignored; a wrong-typed (or out-of-choices) override falls back to the default.
 * The result is what the host passes as `context.options`.
 */
export function resolveOptions(
  component: Pick<ComponentManifest, 'options'>,
  overrides: unknown,
): Record<string, OptionValue> {
  const over = isRecord(overrides) ? overrides : {};
  const out: Record<string, OptionValue> = {};
  for (const def of component.options) {
    const v = over[def.key];
    out[def.key] = matchesOptionType(def, v) ? v : def.default;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Sizing
// ---------------------------------------------------------------------------

export interface EvenRounding {
  /** The even integer actually used. */
  value: number;
  /** What was asked for / derived before rounding. */
  requested: number;
  /** True when `value !== requested`, i.e. the UI must show a note. */
  adjusted: boolean;
}

/**
 * Round to the nearest even integer (ties go up), never below 2. Returns the
 * rounding rather than hiding it, so the UI can surface it (ProRes needs even
 * dimensions, #11).
 */
export function roundToEven(n: number): EvenRounding {
  const value = Math.max(2, Math.round(n / 2) * 2);
  return { value, requested: n, adjusted: value !== n };
}

export interface ResolvedSize {
  /** Final output pixels (both even). */
  width: number;
  height: number;
  /** CSS-pixel box the page is laid out in. */
  layoutWidth: number;
  layoutHeight: number;
  /** Capture `deviceScaleFactor`: output width / layout width. */
  deviceScaleFactor: number;
  widthRounding: EvenRounding;
  heightRounding: EvenRounding;
  /** True if either dimension was changed to make it even. */
  adjusted: boolean;
}

/**
 * Resolve the output size for a component.
 *
 * - `scale`: the grid supplies a width; height is derived from the design
 *   aspect ratio and rounded to even. The page lays out at its design size and
 *   is captured with `deviceScaleFactor = width / designWidth`.
 * - `responsive`: the grid supplies both dimensions (a missing `requestedHeight`
 *   falls back to the design aspect) and the page lays out at the final output
 *   size, with a scale factor of 1.
 */
export function resolveOutputSize(
  component: Pick<ComponentManifest, 'sizing' | 'designWidth' | 'designHeight'>,
  requestedWidth: number,
  requestedHeight?: number,
): ResolvedSize {
  const widthRounding = roundToEven(requestedWidth);
  const width = widthRounding.value;
  if (component.sizing === 'responsive') {
    const heightRounding = roundToEven(
      requestedHeight ?? (requestedWidth * component.designHeight) / component.designWidth,
    );
    return {
      width,
      height: heightRounding.value,
      layoutWidth: width,
      layoutHeight: heightRounding.value,
      deviceScaleFactor: 1,
      widthRounding,
      heightRounding,
      adjusted: widthRounding.adjusted || heightRounding.adjusted,
    };
  }
  // Derive from the width actually used so the scale factor and aspect agree.
  const heightRounding = roundToEven((width * component.designHeight) / component.designWidth);
  return {
    width,
    height: heightRounding.value,
    layoutWidth: component.designWidth,
    layoutHeight: component.designHeight,
    deviceScaleFactor: width / component.designWidth,
    widthRounding,
    heightRounding,
    adjusted: widthRounding.adjusted || heightRounding.adjusted,
  };
}
