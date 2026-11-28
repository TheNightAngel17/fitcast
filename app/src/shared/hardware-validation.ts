/**
 * Pure helpers for the ANT+ hardware validation scripts
 * (scripts/hardware/run.ts). The definition lives in
 * docs/findings/ant-validated-broadcast.md; nothing here touches a dongle.
 */

export const TICK_INTERVAL_MS = 250;

/** Smoke test window in the real fixture: no gaps over 5 s, no missing power, no samples over 600 W. */
export const SMOKE_RANGE_SECONDS = { start: 93.7 * 60, end: 110.1 * 60 } as const;

export type RunKind = 'smoke' | 'long';
export type ScenarioId = 'pairing' | 'restart' | 'subrange';
export const SCENARIO_IDS: readonly ScenarioId[] = ['pairing', 'restart', 'subrange'];

export interface Range {
  start: number;
  end: number;
}

/** Playback ranges for the three scenarios, given the run's full range. */
export function scenarioRanges(run: Range): Record<ScenarioId, Range> {
  const length = run.end - run.start;
  const subLength = Math.min(180, length / 2);
  const subStart = run.start + Math.min(300, length / 4);
  return {
    // Pairing plays the entire run range in one continuous take.
    pairing: { ...run },
    // Restart uses a short window, played, stopped, then played again.
    restart: { start: run.start, end: run.start + Math.min(180, length) },
    subrange: { start: subStart, end: subStart + subLength },
  };
}

export interface TickDrift {
  ticks: number;
  /** Ticks missing relative to the ideal 250 ms schedule over the observed span. */
  missedTicks: number;
  /** Largest |actual - ideal| over all ticks, ms; ideal = first tick + i * interval. */
  maxAbsDriftMs: number;
  /** Drift of the final tick vs its ideal slot, ms (signed). */
  endDriftMs: number;
  /** Largest gap between consecutive ticks, ms. */
  maxGapMs: number;
  /** Final drift is within one tick interval of the ideal schedule (pass criterion 5). */
  withinOneInterval: boolean;
}

/**
 * Tick-drift stats against the ideal schedule `first + n * intervalMs`.
 * Tick i is compared with slot i, so a skipped tick shows up as a whole-interval
 * drift (and in `missedTicks`) rather than being hidden.
 */
export function computeTickDrift(
  timestampsMs: readonly number[],
  intervalMs = TICK_INTERVAL_MS
): TickDrift {
  if (timestampsMs.length === 0) {
    return { ticks: 0, missedTicks: 0, maxAbsDriftMs: 0, endDriftMs: 0, maxGapMs: 0, withinOneInterval: false };
  }
  const first = timestampsMs[0];
  let maxAbs = 0;
  let maxGap = 0;
  let lastDrift = 0;
  for (let i = 0; i < timestampsMs.length; i++) {
    const rel = timestampsMs[i] - first;
    const drift = rel - i * intervalMs;
    maxAbs = Math.max(maxAbs, Math.abs(drift));
    lastDrift = drift;
    if (i > 0) maxGap = Math.max(maxGap, timestampsMs[i] - timestampsMs[i - 1]);
  }
  return {
    ticks: timestampsMs.length,
    missedTicks: Math.max(0, Math.round((timestampsMs[timestampsMs.length - 1] - first) / intervalMs) + 1 - timestampsMs.length),
    maxAbsDriftMs: maxAbs,
    endDriftMs: lastDrift,
    maxGapMs: maxGap,
    withinOneInterval: Math.abs(lastDrift) <= intervalMs,
  };
}

/** Broadcaster log calls that mean the run left the hardware path. */
export function isFallbackMessage(args: readonly unknown[]): boolean {
  const first = args[0];
  return (
    typeof first === 'string' &&
    /falling back to simulation|Hardware write failed/i.test(first)
  );
}

/** The channel byte of a broadcast-data message (`A4 len 4E channel ...`), or null if it is not one. */
export function broadcastChannelOf(buf: ArrayLike<number>): number | null {
  return buf.length >= 4 && buf[0] === 0xa4 && buf[2] === 0x4e ? buf[3] : null;
}

