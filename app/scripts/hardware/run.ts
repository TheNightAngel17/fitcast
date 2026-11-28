// ANT+ hardware validation walk-through (issue #59; definition: docs/findings/ant-validated-broadcast.md).
//
//   $env:FITCAST_HARDWARE=1; npm run test:hardware -- --run smoke
//   npm run test:hardware -- --dry-run            (prints the plan; touches nothing)
//
// Needs a real ANT+ dongle on libusbK and a human watching the receivers. Not part of `npm test` or CI.
// Run through vite-node so it can import the TypeScript broadcaster directly.

import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { join, resolve } from 'node:path';
import { AntBroadcaster } from '../../src/main/ant-broadcaster';
import { parseFitFile } from '../../src/shared/fit-parser';
import { formatDuration } from '../../src/shared/ride-data';
import type { RideData } from '../../src/shared/ride-data';
import {
  generateSyntheticRide,
  coastingWindows,
  stepBoundaries,
} from '../../src/shared/synthetic-ride';
import {
  CliError,
  SMOKE_RANGE_SECONDS,
  TICK_INTERVAL_MS,
  broadcastChannelOf,
  checkHardwareGuard,
  computeTickDrift,
  isFallbackMessage,
  parseCliArgs,
  receiverChecklist,
  scenarioRanges,
  type Range,
  type ScenarioId,
} from '../../src/shared/hardware-validation';

const IDS = { power: 12345, heartRate: 12346, cadence: 12347 };
const FIXTURE = resolve(__dirname, '../../example-data/24162810642_ACTIVITY.fit');

const HELP = `Usage: npm run test:hardware -- [options]
  --run smoke|long        smoke = real ride 93.7-110.1 min (default); long = synthetic 2 h+ ride
  --scenario NAME|all     pairing | restart | subrange | all (default)
  --dry-run               print the plan and ride shape only; no dongle, no FITCAST_HARDWARE needed
  --allow-simulation      keep going if the dongle is not used (run is marked INVALID; plumbing checks only)
  --max-seconds N         cap each playback at N wall seconds (run is marked PARTIAL)
  --yes                   do not wait for Enter at prompts (plumbing checks only)
Requires FITCAST_HARDWARE=1 unless --dry-run.`;

async function loadRide(run: 'smoke' | 'long'): Promise<{ ride: RideData; range: Range }> {
  if (run === 'long') {
    const ride = generateSyntheticRide();
    return { ride, range: { start: 0, end: ride.totalElapsedSeconds } };
  }
  const ride = await parseFitFile(await readFile(FIXTURE));
  return { ride, range: { ...SMOKE_RANGE_SECONDS } };
}

function describeRange(r: Range): string {
  return `${formatDuration(r.start)} -> ${formatDuration(r.end)} (${Math.round(r.end - r.start)} s)`;
}

function printPlan(opts: ReturnType<typeof parseCliArgs>, ride: RideData, range: Range): void {
  const ranges = scenarioRanges(range);
  console.log(`Run: ${opts.run}   ride: ${ride.sampleCount} samples, ${formatDuration(ride.totalElapsedSeconds)}`);
  if (opts.run === 'long') {
    console.log(
      `Synthetic ride: ${stepBoundaries(ride.totalElapsedSeconds).length} power steps, ` +
        `${coastingWindows(ride.totalElapsedSeconds).length} coasting windows (0 W, 30 s each)`
    );
  }
  for (const s of opts.scenarios) {
    console.log(`\nScenario ${s}: ${describeRange(ranges[s])}`);
    for (const line of receiverChecklist(s, IDS)) console.log(`  - ${line}`);
  }
}

