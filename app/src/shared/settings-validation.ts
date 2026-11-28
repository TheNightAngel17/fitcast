/**
 * Pure validation + fallback rules for persisted settings, shared by the main
 * process (authoritative check before a broadcast/render starts) and the
 * renderer (inline feedback while typing). No fs or Electron imports here —
 * the output-directory check takes a probe result from the caller.
 */

export interface AntDeviceIds {
  power: number;
  heartRate: number;
  cadence: number;
}

export const DEFAULT_ANT_DEVICE_IDS: Readonly<AntDeviceIds> = {
  power: 12345,
  heartRate: 12346,
  cadence: 12347,
};

export const ANT_DEVICE_ID_MIN = 1;
export const ANT_DEVICE_ID_MAX = 65535;

export const ID_FIELDS: ReadonlyArray<{ key: keyof AntDeviceIds; label: string }> = [
  { key: 'power', label: 'Power' },
  { key: 'heartRate', label: 'Heart rate' },
  { key: 'cadence', label: 'Cadence' },
];

export function isValidAntDeviceId(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= ANT_DEVICE_ID_MIN &&
    value <= ANT_DEVICE_ID_MAX
  );
}

/**
 * First problem with a set of device IDs, or `null` when they are usable.
 * Takes `unknown` because the value may come straight from a stored file or IPC.
 */
export function validateAntDeviceIds(ids: unknown): string | null {
  if (typeof ids !== 'object' || ids === null) return 'ANT+ device IDs are missing';
  const rec = ids as Record<string, unknown>;
  for (const { key, label } of ID_FIELDS) {
    if (!isValidAntDeviceId(rec[key])) {
      return `${label} device ID must be a whole number from ${ANT_DEVICE_ID_MIN} to ${ANT_DEVICE_ID_MAX}`;
    }
  }
  for (let i = 0; i < ID_FIELDS.length; i++) {
    for (let j = i + 1; j < ID_FIELDS.length; j++) {
      const a = ID_FIELDS[i];
      const b = ID_FIELDS[j];
      if (rec[a.key] === rec[b.key]) {
        return `${a.label} and ${b.label.toLowerCase()} device IDs must be different`;
      }
    }
  }
  return null;
}

/** Stored device IDs if valid, otherwise the defaults — a bad store never wedges the UI. */
export function resolveAntDeviceIds(raw: unknown): AntDeviceIds {
  if (validateAntDeviceIds(raw) === null) {
    const r = raw as AntDeviceIds;
    return { power: r.power, heartRate: r.heartRate, cadence: r.cadence };
  }
  return { ...DEFAULT_ANT_DEVICE_IDS };
}

/** Parse a text input to a number; blank or non-numeric becomes NaN (which fails validation). */
export function parseDeviceIdInput(text: string): number {
  const t = text.trim();
  return /^\d+$/.test(t) ? Number(t) : NaN;
}

/** Device IDs to the text shown in the editable inputs. */
export function idsToText(ids: AntDeviceIds): Record<keyof AntDeviceIds, string> {
  return { power: String(ids.power), heartRate: String(ids.heartRate), cadence: String(ids.cadence) };
}

/** Text inputs back to numbers; blank or non-numeric fields become NaN (which fails validation). */
export function parseIdTexts(texts: Record<keyof AntDeviceIds, string>): AntDeviceIds {
  return {
    power: parseDeviceIdInput(texts.power),
    heartRate: parseDeviceIdInput(texts.heartRate),
    cadence: parseDeviceIdInput(texts.cadence),
  };
}

/** What the main process observed about a candidate output directory. */
export interface OutputDirProbe {
  exists: boolean;
  isDirectory: boolean;
  writable: boolean;
}

/** Problem with an output directory given a probe of it, or `null` when usable. */
export function validateOutputDir(dir: unknown, probe: OutputDirProbe | null): string | null {
  if (typeof dir !== 'string' || dir.trim().length === 0) return 'Choose an output folder first';
  if (!probe || !probe.exists) return `Output folder does not exist: ${dir}`;
  if (!probe.isDirectory) return `Output path is not a folder: ${dir}`;
  if (!probe.writable) return `Output folder is not writable: ${dir}`;
  return null;
}