export interface CliOptions {
  run: RunKind;
  scenarios: ScenarioId[];
  dryRun: boolean;
  allowSimulation: boolean;
  yes: boolean;
  /** Cap each playback to N wall seconds (plumbing checks only; the run is then partial). */
  maxSeconds: number | null;
  help: boolean;
}

export class CliError extends Error {}

export function parseCliArgs(argv: readonly string[]): CliOptions {
  const o: CliOptions = {
    run: 'smoke',
    scenarios: [...SCENARIO_IDS],
    dryRun: false,
    allowSimulation: false,
    yes: false,
    maxSeconds: null,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = (): string => {
      const v = argv[++i];
      if (v === undefined) throw new CliError(`${a} needs a value`);
      return v;
    };
    switch (a) {
      case '--run': {
        const v = value();
        if (v !== 'smoke' && v !== 'long') throw new CliError(`--run must be smoke or long, got "${v}"`);
        o.run = v;
        break;
      }
      case '--scenario': {
        const v = value();
        if (v === 'all') o.scenarios = [...SCENARIO_IDS];
        else if ((SCENARIO_IDS as readonly string[]).includes(v)) o.scenarios = [v as ScenarioId];
        else throw new CliError(`--scenario must be one of ${SCENARIO_IDS.join(', ')}, all; got "${v}"`);
        break;
      }
      case '--max-seconds': {
        const n = Number(value());
        if (!Number.isFinite(n) || n <= 0) throw new CliError('--max-seconds must be a positive number');
        o.maxSeconds = n;
        break;
      }
      case '--dry-run':
        o.dryRun = true;
        break;
      case '--allow-simulation':
        o.allowSimulation = true;
        break;
      case '--yes':
        o.yes = true;
        break;
      case '--help':
      case '-h':
        o.help = true;
        break;
      default:
        throw new CliError(`Unknown argument "${a}" (try --help)`);
    }
  }
  return o;
}

export type GuardResult = { ok: true } | { ok: false; message: string };

/** Hardware runs need FITCAST_HARDWARE=1; dry runs never touch hardware and are exempt. */
export function checkHardwareGuard(
  env: Record<string, string | undefined>,
  dryRun: boolean
): GuardResult {
  if (dryRun || env.FITCAST_HARDWARE === '1') return { ok: true };
  return {
    ok: false,
    message:
      'Skipping: hardware integration tests need a real ANT+ dongle and a human at the receivers.\n' +
      'Set FITCAST_HARDWARE=1 to run them (PowerShell: $env:FITCAST_HARDWARE=1; npm run test:hardware).\n' +
      'Use --dry-run to print the plan without touching hardware.',
  };
}

/** What a human should verify on each receiver (pass criteria 2-4 of the definition). */
export function receiverChecklist(
  scenario: ScenarioId,
  ids: { power: number; heartRate: number; cadence: number }
): string[] {
  const lines = [
    `Xert EBC (acceptance gate) and the independent receiver both show sensors: power ${ids.power}, HR ${ids.heartRate}, cadence ${ids.cadence}.`,
    'Power within +-2 W, HR and cadence within +-1 of the expected values (see the run log for the exact numbers).',
    'Lag no more than ~2 s behind the expected values.',
    'Zero sensor dropouts or signal-lost events on any receiver.',
    'Cadence arrives on its own cadence channel (0x7A), not only via the power page.',
  ];
  if (scenario === 'pairing') {
    lines.unshift('BEFORE playback: receivers discover and pair all three sensors from the idle (zero) broadcast.');
  }
  if (scenario === 'restart') {
    lines.push('After the stop: values return to zero without sensors dropping. After the restart: values resume from the range start.');
  }
  if (scenario === 'subrange') {
    lines.push('Playback starts at the sub-range start (not the ride start) and ends at its end.');
  }
  return lines;
}