async function main(): Promise<number> {
  let opts;
  try {
    opts = parseCliArgs(process.argv.slice(2));
  } catch (err) {
    if (err instanceof CliError) {
      console.error(`${err.message}\n\n${HELP}`);
      return 2;
    }
    throw err;
  }
  if (opts.help) {
    console.log(HELP);
    return 0;
  }
  const guard = checkHardwareGuard(process.env, opts.dryRun);
  if (!guard.ok) {
    console.log(guard.message);
    return 0;
  }

  const { ride, range } = await loadRide(opts.run);
  if (opts.dryRun) {
    printPlan(opts, ride, range);
    console.log('\n(dry run: nothing was opened)');
    return 0;
  }

  const outDir = join('hardware-runs', new Date().toISOString().replace(/[:.]/g, '-'));
  await mkdir(outDir, { recursive: true });
  const logLines: string[] = [];
  const log = (msg: string): void => {
    const line = `${new Date().toISOString()} ${msg}`;
    logLines.push(line);
  };
  const say = (msg: string): void => {
    console.log(msg);
    log(msg);
  };

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const pause = async (msg: string): Promise<void> => {
    if (opts.yes) {
      say(`[auto] ${msg}`);
      return;
    }
    await rl.question(`\n${msg}\n  Press Enter to continue... `);
  };

  // Tick timestamps: hardware ticks are seen as writes on the lowest broadcast channel (power);
  // simulated ticks as the broadcaster's per-tick SIM log line.
  let ticks: number[] = [];
  let leftHardware = false;
  const logger = {
    info: (...a: unknown[]): void => {
      const first = String(a[0] ?? '');
      if (first.startsWith('[ANT+ SIM]')) ticks.push(Date.now());
      log(`info ${a.map(String).join(' ')}`);
    },
    warn: (...a: unknown[]): void => {
      if (isFallbackMessage(a)) leftHardware = true;
      log(`WARN ${a.map(String).join(' ')}`);
    },
    error: (...a: unknown[]): void => log(`ERROR ${a.map(String).join(' ')}`),
  };

  const broadcaster = new AntBroadcaster(logger);
  const summary: string[] = [];
  let valid = true;

  const ensureHardware = (): void => {
    if (leftHardware && !opts.allowSimulation) {
      throw new Error('The broadcast fell back to simulation or a hardware write failed. Run is INVALID.');
    }
    if (leftHardware) valid = false;
  };

  const waitUntilIdle = async (capMs: number | null, expectMs: number): Promise<void> => {
    const deadline = Date.now() + (capMs ?? expectMs + 15_000);
    while (broadcaster.getStatus().status === 'playing' && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 500));
      ensureHardware();
    }
    if (broadcaster.getStatus().status === 'playing') broadcaster.stopPlayback();
  };

  try {
    say(`Opening broadcast (power ${IDS.power}, HR ${IDS.heartRate}, cadence ${IDS.cadence})...`);
    await broadcaster.startBroadcasting(ride, IDS);
    // Hook hardware writes for tick timing (private field; the broadcaster has no tick API yet).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const dev = (broadcaster as any).antDevice as { write: (b: Buffer) => unknown } | null;
    if (dev) {
      const orig = dev.write.bind(dev);
      let tickChannel: number | null = null;
      dev.write = (b: Buffer) => {
        const ch = broadcastChannelOf(b);
        if (ch !== null) {
          if (tickChannel === null) tickChannel = ch;
          if (ch === tickChannel) ticks.push(Date.now());
        }
        return orig(b);
      };
      say('Hardware path active.');
    } else {
      leftHardware = true;
      say('NO HARDWARE: the broadcaster is in simulation.');
    }
    if (leftHardware && !opts.allowSimulation) {
      throw new Error('Simulation fallback: dongle missing, busy, or not on libusbK. Fix that and re-run.');
    }
    if (leftHardware) valid = false;

    const ranges = scenarioRanges(range);
    for (const s of opts.scenarios) {
      const r = ranges[s];
      const expectMs = (r.end - r.start) * 1000;
      say(`\n=== Scenario ${s}: ${describeRange(r)} ===`);
      for (const line of receiverChecklist(s, IDS)) say(`  check: ${line}`);
      if (s === 'pairing') await pause('Idle (zero) broadcast is running. Confirm both receivers have found all three sensors.');
      else await pause('Receivers still paired? Starting playback.');

      ticks = [];
      const cap = opts.maxSeconds ? opts.maxSeconds * 1000 : null;
      broadcaster.startPlayback(r.start, r.end);
      await waitUntilIdle(cap, expectMs);
      if (s === 'restart') {
        say('Stopped. Values should read zero with sensors still connected.');
        await pause('Check the receivers, then restart playback.');
        broadcaster.startPlayback(r.start, r.end);
        await waitUntilIdle(cap, expectMs);
      }
      ensureHardware();
      const drift = computeTickDrift(ticks, TICK_INTERVAL_MS);
      const verdict = drift.withinOneInterval ? 'ok' : 'OUTSIDE one interval';
      const line = `drift ${s}: ${drift.ticks} ticks, missed ${drift.missedTicks}, max |drift| ${drift.maxAbsDriftMs.toFixed(0)} ms, end drift ${drift.endDriftMs.toFixed(0)} ms (${verdict}), max gap ${drift.maxGapMs} ms`;
      say(line);
      summary.push(line);
      await pause(`Scenario ${s} done. Record on each receiver: pass / near-miss, with notes.`);
    }
  } catch (err) {
    valid = false;
    say(`ABORTED: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    await broadcaster.stopBroadcasting().catch(() => undefined);
    rl.close();
  }

  const status = !valid ? 'INVALID (not on the hardware path or aborted)' : opts.maxSeconds ? 'PARTIAL (playback capped)' : 'complete (receiver checks are manual)';
  say(`\nRun ${status}`);
  for (const l of summary) say(l);
  await writeFile(join(outDir, 'run.log'), logLines.join('\n') + '\n');
  say(`Log: ${join(outDir, 'run.log')}`);
  return valid ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(err);
    process.exit(1);
  }
);
