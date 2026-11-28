/**
 * ANT+ broadcaster status shape shared by main, preload, and renderer, plus the
 * pure logic that turns it into an honest "real hardware vs simulation" label.
 */

export type BroadcastStatus = 'idle' | 'broadcasting' | 'playing' | 'error';

export interface AntBroadcastState {
  status: BroadcastStatus;
  elapsedSeconds: number;
  /** Legacy free-text error (kept for compatibility); prefer the fields below. */
  error?: string;
  lastPower: number;
  lastCadence: number;
  lastHeartRate: number;
  /** True when payloads are only logged, not sent to a dongle. Only meaningful while not idle. */
  simulated: boolean;
  /** Why the broadcaster is on the simulation fallback, when known. */
  fallbackReason?: string;
  /** Message of the most recent hardware write failure (a mid-run unplug lands here). */
  lastWriteError?: string;
}

export type AntModeTone = 'none' | 'hardware' | 'simulated';

export interface AntModeDescription {
  tone: AntModeTone;
  /** Short label, e.g. "Hardware" / "SIMULATED". */
  label: string;
  /** One-line explanation, including the fallback reason when known. */
  detail: string;
}

/** Describe which path the broadcaster is on. `null` (no status yet) and idle read as not running. */
export function describeAntMode(
  state: Pick<AntBroadcastState, 'status' | 'simulated' | 'fallbackReason' | 'lastWriteError'> | null
): AntModeDescription {
  if (!state || state.status === 'idle') {
    return {
      tone: 'none',
      label: 'Not broadcasting',
      detail: 'Start broadcasting to use a USB ANT+ dongle (falls back to simulation if none is found).',
    };
  }
  if (!state.simulated) {
    return { tone: 'hardware', label: 'Hardware', detail: 'Transmitting over the ANT+ USB dongle.' };
  }
  const reason = state.lastWriteError
    ? `hardware write failed: ${state.lastWriteError}`
    : state.fallbackReason;
  return {
    tone: 'simulated',
    label: 'SIMULATED',
    detail: `No ANT+ signal is being transmitted; receivers will see nothing.${reason ? ` Reason: ${reason}.` : ''}`,
  };
}
