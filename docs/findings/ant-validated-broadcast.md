# What a validated ANT+ broadcast looks like

Resolves #14. Terms (**Validated broadcast**, **Near-miss**, **Hardware path**, **Simulation fallback**, **Hardware integration test**) are defined in `CONTEXT.md`.

## Scope

- **Receivers**: Xert EBC is the acceptance gate. One independent receiver (Zwift via the shared libusbK dongle, a head unit, or a phone ANT+ app) is a cross-check. If the two disagree, that is a near-miss to investigate, not a pass.
- **Channels**: power (0x0B), heart rate (0x78) and cadence (0x7A) must each pass independently. Cadence must be received on its own channel, not only via the power page.
- **Hardware**: one ANT USB-m stick (VID=0x0fcf PID=0x1009) on libusbK. There is no second stick, so **all receiver-side checks are manual and human-verified**.
- **Not in CI**: these are hardware integration tests, run only on demand. They are excluded from `npm test` and CI by a separate config and script, with an env-var guard (`FITCAST_HARDWARE=1`) as a second layer that skips with a clear message if run by mistake.

## Runs

1. **Smoke test** (~10 min): a clean real-ride stretch with no gaps over 5 s, no missing power and no samples over 600 W. In `example-data/24162810642_ACTIVITY.fit`, 93.7–110.1 min qualifies. Fail here and stop; don't spend 2 hours.
2. **Long run** (≥ 2 h, one continuous take at 1x): a synthetic ride generated in code with a deterministic pattern. It has stepped power, varied cadence and HR, and scheduled 0 W coasting periods. Every expected value is known at every moment. This exercises the drift-corrected scheduler past the 90 min mark (Known Gap 4). The real fixture can't serve here: it has gaps over 5 s about every 15–20 min, including a 16 min stop at 139.8 min, so no 2 h clean window exists.

Accumulator rollovers (about every 64 s at ~250 W) are exercised in the first minutes of any run and need no dedicated test.

## Scenarios (both runs)

- Pairing from idle zeros: the receiver discovers the sensors during **Broadcasting**, then **Playback** starts.
- Stop **Playback** and restart it without closing the broadcast.
- Play a selected sub-range, not the whole ride.

Out of scope as a gate: mid-run USB unplug. Today it fails silently into simulation; it is tracked by the status-exposure ticket below.

## Pass criteria (per receiver, per channel)

1. **Hardware path throughout.** The log shows no fallback to simulation and no hardware write failure. If this fails the run is invalid, whatever the receivers display.
2. **Values match.** Steady power within ±2 W of the expected sample; HR and cadence within ±1.
3. **Lag** ≤ ~2 s from the expected values.
4. **Zero sensor dropouts or signal-lost events** on the receiver.
5. **Tick drift** at the end of the long run within one 250 ms interval of the ideal schedule.

A **near-miss** is a run where values are right but one of 2–5 fails (a recovered dropout, lag over 2 s, receiver-specific oddities such as the HR page toggle bit). It is logged and blocks validation until resolved or waived. The user waives a near-miss explicitly, with the reason recorded in the run's findings.

## Procedure shape

A human steps through each scenario using scripts that open the broadcast, refuse to continue if it falls to simulation, run playback of the chosen range, record tick-drift stats and a log, and print what to check on each receiver. How often to spot-check, and whether to screen-record the receiver, is left to the runner for now.

## Recording the outcome

Results go in a findings doc under `docs/findings/`, with a summary comment on #14's run ticket. Known Gaps 1, 4 and 6 in `app/CLAUDE.md` are updated to "validated on <date>" only on a full pass, worded against **Validated broadcast** so a partial pass can't be misread.

## Follow-up tickets

1. **Expose `simulated` and the last write error in broadcaster status, and show it in the UI.** A defect fix: today a failed dongle open or write silently drops to simulation while status still reads `broadcasting`. Blocks the validation run.
2. **Hardware integration scripts and synthetic long-run ride.** `npm run test:hardware` plus the env-var guard, kept out of CI. Scripts that walk a human through each scenario.
3. **Run and record the validation.** Executes both runs against EBC and the independent receiver, writes the findings doc, updates the Known Gaps. Blocked by 1 and 2.

#14 closes when this definition merges.
